import { InputSnapshot } from '../engine/InputManager';
import { PlayerController } from '../player/PlayerController';

export const WINGSUIT_CONSTANTS = {
  minAirspeed: 16,
  cruiseAirspeed: 25,
  maxAirspeed: 64,
  maxBankRollRad: (38 * Math.PI) / 180, // ±38° visual bank tilt
  minPitchRad: -1.05, // ~-60° steep dive
  maxPitchRad: 0.85, // ~+48° swoop climb
  boostSurgeSpeed: 18,
  dashPulseSpeed: 14,
} as const;

export interface WingsuitStepOutput {
  active: boolean;
  airspeedMs: number;
  airspeedKmh: number;
  pitchRad: number;
  bankRollRad: number;
  cameraRollRad: number;
  fovKickDeg: number;
  windIntensity: number; // 0..1 for procedural wind audio
  wingtipVapor: boolean;
  dashTriggered: boolean;
}

/**
 * Momentum-based dive-and-swoop wingsuit flight model layered seamlessly
 * onto the Sky Archipelago traversal and Wingsuit Time-Trial courses.
 */
export class WingsuitPhysics {
  public active = false;
  public airspeed: number = WINGSUIT_CONSTANTS.cruiseAirspeed;
  public headingYaw = 0; // radians; 0 faces -Z (matches ThirdPersonCamera.yaw)
  public pitch = -0.08; // negative = dive down, positive = pull-up climb
  public bankRoll = 0; // radians, clamped to ±38°
  public boostTimer = 0;
  public thermalLiftAccum = 0;
  private prevHeadingYaw = 0;

  /**
   * Engages wingsuit flight preserving or initializing forward airspeed.
   */
  public enter(
    player: PlayerController,
    headingYaw: number,
    initialSpeed?: number,
    initialPitch = -0.1,
  ): void {
    const currentSpeed = Math.hypot(player.state.vx, player.state.vy, player.state.vz);
    this.active = true;
    this.headingYaw = headingYaw;
    this.prevHeadingYaw = headingYaw;
    this.pitch = Math.max(
      WINGSUIT_CONSTANTS.minPitchRad,
      Math.min(WINGSUIT_CONSTANTS.maxPitchRad, initialPitch),
    );
    this.airspeed = Math.max(
      WINGSUIT_CONSTANTS.minAirspeed + 4,
      Math.min(
        WINGSUIT_CONSTANTS.maxAirspeed,
        initialSpeed ?? Math.max(WINGSUIT_CONSTANTS.cruiseAirspeed, currentSpeed),
      ),
    );
    this.bankRoll = 0;
    this.boostTimer = 0;
    this.thermalLiftAccum = 0;

    player.state.grounded = false;
    player.state.groundPlatformId = null;
    player.canDoubleJump = true;
    this.applyVelocityToPlayer(player, 0);
  }

  public exit(): void {
    this.active = false;
    this.bankRoll = 0;
    this.boostTimer = 0;
    this.thermalLiftAccum = 0;
  }

  /**
   * Electric-blue Boost Ring surge: spikes airspeed and recharges air dash immediately.
   */
  public applyBoostRingSurge(player: PlayerController): void {
    this.airspeed = Math.min(
      WINGSUIT_CONSTANTS.maxAirspeed,
      Math.max(this.airspeed + WINGSUIT_CONSTANTS.boostSurgeSpeed, 42),
    );
    this.boostTimer = 0.72;
    player.dashCooldownTimer = 0;
    player.canDoubleJump = true;
    if (this.active) {
      this.applyVelocityToPlayer(player, 0);
    } else {
      const fx = -Math.sin(this.headingYaw);
      const fz = -Math.cos(this.headingYaw);
      player.state.vx = fx * this.airspeed * 0.85;
      player.state.vz = fz * this.airspeed * 0.85;
      player.state.vy = Math.max(player.state.vy, 9);
    }
  }

  /**
   * Accumulates vertical updraft lift when passing through a Thermal column.
   */
  public applyThermalLift(liftStrength: number, dt: number): void {
    this.thermalLiftAccum = Math.min(26, this.thermalLiftAccum + liftStrength * dt * 1.45);
    this.airspeed = Math.min(WINGSUIT_CONSTANTS.maxAirspeed, this.airspeed + 6.5 * dt);
  }

  /**
   * Steps momentum dive-and-swoop flight for one physics tick.
   */
  public step(
    player: PlayerController,
    input: InputSnapshot,
    cameraYaw: number,
    cameraPitch: number,
    dt: number,
    opts?: { allowDashPulse?: boolean; steerWithCamera?: boolean },
  ): WingsuitStepOutput {
    if (!this.active) {
      return {
        active: false,
        airspeedMs: Math.hypot(player.state.vx, player.state.vy, player.state.vz),
        airspeedKmh: Math.round(Math.hypot(player.state.vx, player.state.vy, player.state.vz) * 3.6),
        pitchRad: 0,
        bankRollRad: 0,
        cameraRollRad: 0,
        fovKickDeg: 0,
        windIntensity: 0,
        wingtipVapor: false,
        dashTriggered: false,
      };
    }

    if (this.boostTimer > 0) {
      this.boostTimer = Math.max(0, this.boostTimer - dt);
    }
    if (player.dashCooldownTimer > 0) {
      player.dashCooldownTimer = Math.max(0, player.dashCooldownTimer - dt);
    }

    let dashTriggered = false;
    if (opts?.allowDashPulse !== false && input.dashPressed && player.dashCooldownTimer <= 0) {
      this.airspeed = Math.min(
        WINGSUIT_CONSTANTS.maxAirspeed,
        this.airspeed + WINGSUIT_CONSTANTS.dashPulseSpeed,
      );
      this.boostTimer = Math.max(this.boostTimer, 0.45);
      player.dashCooldownTimer = 1.15;
      dashTriggered = true;
    }

    // --- Pitch control (W dives nose down to build speed, S pulls nose up to swoop) ---
    // Camera pitch (positive looks down from above, neutral ~0.24) also gently guides flight angle
    const camGuidePitch = Math.max(-0.85, Math.min(0.68, -(cameraPitch - 0.24) * 0.95));
    let targetPitch = camGuidePitch;
    if (Math.abs(input.moveZ) > 0.05) {
      // moveZ > 0 (W) -> dive down (-pitch); moveZ < 0 (S) -> pull up (+pitch)
      targetPitch = -input.moveZ * 0.88 + camGuidePitch * 0.35;
    }

    // Prevent stall: when airspeed drops near minimum, gently ease nose out of steep climb
    if (this.airspeed < 20 && targetPitch > 0.05) {
      const stallFactor = Math.max(0, (this.airspeed - WINGSUIT_CONSTANTS.minAirspeed) / 4);
      targetPitch = Math.min(targetPitch, -0.05 + stallFactor * 0.25);
    }

    targetPitch = Math.max(
      WINGSUIT_CONSTANTS.minPitchRad,
      Math.min(WINGSUIT_CONSTANTS.maxPitchRad, targetPitch),
    );
    const pitchBlend = 1 - Math.exp(-6.5 * dt);
    this.pitch += (targetPitch - this.pitch) * pitchBlend;

    // --- Momentum conversion: diving accelerates, pulling up converts excess speed into lift ---
    const sinPitch = Math.sin(this.pitch);
    // Gravity along flight axis: diving (sinPitch < 0) adds positive accel; climbing drains speed
    const gravityAccel = -sinPitch * 36.0;
    const inducedDrag =
      0.009 * this.airspeed * this.airspeed +
      (this.pitch > 0.05 ? this.pitch * 9.5 : 0) +
      0.65;
    const boostThrust = this.boostTimer > 0 ? 18.0 * (this.boostTimer / 0.72) : 0;

    this.airspeed += (gravityAccel - inducedDrag + boostThrust) * dt;
    this.airspeed = Math.max(
      WINGSUIT_CONSTANTS.minAirspeed,
      Math.min(WINGSUIT_CONSTANTS.maxAirspeed, this.airspeed),
    );

    // --- Banked Steering & Visual Roll (up to ±38°) ---
    const turnRate = 1.95 - Math.min(0.45, (this.airspeed - 20) * 0.01);
    let yawDelta = -input.moveX * turnRate * dt;

    if (opts?.steerWithCamera !== false) {
      // Smoothly steer heading toward cameraYaw so mouse-look carves cleanly
      let diff = cameraYaw - this.headingYaw;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      yawDelta += diff * (1 - Math.exp(-5.2 * dt));
    }

    this.prevHeadingYaw = this.headingYaw;
    this.headingYaw += yawDelta;

    const angularVel = dt > 0.0001 ? (this.headingYaw - this.prevHeadingYaw) / dt : 0;
    // Right turn (angularVel < 0 or moveX > 0) banks right (+bankRoll)
    const rawTargetRoll = input.moveX * WINGSUIT_CONSTANTS.maxBankRollRad - angularVel * 0.34;
    const clampedTargetRoll = Math.max(
      -WINGSUIT_CONSTANTS.maxBankRollRad,
      Math.min(WINGSUIT_CONSTANTS.maxBankRollRad, rawTargetRoll),
    );
    const rollBlend = 1 - Math.exp(-8.5 * dt);
    this.bankRoll += (clampedTargetRoll - this.bankRoll) * rollBlend;
    this.bankRoll = Math.max(
      -WINGSUIT_CONSTANTS.maxBankRollRad,
      Math.min(WINGSUIT_CONSTANTS.maxBankRollRad, this.bankRoll),
    );

    // Decay accumulated thermal lift smoothly
    const thermalVy = this.thermalLiftAccum;
    this.thermalLiftAccum = Math.max(0, this.thermalLiftAccum - 18 * dt);

    // Apply 3D flight velocity to PlayerController
    this.applyVelocityToPlayer(player, thermalVy);

    // Facing vector for mesh orientation
    player.lastFacingX = -Math.sin(this.headingYaw);
    player.lastFacingZ = -Math.cos(this.headingYaw);

    const speedRatio = Math.max(
      0,
      Math.min(
        1,
        (this.airspeed - WINGSUIT_CONSTANTS.minAirspeed) /
          (WINGSUIT_CONSTANTS.maxAirspeed - WINGSUIT_CONSTANTS.minAirspeed),
      ),
    );

    const fovKickDeg = speedRatio * 14 + (this.boostTimer > 0 ? 7 * (this.boostTimer / 0.72) : 0);
    const windIntensity = Math.min(1, 0.16 + speedRatio * 0.84 + (this.boostTimer > 0 ? 0.18 : 0));

    return {
      active: true,
      airspeedMs: this.airspeed,
      airspeedKmh: Math.round(this.airspeed * 3.6),
      pitchRad: this.pitch,
      bankRollRad: this.bankRoll,
      cameraRollRad: this.bankRoll * 0.24,
      fovKickDeg,
      windIntensity,
      wingtipVapor: this.airspeed >= 33 || this.boostTimer > 0,
      dashTriggered,
    };
  }

  private applyVelocityToPlayer(player: PlayerController, extraThermalVy: number): void {
    const cosPitch = Math.cos(this.pitch);
    const sinPitch = Math.sin(this.pitch);
    const horizSpeed = cosPitch * this.airspeed;

    // Gentle natural glide sink reduced by high airspeed lift; swoop lift kicks in on pull-ups
    const swoopBonus =
      this.pitch > 0.04 && this.airspeed > 22
        ? Math.sin(this.pitch) * (this.airspeed - 20) * 0.42
        : 0;
    const baseSink = Math.max(0.65, 2.35 - (this.airspeed - 16) * 0.035);

    player.state.vx = -Math.sin(this.headingYaw) * horizSpeed;
    player.state.vz = -Math.cos(this.headingYaw) * horizSpeed;
    player.state.vy = sinPitch * this.airspeed + swoopBonus - baseSink + extraThermalVy;
  }
}
