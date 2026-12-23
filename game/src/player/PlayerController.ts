import {
  detectWallContact,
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
  slideHeight: 1.0,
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
  // Sliding parameters
  slideSpeed: 19.6,
  slideMinSpeed: 6.4,
  slideFriction: 15.5,
  slideMaxDuration: 0.72,
  slideCooldown: 0.34,
  slideJumpHorizontalMult: 1.26,
  slideJumpVy: 14.5,
  // Wall-running parameters
  wallRunSpeed: 14.4,
  wallRunMaxDuration: 1.65,
  wallRunGravity: 4.8,
  wallRunMaxFallSpeed: 1.8,
  wallRunAttachMinSpeed: 4.0,
  wallJumpVy: 14.6,
  wallJumpPushSpeed: 11.4,
  wallJumpForwardSpeed: 10.6,
  wallDetachCooldown: 0.24,
  // Endless flow boosts
  endlessSpeedBoost: 1.08,
  endlessJumpBoost: 1.08,
} as const;

export interface PlayerStepEvents {
  jumped: boolean;
  doubleJumped: boolean;
  slideJumped: boolean;
  wallJumped: boolean;
  dashed: boolean;
  slideStarted: boolean;
  wallRunStarted: boolean;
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
  private jumpCutAllowed = false;

  public dashTimer = 0;
  public dashCooldownTimer = 0;
  public dashDirX = 0;
  public dashDirZ = -1;

  // Slide state
  public sliding = false;
  public slideTimer = 0;
  public slideCooldownTimer = 0;
  public slideDirX = 0;
  public slideDirZ = -1;
  private slideMomentumBoostTimer = 0;

  // Wall-run state
  public wallRunning = false;
  public wallRunTimer = 0;
  public wallRunPlatformId: string | null = null;
  public wallNormalX = 0;
  public wallNormalZ = 0;
  public wallRunDirX = 0;
  public wallRunDirZ = -1;
  /** -1 = wall is on player's left, +1 = wall is on player's right, 0 = not wall running */
  public wallRunSide: -1 | 0 | 1 = 0;
  private lastWallId: string | null = null;
  private wallDetachTimer = 0;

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
    this.state.height = PLAYER_PHYSICS.height;
    this.state.grounded = false;
    this.state.groundPlatformId = null;
    this.state.groundPlatformTag = null;
    this.coyoteTimer = 0;
    this.jumpBufferTimer = 0;
    this.canDoubleJump = true;
    this.jumpCutAllowed = false;
    this.dashTimer = 0;
    this.dashCooldownTimer = 0;
    this.sliding = false;
    this.slideTimer = 0;
    this.slideCooldownTimer = 0;
    this.slideMomentumBoostTimer = 0;
    this.exitWallRun(false);
    this.lastWallId = null;
    this.wallDetachTimer = 0;
    this.invulnTimer = 0.6;
  }

  public applyJumpPad(boostVy: number, forwardBoost = 0, dirX = 0, dirZ = 0): void {
    this.state.vy = boostVy;
    this.state.grounded = false;
    this.state.groundPlatformId = null;
    this.coyoteTimer = 0;
    this.canDoubleJump = true;
    this.jumpCutAllowed = false; // Never cut a jump-pad launch when Space isn't held!
    this.dashTimer = 0;
    this.stopSlide();
    this.exitWallRun(false);
    this.lastWallId = null;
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

  public isSliding(): boolean {
    return this.sliding;
  }

  public isWallRunning(): boolean {
    return this.wallRunning;
  }

  private stopSlide(): void {
    if (this.sliding) {
      this.sliding = false;
      this.slideTimer = 0;
      this.slideCooldownTimer = PLAYER_PHYSICS.slideCooldown;
      this.state.height = PLAYER_PHYSICS.height;
    }
  }

  private exitWallRun(applyCooldown = true): void {
    if (this.wallRunning) {
      if (applyCooldown) {
        this.lastWallId = this.wallRunPlatformId;
        this.wallDetachTimer = PLAYER_PHYSICS.wallDetachCooldown;
      }
      this.wallRunning = false;
      this.wallRunTimer = 0;
      this.wallRunPlatformId = null;
      this.wallNormalX = 0;
      this.wallNormalZ = 0;
      this.wallRunSide = 0;
    }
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
      slideJumped: false,
      wallJumped: false,
      dashed: false,
      slideStarted: false,
      wallRunStarted: false,
      landed: false,
      landingSpeed: 0,
      fellOut: false,
      dashDirX: 0,
      dashDirZ: -1,
    };

    if (this.invulnTimer > 0) this.invulnTimer = Math.max(0, this.invulnTimer - dt);
    if (this.dashCooldownTimer > 0) this.dashCooldownTimer = Math.max(0, this.dashCooldownTimer - dt);
    if (this.slideCooldownTimer > 0) this.slideCooldownTimer = Math.max(0, this.slideCooldownTimer - dt);
    if (this.wallDetachTimer > 0) {
      this.wallDetachTimer = Math.max(0, this.wallDetachTimer - dt);
      if (this.wallDetachTimer === 0) this.lastWallId = null;
    }
    if (this.slideMomentumBoostTimer > 0) {
      this.slideMomentumBoostTimer = Math.max(0, this.slideMomentumBoostTimer - dt);
    }

    // Update coyote & jump buffer timers
    if (this.state.grounded) {
      this.coyoteTimer = PLAYER_PHYSICS.coyoteTime;
      this.canDoubleJump = true;
      this.lastWallId = null;
      if (this.wallRunning) {
        this.exitWallRun(false);
      }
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

    // --- Trigger Sliding (C / Ctrl / Gamepad X or LB) ---
    const hSpeed = Math.hypot(this.state.vx, this.state.vz);
    if (
      this.state.grounded &&
      !this.sliding &&
      !this.isDashing() &&
      this.slideCooldownTimer <= 0 &&
      (input.slidePressed || (input.slideHeld && hSpeed > 5.0))
    ) {
      if (hSpeed > 3.2 || wishLen > 0.25) {
        this.sliding = true;
        this.slideTimer = PLAYER_PHYSICS.slideMaxDuration;
        this.state.height = PLAYER_PHYSICS.slideHeight;
        if (wishLen > 0.15) {
          this.slideDirX = wishX;
          this.slideDirZ = wishZ;
        } else if (hSpeed > 0.5) {
          this.slideDirX = this.state.vx / hSpeed;
          this.slideDirZ = this.state.vz / hSpeed;
        } else {
          this.slideDirX = forwardX;
          this.slideDirZ = forwardZ;
        }
        const launchSpeed = Math.max(hSpeed * 1.15, PLAYER_PHYSICS.slideSpeed * speedMult);
        this.state.vx = this.slideDirX * launchSpeed;
        this.state.vz = this.slideDirZ * launchSpeed;
        events.slideStarted = true;
      }
    }

    // End slide if player releases slide key, leaves ground, or slows down
    if (this.sliding) {
      this.slideTimer -= dt;
      if (!this.state.grounded || !input.slideHeld || this.slideTimer <= 0) {
        this.stopSlide();
      }
    }

    // --- Trigger directional Air Dash (Shift / Right-Click / Gamepad B/RB/RT) ---
    if (input.dashPressed && this.dashCooldownTimer <= 0 && this.dashTimer <= 0) {
      this.stopSlide();
      this.exitWallRun(true);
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

    // --- Wall-Run Detection & Maintenance (while airborne & not dashing) ---
    if (!this.state.grounded && this.dashTimer <= 0) {
      const contact = detectWallContact(
        this.state.x,
        this.state.y,
        this.state.z,
        this.state.radius,
        this.state.height,
        platforms,
      );

      if (this.wallRunning) {
        this.wallRunTimer += dt;
        const stillTouchingSameWall = contact !== null && contact.platformId === this.wallRunPlatformId;
        if (!stillTouchingSameWall || this.wallRunTimer >= PLAYER_PHYSICS.wallRunMaxDuration || input.slidePressed) {
          this.exitWallRun(true);
        } else {
          // Maintain brisk tangent speed along the wall & low gravity glide
          this.wallNormalX = contact.normalX;
          this.wallNormalZ = contact.normalZ;
          const wallSpd = PLAYER_PHYSICS.wallRunSpeed * speedMult;
          // Gentle steering slightly along wall tangent
          this.state.vx = this.wallRunDirX * wallSpd - this.wallNormalX * 0.4;
          this.state.vz = this.wallRunDirZ * wallSpd - this.wallNormalZ * 0.4;
          this.state.vy = Math.max(
            -PLAYER_PHYSICS.wallRunMaxFallSpeed,
            this.state.vy - PLAYER_PHYSICS.wallRunGravity * dt,
          );
        }
      } else if (contact && contact.platformId !== this.lastWallId) {
        // Check if player has enough momentum / forward intent to attach to wall
        // Two tangent directions perpendicular to wall normal
        const t1x = -contact.normalZ;
        const t1z = contact.normalX;
        const velX = wishLen > 0.2 ? wishX * maxSpeed : this.state.vx;
        const velZ = wishLen > 0.2 ? wishZ * maxSpeed : this.state.vz;
        const proj = velX * t1x + velZ * t1z;
        const attachSpeed = Math.abs(proj);

        if (attachSpeed >= PLAYER_PHYSICS.wallRunAttachMinSpeed && this.state.vy < 12.0) {
          const sign = proj >= 0 ? 1 : -1;
          this.wallRunning = true;
          this.wallRunTimer = 0;
          this.wallRunPlatformId = contact.platformId;
          this.wallNormalX = contact.normalX;
          this.wallNormalZ = contact.normalZ;
          this.wallRunDirX = t1x * sign;
          this.wallRunDirZ = t1z * sign;

          // Determine whether wall is on player's left (-1) or right (+1)
          // Cross product of forward (dir) and inward wall vector (-normal): dirX*(-nz) - dirZ*(-nx)
          const cross = this.wallRunDirX * -this.wallNormalZ - this.wallRunDirZ * -this.wallNormalX;
          this.wallRunSide = cross >= 0 ? 1 : -1;

          // Refresh mid-air double jump and give crisp upward catch lift
          this.canDoubleJump = true;
          this.state.vy = Math.max(2.2, this.state.vy * 0.35 + 2.2);
          const wallSpd = PLAYER_PHYSICS.wallRunSpeed * speedMult;
          this.state.vx = this.wallRunDirX * wallSpd;
          this.state.vz = this.wallRunDirZ * wallSpd;
          events.wallRunStarted = true;
        }
      }
    }

    // --- Jump, Slide-Jump, Wall-Jump & Double-Jump handling ---
    if (this.jumpBufferTimer > 0) {
      if (this.wallRunning) {
        // Diagonal Wall Jump off the wall!
        const push = PLAYER_PHYSICS.wallJumpPushSpeed * speedMult;
        const fwd = PLAYER_PHYSICS.wallJumpForwardSpeed * speedMult;
        this.state.vx = this.wallNormalX * push + this.wallRunDirX * fwd;
        this.state.vz = this.wallNormalZ * push + this.wallRunDirZ * fwd;
        this.state.vy = PLAYER_PHYSICS.wallJumpVy * jumpMult;
        this.canDoubleJump = true;
        this.jumpCutAllowed = false;
        this.jumpBufferTimer = 0;
        this.exitWallRun(true);
        events.wallJumped = true;
      } else if (this.coyoteTimer > 0) {
        const wasSliding = this.sliding;
        if (wasSliding) {
          this.stopSlide();
          this.slideMomentumBoostTimer = 0.42;
          const boosted = Math.max(
            Math.hypot(this.state.vx, this.state.vz) * 1.06,
            maxSpeed * PLAYER_PHYSICS.slideJumpHorizontalMult,
          );
          this.state.vx = this.slideDirX * boosted;
          this.state.vz = this.slideDirZ * boosted;
          this.state.vy = PLAYER_PHYSICS.slideJumpVy * jumpMult;
          events.slideJumped = true;
        } else {
          this.state.vy = PLAYER_PHYSICS.jumpVelocity * jumpMult;
        }
        this.state.grounded = false;
        this.state.groundPlatformId = null;
        this.coyoteTimer = 0;
        this.jumpBufferTimer = 0;
        this.jumpCutAllowed = true;
        this.dashTimer = 0;
        events.jumped = true;
      } else if (this.canDoubleJump) {
        this.state.vy = PLAYER_PHYSICS.doubleJumpVelocity * jumpMult;
        this.canDoubleJump = false;
        this.jumpBufferTimer = 0;
        this.jumpCutAllowed = true;
        this.dashTimer = 0;
        if (wishLen > 0.1) {
          this.state.vx = this.state.vx * 0.45 + wishX * maxSpeed * 0.72;
          this.state.vz = this.state.vz * 0.45 + wishZ * maxSpeed * 0.72;
        }
        events.doubleJumped = true;
      }
    }

    if (this.state.vy <= 0) {
      this.jumpCutAllowed = false;
    }

    // Variable jump height: only cut manual jumps, NEVER jump-pad or wall-jump launches
    if (
      this.jumpCutAllowed &&
      !input.jumpHeld &&
      this.state.vy > 3.5 &&
      this.dashTimer <= 0 &&
      !this.wallRunning
    ) {
      this.state.vy *= Math.pow(PLAYER_PHYSICS.jumpCutMultiplier, dt * 12);
    }

    // --- Horizontal acceleration & gravity ---
    if (this.dashTimer > 0) {
      this.dashTimer = Math.max(0, this.dashTimer - dt);
      this.state.vx = this.dashDirX * PLAYER_PHYSICS.dashSpeed * speedMult;
      this.state.vz = this.dashDirZ * PLAYER_PHYSICS.dashSpeed * speedMult;
      this.state.vy = Math.max(-1.0, this.state.vy - 4.0 * dt);
      if (this.dashTimer === 0) {
        this.state.vx *= 0.56;
        this.state.vz *= 0.56;
      }
    } else if (this.wallRunning) {
      // Velocity & gentle wall gravity already governed in wall-run block above
    } else if (this.sliding) {
      // Low-friction slide deceleration with gentle steering along slide arc
      const curSpd = Math.hypot(this.state.vx, this.state.vz);
      const nextSpd = Math.max(0, curSpd - PLAYER_PHYSICS.slideFriction * dt);
      if (nextSpd < PLAYER_PHYSICS.slideMinSpeed) {
        this.stopSlide();
      } else {
        if (wishLen > 0.2) {
          // Subtle lateral carve while sliding
          this.slideDirX += (wishX - this.slideDirX) * Math.min(1, dt * 2.4);
          this.slideDirZ += (wishZ - this.slideDirZ) * Math.min(1, dt * 2.4);
          const norm = Math.max(0.001, Math.hypot(this.slideDirX, this.slideDirZ));
          this.slideDirX /= norm;
          this.slideDirZ /= norm;
        }
        this.state.vx = this.slideDirX * nextSpd;
        this.state.vz = this.slideDirZ * nextSpd;
      }
      this.state.vy = Math.max(-PLAYER_PHYSICS.maxFallSpeed, this.state.vy - PLAYER_PHYSICS.fallGravity * dt);
    } else {
      const effectiveMax =
        this.slideMomentumBoostTimer > 0
          ? maxSpeed * PLAYER_PHYSICS.slideJumpHorizontalMult
          : maxSpeed;
      const targetVx = wishX * effectiveMax * Math.min(1, wishLen);
      const targetVz = wishZ * effectiveMax * Math.min(1, wishLen);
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
      this.exitWallRun(false);
      this.lastWallId = null;
    }

    // Projected landing shadow raycast straight down (extended for massive 2x jump-pad vaults)
    this.shadowHit = raycastDown(this.state.x, this.state.y, this.state.z, 120, platforms);

    // Check fall out of world
    if (this.state.y < killY) {
      events.fellOut = true;
    }

    return events;
  }
}
