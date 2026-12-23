import * as THREE from 'three';
import { AudioEngine } from '../audio/AudioEngine';
import { InputSnapshot } from '../engine/InputManager';
import { ParticleSystem } from '../engine/Particles';
import { PlatformCollider } from '../engine/Physics';
import { ThirdPersonCamera } from '../engine/ThirdPersonCamera';
import { LevelMaterialPalette, updateLevelDynamics } from '../levels/LevelPrimitives';
import { PlayerController } from '../player/PlayerController';
import { PlayerMesh } from '../player/PlayerMesh';
import { SaveManager } from '../save/SaveManager';
import { BossHudState, OpenWorldHudState } from '../types';
import { ArchipelagoWorld, buildSkyArchipelago } from './ArchipelagoBuilder';
import { RegionId } from './WorldChallenges';
import { WorldMapSnapshot } from './WorldMapUI';

export interface OpenWorldStepCallbacks {
  onToast: (msg: string, duration?: number) => void;
  onSlowMo: (duration: number) => void;
}

/**
 * Orchestrates the seamless Open World ("Sky Archipelago") gameplay loop:
 * - SpatialGrid broad-phase collision & downward raycast queries
 * - Region distance-based LOD detail culling
 * - Seamless 0.4s cloud-deck blue-particle dissolve respawn to last solid safe surface
 * - Energy Glider, Thermal Updrafts, Boost Gate Launch Rails, Aerial Grapple Anchors
 * - World Sentinel mini-boss, Sweep-Laser Drones, Timed Ring Challenges, Beacons, and Relic Shrine
 */
export class OpenWorldManager {
  public readonly world: ArchipelagoWorld;
  private readonly save: SaveManager;
  private readonly audio: AudioEngine;
  private readonly particles: ParticleSystem;

  // Last solid safe ground surface for seamless 0.4s cloud-deck respawn
  public lastSafeX = 0;
  public lastSafeY = 2.0;
  public lastSafeZ = 16;

  // Dissolve-and-respawn transition (0.4s, zero modal interruption)
  private cloudRespawnTimer = 0;
  private activeGrappleTarget: { x: number; y: number; z: number } | null = null;
  private lastGliding = false;
  private lastInThermal = false;
  private lastOnRail = false;
  private lastReticle: { visible: boolean; screenX: number; screenY: number } | null = null;

  constructor(
    palette: LevelMaterialPalette,
    save: SaveManager,
    audio: AudioEngine,
    particles: ParticleSystem,
  ) {
    this.save = save;
    this.audio = audio;
    this.particles = particles;
    this.world = buildSkyArchipelago(palette);

    // Restore persisted open-world progress
    const owSave = this.save.getOpenWorldSave();
    this.world.challenges.syncFromSave({
      unlockedBeacons: owSave.unlockedBeacons,
      collectedRelics: owSave.collectedRelics,
      completedChallenges: owSave.completedChallenges,
      sentinelDefeated: owSave.worldSentinelDefeated,
    });
    if (owSave.worldSentinelDefeated) {
      this.world.worldSentinel.defeated = true;
      this.world.worldSentinel.group.visible = false;
    }

    const collectedShardSet = new Set(owSave.collectedShards);
    for (const s of this.world.level.shards) {
      if (collectedShardSet.has(s.id)) {
        s.collected = true;
        s.mesh.visible = false;
      }
    }
  }

  public getCollectedShardCount(): number {
    let n = 0;
    for (const s of this.world.level.shards) {
      if (s.collected) n++;
    }
    return n;
  }

  public getNearbyColliders(x: number, z: number, radius = 28): PlatformCollider[] {
    return this.world.grid.queryArea(x, z, radius);
  }

  public getActiveGrappleTarget(): { x: number; y: number; z: number } | null {
    return this.activeGrappleTarget;
  }

  public isGliding(): boolean {
    return this.lastGliding;
  }

  public isOnLaunchRail(): boolean {
    return this.lastOnRail;
  }

  public getCurrentRegionName(x: number, z: number): string {
    let bestName = 'Sky Archipelago';
    let bestDist = Infinity;
    for (const r of this.world.regions) {
      const d = Math.hypot(x - r.centerX, z - r.centerZ);
      if (d <= r.radius && d < bestDist) {
        bestDist = d;
        bestName = r.name;
      }
    }
    return bestName;
  }

  public getMapSnapshot(player: PlayerController, cameraYaw: number): WorldMapSnapshot {
    return {
      playerX: player.state.x,
      playerZ: player.state.z,
      playerYaw: cameraYaw,
      beacons: this.world.challenges.beacons,
      relics: this.world.challenges.relics,
      challenges: this.world.challenges.timedChallenges,
      shardsCollected: this.getCollectedShardCount(),
      totalShards: this.world.level.shards.length,
      sentinelDefeated: this.world.worldSentinel.defeated,
    };
  }

  public fastTravelToBeacon(
    beaconId: RegionId,
    player: PlayerController,
    cameraRig: ThirdPersonCamera,
    playerMesh: PlayerMesh,
    onToast: (msg: string, duration?: number) => void,
  ): boolean {
    const beacon = this.world.challenges.beacons.find((b) => b.id === beaconId && b.unlocked);
    if (!beacon) return false;

    this.world.traversal.reset();
    this.cloudRespawnTimer = 0;
    player.setSpawn(beacon.x, beacon.y + 2.2, beacon.z);
    player.respawn();
    this.lastSafeX = beacon.x;
    this.lastSafeY = beacon.y + 2.0;
    this.lastSafeZ = beacon.z;
    cameraRig.reset(beacon.x, beacon.y + 2.0, beacon.z, 0);
    playerMesh.clearTrails();

    this.audio.playCloudRespawn();
    this.particles.spawnRing(beacon.x, beacon.y + 0.5, beacon.z, 0x38f0ff, 0.8, 5.2, 0.5, 1.8);
    this.particles.spawnBurst(beacon.x, beacon.y + 1.2, beacon.z, 0x38f0ff, 20, 7, 0.5, 0.9, 4);
    onToast(`Warped to ${beacon.name}`, 2.2);
    return true;
  }

  public triggerCloudDeckRespawn(
    player: PlayerController,
    playerMesh: PlayerMesh,
    onToast?: (msg: string, duration?: number) => void,
  ): void {
    if (this.cloudRespawnTimer > 0) return;
    this.cloudRespawnTimer = 0.4; // Seamless 0.4s blue-particle dissolve
    this.world.traversal.reset();
    playerMesh.root.visible = false;
    playerMesh.clearTrails();
    this.audio.playCloudRespawn();
    this.particles.spawnBurst(
      player.state.x,
      player.state.y + 0.9,
      player.state.z,
      0x38b6ff,
      26,
      8.5,
      0.45,
      1.1,
      2,
    );
    onToast?.('Cloud-Deck Recovery', 1.1);
  }

  private getNearestUnlockedBeacon(x: number, z: number): { x: number; y: number; z: number } {
    let best = this.world.challenges.beacons[0];
    let bestDist = Infinity;
    for (const b of this.world.challenges.beacons) {
      if (!b.unlocked) continue;
      const d = Math.hypot(x - b.x, z - b.z);
      if (d < bestDist) {
        bestDist = d;
        best = b;
      }
    }
    return { x: best.x, y: best.y + 2.0, z: best.z };
  }

  public update(
    player: PlayerController,
    playerMesh: PlayerMesh,
    cameraRig: ThirdPersonCamera,
    camera: THREE.PerspectiveCamera,
    input: InputSnapshot,
    elapsed: number,
    dt: number,
    callbacks: OpenWorldStepCallbacks,
  ): { bossHud: BossHudState; openWorldHud: OpenWorldHudState; nearbyColliders: PlatformCollider[] } {
    // 1. Distance-based region detail LOD culling
    for (let i = 0; i < this.world.regions.length; i++) {
      const reg = this.world.regions[i];
      const dist = Math.hypot(camera.position.x - reg.centerX, camera.position.z - reg.centerZ);
      reg.detailGroup.visible = dist < 440;
    }

    // Rotate East Kinetic Windmills smoothly
    for (let i = 0; i < this.world.windmills.length; i++) {
      const wm = this.world.windmills[i];
      wm.mesh.rotation.x += wm.speed * dt;
    }

    // 2. Update moving platforms & re-index in SpatialGrid
    updateLevelDynamics(
      this.world.level,
      elapsed,
      dt,
      player.state.groundPlatformId,
      () => this.audio.playCrumbleWarn(),
      () => {
        this.audio.playCrumbleBreak();
        this.particles.spawnBurst(
          player.state.x,
          player.state.y,
          player.state.z,
          0xffa73b,
          12,
          5.5,
          0.45,
          0.9,
          14,
        );
      },
    );
    for (let i = 0; i < this.world.level.movingPlatforms.length; i++) {
      this.world.grid.update(this.world.level.movingPlatforms[i].collider);
    }

    // Keep cloud deck horizontally centered under archipelago view
    this.world.cloudDeckMesh.position.set(player.state.x * 0.15, this.world.cloudDeckY, player.state.z * 0.15);

    const nearbyColliders = this.getNearbyColliders(player.state.x, player.state.z, 34);

    // 3. Seamless 0.4s cloud-deck blue-particle dissolve respawn
    if (this.cloudRespawnTimer > 0) {
      this.cloudRespawnTimer = Math.max(0, this.cloudRespawnTimer - dt);
      if (this.cloudRespawnTimer === 0) {
        // Prefer last solid safe surface, fallback to nearest unlocked Beacon
        const safeTarget =
          Number.isFinite(this.lastSafeY) && this.lastSafeY > this.world.cloudDeckY + 4
            ? { x: this.lastSafeX, y: this.lastSafeY, z: this.lastSafeZ }
            : this.getNearestUnlockedBeacon(player.state.x, player.state.z);
        player.setSpawn(safeTarget.x, safeTarget.y, safeTarget.z);
        player.respawn();
        playerMesh.root.visible = true;
        this.particles.spawnRing(safeTarget.x, safeTarget.y + 0.2, safeTarget.z, 0x38b6ff, 0.5, 3.8, 0.38, 1.2);
      }
      return {
        bossHud: this.world.worldSentinel.getHudState(),
        openWorldHud: this.buildOpenWorldHud(player, cameraRig.yaw),
        nearbyColliders,
      };
    }

    // 4. Open-World Traversal Systems (Glider, Thermals, Boost Rails, Grapple Anchors)
    const trav = this.world.traversal.update(player, input, cameraRig.yaw, camera, elapsed, dt);
    this.lastGliding = trav.gliding;
    this.lastInThermal = trav.inThermal;
    this.lastOnRail = trav.onLaunchRail;
    this.activeGrappleTarget = trav.activeGrappleTarget;
    this.lastReticle = trav.lockedReticle;

    if (trav.gliderJustOpened) {
      this.audio.playGliderOpen();
    }
    if (trav.railJustEntered) {
      this.audio.playBoostGate();
      this.particles.spawnRing(player.state.x, player.state.y + 0.9, player.state.z, 0x38f0ff, 0.8, 4.5, 0.35, 0);
    }
    if (trav.onLaunchRail) {
      this.particles.spawnDashStreak(
        player.state.x,
        player.state.y,
        player.state.z,
        player.state.vx * 0.02,
        player.state.vz * 0.02,
      );
    }
    if (trav.grappleJustFired) {
      this.audio.playGrapple();
      this.particles.spawnBurst(player.state.x, player.state.y + 1.0, player.state.z, 0x38f0ff, 12, 6, 0.32, 0.75, 4);
    }

    // 5. Player Physics (only when not riding a spline Launch Rail)
    if (!this.world.traversal.isControllingPlayer()) {
      const events = player.step(input, cameraRig.yaw, nearbyColliders, this.world.cloudDeckY, dt);

      if (events.jumped) {
        this.audio.playJump();
        playerMesh.triggerJumpSquash(false);
        this.particles.spawnBurst(
          player.state.x,
          player.state.y + 0.1,
          player.state.z,
          events.slideJumped ? 0xffa73b : 0x38b6ff,
          events.slideJumped ? 14 : 8,
          events.slideJumped ? 6.0 : 4.2,
          0.35,
          0.75,
          8,
        );
      }
      if (events.doubleJumped) {
        this.audio.playDoubleJump();
        playerMesh.triggerJumpSquash(true);
        this.particles.spawnRing(player.state.x, player.state.y + 0.12, player.state.z, 0x38b6ff, 0.45, 3.1, 0.34, 0.3);
      }
      if (events.slideStarted) {
        this.audio.playSlide();
      }
      if (events.wallRunStarted) {
        this.audio.playWallAttach();
      }
      if (events.wallJumped) {
        this.audio.playWallJump();
        playerMesh.triggerJumpSquash(false);
      }
      if (events.dashed) {
        this.audio.playAirDash();
        playerMesh.triggerDashPose();
      }
      if (player.isDashing()) {
        this.particles.spawnDashStreak(player.state.x, player.state.y, player.state.z, player.dashDirX, player.dashDirZ);
      }
      if (events.landed) {
        this.audio.playLand(events.landingSpeed);
        playerMesh.triggerLandSquash(events.landingSpeed);
      }

      // Record last solid safe surface (skip crumbling tiles!) for instant 0.4s cloud-deck recovery
      if (
        player.state.grounded &&
        player.state.groundPlatformTag !== 'crumble' &&
        player.state.groundPlatformTag !== 'moving'
      ) {
        this.lastSafeX = player.state.x;
        this.lastSafeY = player.state.y + 1.2;
        this.lastSafeZ = player.state.z;
      }

      // Trigger seamless 0.4s cloud-deck dissolve if player drops below cloud layer
      if (events.fellOut) {
        this.triggerCloudDeckRespawn(player, playerMesh, callbacks.onToast);
      }
    }

    // 6. Jump Pads
    for (let i = 0; i < this.world.level.jumpPads.length; i++) {
      const pad = this.world.level.jumpPads[i];
      if (pad.cooldown > 0) continue;
      const distXZ = Math.hypot(player.state.x - pad.x, player.state.z - pad.z);
      const dy = player.state.y - pad.y;
      if (distXZ <= pad.radius && dy >= -0.6 && dy <= 1.45) {
        pad.cooldown = 0.32;
        player.applyJumpPad(pad.boostVy, pad.forwardBoost, pad.dirX, pad.dirZ);
        this.audio.playJumpPad();
        playerMesh.triggerJumpSquash(false);
        this.particles.spawnRing(pad.x, pad.y + 0.35, pad.z, 0x38b6ff, 0.85, 4.6, 0.44, 4.8);
        this.particles.spawnBurst(pad.x, pad.y + 0.5, pad.z, 0x38b6ff, 22, 9.2, 0.56, 1.05, 4);
      }
    }

    // 7. Open-World Shards (persist immediately on collection!)
    for (let i = 0; i < this.world.level.shards.length; i++) {
      const s = this.world.level.shards[i];
      if (s.collected) continue;
      const d = Math.hypot(
        player.state.x - s.x,
        player.state.y + 0.95 - s.mesh.position.y,
        player.state.z - s.z,
      );
      if (d <= 1.8) {
        s.collected = true;
        s.mesh.visible = false;
        this.audio.playShard(this.getCollectedShardCount() % 8);
        this.particles.spawnBurst(s.x, s.mesh.position.y, s.z, 0xffd15c, 12, 5.2, 0.42, 0.85, 4);
        this.save.updateOpenWorldSave((ow) => {
          if (!ow.collectedShards.includes(s.id)) ow.collectedShards.push(s.id);
        });
      }
    }

    // 8. World Challenges (Beacons, Relics, Sweep-Laser Drones, Timed Ring Trials)
    const chRes = this.world.challenges.update(
      player.state.x,
      player.state.y,
      player.state.z,
      player.invulnTimer > 0,
      elapsed,
      dt,
    );

    if (chRes.unlockedBeacon) {
      const b = chRes.unlockedBeacon;
      this.audio.playCheckpoint();
      this.particles.spawnRing(b.x, b.y + 0.4, b.z, 0x20e2c9, 0.8, 6.5, 0.6, 2.2);
      callbacks.onToast(`Fast-Travel Beacon Unlocked: ${b.name}! (Press M for Map)`, 3.2);
      this.save.updateOpenWorldSave((ow) => {
        if (!ow.unlockedBeacons.includes(b.id)) ow.unlockedBeacons.push(b.id);
      });
    }

    if (chRes.collectedRelic) {
      const r = chRes.collectedRelic;
      this.audio.playRelicCollect();
      this.particles.spawnBurst(r.x, r.y, r.z, 0xffd15c, 34, 11, 0.85, 1.2, 4);
      this.particles.spawnRing(r.x, r.y, r.z, 0xffd15c, 0.8, 7.0, 0.55, 0.5);
      const totalCollected = this.world.challenges.relics.filter((x) => x.collected).length;
      callbacks.onToast(
        `Core Relic Acquired: ${r.name} (${totalCollected}/${this.world.challenges.relics.length})`,
        3.5,
      );
      this.save.updateOpenWorldSave((ow) => {
        if (!ow.collectedRelics.includes(r.id)) ow.collectedRelics.push(r.id);
      });
    }

    if (chRes.droneHit) {
      player.invulnTimer = 1.0;
      player.state.vx = chRes.droneHit.knockX * 11.5;
      player.state.vz = chRes.droneHit.knockZ * 11.5;
      player.state.vy = Math.max(player.state.vy, 7.5);
      this.audio.playHurt();
      playerMesh.triggerDamageFlash();
      cameraRig.addShake(0.38, 0.18);
    }

    if (chRes.challengeStarted) {
      this.audio.playBoostGate();
      callbacks.onToast(`Trial Started: ${chRes.challengeStarted}!`, 2.2);
    }
    if (chRes.challengeRingPassed) {
      this.audio.playShard(this.world.challenges.activeRingIndex);
    }
    if (chRes.challengeCompleted) {
      const completedName = chRes.challengeCompleted;
      this.audio.playVictory();
      callbacks.onToast(`Trial Complete: ${completedName}!`, 3.2);
      const completedObj = this.world.challenges.timedChallenges.find((c) => c.name === completedName);
      if (completedObj) {
        this.save.updateOpenWorldSave((ow) => {
          if (!ow.completedChallenges.includes(completedObj.id)) {
            ow.completedChallenges.push(completedObj.id);
          }
        });
      }
    }
    if (chRes.challengeFailed) {
      this.audio.playHurt();
      callbacks.onToast(`Trial Time Up: ${chRes.challengeFailed}`, 2.0);
    }

    // 9. Optional Roaming World Sentinel Mini-Boss in Sentinel Crater (South)
    const boss = this.world.worldSentinel;
    const bossRes = boss.update(
      player.state.x,
      player.state.y,
      player.state.z,
      player.state.vy,
      player.invulnTimer > 0,
      elapsed,
      dt,
    );
    this.audio.setBossIntensity(boss.active && !boss.defeated ? 1 : 0);

    if (bossRes.shockwaveSpawned) this.audio.playShockwave();
    if (bossRes.hitCore) {
      const core = boss.getCoreWorldPosition();
      const outX = player.state.x - core.x;
      const outZ = player.state.z - core.z;
      const outLen = Math.max(0.1, Math.hypot(outX, outZ));
      player.state.vy = 18.0;
      player.state.vx = (outX / outLen) * 11.0;
      player.state.vz = (outZ / outLen) * 11.0;
      player.canDoubleJump = true;
      player.invulnTimer = 1.1;
      cameraRig.addShake(0.65, 0.32);

      if (bossRes.bossDefeatedNow) {
        callbacks.onSlowMo(1.0);
        this.audio.playBossShatter();
        this.particles.spawnBurst(core.x, core.y, core.z, 0xffa73b, 48, 16, 1.1, 1.8, 7);
        this.particles.spawnRing(core.x, core.y - 1.5, core.z, 0xffa73b, 1.0, 16.0, 0.85, 0.5);
        this.world.challenges.unlockSentinelRelic();
        this.save.updateOpenWorldSave((ow) => {
          ow.worldSentinelDefeated = true;
        });
        callbacks.onToast('WORLD SENTINEL SHATTERED — SENTINEL CRATER RELIC UNLOCKED!', 4.2);
      } else {
        this.audio.playBossHit();
        this.particles.spawnBurst(core.x, core.y, core.z, 0xffc857, 26, 10, 0.65, 1.2, 8);
        callbacks.onToast(`World Sentinel Core Hit! (${boss.hp} Remaining)`, 2.2);
      }
    }
    if (bossRes.playerDamaged) {
      player.invulnTimer = 1.05;
      player.state.vx = bossRes.knockX * 11.5;
      player.state.vz = bossRes.knockZ * 11.5;
      player.state.vy = Math.max(player.state.vy, 7.5);
      this.audio.playHurt();
      playerMesh.triggerDamageFlash();
      cameraRig.addShake(0.42, 0.2);
    }

    return {
      bossHud: boss.getHudState(),
      openWorldHud: this.buildOpenWorldHud(player, cameraRig.yaw),
      nearbyColliders,
    };
  }

  private buildOpenWorldHud(player: PlayerController, cameraYaw: number): OpenWorldHudState {
    const ch = this.world.challenges;
    const compassMarkers: Array<{ label: string; angle: number; color: string }> = [];

    // Add directional blips for uncollected Core Relics
    for (const r of ch.relics) {
      if (r.collected) continue;
      const angle = Math.atan2(r.x - player.state.x, -(r.z - player.state.z));
      compassMarkers.push({
        label: '◆',
        angle,
        color: r.lockedBySentinel ? '#ff5c6c' : '#ffd15c',
      });
    }

    return {
      active: true,
      regionName: this.getCurrentRegionName(player.state.x, player.state.z),
      relicsCollected: ch.relics.filter((r) => r.collected).length,
      totalRelics: ch.relics.length,
      beaconsUnlocked: ch.beacons.filter((b) => b.unlocked).length,
      totalBeacons: ch.beacons.length,
      gliding: this.lastGliding,
      inThermal: this.lastInThermal,
      onLaunchRail: this.lastOnRail,
      challengeActive: ch.activeChallenge !== null,
      challengeName: ch.activeChallenge?.name ?? '',
      challengeProgress: ch.activeChallenge
        ? `${this.world.challenges.activeRingIndex} / ${ch.activeChallenge.ringPositions.length}`
        : '',
      challengeTimeLeft: Math.max(0, ch.activeChallengeTimer),
      grappleTarget: this.lastReticle,
      playerYaw: cameraYaw,
      compassMarkers,
    };
  }
}
