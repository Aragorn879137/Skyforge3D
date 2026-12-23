import * as THREE from 'three';
import { PlatformCollider, raycastSegmentPlatforms } from './Physics';

export class ThirdPersonCamera {
  public yaw = 0; // radians; 0 looks toward -Z
  public pitch = 0.28; // positive looks down from above

  private readonly idealDistance = 8.4;
  private currentDistance = 8.4;
  private readonly focusPos = new THREE.Vector3();
  private readonly camPos = new THREE.Vector3();
  private initialized = false;

  private shakeTime = 0;
  private shakeIntensity = 0;
  private currentRoll = 0;

  public reset(targetX: number, targetY: number, targetZ: number, yaw = 0): void {
    this.yaw = yaw;
    this.pitch = 0.26;
    this.currentDistance = this.idealDistance;
    this.currentRoll = 0;
    this.focusPos.set(targetX, targetY + 1.6, targetZ);
    this.initialized = true;
  }

  public addShake(intensity: number, duration = 0.22): void {
    this.shakeIntensity = Math.max(this.shakeIntensity, intensity);
    this.shakeTime = Math.max(this.shakeTime, duration);
  }

  public applyLook(deltaX: number, deltaY: number): void {
    this.yaw -= deltaX;
    this.pitch = Math.max(-0.32, Math.min(1.12, this.pitch + deltaY));
  }

  public updateGameplay(
    camera: THREE.PerspectiveCamera,
    targetX: number,
    targetY: number,
    targetZ: number,
    platforms: PlatformCollider[],
    dt: number,
    opts?: { sliding?: boolean; wallRunSide?: -1 | 0 | 1; customRoll?: number },
  ): void {
    const focusHeight = opts?.sliding ? 1.05 : 1.65;
    const desiredFocusX = targetX;
    const desiredFocusY = targetY + focusHeight;
    const desiredFocusZ = targetZ;

    if (!this.initialized) {
      this.focusPos.set(desiredFocusX, desiredFocusY, desiredFocusZ);
      this.initialized = true;
    } else {
      const followRate = 1 - Math.exp(-15 * dt);
      this.focusPos.x += (desiredFocusX - this.focusPos.x) * followRate;
      this.focusPos.y += (desiredFocusY - this.focusPos.y) * followRate;
      this.focusPos.z += (desiredFocusZ - this.focusPos.z) * followRate;
    }

    // Spherical offset behind player (yaw=0 -> camera sits at +Z looking toward -Z)
    const cosPitch = Math.cos(this.pitch);
    const dirX = Math.sin(this.yaw) * cosPitch;
    const dirY = Math.sin(this.pitch);
    const dirZ = Math.cos(this.yaw) * cosPitch;

    const idealX = this.focusPos.x + dirX * this.idealDistance;
    const idealY = this.focusPos.y + dirY * this.idealDistance;
    const idealZ = this.focusPos.z + dirZ * this.idealDistance;

    // Spring-damped collision avoidance against world geometry
    const hitT = raycastSegmentPlatforms(
      this.focusPos.x,
      this.focusPos.y,
      this.focusPos.z,
      idealX,
      idealY,
      idealZ,
      platforms,
      0.42,
    );
    const safeDist = Math.max(2.1, this.idealDistance * hitT - 0.15);

    if (safeDist < this.currentDistance) {
      const pullRate = 1 - Math.exp(-26 * dt);
      this.currentDistance += (safeDist - this.currentDistance) * pullRate;
    } else {
      const relaxRate = 1 - Math.exp(-7 * dt);
      this.currentDistance += (safeDist - this.currentDistance) * relaxRate;
    }

    this.camPos.set(
      this.focusPos.x + dirX * this.currentDistance,
      this.focusPos.y + dirY * this.currentDistance,
      this.focusPos.z + dirZ * this.currentDistance,
    );

    if (this.shakeTime > 0) {
      this.shakeTime = Math.max(0, this.shakeTime - dt);
      const mag = this.shakeIntensity * (this.shakeTime / 0.25);
      this.camPos.x += (Math.random() - 0.5) * mag;
      this.camPos.y += (Math.random() - 0.5) * mag;
      this.camPos.z += (Math.random() - 0.5) * mag;
      if (this.shakeTime === 0) this.shakeIntensity = 0;
    }

    // Subtle Dutch roll tilt during wall running or banked wingsuit flight
    const targetRoll =
      opts?.customRoll !== undefined && Math.abs(opts.customRoll) > 0.001
        ? opts.customRoll
        : (opts?.wallRunSide ?? 0) * -0.14;
    this.currentRoll += (targetRoll - this.currentRoll) * (1 - Math.exp(-10 * dt));

    camera.position.copy(this.camPos);
    camera.up.set(Math.sin(this.currentRoll), Math.cos(this.currentRoll), 0);
    camera.lookAt(this.focusPos.x, this.focusPos.y + 0.15, this.focusPos.z);
  }

  public updateTitleOrbit(
    camera: THREE.PerspectiveCamera,
    center: THREE.Vector3,
    elapsed: number,
  ): void {
    const radius = 19.5;
    const angle = elapsed * 0.18;
    const height = 7.5 + Math.sin(elapsed * 0.35) * 1.4;
    camera.up.set(0, 1, 0);
    camera.position.set(
      center.x + Math.sin(angle) * radius,
      center.y + height,
      center.z + Math.cos(angle) * radius,
    );
    camera.lookAt(center.x, center.y + 2.2, center.z);
  }
}
