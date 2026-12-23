import * as THREE from 'three';
import { AudioEngine } from '../audio/AudioEngine';
import { InputSnapshot } from '../engine/InputManager';
import {
  CourseMode,
  CourseRing,
  CourseStorage,
  RING_RADIUS_BY_SIZE,
  RaceCourse,
  RingKind,
  RingSize,
  cloneCourse,
} from './CourseStorage';
import { alignCourseRingsAlongSpline } from './ShowcaseCourses';

export type BuilderSlot = 1 | 2 | 3 | 4; // 1=Start, 2=Ring, 3=Thermal, 4=Finish

export interface BuilderHudState {
  active: boolean;
  courseId: string;
  courseName: string;
  courseMode: CourseMode;
  selectedSlot: BuilderSlot;
  ringKind: RingKind;
  ringSize: RingSize;
  midAirLaunch: boolean;
  placeDistance: number;
  ringCount: number;
  thermalCount: number;
  canUndo: boolean;
  canTestRun: boolean;
  hasUnsavedChanges: boolean;
}

export interface BuilderStepResult {
  testRunRequested: boolean;
  openSaveModalRequested: boolean;
  toastMessage: string | null;
}

const MAX_UNDO_HISTORY = 40;

function createRingNumSprite(num: number): THREE.Sprite | null {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = 96;
  canvas.height = 96;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.beginPath();
  ctx.arc(48, 48, 40, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(7, 22, 46, 0.8)';
  ctx.fill();
  ctx.lineWidth = 4;
  ctx.strokeStyle = '#5ef2ff';
  ctx.stroke();
  ctx.fillStyle = '#e8fbff';
  ctx.font = 'bold 42px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(String(num), 48, 50);

  const tex = new THREE.CanvasTexture(canvas);
  const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false });
  const sprite = new THREE.Sprite(mat);
  sprite.scale.set(2.3, 2.3, 1);
  return sprite;
}

export class RaceBuilderManager {
  public readonly group = new THREE.Group();
  public active = false;

  // Free-fly editor camera pose (preserved across T Test Run -> B return!)
  public readonly camPos = new THREE.Vector3(0, 42, 42);
  public camYaw = 0; // radians; 0 looks toward -Z
  public camPitch = -0.18; // positive looks UP, negative looks DOWN

  public selectedSlot: BuilderSlot = 2; // Default to placing Checkpoint Rings
  public ringKind: RingKind = 'standard';
  public ringSize: RingSize = 'standard';
  public placeDistance = 28;
  public manualYawOffset = 0;

  private draft: RaceCourse;
  private undoStack: RaceCourse[] = [];
  private hasUnsavedChanges = false;
  private hasSavedEditorPose = false;

  private readonly piecesGroup = new THREE.Group();
  private readonly splineGroup = new THREE.Group();
  private readonly ghostPreviewGroup = new THREE.Group();
  private previewPos = new THREE.Vector3();

  private readonly storage: CourseStorage;
  private readonly audio: AudioEngine;

  constructor(storage: CourseStorage, audio: AudioEngine) {
    this.storage = storage;
    this.audio = audio;
    this.draft = this.makeBlankCourse(0, 28, 22, 0);

    this.group.add(this.piecesGroup);
    this.group.add(this.splineGroup);
    this.group.add(this.ghostPreviewGroup);
    this.group.visible = false;
  }

  public getDraftCourse(): RaceCourse {
    return cloneCourse(this.draft);
  }

  public canTestRun(): boolean {
    return this.draft.rings.length >= 1;
  }

  /**
   * Enters Builder Mode. If `courseToEdit` is passed, loads it (cloning Showcase courses
   * into a new editable custom copy so built-in courses stay intact). If `resumeLastPose`
   * is true (returning from T Test Run via B), restores the exact saved editor camera pose.
   */
  public enter(opts: {
    playerPos: THREE.Vector3;
    cameraYaw: number;
    courseToEdit?: RaceCourse | null;
    createNew?: boolean;
    resumeLastPose?: boolean;
  }): void {
    this.active = true;
    this.group.visible = true;

    if (opts.courseToEdit) {
      const cloned = cloneCourse(opts.courseToEdit);
      if (cloned.isShowcase) {
        // Remixing a showcase course produces a new custom editable course
        cloned.id = `custom_${Date.now().toString(36)}`;
        cloned.name = `${cloned.name} Remix`;
        cloned.isShowcase = false;
        cloned.bestTimeSec = null;
        cloned.pbSplits = [];
        cloned.topRuns = [];
        cloned.pbGhost = null;
      }
      this.draft = cloned;
      this.undoStack = [];
      this.hasUnsavedChanges = false;
      this.camPos.set(cloned.start.x, cloned.start.y + 14, cloned.start.z + 24);
      this.camYaw = cloned.start.yaw;
      this.camPitch = -0.22;
      this.hasSavedEditorPose = true;
    } else if (opts.createNew) {
      this.draft = this.makeBlankCourse(
        opts.playerPos.x,
        Math.max(12, opts.playerPos.y + 8),
        opts.playerPos.z,
        opts.cameraYaw,
      );
      this.undoStack = [];
      this.hasUnsavedChanges = true;
      this.camPos.set(opts.playerPos.x, opts.playerPos.y + 12, opts.playerPos.z + 18);
      this.camYaw = opts.cameraYaw;
      this.camPitch = -0.18;
      this.hasSavedEditorPose = true;
    } else if (!opts.resumeLastPose || !this.hasSavedEditorPose) {
      this.camPos.set(opts.playerPos.x, opts.playerPos.y + 12, opts.playerPos.z + 16);
      this.camYaw = opts.cameraYaw;
      this.camPitch = -0.18;
      this.hasSavedEditorPose = true;
    }

    this.rebuildDraftVisuals();
    this.rebuildGhostPreviewMesh();
  }

  public exit(): void {
    this.active = false;
    this.group.visible = false;
  }

  public selectSlot(slot: BuilderSlot): void {
    if (this.selectedSlot === slot) return;
    this.selectedSlot = slot;
    this.rebuildGhostPreviewMesh();
  }

  public toggleCurrentOption(): string {
    if (this.selectedSlot === 1) {
      this.pushUndo();
      this.draft.start.midAirLaunch = !this.draft.start.midAirLaunch;
      this.hasUnsavedChanges = true;
      this.rebuildDraftVisuals();
      this.rebuildGhostPreviewMesh();
      return this.draft.start.midAirLaunch
        ? 'Start Gate: Mid-Air Dive Launch ON'
        : 'Start Gate: Ground Launch Pad';
    }
    this.ringKind = this.ringKind === 'standard' ? 'boost' : 'standard';
    this.rebuildGhostPreviewMesh();
    return this.ringKind === 'boost'
      ? 'Ring Type: Electric Boost Ring'
      : 'Ring Type: Standard Checkpoint Ring';
  }

  public cycleRingSize(): string {
    const order: RingSize[] = ['tight', 'standard', 'wide'];
    const idx = order.indexOf(this.ringSize);
    this.ringSize = order[(idx + 1) % order.length];
    this.rebuildGhostPreviewMesh();
    return `Ring Size: ${this.ringSize.toUpperCase()} (${RING_RADIUS_BY_SIZE[this.ringSize]}m)`;
  }

  public alignAllRings(): string {
    if (this.draft.rings.length === 0) return 'Place at least 1 ring to align.';
    this.pushUndo();
    alignCourseRingsAlongSpline(this.draft);
    this.hasUnsavedChanges = true;
    this.rebuildDraftVisuals();
    this.audio.playBuilderPlace();
    return `Aligned ${this.draft.rings.length} rings along smooth spline!`;
  }

  public undo(): string | null {
    const prev = this.undoStack.pop();
    if (!prev) return null;
    this.draft = prev;
    this.hasUnsavedChanges = true;
    this.rebuildDraftVisuals();
    this.audio.playBuilderDelete();
    return 'Undid last edit';
  }

  public updateCourseMetaAndSave(name: string, mode: CourseMode): RaceCourse {
    this.draft.name = name.trim() || 'Untitled Sky Course';
    this.draft.mode = mode;
    this.draft.isShowcase = false;
    const saved = this.storage.saveCourse(this.draft);
    this.draft = saved;
    this.hasUnsavedChanges = false;
    return saved;
  }

  /**
   * Programmatic or interactive placement of the currently selected piece at `worldPos`.
   */
  public placeCurrentPieceAt(worldPos: THREE.Vector3): string {
    this.pushUndo();
    const x = Number(worldPos.x.toFixed(1));
    const y = Number(Math.max(-15, Math.min(300, worldPos.y)).toFixed(1));
    const z = Number(worldPos.z.toFixed(1));
    const pieceYaw = this.camYaw + this.manualYawOffset;

    let msg = '';
    if (this.selectedSlot === 1) {
      this.draft.start.x = x;
      this.draft.start.y = y;
      this.draft.start.z = z;
      this.draft.start.yaw = pieceYaw;
      msg = 'Moved Start Gate';
    } else if (this.selectedSlot === 2) {
      const newRing: CourseRing = {
        id: `ring_${Date.now().toString(36)}_${this.draft.rings.length + 1}`,
        x,
        y,
        z,
        yaw: pieceYaw,
        pitch: 0,
        kind: this.ringKind,
        size: this.ringSize,
      };
      this.draft.rings.push(newRing);
      // Smart auto-alignment: orient previous ring toward this ring, and this ring toward Finish
      this.autoAlignAroundNewRing(this.draft.rings.length - 1);
      msg = `Placed ${this.ringKind === 'boost' ? 'Boost ' : ''}Ring #${this.draft.rings.length}`;
    } else if (this.selectedSlot === 3) {
      const baseY = Math.max(-28, y - 24);
      const topY = Math.min(310, baseY + 64);
      this.draft.thermals.push({
        id: `th_${Date.now().toString(36)}_${this.draft.thermals.length + 1}`,
        x,
        baseY,
        topY,
        z,
        radius: 8.5,
      });
      msg = `Placed Custom Thermal Updraft #${this.draft.thermals.length}`;
    } else if (this.selectedSlot === 4) {
      this.draft.finish.x = x;
      this.draft.finish.y = y;
      this.draft.finish.z = z;
      this.draft.finish.yaw = pieceYaw;
      if (this.draft.rings.length > 0) {
        this.autoAlignAroundNewRing(this.draft.rings.length - 1);
      }
      msg = 'Moved Finish Portal';
    }

    this.hasUnsavedChanges = true;
    this.rebuildDraftVisuals();
    this.audio.playBuilderPlace();
    return msg;
  }

  /**
   * Deletes the closest ring or thermal along the editor camera aim ray.
   */
  public deleteTargetedPiece(): string | null {
    const rayDir = this.getCameraForward();
    let bestType: 'ring' | 'thermal' | null = null;
    let bestIdx = -1;
    let bestScore = Infinity;

    this.draft.rings.forEach((r, idx) => {
      const distToRay = this.pointToRayDistance(r.x, r.y, r.z, this.camPos, rayDir);
      const radius = RING_RADIUS_BY_SIZE[r.size] + 2.5;
      if (distToRay.t > 1 && distToRay.t < 150 && distToRay.perp <= radius) {
        const score = distToRay.perp + distToRay.t * 0.03;
        if (score < bestScore) {
          bestScore = score;
          bestType = 'ring';
          bestIdx = idx;
        }
      }
    });

    this.draft.thermals.forEach((th, idx) => {
      const midY = (th.baseY + th.topY) * 0.5;
      const distToRay = this.pointToRayDistance(th.x, midY, th.z, this.camPos, rayDir);
      if (distToRay.t > 1 && distToRay.t < 160 && distToRay.perp <= th.radius + 4) {
        const score = distToRay.perp + distToRay.t * 0.03;
        if (score < bestScore) {
          bestScore = score;
          bestType = 'thermal';
          bestIdx = idx;
        }
      }
    });

    if (!bestType || bestIdx < 0) return null;

    this.pushUndo();
    if (bestType === 'ring') {
      this.draft.rings.splice(bestIdx, 1);
      this.hasUnsavedChanges = true;
      this.rebuildDraftVisuals();
      this.audio.playBuilderDelete();
      return `Deleted Ring #${bestIdx + 1}`;
    } else {
      this.draft.thermals.splice(bestIdx, 1);
      this.hasUnsavedChanges = true;
      this.rebuildDraftVisuals();
      this.audio.playBuilderDelete();
      return 'Deleted Custom Thermal';
    }
  }

  public step(
    input: InputSnapshot,
    camera: THREE.PerspectiveCamera,
    elapsed: number,
    dt: number,
  ): BuilderStepResult {
    const out: BuilderStepResult = {
      testRunRequested: false,
      openSaveModalRequested: false,
      toastMessage: null,
    };
    if (!this.active) return out;

    // 1. Mouse-look for free-fly editor camera
    this.camYaw -= input.lookDeltaX;
    this.camPitch = Math.max(-1.35, Math.min(1.35, this.camPitch - input.lookDeltaY));

    // 2. Free-fly noclip movement (WASD + Space rise + Shift descend + Ctrl fast boost)
    const flySpeed = input.fastFlyHeld ? 92 : 36;
    const forward = this.getCameraForward();
    const right = new THREE.Vector3(Math.cos(this.camYaw), 0, -Math.sin(this.camYaw));

    if (Math.abs(input.moveZ) > 0.01) {
      this.camPos.addScaledVector(forward, input.moveZ * flySpeed * dt);
    }
    if (Math.abs(input.moveX) > 0.01) {
      this.camPos.addScaledVector(right, input.moveX * flySpeed * dt);
    }
    if (input.jumpHeld) {
      this.camPos.y += flySpeed * 0.8 * dt;
    }
    if (input.descendHeld) {
      this.camPos.y -= flySpeed * 0.8 * dt;
    }

    // Clamp to Sky Archipelago airspace
    this.camPos.x = Math.max(-680, Math.min(680, this.camPos.x));
    this.camPos.y = Math.max(-16, Math.min(280, this.camPos.y));
    this.camPos.z = Math.max(-680, Math.min(680, this.camPos.z));

    camera.up.set(0, 1, 0);
    camera.position.copy(this.camPos);
    const lookTarget = this.camPos.clone().add(forward);
    camera.lookAt(lookTarget);

    // 3. Hotkeys: 1-4 piece slots, scroll distance, Q/E yaw, F option toggle, V ring size
    if (input.slotPressed && input.slotPressed >= 1 && input.slotPressed <= 4) {
      this.selectSlot(input.slotPressed as BuilderSlot);
    }
    if (input.wheelDelta && Math.abs(input.wheelDelta) > 0.1) {
      const stepDist = Math.sign(input.wheelDelta) * -3.5;
      this.placeDistance = Math.max(10, Math.min(78, this.placeDistance + stepDist));
    }
    if (input.yawLeftHeld) this.manualYawOffset += 1.8 * dt;
    if (input.yawRightHeld) this.manualYawOffset -= 1.8 * dt;

    if (input.toggleOptionPressed) {
      out.toastMessage = this.toggleCurrentOption();
    }
    if (input.cycleSizePressed && this.selectedSlot === 2) {
      out.toastMessage = this.cycleRingSize();
    }
    if (input.alignAllPressed) {
      out.toastMessage = this.alignAllRings();
    }
    if (input.undoPressed) {
      const msg = this.undo();
      if (msg) out.toastMessage = msg;
    }
    if (input.saveCoursePressed) {
      out.openSaveModalRequested = true;
    }
    if (input.testRunPressed) {
      if (this.canTestRun()) {
        out.testRunRequested = true;
      } else {
        out.toastMessage = 'Place at least 1 Checkpoint Ring before testing!';
      }
    }

    // 4. Update holographic placement preview in front of editor camera
    this.previewPos.copy(this.camPos).addScaledVector(forward, this.placeDistance);
    this.previewPos.y = Math.max(-12, Math.min(280, this.previewPos.y));
    this.ghostPreviewGroup.position.copy(this.previewPos);
    this.ghostPreviewGroup.rotation.y = this.camYaw + this.manualYawOffset;
    const pulse = 1 + Math.sin(elapsed * 5.5) * 0.03;
    this.ghostPreviewGroup.scale.setScalar(pulse);

    // 5. Left-Click place / Right-Click delete
    if (input.leftClickPressed) {
      out.toastMessage = this.placeCurrentPieceAt(this.previewPos);
    } else if (input.rightClickPressed) {
      const msg = this.deleteTargetedPiece();
      if (msg) out.toastMessage = msg;
    }

    return out;
  }

  public getHudState(): BuilderHudState {
    return {
      active: this.active,
      courseId: this.draft.id,
      courseName: this.draft.name,
      courseMode: this.draft.mode,
      selectedSlot: this.selectedSlot,
      ringKind: this.ringKind,
      ringSize: this.ringSize,
      midAirLaunch: this.draft.start.midAirLaunch,
      placeDistance: Math.round(this.placeDistance),
      ringCount: this.draft.rings.length,
      thermalCount: this.draft.thermals.length,
      canUndo: this.undoStack.length > 0,
      canTestRun: this.canTestRun(),
      hasUnsavedChanges: this.hasUnsavedChanges,
    };
  }

  private getCameraForward(): THREE.Vector3 {
    const cosP = Math.cos(this.camPitch);
    return new THREE.Vector3(
      -Math.sin(this.camYaw) * cosP,
      Math.sin(this.camPitch),
      -Math.cos(this.camYaw) * cosP,
    ).normalize();
  }

  private pointToRayDistance(
    px: number,
    py: number,
    pz: number,
    origin: THREE.Vector3,
    dir: THREE.Vector3,
  ): { t: number; perp: number } {
    const vx = px - origin.x;
    const vy = py - origin.y;
    const vz = pz - origin.z;
    const t = vx * dir.x + vy * dir.y + vz * dir.z;
    const cx = origin.x + dir.x * t - px;
    const cy = origin.y + dir.y * t - py;
    const cz = origin.z + dir.z * t - pz;
    return { t, perp: Math.hypot(cx, cy, cz) };
  }

  private pushUndo(): void {
    this.undoStack.push(cloneCourse(this.draft));
    if (this.undoStack.length > MAX_UNDO_HISTORY) {
      this.undoStack.shift();
    }
  }

  private autoAlignAroundNewRing(ringIdx: number): void {
    const rings = this.draft.rings;
    const curr = rings[ringIdx];
    const prevPt =
      ringIdx === 0
        ? new THREE.Vector3(this.draft.start.x, this.draft.start.y + 1.5, this.draft.start.z)
        : new THREE.Vector3(rings[ringIdx - 1].x, rings[ringIdx - 1].y, rings[ringIdx - 1].z);
    const currPt = new THREE.Vector3(curr.x, curr.y, curr.z);

    // Orient previous piece toward new ring
    if (ringIdx === 0) {
      const d = new THREE.Vector3().subVectors(currPt, prevPt);
      if (d.lengthSq() > 0.01) {
        this.draft.start.yaw = Math.atan2(-d.x, -d.z);
      }
    } else {
      const prevRing = rings[ringIdx - 1];
      const prevPrev =
        ringIdx - 1 === 0
          ? new THREE.Vector3(this.draft.start.x, this.draft.start.y + 1.5, this.draft.start.z)
          : new THREE.Vector3(rings[ringIdx - 2].x, rings[ringIdx - 2].y, rings[ringIdx - 2].z);
      const tangent = new THREE.Vector3().subVectors(currPt, prevPrev).normalize();
      if (tangent.lengthSq() > 0.001) {
        prevRing.yaw = Math.atan2(tangent.x, tangent.z);
        prevRing.pitch = Math.max(
          -1.0,
          Math.min(1.0, -Math.atan2(tangent.y, Math.max(0.001, Math.hypot(tangent.x, tangent.z)))),
        );
      }
    }

    // Orient current ring along incoming vector -> finish
    const finPt = new THREE.Vector3(this.draft.finish.x, this.draft.finish.y, this.draft.finish.z);
    const dir = new THREE.Vector3().subVectors(finPt, prevPt);
    if (dir.lengthSq() < 1) {
      dir.subVectors(currPt, prevPt);
    }
    dir.normalize();
    if (dir.lengthSq() > 0.001) {
      curr.yaw = Math.atan2(dir.x, dir.z);
      curr.pitch = Math.max(
        -1.0,
        Math.min(1.0, -Math.atan2(dir.y, Math.max(0.001, Math.hypot(dir.x, dir.z)))),
      );
    }
  }

  private rebuildDraftVisuals(): void {
    while (this.piecesGroup.children.length > 0) {
      this.piecesGroup.remove(this.piecesGroup.children[0]);
    }
    while (this.splineGroup.children.length > 0) {
      this.splineGroup.remove(this.splineGroup.children[0]);
    }

    // Start Gate
    const sg = new THREE.Group();
    const pad = new THREE.Mesh(
      new THREE.BoxGeometry(7.2, 0.7, 7.2),
      new THREE.MeshStandardMaterial({
        color: this.draft.start.midAirLaunch ? 0x246bff : 0x163c6e,
        emissive: 0x1e78ff,
        emissiveIntensity: 0.55,
        transparent: this.draft.start.midAirLaunch,
        opacity: this.draft.start.midAirLaunch ? 0.55 : 1.0,
      }),
    );
    pad.position.y = -0.35;
    const archMat = new THREE.MeshBasicMaterial({ color: 0x5ef2ff });
    const lp = new THREE.Mesh(new THREE.BoxGeometry(0.4, 6.2, 0.4), archMat);
    lp.position.set(-3.4, 3, 0);
    const rp = new THREE.Mesh(new THREE.BoxGeometry(0.4, 6.2, 0.4), archMat);
    rp.position.set(3.4, 3, 0);
    const top = new THREE.Mesh(new THREE.BoxGeometry(7.2, 0.4, 0.4), archMat);
    top.position.set(0, 6.1, 0);
    sg.add(pad, lp, rp, top);
    sg.position.set(this.draft.start.x, this.draft.start.y, this.draft.start.z);
    sg.rotation.y = this.draft.start.yaw;
    this.piecesGroup.add(sg);

    // Rings
    this.draft.rings.forEach((r, idx) => {
      const radius = RING_RADIUS_BY_SIZE[r.size] ?? RING_RADIUS_BY_SIZE.standard;
      const isBoost = r.kind === 'boost';
      const rg = new THREE.Group();
      const torus = new THREE.Mesh(
        new THREE.TorusGeometry(radius, isBoost ? 0.42 : 0.32, 12, 32),
        new THREE.MeshStandardMaterial({
          color: isBoost ? 0xb4f8ff : 0x38d8ff,
          emissive: isBoost ? 0x5ef2ff : 0x1e90ff,
          emissiveIntensity: isBoost ? 1.5 : 1.0,
        }),
      );
      rg.add(torus);

      // Inner chevron
      const chevShape = new THREE.Shape();
      chevShape.moveTo(0, radius * 0.32);
      chevShape.lineTo(radius * 0.24, -radius * 0.12);
      chevShape.lineTo(0, -radius * 0.02);
      chevShape.lineTo(-radius * 0.24, -radius * 0.12);
      chevShape.closePath();
      const chev = new THREE.Mesh(
        new THREE.ShapeGeometry(chevShape),
        new THREE.MeshBasicMaterial({
          color: isBoost ? 0xffffff : 0x9cf7ff,
          transparent: true,
          opacity: 0.8,
          side: THREE.DoubleSide,
        }),
      );
      chev.rotation.x = Math.PI / 2;
      rg.add(chev);

      const badge = createRingNumSprite(idx + 1);
      if (badge) {
        badge.position.set(0, radius + 1.5, 0);
        rg.add(badge);
      }

      rg.position.set(r.x, r.y, r.z);
      rg.rotation.order = 'YXZ';
      rg.rotation.set(r.pitch, r.yaw, 0);
      this.piecesGroup.add(rg);
    });

    // Custom Thermals
    for (const th of this.draft.thermals) {
      const h = Math.max(10, th.topY - th.baseY);
      const col = new THREE.Mesh(
        new THREE.CylinderGeometry(th.radius * 0.85, th.radius, h, 14, 1, true),
        new THREE.MeshBasicMaterial({
          color: 0x62f2ff,
          transparent: true,
          opacity: 0.18,
          side: THREE.DoubleSide,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        }),
      );
      col.position.set(th.x, th.baseY + h * 0.5, th.z);
      this.piecesGroup.add(col);
    }

    // Finish Portal
    const fin = this.draft.finish;
    const fg = new THREE.Group();
    const fTorus = new THREE.Mesh(
      new THREE.TorusGeometry(fin.radius || 8.5, 0.45, 12, 36),
      new THREE.MeshStandardMaterial({
        color: 0xffd166,
        emissive: 0xffb703,
        emissiveIntensity: 1.2,
      }),
    );
    const fCore = new THREE.Mesh(
      new THREE.CircleGeometry((fin.radius || 8.5) * 0.8, 28),
      new THREE.MeshBasicMaterial({
        color: 0x62f2ff,
        transparent: true,
        opacity: 0.24,
        side: THREE.DoubleSide,
      }),
    );
    fg.add(fTorus, fCore);
    fg.position.set(fin.x, fin.y, fin.z);
    fg.rotation.y = fin.yaw;
    this.piecesGroup.add(fg);

    // Live Translucent Dotted 3D Catmull-Rom Spline Guide (Start -> Ring 1 -> ... -> Finish)
    const pts: THREE.Vector3[] = [
      new THREE.Vector3(this.draft.start.x, this.draft.start.y + 1.8, this.draft.start.z),
      ...this.draft.rings.map((r) => new THREE.Vector3(r.x, r.y, r.z)),
      new THREE.Vector3(this.draft.finish.x, this.draft.finish.y, this.draft.finish.z),
    ];
    if (pts.length >= 2) {
      const curve = new THREE.CatmullRomCurve3(pts, false, 'centripetal', 0.5);
      const sampled = curve.getPoints(Math.max(24, pts.length * 16));
      const geo = new THREE.BufferGeometry().setFromPoints(sampled);
      const mat = new THREE.LineDashedMaterial({
        color: 0x7ef7ff,
        dashSize: 2.2,
        gapSize: 1.5,
        transparent: true,
        opacity: 0.65,
      });
      const line = new THREE.Line(geo, mat);
      line.computeLineDistances();
      this.splineGroup.add(line);
    }
  }

  private rebuildGhostPreviewMesh(): void {
    while (this.ghostPreviewGroup.children.length > 0) {
      this.ghostPreviewGroup.remove(this.ghostPreviewGroup.children[0]);
    }

    const holoMat = new THREE.MeshBasicMaterial({
      color: this.selectedSlot === 4 ? 0xffd166 : this.ringKind === 'boost' && this.selectedSlot === 2 ? 0xc4fbff : 0x5ef2ff,
      wireframe: true,
      transparent: true,
      opacity: 0.55,
    });

    if (this.selectedSlot === 1) {
      const pad = new THREE.Mesh(new THREE.BoxGeometry(7.2, 0.7, 7.2), holoMat);
      pad.position.y = -0.35;
      const arch = new THREE.Mesh(new THREE.BoxGeometry(7.2, 6.2, 0.4), holoMat);
      arch.position.y = 3.1;
      this.ghostPreviewGroup.add(pad, arch);
    } else if (this.selectedSlot === 2) {
      const radius = RING_RADIUS_BY_SIZE[this.ringSize];
      const torus = new THREE.Mesh(new THREE.TorusGeometry(radius, 0.36, 10, 28), holoMat);
      this.ghostPreviewGroup.add(torus);
    } else if (this.selectedSlot === 3) {
      const col = new THREE.Mesh(new THREE.CylinderGeometry(7.2, 8.5, 64, 14, 1, true), holoMat);
      col.position.y = 8;
      this.ghostPreviewGroup.add(col);
    } else if (this.selectedSlot === 4) {
      const fin = new THREE.Mesh(new THREE.TorusGeometry(8.5, 0.45, 10, 32), holoMat);
      this.ghostPreviewGroup.add(fin);
    }
  }

  private makeBlankCourse(x: number, y: number, z: number, yaw: number): RaceCourse {
    const fx = -Math.sin(yaw);
    const fz = -Math.cos(yaw);
    return {
      id: `custom_${Date.now().toString(36)}`,
      name: 'New Sky Course',
      mode: 'wingsuit',
      isShowcase: false,
      start: {
        x: Number(x.toFixed(1)),
        y: Number(y.toFixed(1)),
        z: Number(z.toFixed(1)),
        yaw,
        midAirLaunch: true,
      },
      rings: [],
      thermals: [],
      finish: {
        x: Number((x + fx * 110).toFixed(1)),
        y: Number(Math.max(8, y - 16).toFixed(1)),
        z: Number((z + fz * 110).toFixed(1)),
        yaw,
        radius: 8.5,
      },
      bestTimeSec: null,
      pbSplits: [],
      topRuns: [],
      pbGhost: null,
      updatedAt: new Date().toISOString(),
    };
  }
}
