import {
  PlatformCollider,
  PlayerCollisionState,
  RaycastHit,
  raycastDown,
  resolvePlayerCollisions,
} from '../engine/Physics';
import { InputSnapshot } from '../engine/InputManager';

export const PLAYER_PHYSICS = {
  radius: 0.42,
  height: 1.8,
  moveSpeed: 11.6,
  groundAccel: 72,
  groundFriction: 58,
  airAccel: 34,
  airDrag: 6,
  gravity: 34,
  fallGravity: 42,
  maxFallSpeed: 38,
  jumpVelocity: 13.8,
  doubleJumpVelocity: 12.9,
  jumpCutMultiplier: 0.52,
  coyoteTime: 0.11, // ~110ms
  jumpBufferTime: 0.12, // ~120ms
  dashSpeed: 28.0,
  dashDuration: 0.19,
  dashCooldown: 1.15,
  endlessSpeedBoost: 1.08,
  endlessJumpBoost: 1.08,
} as const;

export interface PlayerStepEvents {
  jumped: boolean;
  doubleJumped: boolean;
  dashed: boolean;
  landed: boolean;
  landingSpeed: number;
  fellOut: boolean;
  dashDirX: number;
  dashDirZ: number;
}

export class PlayerController {
  public readonly state: PlayerCollisionState = {
    x: 0,
    y: 2,
    z: 0,
    vx: 0,
    vy: 0,
    vz: 0,
    radius: PLAYER_PHYSICS.radius,
    height: PLAYER_PHYSICS.height,
    grounded: false,
    groundPlatformId: null,
    groundPlatformTag: null,
    landedThisFrame: false,
    landingSpeed: 0,
  };

  public coyoteTimer = 0;
  public jumpBufferTimer = 0;
  public canDoubleJump = true;

  public dashTimer = 0;
  public dashCooldownTimer = 0;
  public dashDirX = 0;
  public dashDirZ = -1;

  public lastFacingX = 0;
  public lastFacingZ = -1;

  public endlessBoost = false;
  public shadowHit: RaycastHit | null = null;
  public invulnTimer = 0;

  public spawnX = 0;
  public spawnY = 2;
  public spawnZ = 0;

  public setSpawn(x: number, y: number, z: number): void {
    this.spawnX = x;
    this.spawnY = y;
    this.spawnZ = z;
  }

  public respawn(): void {
    this.state.x = this.spawnX;
    this.state.y = this.spawnY;
    this.state.z = this.spawnZ;
    this.state.vx = 0;
    this.state.vy = 0;
    this.state.vz = 0;
    this.state.grounded = false;
    this.state.groundPlatformId = null;
    this.state.groundPlatformTag = null;
    this.coyoteTimer = 0;
    this.jumpBufferTimer = 0;
    this.canDoubleJump = true;
    this.dashTimer = 0;
    this.dashCooldownTimer = 0;
    this.invulnTimer = 0.6;
  }

  public applyJumpPad(boostVy: number, forwardBoost = 0, dirX = 0, dirZ = 0): void {
    this.state.vy = boostVy;
    this.state.grounded = false;
    this.state.groundPlatformId = null;
    this.coyoteTimer = 0;
    this.canDoubleJump = true;
    this.dashTimer = 0;
    if (forwardBoost !== 0) {
      this.state.vx += dirX * forwardBoost;
      this.state.vz += dirZ * forwardBoost;
    }
  }

  public getDashCooldownProgress(): number {
    if (this.dashCooldownTimer <= 0) return 1;
    return Math.max(0, Math.min(1, 1 - this.dashCooldownTimer / PLAYER_PHYSICS.dashCooldown));
  }

  public isDashing(): boolean {
    return this.dashTimer > 0;
  }

  public step(
    input: InputSnapshot,
    cameraYaw: number,
    platforms: PlatformCollider[],
    killY: number,
    dt: number,
  ): PlayerStepEvents {
    const events: PlayerStepEvents = {
      jumped: false,
      doubleJumped: false,
      dashed: false,
      landed: false,
      landingSpeed: 0,
      fellOut: false,
      dashDirX: 0,
      dashDirZ: -1,
    };

    if (this.invulnTimer > 0) {
      this.invulnTimer = Math.max(0, this.invulnTimer - dt);
    }
    if (this.dashCooldownTimer > 0) {
      this.dashCooldownTimer = Math.max(0, this.dashCooldownTimer - dt);
    }

    // Update coyote & jump buffer timers
    if (this.state.grounded) {
      this.coyoteTimer = PLAYER_PHYSICS.coyoteTime;
      this.canDoubleJump = true;
    } else {
      this.coyoteTimer = Math.max(0, this.coyoteTimer - dt);
    }

    if (input.jumpPressed) {
      this.jumpBufferTimer = PLAYER_PHYSICS.jumpBufferTime;
    } else {
      this.jumpBufferTimer = Math.max(0, this.jumpBufferTimer - dt);
    }

    // Camera-relative horizontal basis (yaw=0 looks toward -Z)
    const forwardX = -Math.sin(cameraYaw);
    const forwardZ = -Math.cos(cameraYaw);
    const rightX = Math.cos(cameraYaw);
    const rightZ = -Math.sin(cameraYaw);

    let wishX = rightX * input.moveX + forwardX * input.moveZ;
    let wishZ = rightZ * input.moveX + forwardZ * input.moveZ;
    const wishLen = Math.hypot(wishX, wishZ);
    if (wishLen > 0.01) {
      wishX /= wishLen;
      wishZ /= wishLen;
      this.lastFacingX = wishX;
      this.lastFacingZ = wishZ;
    }

    const speedMult = this.endlessBoost ? PLAYER_PHYSICS.endlessSpeedBoost : 1.0;
    const jumpMult = this.endlessBoost ? PLAYER_PHYSICS.endlessJumpBoost : 1.0;
    const maxSpeed = PLAYER_PHYSICS.moveSpeed * speedMult;

    // Trigger directional Air Dash (Shift / Right-Click / Gamepad B/RB/RT)
    if (input.dashPressed && this.dashCooldownTimer <= 0 && this.dashTimer <= 0) {
      this.dashTimer = PLAYER_PHYSICS.dashDuration;
      this.dashCooldownTimer = PLAYER_PHYSICS.dashCooldown;
      if (wishLen > 0.05) {
        this.dashDirX = wishX;
        this.dashDirZ = wishZ;
      } else {
        this.dashDirX = forwardX;
        this.dashDirZ = forwardZ;
      }
      this.state.vx = this.dashDirX * PLAYER_PHYSICS.dashSpeed * speedMult;
      this.state.vz = this.dashDirZ * PLAYER_PHYSICS.dashSpeed * speedMult;
      this.state.vy = Math.max(0.6, this.state.vy * 0.25);
      events.dashed = true;
      events.dashDirX = this.dashDirX;
      events.dashDirZ = this.dashDirZ;
    }

    // Jump & Double Jump handling (works even during dash to cancel into a jump!)
    if (this.jumpBufferTimer > 0) {
      if (this.coyoteTimer > 0) {
        this.state.vy = PLAYER_PHYSICS.jumpVelocity * jumpMult;
        this.state.grounded = false;
        this.state.groundPlatformId = null;
        this.coyoteTimer = 0;
        this.jumpBufferTimer = 0;
        this.dashTimer = 0;
        events.jumped = true;
      } else if (this.canDoubleJump) {
        this.state.vy = PLAYER_PHYSICS.doubleJumpVelocity * jumpMult;
        this.canDoubleJump = false;
        this.jumpBufferTimer = 0;
        this.dashTimer = 0;
        // Give crisp mid-air redirection if player holds a direction on double jump
        if (wishLen > 0.1) {
          this.state.vx = this.state.vx * 0.45 + wishX * maxSpeed * 0.72;
          this.state.vz = this.state.vz * 0.45 + wishZ * maxSpeed * 0.72;
        }
        events.doubleJumped = true;
      }
    }

    // Variable jump height: release jump early while ascending
    if (!input.jumpHeld && this.state.vy > 3.5 && this.dashTimer <= 0) {
      this.state.vy *= Math.pow(PLAYER_PHYSICS.jumpCutMultiplier, dt * 12);
    }

    // Horizontal acceleration & gravity
    if (this.dashTimer > 0) {
      this.dashTimer = Math.max(0, this.dashTimer - dt);
      this.state.vx = this.dashDirX * PLAYER_PHYSICS.dashSpeed * speedMult;
      this.state.vz = this.dashDirZ * PLAYER_PHYSICS.dashSpeed * speedMult;
      this.state.vy = Math.max(-1.0, this.state.vy - 4.0 * dt);
      if (this.dashTimer === 0) {
        // Carry generous momentum out of dash
        this.state.vx *= 0.56;
        this.state.vz *= 0.56;
      }
    } else {
      const targetVx = wishX * maxSpeed * Math.min(1, wishLen);
      const targetVz = wishZ * maxSpeed * Math.min(1, wishLen);
      const accel = this.state.grounded
        ? wishLen > 0.05
          ? PLAYER_PHYSICS.groundAccel
          : PLAYER_PHYSICS.groundFriction
        : wishLen > 0.05
          ? PLAYER_PHYSICS.airAccel
          : PLAYER_PHYSICS.airDrag;

      const stepAccel = accel * dt;
      const dvx = targetVx - this.state.vx;
      const dvz = targetVz - this.state.vz;
      const dvLen = Math.hypot(dvx, dvz);
      if (dvLen <= stepAccel) {
        this.state.vx = targetVx;
        this.state.vz = targetVz;
      } else if (dvLen > 0.0001) {
        this.state.vx += (dvx / dvLen) * stepAccel;
        this.state.vz += (dvz / dvLen) * stepAccel;
      }

      const grav = this.state.vy < 0 ? PLAYER_PHYSICS.fallGravity : PLAYER_PHYSICS.gravity;
      this.state.vy = Math.max(-PLAYER_PHYSICS.maxFallSpeed, this.state.vy - grav * dt);
    }

    // Resolve 3D world collisions
    resolvePlayerCollisions(this.state, platforms, dt);

    if (this.state.landedThisFrame) {
      events.landed = true;
      events.landingSpeed = this.state.landingSpeed;
      this.canDoubleJump = true;
    }

    // Projected landing shadow raycast straight down
    this.shadowHit = raycastDown(this.state.x, this.state.y, this.state.z, 32, platforms);

    // Check fall out of world
    if (this.state.y < killY) {
      events.fellOut = true;
    }

    return events;
  }
}
