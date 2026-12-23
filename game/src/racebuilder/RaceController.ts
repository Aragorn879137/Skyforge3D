import * as THREE from 'three';
import { AudioEngine } from '../audio/AudioEngine';
import { InputSnapshot } from '../engine/InputManager';
import { ParticleSystem } from '../engine/Particles';
import {
  PlatformCollider,
  createBoxCollider,
  raycastDown,
  resolvePlayerCollisions,
} from '../engine/Physics';
import { ThirdPersonCamera } from '../engine/ThirdPersonCamera';
import { PlayerController } from '../player/PlayerController';
import {
  CourseRing,
  CourseRunRecord,
  CourseStorage,
  RING_RADIUS_BY_SIZE,
  RaceCourse,
} from './CourseStorage';
import { GhostPlayer, GhostRecorder } from './GhostSystem';
import { WingsuitPhysics, WingsuitStepOutput } from './WingsuitPhysics';

export type RacePhase = 'idle' | 'countdown' | 'racing' | 'rewinding' | 'finished';

export interface OffscreenArrowState {
  visible: boolean;
  screenX: number; // 0..100 (% viewport)
  screenY: number; // 0..100 (% viewport)
  angleDeg: number;
  distanceM: number;
}

export interface RaceHudState {
  active: boolean;
  courseId: string;
  courseName: string;
  mode: 'wingsuit' | 'hybrid';
  phase: RacePhase;
  countdownLabel: string; // "3", "2", "1", "GO!", ""
  timerSec: number;
  ringIndex: number; // cleared rings count (0..totalRings)
  totalRings: number;
  airspeedMs: number;
  airspeedKmh: number;
  wingsuitActive: boolean;
  splitDeltaSec: number | null; // negative = ahead (cyan), positive = behind (amber)
  splitVisible: boolean;
  ghostEnabled: boolean;
  hasPbGhost: boolean;
  isTestRun: boolean;
  offscreenArrow: OffscreenArrowState | null;
}

export interface RaceFinishSummary {
  courseId: string;
  courseName: string;
  mode: 'wingsuit' | 'hybrid';
  finalTimeSec: number;
  pbDeltaSec: number | null;
  isNewPb: boolean;
  bestTimeSec: number;
  topRuns: CourseRunRecord[];
  ghostEnabled: boolean;
  hasPbGhost: boolean;
  isTestRun: boolean;
  isShowcase: boolean;
}

export interface RaceStepResult {
  phase: RacePhase;
  wingsuitOut: WingsuitStepOutput;
  finishedSummary: RaceFinishSummary | null;
  toastMessage: string | null;
}

/**
 * Pure swept segment-vs-disc intersection used for high-speed wingsuit ring detection.
 * Prevents tunneling even at 60+ m/s (1+ unit per frame).
 */
export function intersectSegmentDisc(
  prevPos: THREE.Vector3,
  currPos: THREE.Vector3,
  center: THREE.Vector3,
  normal: THREE.Vector3,
  radius: number,
  slabThickness = 2.0,
): boolean {
  const nLen = normal.length();
  if (nLen < 0.0001) return false;
  const nx = normal.x / nLen;
  const ny = normal.y / nLen;
  const nz = normal.z / nLen;

  const d0 = (prevPos.x - center.x) * nx + (prevPos.y - center.y) * ny + (prevPos.z - center.z) * nz;
  const d1 = (currPos.x - center.x) * nx + (currPos.y - center.y) * ny + (currPos.z - center.z) * nz;

  const rLimit = radius + 0.55;
  const rLimitSq = rLimit * rLimit;

  // Case 1: Segment crosses the ring plane (opposite signs or touches plane)
  if ((d0 <= 0 && d1 >= 0) || (d0 >= 0 && d1 <= 0)) {
    const denom = d0 - d1;
    const t = Math.abs(denom) > 1e-6 ? Math.max(0, Math.min(1, d0 / denom)) : 0.5;
    const hx = prevPos.x + (currPos.x - prevPos.x) * t;
    const hy = prevPos.y + (currPos.y - prevPos.y) * t;
    const hz = prevPos.z + (currPos.z - prevPos.z) * t;
    const dx = hx - center.x;
    const dy = hy - center.y;
    const dz = hz - center.z;
    if (dx * dx + dy * dy + dz * dz <= rLimitSq) {
      return true;
    }
  }

  // Case 2: Closest point on segment lies within the ring's slab & radial opening
  const sx = currPos.x - prevPos.x;
  const sy = currPos.y - prevPos.y;
  const sz = currPos.z - prevPos.z;
  const segLenSq = sx * sx + sy * sy + sz * sz;
  let tClosest = 0;
  if (segLenSq > 1e-6) {
    tClosest =
      ((center.x - prevPos.x) * sx + (center.y - prevPos.y) * sy + (center.z - prevPos.z) * sz) /
      segLenSq;
    tClosest = Math.max(0, Math.min(1, tClosest));
  }
  const cx = prevPos.x + sx * tClosest;
  const cy = prevPos.y + sy * tClosest;
  const cz = prevPos.z + sz * tClosest;

  const planeDist = Math.abs((cx - center.x) * nx + (cy - center.y) * ny + (cz - center.z) * nz);
  if (planeDist > slabThickness) return false;

  const vx = cx - center.x;
  const vy = cy - center.y;
  const vz = cz - center.z;
  // Project out normal component to get in-plane radial distance
  const proj = vx * nx + vy * ny + vz * nz;
  const rx = vx - proj * nx;
  const ry = vy - proj * ny;
  const rz = vz - proj * nz;
  return rx * rx + ry * ry + rz * rz <= rLimitSq;
}

export function getRingNormal(yaw: number, pitch: number, out = new THREE.Vector3()): THREE.Vector3 {
  const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(pitch, yaw, 0, 'YXZ'));
  return out.set(0, 0, 1).applyQuaternion(q).normalize();
}

interface RingVisual {
  group: THREE.Group;
  torusMat: THREE.MeshStandardMaterial;
  innerMat: THREE.MeshBasicMaterial;
  chevronMat: THREE.MeshBasicMaterial;
  ringData: CourseRing;
  center: THREE.Vector3;
  normal: THREE.Vector3;
  radius: number;
}

interface ThermalVisual {
  group: THREE.Group;
  rings: THREE.Mesh[];
  x: number;
  baseY: number;
  topY: number;
  z: number;
  radius: number;
}

function createRingNumberSprite(num: number): THREE.Sprite | null {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.clearRect(0, 0, 128, 128);
  ctx.beginPath();
  ctx.arc(64, 64, 52, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(7, 22, 46, 0.78)';
  ctx.fill();
  ctx.lineWidth = 5;
  ctx.strokeStyle = '#5ef2ff';
  ctx.stroke();

  ctx.fillStyle = '#e8fbff';
  ctx.font = 'bold 54px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(String(num), 64, 67);

  const tex = new THREE.CanvasTexture(canvas);
  const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false });
  const sprite = new THREE.Sprite(mat);
  sprite.scale.set(2.4, 2.4, 1);
  return sprite;
}

export class RaceController {
  public readonly group = new THREE.Group();
  public readonly ghostPlayer = new GhostPlayer();
  public readonly ghostRecorder = new GhostRecorder();

  public phase: RacePhase = 'idle';
  public activeCourse: RaceCourse | null = null;
  public isTestRun = false;
  public raceTimeSec = 0;
  public nextRingIndex = 0;
  public splits: number[] = [];

  private readonly courseVisualsGroup = new THREE.Group();
  private ringVisuals: RingVisual[] = [];
  private thermalVisuals: ThermalVisual[] = [];
  private finishGroup: THREE.Group | null = null;
  private finishRingMat: THREE.MeshStandardMaterial | null = null;
  private finishCoreMat: THREE.MeshBasicMaterial | null = null;
  private finishCenter = new THREE.Vector3();
  private finishNormal = new THREE.Vector3(0, 0, 1);
  private finishRadius = 8.5;
  private startPadCollider: PlatformCollider | null = null;

  private countdownTimer = 0;
  private lastCountdownInt = 4;
  private goBannerTimer = 0;

  private rewindTimer = 0;
  private graceTimer = 0;
  private lastClearedRespawn = { x: 0, y: 20, z: 0, yaw: 0, pitch: -0.08 };

  private splitDeltaSec: number | null = null;
  private splitFlashTimer = 0;
  private finishSummary: RaceFinishSummary | null = null;

  private readonly prevPos = new THREE.Vector3();
  private readonly currPos = new THREE.Vector3();
  private readonly tmpVec = new THREE.Vector3();
  private readonly tmpQuat = new THREE.Quaternion();
  private readonly tmpEuler = new THREE.Euler(0, 0, 0, 'YXZ');

  private readonly storage: CourseStorage;
  private readonly wingsuit: WingsuitPhysics;
  private readonly audio: AudioEngine;
  private readonly particles: ParticleSystem;

  constructor(
    storage: CourseStorage,
    wingsuit: WingsuitPhysics,
    audio: AudioEngine,
    particles: ParticleSystem,
  ) {
    this.storage = storage;
    this.wingsuit = wingsuit;
    this.audio = audio;
    this.particles = particles;

    this.group.add(this.courseVisualsGroup);
    this.group.add(this.ghostPlayer.root);
    this.group.visible = false;
  }

  public isActive(): boolean {
    return this.phase !== 'idle';
  }

  public toggleGhostEnabled(): boolean {
    this.ghostPlayer.enabled = !this.ghostPlayer.enabled;
    if (!this.ghostPlayer.enabled) {
      this.ghostPlayer.hide();
    }
    if (this.finishSummary) {
      this.finishSummary = { ...this.finishSummary, ghostEnabled: this.ghostPlayer.enabled };
    }
    return this.ghostPlayer.enabled;
  }

  public getExtraColliders(): PlatformCollider[] {
    return this.startPadCollider ? [this.startPadCollider] : [];
  }

  public getFinishSummary(): RaceFinishSummary | null {
    return this.finishSummary;
  }

  /**
   * Starts (or restarts) a race on the specified course.
   */
  public startRace(
    course: RaceCourse,
    player: PlayerController,
    cameraRig: ThirdPersonCamera,
    opts?: { isTestRun?: boolean },
  ): void {
    // Always fetch latest persisted PB/ghost unless this is an unsaved test draft
    const persisted = opts?.isTestRun ? null : this.storage.getCourse(course.id);
    this.activeCourse = persisted ?? course;
    this.isTestRun = Boolean(opts?.isTestRun);

    this.buildCourseVisuals(this.activeCourse);
    this.group.visible = true;

    this.phase = 'countdown';
    this.raceTimeSec = 0;
    this.nextRingIndex = 0;
    this.splits = [];
    this.splitDeltaSec = null;
    this.splitFlashTimer = 0;
    this.finishSummary = null;
    this.countdownTimer = 2.6;
    this.lastCountdownInt = 4;
    this.goBannerTimer = 0;
    this.rewindTimer = 0;
    this.graceTimer = 1.1;

    const st = this.activeCourse.start;
    const spawnY = st.midAirLaunch ? st.y + 0.5 : st.y + 0.8;
    player.setSpawn(st.x, spawnY, st.z);
    player.respawn();
    player.lastFacingX = -Math.sin(st.yaw);
    player.lastFacingZ = -Math.cos(st.yaw);

    this.lastClearedRespawn = {
      x: st.x,
      y: spawnY,
      z: st.z,
      yaw: st.yaw,
      pitch: -0.08,
    };

    this.wingsuit.exit();
    cameraRig.reset(st.x, spawnY, st.z, st.yaw);
    cameraRig.pitch = 0.22;

    this.ghostRecorder.stop();
    this.ghostPlayer.load(this.activeCourse.pbGhost);
    this.ghostPlayer.hide();

    this.updateVisualHighlight(0);
    this.audio.setWingsuitWind(0);
  }

  public restartRace(player: PlayerController, cameraRig: ThirdPersonCamera): void {
    if (!this.activeCourse) return;
    this.startRace(this.activeCourse, player, cameraRig, { isTestRun: this.isTestRun });
  }

  public stopRace(): void {
    this.phase = 'idle';
    this.activeCourse = null;
    this.isTestRun = false;
    this.finishSummary = null;
    this.wingsuit.exit();
    this.ghostRecorder.stop();
    this.ghostPlayer.hide();
    this.clearCourseVisuals();
    this.group.visible = false;
    this.audio.setWingsuitWind(0);
  }

  public step(
    input: InputSnapshot,
    player: PlayerController,
    cameraRig: ThirdPersonCamera,
    camera: THREE.PerspectiveCamera,
    worldColliders: PlatformCollider[],
    extraThermals: Array<{ x: number; baseY: number; topY: number; z: number; radius: number; liftStrength: number }>,
    elapsed: number,
    dt: number,
  ): RaceStepResult {
    const idleWingsuit: WingsuitStepOutput = {
      active: false,
      airspeedMs: 0,
      airspeedKmh: 0,
      pitchRad: 0,
      bankRollRad: 0,
      cameraRollRad: 0,
      fovKickDeg: 0,
      windIntensity: 0,
      wingtipVapor: false,
      dashTriggered: false,
    };

    if (!this.activeCourse || this.phase === 'idle') {
      return { phase: 'idle', wingsuitOut: idleWingsuit, finishedSummary: null, toastMessage: null };
    }

    if (this.splitFlashTimer > 0) this.splitFlashTimer = Math.max(0, this.splitFlashTimer - dt);
    if (this.goBannerTimer > 0) this.goBannerTimer = Math.max(0, this.goBannerTimer - dt);
    if (this.graceTimer > 0) this.graceTimer = Math.max(0, this.graceTimer - dt);

    // Animate thermals & finish portal swirl
    this.animateCourseVisuals(elapsed, dt);

    // Instant R restart during any active race phase
    if (input.respawnPressed && (this.phase === 'racing' || this.phase === 'countdown' || this.phase === 'rewinding')) {
      this.restartRace(player, cameraRig);
      return { phase: this.phase, wingsuitOut: idleWingsuit, finishedSummary: null, toastMessage: 'Race Restarted' };
    }

    // --- COUNTDOWN PHASE ---
    if (this.phase === 'countdown') {
      this.countdownTimer -= dt;
      const countInt = Math.ceil(this.countdownTimer);
      if (countInt < this.lastCountdownInt && countInt >= 1 && countInt <= 3) {
        this.lastCountdownInt = countInt;
        this.audio.playCountdownBeep(false);
      }

      // Hold player poised at start gate
      const st = this.activeCourse.start;
      player.state.x = st.x;
      player.state.y = st.midAirLaunch ? st.y + 0.5 : st.y + 0.8;
      player.state.z = st.z;
      player.state.vx = 0;
      player.state.vy = 0;
      player.state.vz = 0;

      if (this.countdownTimer <= 0) {
        this.phase = 'racing';
        this.goBannerTimer = 0.85;
        this.audio.playCountdownBeep(true);
        this.ghostRecorder.start();

        if (this.activeCourse.mode === 'wingsuit' || st.midAirLaunch) {
          this.wingsuit.enter(player, st.yaw, 28, -0.08);
          cameraRig.yaw = st.yaw;
        }
      }
      return { phase: this.phase, wingsuitOut: idleWingsuit, finishedSummary: null, toastMessage: null };
    }

    // --- REWIND PHASE (0.4s blue-particle rewind to last cleared ring) ---
    if (this.phase === 'rewinding') {
      this.raceTimeSec += dt;
      this.rewindTimer -= dt;
      this.audio.setWingsuitWind(0);
      if (this.rewindTimer <= 0) {
        this.phase = 'racing';
        player.state.x = this.lastClearedRespawn.x;
        player.state.y = this.lastClearedRespawn.y;
        player.state.z = this.lastClearedRespawn.z;
        player.state.vx = 0;
        player.state.vy = 0;
        player.state.vz = 0;
        player.state.grounded = false;
        cameraRig.yaw = this.lastClearedRespawn.yaw;
        cameraRig.pitch = 0.22;
        this.graceTimer = 0.95;

        if (this.activeCourse.mode === 'wingsuit' || this.nextRingIndex > 0) {
          this.wingsuit.enter(
            player,
            this.lastClearedRespawn.yaw,
            26,
            this.lastClearedRespawn.pitch,
          );
        } else {
          this.wingsuit.exit();
        }

        this.particles.spawnBurst(player.state.x, player.state.y + 1, player.state.z, 0x38e8ff, 22, 8.5, 0.45, 1.1, 3);
        this.particles.spawnRing(player.state.x, player.state.y + 1, player.state.z, 0x62f2ff, 0.5, 3.2, 0.36, 0.4);
      }
      this.ghostPlayer.update(this.raceTimeSec, camera.position, dt);
      return { phase: this.phase, wingsuitOut: idleWingsuit, finishedSummary: null, toastMessage: null };
    }

    // --- FINISHED PHASE ---
    if (this.phase === 'finished') {
      this.audio.setWingsuitWind(0);
      player.state.vx *= Math.exp(-4 * dt);
      player.state.vz *= Math.exp(-4 * dt);
      player.state.vy *= Math.exp(-4 * dt);
      return {
        phase: 'finished',
        wingsuitOut: idleWingsuit,
        finishedSummary: this.finishSummary,
        toastMessage: null,
      };
    }

    // --- ACTIVE RACING PHASE ---
    this.raceTimeSec += dt;
    this.prevPos.set(player.state.x, player.state.y + 0.95, player.state.z);

    const allColliders = this.startPadCollider
      ? [...worldColliders, this.startPadCollider]
      : worldColliders;

    // Hybrid mode allows seamless switching between on-foot parkour and wingsuit flight
    if (this.activeCourse.mode === 'hybrid') {
      if (!this.wingsuit.active && !player.state.grounded && input.jumpHeld && player.state.vy < 1.5) {
        this.wingsuit.enter(player, cameraRig.yaw);
        this.audio.playGliderOpen();
      } else if (this.wingsuit.active && (input.toggleOptionPressed || player.state.grounded)) {
        this.wingsuit.exit();
      }
    }

    let wingsuitOut = idleWingsuit;
    let hardImpact = false;

    if (this.wingsuit.active) {
      // Check thermal updrafts (both course custom thermals + open world thermals)
      for (const th of this.thermalVisuals) {
        const d = Math.hypot(player.state.x - th.x, player.state.z - th.z);
        if (d <= th.radius + 1.2 && player.state.y >= th.baseY - 2 && player.state.y <= th.topY + 3) {
          this.wingsuit.applyThermalLift(42, dt);
        }
      }
      for (const th of extraThermals) {
        const d = Math.hypot(player.state.x - th.x, player.state.z - th.z);
        if (d <= th.radius + 1.2 && player.state.y >= th.baseY - 2 && player.state.y <= th.topY + 3) {
          this.wingsuit.applyThermalLift(th.liftStrength * 0.85, dt);
        }
      }

      const preSpeed = this.wingsuit.airspeed;
      wingsuitOut = this.wingsuit.step(player, input, cameraRig.yaw, cameraRig.pitch, dt, {
        allowDashPulse: true,
        steerWithCamera: true,
      });

      if (wingsuitOut.dashTriggered) {
        this.audio.playAirDash();
        this.particles.spawnBurst(player.state.x, player.state.y + 1, player.state.z, 0x62f2ff, 18, 9, 0.35, 1.0, 2);
      }

      // Compute expected unblocked position, then let resolvePlayerCollisions integrate & resolve once
      const expectedX = player.state.x + player.state.vx * dt;
      const expectedY = player.state.y + player.state.vy * dt;
      const expectedZ = player.state.z + player.state.vz * dt;
      player.state.grounded = false;

      resolvePlayerCollisions(player.state, allColliders, dt);

      // Detect hard collision with an island/wall during high-speed wingsuit dive
      const blockedDist = Math.hypot(
        player.state.x - expectedX,
        player.state.y - expectedY,
        player.state.z - expectedZ,
      );
      if (this.graceTimer <= 0 && (blockedDist > 0.14 || player.state.grounded)) {
        if (this.activeCourse.mode === 'wingsuit' && (preSpeed > 24 || blockedDist > 0.18)) {
          hardImpact = true;
        } else if (this.activeCourse.mode === 'hybrid' && player.state.grounded) {
          this.wingsuit.exit();
        }
      }

      // Update drop shadow raycast under wingsuit runner
      player.shadowHit = raycastDown(
        player.state.x,
        player.state.y + 0.5,
        player.state.z,
        70,
        allColliders,
      );

      // Emit wingtip vapor trails at high speed
      if (wingsuitOut.wingtipVapor && Math.random() < 0.55) {
        const rx = Math.cos(this.wingsuit.headingYaw);
        const rz = -Math.sin(this.wingsuit.headingYaw);
        const span = 1.65;
        this.particles.spawnBurst(
          player.state.x + rx * span,
          player.state.y + 1.1,
          player.state.z + rz * span,
          0xb4f8ff,
          1,
          1.2,
          0.32,
          0.55,
          0,
        );
        this.particles.spawnBurst(
          player.state.x - rx * span,
          player.state.y + 1.1,
          player.state.z - rz * span,
          0xb4f8ff,
          1,
          1.2,
          0.32,
          0.55,
          0,
        );
      }

      this.audio.setWingsuitWind(wingsuitOut.windIntensity);
    } else {
      // Hybrid mode on-foot physics
      const ev = player.step(input, cameraRig.yaw, allColliders, -34, dt);
      if (ev.jumped) this.audio.playJump();
      if (ev.doubleJumped) {
        this.audio.playDoubleJump();
        this.particles.spawnRing(player.state.x, player.state.y + 0.3, player.state.z, 0x38e8ff, 0.4, 2.5, 0.32, 0.4);
      }
      if (ev.dashed) this.audio.playAirDash();
      if (ev.landed && ev.landingSpeed > 4) this.audio.playLand(ev.landingSpeed);

      // Course thermals still lift in hybrid mode if airborne
      if (!player.state.grounded) {
        for (const th of this.thermalVisuals) {
          const d = Math.hypot(player.state.x - th.x, player.state.z - th.z);
          if (d <= th.radius + 1.2 && player.state.y >= th.baseY - 2 && player.state.y <= th.topY + 2) {
            player.state.vy = Math.min(24, player.state.vy + 45 * dt);
          }
        }
      }
      this.audio.setWingsuitWind(0);
    }

    this.currPos.set(player.state.x, player.state.y + 0.95, player.state.z);

    // Check cloud-deck fall or hard island crash -> 0.4s rewind to last cleared ring
    if (player.state.y < -28 || hardImpact) {
      this.triggerRewind(player);
      return {
        phase: this.phase,
        wingsuitOut,
        finishedSummary: null,
        toastMessage: hardImpact ? 'Impact! Rewinding to last ring...' : 'Cloud Deck! Rewinding...',
      };
    }

    // Record 25 Hz ghost sample
    this.tmpEuler.set(
      this.wingsuit.active ? this.wingsuit.pitch : 0,
      this.wingsuit.active ? this.wingsuit.headingYaw : Math.atan2(-player.lastFacingX, -player.lastFacingZ),
      this.wingsuit.active ? -this.wingsuit.bankRoll : 0,
      'YXZ',
    );
    this.tmpQuat.setFromEuler(this.tmpEuler);
    const ghostState = this.wingsuit.active ? 1 : player.isDashing() ? 2 : player.isSliding() || player.isWallRunning() ? 3 : 0;
    this.ghostRecorder.recordStep(
      this.raceTimeSec,
      player.state.x,
      player.state.y,
      player.state.z,
      this.tmpQuat,
      ghostState,
      dt,
    );

    // Update PB Ghost playback
    this.ghostPlayer.update(this.raceTimeSec, camera.position, dt);

    // --- SWEPT RING / FINISH PORTAL DETECTION ---
    let toastMessage: string | null = null;
    if (this.nextRingIndex < this.ringVisuals.length) {
      const target = this.ringVisuals[this.nextRingIndex];
      const hit = intersectSegmentDisc(
        this.prevPos,
        this.currPos,
        target.center,
        target.normal,
        target.radius,
        2.2,
      );
      if (hit) {
        const isBoost = target.ringData.kind === 'boost';
        this.audio.playRingPass(this.nextRingIndex, isBoost);
        this.particles.spawnBurst(
          target.center.x,
          target.center.y,
          target.center.z,
          isBoost ? 0x9cf7ff : 0x38e8ff,
          isBoost ? 28 : 18,
          isBoost ? 13 : 9,
          0.45,
          1.1,
          2,
        );
        this.particles.spawnRing(
          target.center.x,
          target.center.y,
          target.center.z,
          isBoost ? 0xffffff : 0x38e8ff,
          target.radius * 0.45,
          target.radius * 1.45,
          0.35,
          0,
        );

        if (isBoost) {
          this.wingsuit.applyBoostRingSurge(player);
          cameraRig.addShake(0.18, 0.22);
          toastMessage = 'BOOST RING SURGE!';
        }

        // Record split & compare against PB split
        this.splits.push(this.raceTimeSec);
        const pbSplit = this.activeCourse.pbSplits[this.nextRingIndex];
        if (typeof pbSplit === 'number' && Number.isFinite(pbSplit)) {
          this.splitDeltaSec = this.raceTimeSec - pbSplit;
          this.splitFlashTimer = 2.2;
          this.audio.playSplitDelta(this.splitDeltaSec <= 0);
        }

        // Save rewind checkpoint slightly behind/at this ring facing along ring tangent
        const nextYaw = this.computeYawToNextTarget(this.nextRingIndex);
        this.lastClearedRespawn = {
          x: target.center.x,
          y: target.center.y - 0.5,
          z: target.center.z,
          yaw: nextYaw,
          pitch: -0.08,
        };

        this.nextRingIndex++;
        this.updateVisualHighlight(this.nextRingIndex);
      }
    } else {
      // All rings cleared -> check Finish Portal
      const finHit = intersectSegmentDisc(
        this.prevPos,
        this.currPos,
        this.finishCenter,
        this.finishNormal,
        this.finishRadius,
        2.8,
      );
      if (finHit) {
        this.completeRace(player);
        return {
          phase: 'finished',
          wingsuitOut,
          finishedSummary: this.finishSummary,
          toastMessage: this.finishSummary?.isNewPb ? 'NEW PERSONAL BEST!' : 'COURSE COMPLETE!',
        };
      }
    }

    return {
      phase: this.phase,
      wingsuitOut,
      finishedSummary: null,
      toastMessage,
    };
  }

  public getHudState(camera: THREE.PerspectiveCamera): RaceHudState {
    if (!this.activeCourse || this.phase === 'idle') {
      return {
        active: false,
        courseId: '',
        courseName: '',
        mode: 'wingsuit',
        phase: 'idle',
        countdownLabel: '',
        timerSec: 0,
        ringIndex: 0,
        totalRings: 0,
        airspeedMs: 0,
        airspeedKmh: 0,
        wingsuitActive: false,
        splitDeltaSec: null,
        splitVisible: false,
        ghostEnabled: this.ghostPlayer.enabled,
        hasPbGhost: false,
        isTestRun: false,
        offscreenArrow: null,
      };
    }

    let countdownLabel = '';
    if (this.phase === 'countdown') {
      const n = Math.ceil(this.countdownTimer);
      countdownLabel = n >= 1 ? String(Math.min(3, n)) : 'GO!';
    } else if (this.goBannerTimer > 0) {
      countdownLabel = 'GO!';
    }

    const airspeedMs = this.wingsuit.active ? this.wingsuit.airspeed : 0;

    return {
      active: true,
      courseId: this.activeCourse.id,
      courseName: this.activeCourse.name,
      mode: this.activeCourse.mode,
      phase: this.phase,
      countdownLabel,
      timerSec: this.raceTimeSec,
      ringIndex: this.nextRingIndex,
      totalRings: this.ringVisuals.length,
      airspeedMs,
      airspeedKmh: Math.round(airspeedMs * 3.6),
      wingsuitActive: this.wingsuit.active,
      splitDeltaSec: this.splitDeltaSec,
      splitVisible: this.splitFlashTimer > 0 && this.splitDeltaSec !== null,
      ghostEnabled: this.ghostPlayer.enabled,
      hasPbGhost: Boolean(this.activeCourse.pbGhost),
      isTestRun: this.isTestRun,
      offscreenArrow:
        this.phase === 'racing' ? this.computeOffscreenArrow(camera) : null,
    };
  }

  private triggerRewind(player: PlayerController): void {
    this.phase = 'rewinding';
    this.rewindTimer = 0.4;
    this.wingsuit.exit();
    this.audio.setWingsuitWind(0);
    this.particles.spawnBurst(player.state.x, player.state.y + 1, player.state.z, 0x38b6ff, 28, 10, 0.42, 1.1, 2);
  }

  private completeRace(player: PlayerController): void {
    if (!this.activeCourse) return;
    this.phase = 'finished';
    this.wingsuit.exit();
    this.audio.setWingsuitWind(0);
    this.audio.playRaceFinish();

    this.particles.spawnBurst(
      this.finishCenter.x,
      this.finishCenter.y,
      this.finishCenter.z,
      0xffd166,
      36,
      14,
      0.7,
      1.2,
      4,
    );
    this.particles.spawnBurst(
      this.finishCenter.x,
      this.finishCenter.y,
      this.finishCenter.z,
      0x5ef2ff,
      30,
      12,
      0.65,
      1.1,
      3,
    );

    const recordedGhost = this.ghostRecorder.finish(
      this.raceTimeSec,
      player.state.x,
      player.state.y,
      player.state.z,
      this.tmpQuat,
      1,
    );

    // Save result if course exists in storage (for unsaved test runs, still display summary)
    const existsInStorage = Boolean(this.storage.getCourse(this.activeCourse.id));
    if (existsInStorage) {
      const res = this.storage.recordRunResult(
        this.activeCourse.id,
        this.raceTimeSec,
        this.splits,
        recordedGhost,
      );
      if (res.course) {
        this.activeCourse = res.course;
      }
      this.finishSummary = {
        courseId: this.activeCourse.id,
        courseName: this.activeCourse.name,
        mode: this.activeCourse.mode,
        finalTimeSec: Number(this.raceTimeSec.toFixed(3)),
        pbDeltaSec: res.pbDelta,
        isNewPb: res.isNewPb,
        bestTimeSec: this.activeCourse.bestTimeSec ?? Number(this.raceTimeSec.toFixed(3)),
        topRuns: this.activeCourse.topRuns,
        ghostEnabled: this.ghostPlayer.enabled,
        hasPbGhost: Boolean(this.activeCourse.pbGhost),
        isTestRun: this.isTestRun,
        isShowcase: this.activeCourse.isShowcase,
      };
    } else {
      const finalRounded = Number(this.raceTimeSec.toFixed(3));
      this.finishSummary = {
        courseId: this.activeCourse.id,
        courseName: `${this.activeCourse.name} (Draft)`,
        mode: this.activeCourse.mode,
        finalTimeSec: finalRounded,
        pbDeltaSec: null,
        isNewPb: true,
        bestTimeSec: finalRounded,
        topRuns: [{ timeSec: finalRounded, date: new Date().toISOString().slice(0, 10), splits: this.splits }],
        ghostEnabled: this.ghostPlayer.enabled,
        hasPbGhost: false,
        isTestRun: this.isTestRun,
        isShowcase: false,
      };
    }
  }

  private computeYawToNextTarget(clearedIdx: number): number {
    const from = this.ringVisuals[clearedIdx].center;
    const to =
      clearedIdx + 1 < this.ringVisuals.length
        ? this.ringVisuals[clearedIdx + 1].center
        : this.finishCenter;
    return Math.atan2(-(to.x - from.x), -(to.z - from.z));
  }

  private computeOffscreenArrow(camera: THREE.PerspectiveCamera): OffscreenArrowState {
    const targetPos =
      this.nextRingIndex < this.ringVisuals.length
        ? this.ringVisuals[this.nextRingIndex].center
        : this.finishCenter;

    const dist = Math.round(camera.position.distanceTo(targetPos));
    this.tmpVec.copy(targetPos).project(camera);

    // Check if behind camera (z > 1 in NDC)
    const camDir = new THREE.Vector3(0, 0, -1).applyQuaternion(camera.quaternion);
    const toTarget = new THREE.Vector3().subVectors(targetPos, camera.position);
    const behind = camDir.dot(toTarget) < 0;

    let nx = this.tmpVec.x;
    let ny = this.tmpVec.y;
    if (behind) {
      nx = -nx;
      ny = -ny;
      // Push to edge when behind
      const len = Math.hypot(nx, ny) || 1;
      nx = (nx / len) * 1.4;
      ny = (ny / len) * 1.4;
    }

    const onScreen = !behind && Math.abs(nx) <= 0.88 && Math.abs(ny) <= 0.82;
    if (onScreen) {
      return { visible: false, screenX: 50, screenY: 50, angleDeg: 0, distanceM: dist };
    }

    // Clamp onto rounded viewport border
    const maxAxis = Math.max(Math.abs(nx) / 0.86, Math.abs(ny) / 0.8, 1);
    const cx = nx / maxAxis;
    const cy = ny / maxAxis;
    const screenX = 50 + cx * 48;
    const screenY = 50 - cy * 46;
    const angleDeg = (Math.atan2(-cy, cx) * 180) / Math.PI;

    return {
      visible: true,
      screenX: Math.max(5, Math.min(95, screenX)),
      screenY: Math.max(8, Math.min(92, screenY)),
      angleDeg,
      distanceM: dist,
    };
  }

  private buildCourseVisuals(course: RaceCourse): void {
    this.clearCourseVisuals();

    // 1. Start Gate (sapphire launch pad + twin glowing pylons)
    const startGroup = new THREE.Group();
    const padMat = new THREE.MeshStandardMaterial({
      color: 0x163c6e,
      emissive: 0x1e78ff,
      emissiveIntensity: 0.45,
      roughness: 0.35,
      metalness: 0.4,
    });
    const padMesh = new THREE.Mesh(new THREE.BoxGeometry(7.2, 0.7, 7.2), padMat);
    padMesh.position.y = -0.35;
    startGroup.add(padMesh);

    const rimMat = new THREE.MeshBasicMaterial({ color: 0x5ef2ff });
    const pylonGeo = new THREE.BoxGeometry(0.42, 6.2, 0.42);
    const lp = new THREE.Mesh(pylonGeo, rimMat);
    lp.position.set(-3.4, 3.0, 0);
    const rp = new THREE.Mesh(pylonGeo, rimMat);
    rp.position.set(3.4, 3.0, 0);
    const arch = new THREE.Mesh(new THREE.BoxGeometry(7.2, 0.38, 0.38), rimMat);
    arch.position.set(0, 6.1, 0);
    startGroup.add(lp, rp, arch);

    startGroup.position.set(course.start.x, course.start.y, course.start.z);
    startGroup.rotation.y = course.start.yaw;
    this.courseVisualsGroup.add(startGroup);

    // Start platform solid collider (active when not mid-air dive launch)
    const padCol = createBoxCollider(
      `race_start_pad_${course.id}`,
      course.start.x,
      course.start.y - 0.35,
      course.start.z,
      7.2,
      0.7,
      7.2,
      'normal',
    );
    padCol.active = !course.start.midAirLaunch;
    this.startPadCollider = padCol;

    // 2. Aerial Checkpoint Rings (numbered torus + inner directional chevron)
    course.rings.forEach((r, idx) => {
      const radius = RING_RADIUS_BY_SIZE[r.size] ?? RING_RADIUS_BY_SIZE.standard;
      const isBoost = r.kind === 'boost';
      const g = new THREE.Group();

      const torusMat = new THREE.MeshStandardMaterial({
        color: isBoost ? 0xb4f8ff : 0x38d8ff,
        emissive: isBoost ? 0x5ef2ff : 0x1e90ff,
        emissiveIntensity: isBoost ? 1.5 : 1.0,
        roughness: 0.2,
        metalness: 0.3,
        transparent: true,
        opacity: 0.95,
      });
      const torus = new THREE.Mesh(new THREE.TorusGeometry(radius, isBoost ? 0.42 : 0.32, 12, 36), torusMat);
      g.add(torus);

      // Subtle translucent inner glow ring
      const innerMat = new THREE.MeshBasicMaterial({
        color: isBoost ? 0xd9fcff : 0x5ef2ff,
        transparent: true,
        opacity: 0.16,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const innerDisc = new THREE.Mesh(new THREE.RingGeometry(radius * 0.78, radius * 0.96, 32), innerMat);
      g.add(innerDisc);

      // Inner directional chevron pointing through the ring
      const chevronMat = new THREE.MeshBasicMaterial({
        color: isBoost ? 0xffffff : 0x9cf7ff,
        transparent: true,
        opacity: 0.85,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const chevShape = new THREE.Shape();
      chevShape.moveTo(0, radius * 0.32);
      chevShape.lineTo(radius * 0.24, -radius * 0.12);
      chevShape.lineTo(0, -radius * 0.02);
      chevShape.lineTo(-radius * 0.24, -radius * 0.12);
      chevShape.closePath();
      const chevMesh = new THREE.Mesh(new THREE.ShapeGeometry(chevShape), chevronMat);
      chevMesh.rotation.x = Math.PI / 2;
      g.add(chevMesh);

      // Floating number badge above top rim
      const numSprite = createRingNumberSprite(idx + 1);
      if (numSprite) {
        numSprite.position.set(0, radius + 1.5, 0);
        g.add(numSprite);
      }

      g.position.set(r.x, r.y, r.z);
      g.rotation.order = 'YXZ';
      g.rotation.set(r.pitch, r.yaw, 0);
      this.courseVisualsGroup.add(g);

      this.ringVisuals.push({
        group: g,
        torusMat,
        innerMat,
        chevronMat,
        ringData: r,
        center: new THREE.Vector3(r.x, r.y, r.z),
        normal: getRingNormal(r.yaw, r.pitch),
        radius,
      });
    });

    // 3. Custom Thermal Updrafts
    for (const th of course.thermals) {
      const h = Math.max(10, th.topY - th.baseY);
      const tg = new THREE.Group();
      const colMat = new THREE.MeshBasicMaterial({
        color: 0x62f2ff,
        transparent: true,
        opacity: 0.14,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const col = new THREE.Mesh(new THREE.CylinderGeometry(th.radius * 0.85, th.radius, h, 16, 1, true), colMat);
      col.position.y = h * 0.5;
      tg.add(col);

      const rings: THREE.Mesh[] = [];
      const rGeo = new THREE.TorusGeometry(th.radius * 0.72, 0.14, 8, 22);
      rGeo.rotateX(Math.PI / 2);
      const rMat = new THREE.MeshBasicMaterial({
        color: 0x9cf7ff,
        transparent: true,
        opacity: 0.48,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const count = Math.max(3, Math.floor(h / 14));
      for (let i = 0; i < count; i++) {
        const rm = new THREE.Mesh(rGeo, rMat);
        rm.position.y = (i / count) * h;
        tg.add(rm);
        rings.push(rm);
      }
      tg.position.set(th.x, th.baseY, th.z);
      this.courseVisualsGroup.add(tg);
      this.thermalVisuals.push({
        group: tg,
        rings,
        x: th.x,
        baseY: th.baseY,
        topY: th.topY,
        z: th.z,
        radius: th.radius,
      });
    }

    // 4. Swirling Ice-Blue & Gold Finish Portal
    const fin = course.finish;
    const fg = new THREE.Group();
    this.finishRadius = fin.radius || 8.5;
    this.finishRingMat = new THREE.MeshStandardMaterial({
      color: 0xffd166,
      emissive: 0xffb703,
      emissiveIntensity: 1.1,
      roughness: 0.2,
      metalness: 0.5,
      transparent: true,
      opacity: 0.9,
    });
    const outerGold = new THREE.Mesh(
      new THREE.TorusGeometry(this.finishRadius, 0.46, 14, 42),
      this.finishRingMat,
    );
    const innerIce = new THREE.Mesh(
      new THREE.TorusGeometry(this.finishRadius * 0.82, 0.24, 10, 36),
      new THREE.MeshBasicMaterial({ color: 0x7ef7ff, transparent: true, opacity: 0.8 }),
    );
    this.finishCoreMat = new THREE.MeshBasicMaterial({
      color: 0x62f2ff,
      transparent: true,
      opacity: 0.22,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const coreDisc = new THREE.Mesh(new THREE.CircleGeometry(this.finishRadius * 0.8, 32), this.finishCoreMat);
    fg.add(outerGold, innerIce, coreDisc);
    fg.position.set(fin.x, fin.y, fin.z);
    fg.rotation.y = fin.yaw;
    this.courseVisualsGroup.add(fg);

    this.finishGroup = fg;
    this.finishCenter.set(fin.x, fin.y, fin.z);
    this.finishNormal.set(Math.sin(fin.yaw), 0, Math.cos(fin.yaw)).normalize();
  }

  private updateVisualHighlight(activeIdx: number): void {
    this.ringVisuals.forEach((rv, idx) => {
      const isBoost = rv.ringData.kind === 'boost';
      if (idx === activeIdx) {
        // Active target ring: bright pulsing cyan / electric-blue
        rv.torusMat.opacity = 1.0;
        rv.torusMat.emissiveIntensity = isBoost ? 2.1 : 1.65;
        rv.innerMat.opacity = isBoost ? 0.34 : 0.22;
        rv.chevronMat.opacity = 0.95;
        rv.group.scale.setScalar(1.04);
      } else if (idx === activeIdx + 1) {
        // Following ring: faint early preview for lining up turns
        rv.torusMat.opacity = 0.38;
        rv.torusMat.emissiveIntensity = 0.7;
        rv.innerMat.opacity = 0.08;
        rv.chevronMat.opacity = 0.32;
        rv.group.scale.setScalar(1.0);
      } else if (idx < activeIdx) {
        // Cleared ring: subtle dim ring
        rv.torusMat.opacity = 0.14;
        rv.torusMat.emissiveIntensity = 0.2;
        rv.innerMat.opacity = 0.02;
        rv.chevronMat.opacity = 0.08;
        rv.group.scale.setScalar(0.95);
      } else {
        // Distant future rings
        rv.torusMat.opacity = 0.2;
        rv.torusMat.emissiveIntensity = 0.35;
        rv.innerMat.opacity = 0.04;
        rv.chevronMat.opacity = 0.12;
        rv.group.scale.setScalar(1.0);
      }
    });

    if (this.finishRingMat && this.finishCoreMat) {
      const finishActive = activeIdx >= this.ringVisuals.length;
      const finishNext = activeIdx === this.ringVisuals.length - 1;
      this.finishRingMat.opacity = finishActive ? 1.0 : finishNext ? 0.55 : 0.28;
      this.finishRingMat.emissiveIntensity = finishActive ? 1.8 : 0.65;
      this.finishCoreMat.opacity = finishActive ? 0.35 : 0.1;
    }
  }

  private animateCourseVisuals(elapsed: number, dt: number): void {
    // Pulse active ring
    if (this.nextRingIndex < this.ringVisuals.length) {
      const active = this.ringVisuals[this.nextRingIndex];
      const pulse = 1.03 + Math.sin(elapsed * 7.5) * 0.045;
      active.group.scale.setScalar(pulse);
    }

    // Animate rising thermal rings
    for (const tv of this.thermalVisuals) {
      const h = Math.max(10, tv.topY - tv.baseY);
      for (const r of tv.rings) {
        r.position.y += 14 * dt;
        if (r.position.y > h) r.position.y -= h;
      }
    }

    // Swirl finish portal
    if (this.finishGroup) {
      this.finishGroup.children[1].rotation.z = elapsed * 2.1;
      if (this.nextRingIndex >= this.ringVisuals.length) {
        const p = 1.02 + Math.sin(elapsed * 6) * 0.04;
        this.finishGroup.scale.setScalar(p);
      }
    }
  }

  private clearCourseVisuals(): void {
    while (this.courseVisualsGroup.children.length > 0) {
      this.courseVisualsGroup.remove(this.courseVisualsGroup.children[0]);
    }
    this.ringVisuals = [];
    this.thermalVisuals = [];
    this.finishGroup = null;
    this.finishRingMat = null;
    this.finishCoreMat = null;
    this.startPadCollider = null;
  }
}
