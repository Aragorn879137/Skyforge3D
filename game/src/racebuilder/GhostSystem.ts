import * as THREE from 'three';
import { SerializedGhost } from './CourseStorage';

export interface GhostSample {
  t: number;
  x: number;
  y: number;
  z: number;
  qx: number;
  qy: number;
  qz: number;
  qw: number;
  state: number; // 0 = run/air, 1 = wingsuit/glide, 2 = dash, 3 = slide/wall
}

const SAMPLE_RATE_HZ = 25;
const SAMPLE_INTERVAL = 1 / SAMPLE_RATE_HZ;
const STRIDE = 9;
const RIBBON_POINTS = 22;

export class GhostRecorder {
  private frames: number[] = [];
  private accum = 0;
  private recording = false;

  public start(): void {
    this.frames = [];
    this.accum = SAMPLE_INTERVAL; // Capture frame 0 immediately
    this.recording = true;
  }

  public stop(): void {
    this.recording = false;
  }

  public recordStep(
    raceTimeSec: number,
    x: number,
    y: number,
    z: number,
    quat: THREE.Quaternion,
    state: number,
    dt: number,
  ): void {
    if (!this.recording) return;
    this.accum += dt;
    if (this.accum < SAMPLE_INTERVAL) return;
    this.accum -= SAMPLE_INTERVAL;

    this.pushSample(raceTimeSec, x, y, z, quat, state);
  }

  public finish(finalTimeSec: number, x: number, y: number, z: number, quat: THREE.Quaternion, state: number): SerializedGhost {
    this.pushSample(finalTimeSec, x, y, z, quat, state);
    this.recording = false;
    return {
      sampleRateHz: SAMPLE_RATE_HZ,
      totalTimeSec: Number(finalTimeSec.toFixed(3)),
      frames: this.frames.slice(),
    };
  }

  private pushSample(
    t: number,
    x: number,
    y: number,
    z: number,
    q: THREE.Quaternion,
    state: number,
  ): void {
    this.frames.push(
      Math.round(t * 1000),
      Math.round(x * 100),
      Math.round(y * 100),
      Math.round(z * 100),
      Math.round(q.x * 1000),
      Math.round(q.y * 1000),
      Math.round(q.z * 1000),
      Math.round(q.w * 1000),
      state & 7,
    );
  }
}

export function decodeGhostSample(frames: number[], index: number, out: GhostSample): void {
  const base = index * STRIDE;
  out.t = frames[base] / 1000;
  out.x = frames[base + 1] / 100;
  out.y = frames[base + 2] / 100;
  out.z = frames[base + 3] / 100;
  out.qx = frames[base + 4] / 1000;
  out.qy = frames[base + 5] / 1000;
  out.qz = frames[base + 6] / 1000;
  out.qw = frames[base + 7] / 1000;
  out.state = frames[base + 8];
}

/**
 * Evaluates a recorded SerializedGhost at any arbitrary timestamp using linear position
 * interpolation and quaternion slerp for silky 60-144 FPS playback.
 */
export function evaluateGhostAtTime(
  ghost: SerializedGhost,
  timeSec: number,
  outPos: THREE.Vector3,
  outQuat: THREE.Quaternion,
): { state: number; finished: boolean } {
  const count = Math.floor(ghost.frames.length / STRIDE);
  if (count === 0) {
    return { state: 0, finished: true };
  }

  const sA: GhostSample = { t: 0, x: 0, y: 0, z: 0, qx: 0, qy: 0, qz: 0, qw: 1, state: 0 };
  const sB: GhostSample = { t: 0, x: 0, y: 0, z: 0, qx: 0, qy: 0, qz: 0, qw: 1, state: 0 };

  if (count === 1 || timeSec <= ghost.frames[0] / 1000) {
    decodeGhostSample(ghost.frames, 0, sA);
    outPos.set(sA.x, sA.y, sA.z);
    outQuat.set(sA.qx, sA.qy, sA.qz, sA.qw).normalize();
    return { state: sA.state, finished: false };
  }

  const lastIdx = count - 1;
  if (timeSec >= ghost.frames[lastIdx * STRIDE] / 1000) {
    decodeGhostSample(ghost.frames, lastIdx, sA);
    outPos.set(sA.x, sA.y, sA.z);
    outQuat.set(sA.qx, sA.qy, sA.qz, sA.qw).normalize();
    return { state: sA.state, finished: true };
  }

  // Binary search for bracketing frames
  let lo = 0;
  let hi = lastIdx;
  const targetMs = timeSec * 1000;
  while (lo + 1 < hi) {
    const mid = (lo + hi) >> 1;
    if (ghost.frames[mid * STRIDE] <= targetMs) lo = mid;
    else hi = mid;
  }

  decodeGhostSample(ghost.frames, lo, sA);
  decodeGhostSample(ghost.frames, hi, sB);

  const span = Math.max(0.0001, sB.t - sA.t);
  const alpha = Math.max(0, Math.min(1, (timeSec - sA.t) / span));

  outPos.set(
    sA.x + (sB.x - sA.x) * alpha,
    sA.y + (sB.y - sA.y) * alpha,
    sA.z + (sB.z - sA.z) * alpha,
  );

  const qA = new THREE.Quaternion(sA.qx, sA.qy, sA.qz, sA.qw).normalize();
  const qB = new THREE.Quaternion(sB.qx, sB.qy, sB.qz, sB.qw).normalize();
  outQuat.slerpQuaternions(qA, qB, alpha);

  return { state: sA.state, finished: false };
}

/**
 * Renders the PB Ghost as a sleek translucent holographic ice-blue/cyan 3D runner
 * with glowing deployed wings, a faint ribbon trail, and smooth camera-proximity fade.
 */
export class GhostPlayer {
  public readonly root = new THREE.Group();
  public enabled = true;

  private readonly bodyGroup = new THREE.Group();
  private readonly wingGroup = new THREE.Group();
  private readonly bodyMat: THREE.MeshBasicMaterial;
  private readonly wingMat: THREE.MeshBasicMaterial;
  private readonly ribbonLine: THREE.Line;
  private readonly ribbonMat: THREE.LineBasicMaterial;
  private readonly ribbonPositions: Float32Array;
  private ribbonSampleTimer = 0;

  private ghostData: SerializedGhost | null = null;
  private currentOpacity = 0.56;
  private readonly tmpPos = new THREE.Vector3();
  private readonly tmpQuat = new THREE.Quaternion();

  constructor() {
    this.bodyMat = new THREE.MeshBasicMaterial({
      color: 0x7ef7ff,
      transparent: true,
      opacity: 0.55,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.wingMat = new THREE.MeshBasicMaterial({
      color: 0x38e8ff,
      transparent: true,
      opacity: 0.62,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });

    // Stylized translucent runner silhouette
    const torso = new THREE.Mesh(new THREE.BoxGeometry(0.58, 0.72, 0.34), this.bodyMat);
    torso.position.y = 1.12;
    const head = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.36, 0.38), this.bodyMat);
    head.position.y = 1.66;
    const legs = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.76, 0.26), this.bodyMat);
    legs.position.y = 0.38;
    this.bodyGroup.add(torso, head, legs);

    // Holographic wingsuit energy wings
    const wingShape = new THREE.Shape();
    wingShape.moveTo(0, 0);
    wingShape.lineTo(1.85, 0.36);
    wingShape.lineTo(1.5, -0.46);
    wingShape.lineTo(0.24, -0.3);
    wingShape.closePath();
    const wingGeo = new THREE.ShapeGeometry(wingShape);
    const rw = new THREE.Mesh(wingGeo, this.wingMat);
    rw.position.set(0.16, 1.32, -0.2);
    rw.rotation.x = Math.PI / 2;
    const lw = new THREE.Mesh(wingGeo, this.wingMat);
    lw.position.set(-0.16, 1.32, -0.2);
    lw.scale.x = -1;
    lw.rotation.x = Math.PI / 2;
    this.wingGroup.add(lw, rw);
    this.bodyGroup.add(this.wingGroup);

    this.root.add(this.bodyGroup);

    // Faint holographic ribbon trail in world space
    this.ribbonPositions = new Float32Array(RIBBON_POINTS * 3);
    const ribbonGeo = new THREE.BufferGeometry();
    ribbonGeo.setAttribute('position', new THREE.BufferAttribute(this.ribbonPositions, 3));
    this.ribbonMat = new THREE.LineBasicMaterial({
      color: 0x5ef2ff,
      transparent: true,
      opacity: 0.42,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.ribbonLine = new THREE.Line(ribbonGeo, this.ribbonMat);
    this.ribbonLine.frustumCulled = false;
    this.root.add(this.ribbonLine);

    this.root.visible = false;
  }

  public load(ghost: SerializedGhost | null): void {
    this.ghostData = ghost;
    this.ribbonSampleTimer = 0;
    if (ghost && ghost.frames.length >= STRIDE) {
      const s0: GhostSample = { t: 0, x: 0, y: 0, z: 0, qx: 0, qy: 0, qz: 0, qw: 1, state: 0 };
      decodeGhostSample(ghost.frames, 0, s0);
      for (let i = 0; i < RIBBON_POINTS; i++) {
        this.ribbonPositions[i * 3] = s0.x;
        this.ribbonPositions[i * 3 + 1] = s0.y + 1.0;
        this.ribbonPositions[i * 3 + 2] = s0.z;
      }
      this.ribbonLine.geometry.attributes.position.needsUpdate = true;
    }
    this.root.visible = false;
  }

  public hide(): void {
    this.root.visible = false;
  }

  public getCurrentOpacity(): number {
    return this.currentOpacity;
  }

  public update(
    raceTimeSec: number,
    cameraPos: THREE.Vector3 | null,
    dt: number,
  ): void {
    if (!this.enabled || !this.ghostData || this.ghostData.frames.length < STRIDE) {
      this.root.visible = false;
      return;
    }

    const { state } = evaluateGhostAtTime(this.ghostData, raceTimeSec, this.tmpPos, this.tmpQuat);
    this.root.visible = true;
    this.bodyGroup.position.copy(this.tmpPos);
    this.bodyGroup.quaternion.copy(this.tmpQuat);
    this.wingGroup.visible = state === 1;

    // Smooth camera-proximity fade down to 0.08 within 3.5 units so ghost never blocks player vision
    let targetOpacity = 0.56;
    if (cameraPos) {
      const dist = cameraPos.distanceTo(this.tmpPos);
      if (dist < 3.5) {
        const ratio = Math.max(0, Math.min(1, (dist - 1.0) / 2.5));
        targetOpacity = 0.08 + ratio * (0.56 - 0.08);
      }
    }
    this.currentOpacity += (targetOpacity - this.currentOpacity) * (1 - Math.exp(-16 * dt));
    this.bodyMat.opacity = this.currentOpacity;
    this.wingMat.opacity = this.currentOpacity * 1.05;
    this.ribbonMat.opacity = this.currentOpacity * 0.72;

    // Shift ribbon trail points smoothly
    this.ribbonSampleTimer += dt;
    if (this.ribbonSampleTimer >= 0.03) {
      this.ribbonSampleTimer = 0;
      for (let i = RIBBON_POINTS - 1; i > 0; i--) {
        this.ribbonPositions[i * 3] = this.ribbonPositions[(i - 1) * 3];
        this.ribbonPositions[i * 3 + 1] = this.ribbonPositions[(i - 1) * 3 + 1];
        this.ribbonPositions[i * 3 + 2] = this.ribbonPositions[(i - 1) * 3 + 2];
      }
      this.ribbonPositions[0] = this.tmpPos.x;
      this.ribbonPositions[1] = this.tmpPos.y + 1.05;
      this.ribbonPositions[2] = this.tmpPos.z;
      this.ribbonLine.geometry.attributes.position.needsUpdate = true;
    }
  }
}
