import { describe, expect, it, beforeEach } from 'vitest';
import {
  createBoxCollider,
  createRampCollider,
  PlatformCollider,
  raycastDown,
} from '../engine/Physics';
import { InputSnapshot } from '../engine/InputManager';
import { PLAYER_PHYSICS, PlayerController } from '../player/PlayerController';
import { buildStage1, buildStage2, buildStage3 } from '../levels/CampaignStages';
import {
  LevelMaterialPalette,
  setPortalLocked,
  updateLevelDynamics,
} from '../levels/LevelPrimitives';
import { AegisSentinel } from '../boss/AegisSentinel';
import {
  computeEndlessPhysicsEnvelope,
  EndlessCourseGenerator,
} from '../levels/EndlessGenerator';
import { SaveManager } from '../save/SaveManager';
import * as THREE from 'three';
import { AudioEngine } from '../audio/AudioEngine';
import { SpatialGrid } from '../openworld/SpatialGrid';
import { buildSkyArchipelago } from '../openworld/ArchipelagoBuilder';
import { TraversalSystems } from '../openworld/TraversalSystems';
import { CourseStorage, validateAndSanitizeCourse } from '../racebuilder/CourseStorage';
import { GhostPlayer, GhostRecorder, evaluateGhostAtTime } from '../racebuilder/GhostSystem';
import { RaceBuilderManager } from '../racebuilder/RaceBuilderManager';
import { intersectSegmentDisc } from '../racebuilder/RaceController';
import { createShowcaseCourses } from '../racebuilder/ShowcaseCourses';
import { WINGSUIT_CONSTANTS, WingsuitPhysics } from '../racebuilder/WingsuitPhysics';

function emptyInput(overrides: Partial<InputSnapshot> = {}): InputSnapshot {
  return {
    moveX: 0,
    moveZ: 0,
    lookDeltaX: 0,
    lookDeltaY: 0,
    jumpPressed: false,
    jumpHeld: false,
    dashPressed: false,
    slidePressed: false,
    slideHeld: false,
    respawnPressed: false,
    pausePressed: false,
    ...overrides,
  };
}

describe('Skyforge3D Core 3D Platforming Physics', () => {
  it('supports ~110ms coyote time after walking off a platform edge', () => {
    const player = new PlayerController();
    const ground: PlatformCollider[] = [createBoxCollider('p1', 0, -1, 0, 4, 2, 4)];
    player.setSpawn(0, 0.01, 0);
    player.respawn();

    // Land firmly on platform
    player.step(emptyInput(), 0, ground, -20, 1 / 60);
    expect(player.state.grounded).toBe(true);

    // Move beyond edge so player is airborne
    player.state.x = 5.0;
    for (let i = 0; i < 4; i++) {
      // ~66ms airborne (inside 110ms coyote window)
      player.step(emptyInput(), 0, ground, -20, 1 / 60);
    }
    expect(player.state.grounded).toBe(false);
    expect(player.coyoteTimer).toBeGreaterThan(0);

    // Jump should still trigger a normal coyote jump (not spend double jump!)
    const ev = player.step(emptyInput({ jumpPressed: true, jumpHeld: true }), 0, ground, -20, 1 / 60);
    expect(ev.jumped).toBe(true);
    expect(ev.doubleJumped).toBe(false);
    expect(player.canDoubleJump).toBe(true);
  });

  it('supports ~120ms jump buffering right before landing', () => {
    const player = new PlayerController();
    const ground: PlatformCollider[] = [createBoxCollider('p1', 0, -1, 0, 10, 2, 10)];
    player.setSpawn(0, 0.55, 0);
    player.respawn();
    player.canDoubleJump = false; // ensure jump comes from buffered ground landing
    player.state.vy = -10;

    // Press jump while still ~0.55m in air (~55ms before touching ground)
    const midAir = player.step(emptyInput({ jumpPressed: true, jumpHeld: true }), 0, ground, -20, 1 / 60);
    expect(midAir.jumped).toBe(false);
    expect(player.jumpBufferTimer).toBeGreaterThan(0);

    // Step until player touches ground and immediately springs upward
    let jumpedOnLanding = false;
    for (let i = 0; i < 6; i++) {
      const ev = player.step(emptyInput({ jumpHeld: true }), 0, ground, -20, 1 / 60);
      if (ev.jumped) {
        jumpedOnLanding = true;
        break;
      }
    }
    expect(jumpedOnLanding).toBe(true);
    expect(player.state.vy).toBeGreaterThan(8);
  });

  it('executes double jump once mid-air and resets on landing', () => {
    const player = new PlayerController();
    const ground: PlatformCollider[] = [createBoxCollider('p1', 0, -1, 0, 12, 2, 12)];
    player.setSpawn(0, 0.01, 0);
    player.respawn();
    player.step(emptyInput(), 0, ground, -20, 1 / 60);

    // First jump
    const j1 = player.step(emptyInput({ jumpPressed: true, jumpHeld: true }), 0, ground, -20, 1 / 60);
    expect(j1.jumped).toBe(true);
    expect(player.canDoubleJump).toBe(true);

    // Step several frames airborne
    for (let i = 0; i < 10; i++) {
      player.step(emptyInput({ jumpHeld: true }), 0, ground, -20, 1 / 60);
    }

    // Mid-air double jump
    const j2 = player.step(emptyInput({ jumpPressed: true, jumpHeld: true }), 0, ground, -20, 1 / 60);
    expect(j2.doubleJumped).toBe(true);
    expect(player.canDoubleJump).toBe(false);

    // Third jump attempt mid-air must NOT fire
    const j3 = player.step(emptyInput({ jumpPressed: true, jumpHeld: true }), 0, ground, -20, 1 / 60);
    expect(j3.jumped).toBe(false);
    expect(j3.doubleJumped).toBe(false);
  });

  it('executes directional Air Dash with cooldown recovery', () => {
    const player = new PlayerController();
    const ground: PlatformCollider[] = [createBoxCollider('p1', 0, -1, 0, 40, 2, 40)];
    player.setSpawn(0, 0.01, 0);
    player.respawn();
    player.step(emptyInput(), 0, ground, -20, 1 / 60);

    const dashEv = player.step(emptyInput({ moveZ: 1, dashPressed: true }), 0, ground, -20, 1 / 60);
    expect(dashEv.dashed).toBe(true);
    expect(player.isDashing()).toBe(true);
    expect(player.getDashCooldownProgress()).toBeLessThan(0.1);
    expect(Math.hypot(player.state.vx, player.state.vz)).toBeGreaterThan(24);

    // Cannot dash again while on cooldown
    const blockedEv = player.step(emptyInput({ moveZ: 1, dashPressed: true }), 0, ground, -20, 1 / 60);
    expect(blockedEv.dashed).toBe(false);

    // Advance past dashCooldown (1.15s)
    for (let i = 0; i < 80; i++) {
      player.step(emptyInput(), 0, ground, -20, 1 / 60);
    }
    expect(player.getDashCooldownProgress()).toBe(1);
  });

  it('carries player smoothly with moving platform velocity inheritance', () => {
    const player = new PlayerController();
    const mv = createBoxCollider('mv1', 0, -1, 0, 6, 2, 6, 'moving');
    const platforms = [mv];
    player.setSpawn(0, 0.01, 0);
    player.respawn();

    // Establish grounded contact
    player.step(emptyInput(), 0, platforms, -20, 1 / 60);
    expect(player.state.grounded).toBe(true);
    expect(player.state.groundPlatformId).toBe('mv1');

    // Move platform +0.15m in X and +0.04m in Y each frame for 20 frames
    for (let i = 0; i < 20; i++) {
      const dx = 0.15;
      const dy = 0.04;
      mv.minX += dx;
      mv.maxX += dx;
      mv.minY += dy;
      mv.maxY += dy;
      mv.cx += dx;
      mv.frameDeltaX = dx;
      mv.frameDeltaY = dy;
      mv.frameDeltaZ = 0;

      player.step(emptyInput(), 0, platforms, -20, 1 / 60);
    }

    expect(player.state.grounded).toBe(true);
    expect(player.state.x).toBeCloseTo(3.0, 2);
    expect(player.state.y).toBeCloseTo(0.8, 2);
  });

  it('raycasts downward accurately onto ramps and islands for landing shadow ring', () => {
    const ramp = createRampCollider('r1', 0, 0, 0, 6, 3, 6, '-z');
    // At z = 0 (midpoint of -3..+3), ramp surface Y should be 1.5
    const hit = raycastDown(0, 6, 0, 20, [ramp]);
    expect(hit).not.toBeNull();
    expect(hit!.y).toBeCloseTo(1.5, 2);
    expect(hit!.distance).toBeCloseTo(4.5, 2);
  });

  it('triggers power slide with speed burst, lowered height, and slide-jump momentum boost', () => {
    const player = new PlayerController();
    const ground: PlatformCollider[] = [createBoxCollider('p1', 0, -1, 0, 60, 2, 60)];
    player.setSpawn(0, 0.01, 0);
    player.respawn();

    // Build running speed forward (-Z)
    for (let i = 0; i < 20; i++) {
      player.step(emptyInput({ moveZ: 1 }), 0, ground, -20, 1 / 60);
    }
    expect(player.state.grounded).toBe(true);

    // Initiate slide
    const slideEv = player.step(
      emptyInput({ moveZ: 1, slidePressed: true, slideHeld: true }),
      0,
      ground,
      -20,
      1 / 60,
    );
    expect(slideEv.slideStarted).toBe(true);
    expect(player.isSliding()).toBe(true);
    expect(player.state.height).toBeCloseTo(PLAYER_PHYSICS.slideHeight, 2);
    expect(Math.hypot(player.state.vx, player.state.vz)).toBeGreaterThan(17);

    // Slide-Jump cancels slide into high-momentum long jump
    const sjEv = player.step(
      emptyInput({ moveZ: 1, slideHeld: true, jumpPressed: true, jumpHeld: true }),
      0,
      ground,
      -20,
      1 / 60,
    );
    expect(sjEv.slideJumped).toBe(true);
    expect(player.isSliding()).toBe(false);
    expect(player.state.height).toBeCloseTo(PLAYER_PHYSICS.height, 2);
    expect(player.state.vy).toBeGreaterThan(13.5);
    expect(Math.hypot(player.state.vx, player.state.vz)).toBeGreaterThan(14);
  });

  it('attaches to wall panels for low-gravity wall running, refreshes double jump, and wall-jumps diagonally', () => {
    const player = new PlayerController();
    // Vertical wall panel on player's left (X = -2..-1, Y = 0..6, Z = -20..0)
    const wall = createBoxCollider('wall_l', -1.5, 3, -10, 1.0, 6.0, 20.0, 'wall');
    const platforms: PlatformCollider[] = [wall];

    // Place player airborne right beside the +X face of the wall (-1.0) moving forward (-Z)
    player.setSpawn(-0.45, 2.5, -2);
    player.respawn();
    player.canDoubleJump = false;
    player.state.vz = -11.5;
    player.state.vy = 1.0;

    const attachEv = player.step(emptyInput({ moveZ: 1 }), 0, platforms, -20, 1 / 60);
    expect(attachEv.wallRunStarted).toBe(true);
    expect(player.isWallRunning()).toBe(true);
    expect(player.canDoubleJump).toBe(true); // Refreshed on wall attach!
    expect(player.wallNormalX).toBe(1);

    // Step 20 frames along wall — player maintains brisk forward speed with minimal drop
    const yStart = player.state.y;
    for (let i = 0; i < 20; i++) {
      player.step(emptyInput({ moveZ: 1 }), 0, platforms, -20, 1 / 60);
    }
    expect(player.isWallRunning()).toBe(true);
    expect(player.state.y).toBeGreaterThan(yStart - 0.6);

    // Press Space to Wall-Jump diagonally away from wall (+X normal and -Z forward)
    const wjEv = player.step(emptyInput({ moveZ: 1, jumpPressed: true, jumpHeld: true }), 0, platforms, -20, 1 / 60);
    expect(wjEv.wallJumped).toBe(true);
    expect(player.isWallRunning()).toBe(false);
    expect(player.state.vx).toBeGreaterThan(9);
    expect(player.state.vy).toBeGreaterThan(13);
  });

  it('launches players to full uncut sky-vault height on jump pads even when Space is not held', () => {
    const palette = new LevelMaterialPalette();
    const s1 = buildStage1(palette);
    const s2 = buildStage2(palette);
    const s3 = buildStage3(palette);

    // All course/tower jump pads should be >= 66 m/s; boss arena pads >= 44 m/s
    for (const pad of [...s1.jumpPads, ...s2.jumpPads]) {
      expect(pad.boostVy).toBeGreaterThanOrEqual(66.0);
    }
    for (const pad of s3.jumpPads) {
      expect(pad.boostVy).toBeGreaterThanOrEqual(44.0);
    }

    // Simulate actual physics flight after hitting a 68 m/s jump pad WITHOUT holding Space
    const player = new PlayerController();
    const ground: PlatformCollider[] = [createBoxCollider('p1', 0, -1, 0, 20, 2, 20)];
    player.setSpawn(0, 0.01, 0);
    player.respawn();
    player.applyJumpPad(68.0, 0, 0, -1);

    let peakY = 0;
    for (let i = 0; i < 150; i++) {
      player.step(emptyInput({ jumpHeld: false }), 0, ground, -20, 1 / 60);
      if (player.state.y > peakY) peakY = player.state.y;
    }

    // Uncut apex for vy=68, g=34 is ~68m (previously bugged to ~8m when jumpHeld=false!)
    expect(peakY).toBeGreaterThan(60);
  });
});

describe('Stage 3 Boss Arena & Aegis Sentinel Flow', () => {
  it('keeps Exit Portal locked until 3 core hits shatter the Aegis Sentinel', () => {
    const palette = new LevelMaterialPalette();
    const stage3 = buildStage3(palette);
    expect(stage3.portal).not.toBeNull();
    expect(stage3.portal!.locked).toBe(true);
    expect(stage3.bossArenaCenter).not.toBeNull();

    const c = stage3.bossArenaCenter!;
    const boss = new AegisSentinel(c.x, c.y, c.z, c.radius);

    // Step player into arena to activate boss
    boss.update(c.x, c.y, c.z + 10, 0, false, 0.5, 1 / 60);
    expect(boss.active).toBe(true);
    expect(boss.hp).toBe(3);

    // Hit 1
    const core1 = boss.getCoreWorldPosition();
    const res1 = boss.update(core1.x, core1.y - 0.5, core1.z, -5, false, 1.0, 1 / 60);
    expect(res1.hitCore).toBe(true);
    expect(res1.bossDefeatedNow).toBe(false);
    expect(boss.hp).toBe(2);
    expect(stage3.portal!.locked).toBe(true);

    // Advance past 1.15s boss hit invuln
    for (let i = 0; i < 80; i++) {
      boss.update(c.x, c.y, c.z + 14, 0, true, 1.5 + i / 60, 1 / 60);
    }

    // Hit 2
    const core2 = boss.getCoreWorldPosition();
    const res2 = boss.update(core2.x, core2.y - 0.5, core2.z, -5, false, 3.0, 1 / 60);
    expect(res2.hitCore).toBe(true);
    expect(res2.bossDefeatedNow).toBe(false);
    expect(boss.hp).toBe(1);
    expect(stage3.portal!.locked).toBe(true);

    for (let i = 0; i < 80; i++) {
      boss.update(c.x, c.y, c.z + 14, 0, true, 3.5 + i / 60, 1 / 60);
    }

    // Hit 3 — Shatters Sentinel & unlocks Exit Portal
    const core3 = boss.getCoreWorldPosition();
    const res3 = boss.update(core3.x, core3.y - 0.5, core3.z, -5, false, 5.0, 1 / 60);
    expect(res3.hitCore).toBe(true);
    expect(res3.bossDefeatedNow).toBe(true);
    expect(boss.defeated).toBe(true);
    setPortalLocked(stage3.portal!, false);
    expect(stage3.portal!.locked).toBe(false);
  });

  it('drops crumbling hex tiles after 0.8s and regenerates them cleanly', () => {
    const palette = new LevelMaterialPalette();
    const stage3 = buildStage3(palette);
    const tile = stage3.crumbleTiles[0];
    expect(tile.state).toBe('solid');
    expect(tile.collider.active).toBe(true);

    // Touch tile
    updateLevelDynamics(stage3, 0.1, 0.1, tile.id);
    expect(tile.state).toBe('shaking');

    // Advance 0.85s -> tile drops
    for (let i = 0; i < 9; i++) {
      updateLevelDynamics(stage3, 0.2 + i * 0.1, 0.1, null);
    }
    expect(tile.state).toBe('fallen');
    expect(tile.collider.active).toBe(false);

    // Advance 3.1s -> tile regenerates
    for (let i = 0; i < 32; i++) {
      updateLevelDynamics(stage3, 2.0 + i * 0.1, 0.1, null);
    }
    expect(tile.state).toBe('solid');
    expect(tile.collider.active).toBe(true);
  });
});

describe('Stage 4 Endless Mode Unlock, Physics Verification & Persistence', () => {
  beforeEach(() => {
    // Provide minimal in-memory localStorage mock for Node test environment
    const store = new Map<string, string>();
    Object.defineProperty(globalThis, 'window', {
      value: {},
      configurable: true,
    });
    Object.defineProperty(globalThis, 'localStorage', {
      value: {
        getItem: (k: string) => store.get(k) ?? null,
        setItem: (k: string, v: string) => store.set(k, v),
        removeItem: (k: string) => store.delete(k),
        clear: () => store.clear(),
      },
      configurable: true,
    });
  });

  it('unlocks Endless Mode after clearing Stage 3 and persists Top 10 best distances', () => {
    const save1 = new SaveManager();
    expect(save1.isEndlessAvailable()).toBe(false);

    const clearRes = save1.recordStageClear(3, 68.5, 14, 15, 'S');
    expect(clearRes.unlockedEndlessNow).toBe(true);
    expect(save1.isEndlessAvailable()).toBe(true);

    // Record several runs and verify descending Top 10 sorting + reload persistence
    save1.recordEndlessRun(180, 12, 4);
    save1.recordEndlessRun(425, 31, 9);
    save1.recordEndlessRun(290, 20, 6);

    const saveReloaded = new SaveManager();
    expect(saveReloaded.isEndlessAvailable()).toBe(true);
    expect(saveReloaded.getBestEndlessDistance()).toBe(425);
    expect(saveReloaded.getData().endlessLeaderboard.map((r) => r.distance)).toEqual([425, 290, 180]);
  });

  it('guarantees zero impossible jumps across 40 generated Endless segments', () => {
    const palette = new LevelMaterialPalette();
    const env = computeEndlessPhysicsEnvelope();
    const gen = new EndlessCourseGenerator(palette, 424242);

    // Max absolute reach with double jump + air dash
    const absoluteReach = env.doubleJumpHorizontalReach + env.dashHorizontalReach;
    expect(env.maxSafeGap).toBeLessThan(absoluteReach * 0.6);
    expect(env.maxSafeRise).toBeLessThan(env.doubleJumpHeight * 0.75);

    for (let i = 0; i < 40; i++) {
      const seg = gen.generateNextSegment();
      // Every non-jump-pad horizontal gap & rise must stay well inside player capability
      expect(seg.maxHorizontalGap).toBeLessThanOrEqual(env.maxSafeGap + 2.5);
      expect(seg.maxVerticalRise).toBeLessThanOrEqual(env.maxSafeRise + 0.1);
    }

    // Verify player physics constants match endless boost assumptions
    expect(PLAYER_PHYSICS.coyoteTime).toBeCloseTo(0.11, 2);
    expect(PLAYER_PHYSICS.jumpBufferTime).toBeCloseTo(0.12, 2);
  });
});

describe('Open World — Sky Archipelago Architecture & Traversal', () => {
  it('indexes colliders in 32-unit SpatialGrid cells and queries only nearby geometry', () => {
    const grid = new SpatialGrid(32);
    const hub = createBoxCollider('hub', 0, 0, 0, 20, 2, 20);
    const east = createBoxCollider('east', 350, 0, 0, 20, 2, 20);
    const north = createBoxCollider('north', 0, 0, -350, 20, 2, 20);
    grid.insertAll([hub, east, north]);

    const nearHub = grid.queryArea(0, 0, 24);
    expect(nearHub).toContain(hub);
    expect(nearHub).not.toContain(east);
    expect(nearHub).not.toContain(north);

    // Moving collider updates cell index cleanly
    east.minX = -5;
    east.maxX = 5;
    grid.update(east);
    expect(grid.queryArea(0, 0, 24)).toContain(east);
  });

  it('builds all 5 interconnected Archipelago zones, beacons, relics, rails, and World Sentinel', () => {
    const palette = new LevelMaterialPalette();
    const arch = buildSkyArchipelago(palette);

    expect(arch.regions.map((r) => r.id)).toEqual(['hub', 'east', 'north', 'west', 'south']);
    expect(arch.challenges.beacons.length).toBe(5);
    expect(arch.challenges.beacons.find((b) => b.id === 'hub')?.unlocked).toBe(true);
    expect(arch.challenges.relics.length).toBe(5);
    expect(arch.challenges.shrine).not.toBeNull();
    expect(arch.traversal.boostRails.length).toBeGreaterThanOrEqual(8);
    expect(arch.traversal.thermals.length).toBeGreaterThanOrEqual(8);
    expect(arch.traversal.grappleAnchors.length).toBeGreaterThanOrEqual(4);
    expect(arch.challenges.drones.length).toBeGreaterThanOrEqual(2);
    expect(arch.challenges.timedChallenges.length).toBe(3);
    expect(arch.grid.getTotalIndexed()).toBe(arch.level.colliders.length);
  });

  it('supports Energy Glider, Thermal Updrafts, Boost Rails, and Aerial Grapple Anchors', () => {
    const trav = new TraversalSystems();
    const player = new PlayerController();
    player.setSpawn(0, 30, 0);
    player.respawn();
    player.state.vy = -12;

    // 1. Energy Glider activates when holding Space mid-air and limits sink speed
    for (let i = 0; i < 30; i++) {
      trav.update(player, emptyInput({ jumpHeld: true, moveZ: 1 }), 0, null, i / 60, 1 / 60);
    }
    expect(trav.gliding).toBe(true);
    expect(player.state.vy).toBeGreaterThan(-4.0);

    // 2. Thermal Updraft lifts a gliding player strongly upward
    trav.addThermal('th1', 0, 0, 80, 0, 10, 52);
    player.state.x = 0;
    player.state.z = 0;
    player.state.y = 20;
    player.state.vy = -2;
    const thRes = trav.update(player, emptyInput({ jumpHeld: true }), 0, null, 1.0, 1 / 60);
    expect(thRes.inThermal).toBe(true);
    expect(player.state.vy).toBeGreaterThan(-2);

    // 3. Aerial Grapple Anchor locks on within range and slingshots player
    trav.addGrappleAnchor('gr1', 0, 34, -18);
    const grRes = trav.update(player, emptyInput({ grapplePressed: true }), 0, null, 1.1, 1 / 60);
    expect(grRes.grappleJustFired).toBe(true);
    expect(grRes.activeGrappleTarget).not.toBeNull();
    expect(player.state.vz).toBeLessThan(-10);

    // 4. Boost Gate Launch Rail engages on entry and propels player smoothly along spline
    trav.reset();
    trav.addBoostRail('r1', 'Test Rail', [
      [50, 10, 0],
      [90, 22, 0],
      [130, 10, 0],
    ]);
    player.state.x = 50;
    player.state.y = 9.2;
    player.state.z = 0;
    const railRes = trav.update(player, emptyInput(), 0, null, 2.0, 1 / 60);
    expect(railRes.railJustEntered).toBe(true);
    expect(railRes.onLaunchRail).toBe(true);
    expect(player.state.vx).toBeGreaterThan(30);
  });
});

describe('Race Builder, Wingsuit Flight & Ghost Time-Trials', () => {
  it('converts dive speed into swoop lift, clamps ±38° bank roll, and applies Boost Ring surges', () => {
    const ws = new WingsuitPhysics();
    const player = new PlayerController();
    player.setSpawn(0, 120, 0);
    player.respawn();
    player.dashCooldownTimer = 1.0;

    ws.enter(player, 0, 24, -0.1);
    const startSpeed = ws.airspeed;

    // Dive steeply for 1.5s (moveZ = +1 pitches nose down)
    for (let i = 0; i < 90; i++) {
      ws.step(player, emptyInput({ moveZ: 1 }), 0, 0.24, 1 / 60, { steerWithCamera: false });
    }
    const diveSpeed = ws.airspeed;
    expect(diveSpeed).toBeGreaterThan(startSpeed + 12);
    expect(player.state.vy).toBeLessThan(-5);

    // Pull up sharply (moveZ = -1) -> converts stored dive speed into upward swoop lift!
    let peakVy = -Infinity;
    for (let i = 0; i < 45; i++) {
      ws.step(player, emptyInput({ moveZ: -1 }), 0, 0.24, 1 / 60, { steerWithCamera: false });
      peakVy = Math.max(peakVy, player.state.vy);
    }
    expect(peakVy).toBeGreaterThan(10);

    // Bank hard right -> visual roll stays strictly clamped within ±38°
    for (let i = 0; i < 60; i++) {
      ws.step(player, emptyInput({ moveX: 1 }), 0, 0.24, 1 / 60, { steerWithCamera: false });
    }
    expect(Math.abs(ws.bankRoll)).toBeGreaterThan(0.35);
    expect(Math.abs(ws.bankRoll)).toBeLessThanOrEqual(WINGSUIT_CONSTANTS.maxBankRollRad + 0.001);

    // Boost Ring surge spikes airspeed and recharges Air Dash immediately
    const beforeBoost = ws.airspeed;
    ws.applyBoostRingSurge(player);
    expect(ws.airspeed).toBeGreaterThan(beforeBoost);
    expect(player.dashCooldownTimer).toBe(0);
  });

  it('detects swept segment-vs-disc ring passes at 60+ m/s without tunneling', () => {
    const ringCenter = new THREE.Vector3(0, 40, -50);
    const ringNormal = new THREE.Vector3(0, 0, -1);
    const ringRadius = 6.4;

    // 60 m/s dive moves 1.5+ units in a single frame right through the ring plane
    const prev = new THREE.Vector3(1.2, 42.0, -48.2);
    const curr = new THREE.Vector3(1.5, 41.2, -52.5);
    expect(intersectSegmentDisc(prev, curr, ringCenter, ringNormal, ringRadius)).toBe(true);

    // Grazing inside opening still counts
    const prevEdge = new THREE.Vector3(5.8, 40.0, -48.5);
    const currEdge = new THREE.Vector3(5.8, 40.0, -51.5);
    expect(intersectSegmentDisc(prevEdge, currEdge, ringCenter, ringNormal, ringRadius)).toBe(true);

    // Flying wide outside radius does not register
    const prevMiss = new THREE.Vector3(11.0, 40.0, -48.0);
    const currMiss = new THREE.Vector3(11.0, 40.0, -52.0);
    expect(intersectSegmentDisc(prevMiss, currMiss, ringCenter, ringNormal, ringRadius)).toBe(false);
  });

  it('records 25 Hz ghosts, interpolates smoothly via slerp, and fades near the camera', () => {
    const rec = new GhostRecorder();
    rec.start();

    const qStart = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, 0, 0));
    const qEnd = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, Math.PI / 2, 0));
    const qCur = new THREE.Quaternion();

    for (let i = 0; i <= 60; i++) {
      const t = i / 60;
      qCur.slerpQuaternions(qStart, qEnd, t);
      rec.recordStep(t, t * 40, 20 + t * 10, -t * 60, qCur, 1, 1 / 60);
    }
    const ghost = rec.finish(1.0, 40, 30, -60, qEnd, 1);
    expect(ghost.sampleRateHz).toBe(25);
    expect(ghost.frames.length / 9).toBeGreaterThanOrEqual(24);

    // Mid-run interpolation at t = 0.5s
    const pos = new THREE.Vector3();
    const quat = new THREE.Quaternion();
    const res = evaluateGhostAtTime(ghost, 0.5, pos, quat);
    expect(res.finished).toBe(false);
    expect(pos.x).toBeCloseTo(20, 0);
    expect(pos.y).toBeCloseTo(25, 0);
    expect(pos.z).toBeCloseTo(-30, 0);

    // Proximity camera fade: fades down toward 0.08 when within 3.5 units of camera
    const player = new GhostPlayer();
    player.load(ghost);
    const closeCam = new THREE.Vector3(20.5, 25.5, -30.5);
    for (let i = 0; i < 40; i++) {
      player.update(0.5, closeCam, 1 / 60);
    }
    expect(player.getCurrentOpacity()).toBeLessThanOrEqual(0.14);

    const farCam = new THREE.Vector3(20, 25, -10);
    for (let i = 0; i < 40; i++) {
      player.update(0.5, farCam, 1 / 60);
    }
    expect(player.getCurrentOpacity()).toBeGreaterThan(0.45);
  });

  it('loads 3 Showcase courses, persists PB/Top 5/ghost, and validates Export/Import JSON', () => {
    const storage = new CourseStorage(createShowcaseCourses());
    const all = storage.getAllCourses();
    expect(all.filter((c) => c.isShowcase).length).toBe(3);
    expect(all.map((c) => c.name)).toEqual(
      expect.arrayContaining(['Nexus Dive', 'Glacial Slalom', 'Archipelago Circuit']),
    );

    // Record run result and verify PB + Top 5 sorting
    const dummyGhost = { sampleRateHz: 25, totalTimeSec: 22.4, frames: [0, 0, 0, 0, 0, 0, 0, 1000, 1] };
    const r1 = storage.recordRunResult('showcase_nexus_dive', 28.5, [5, 10, 15, 20, 24, 27], dummyGhost);
    expect(r1.isNewPb).toBe(true);
    const r2 = storage.recordRunResult('showcase_nexus_dive', 22.4, [4, 8, 12, 16, 19, 21], dummyGhost);
    expect(r2.isNewPb).toBe(true);
    expect(r2.pbDelta).toBeCloseTo(-6.1, 2);
    expect(r2.course?.topRuns[0].timeSec).toBeCloseTo(22.4, 2);
    expect(r2.course?.pbGhost?.totalTimeSec).toBeCloseTo(22.4, 2);

    // Export and re-import creates a sanitized custom course copy
    const code = storage.exportCourseCode('showcase_nexus_dive');
    expect(code).not.toBeNull();
    const imp = storage.importCourseCode(code!);
    expect(imp.ok).toBe(true);
    if (imp.ok) {
      expect(imp.course.isShowcase).toBe(false);
      expect(imp.course.rings.length).toBe(6);
    }

    // Reject malformed / empty-ring payloads safely
    expect(storage.importCourseCode('{bad json').ok).toBe(false);
    expect(validateAndSanitizeCourse({ start: { x: 0, y: 0, z: 0 }, finish: { x: 0, y: 0, z: 10 }, rings: [] })).toBeNull();
  });

  it('supports placing 5+ rings, auto-aligning, deleting, undoing, and validating test runs in RaceBuilderManager', () => {
    const storage = new CourseStorage(createShowcaseCourses());
    const audio = new AudioEngine();
    const builder = new RaceBuilderManager(storage, audio);

    builder.enter({ playerPos: new THREE.Vector3(0, 40, 0), cameraYaw: 0, createNew: true });
    expect(builder.canTestRun()).toBe(false);

    // Place 6 rings along a sweeping dive arc
    builder.selectSlot(2);
    for (let i = 1; i <= 6; i++) {
      builder.placeCurrentPieceAt(new THREE.Vector3(i * 12, 40 - i * 4, -i * 28));
    }
    expect(builder.getDraftCourse().rings.length).toBe(6);
    expect(builder.canTestRun()).toBe(true);

    // Align all rings along Catmull-Rom spline tangent (G)
    const alignMsg = builder.alignAllRings();
    expect(alignMsg).toContain('Aligned 6 rings');

    // Undo restores previous snapshot cleanly
    builder.placeCurrentPieceAt(new THREE.Vector3(90, 12, -200));
    expect(builder.getDraftCourse().rings.length).toBe(7);
    expect(builder.undo()).toBe('Undid last edit');
    expect(builder.getDraftCourse().rings.length).toBe(6);

    // Save custom course persists to CourseStorage
    const saved = builder.updateCourseMetaAndSave('Emerald Ridge Run', 'wingsuit');
    expect(storage.getCourse(saved.id)?.name).toBe('Emerald Ridge Run');
    expect(storage.getCourse(saved.id)?.rings.length).toBe(6);
  });
});

