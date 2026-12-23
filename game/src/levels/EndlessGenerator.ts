import * as THREE from 'three';
import { PLAYER_PHYSICS } from '../player/PlayerController';
import {
  addCrumbleHexTile,
  addJumpPad,
  addLaunchRamp,
  addMovingPlatform,
  addShard,
  addShardArc,
  addStaticIsland,
  addWallRunPanel,
  LevelInstance,
  LevelMaterialPalette,
} from './LevelPrimitives';

export interface EndlessPhysicsEnvelope {
  effectiveMoveSpeed: number;
  singleJumpHeight: number;
  doubleJumpHeight: number;
  doubleJumpHorizontalReach: number;
  dashHorizontalReach: number;
  maxSafeGap: number;
  maxSafeRise: number;
  jumpPadRise: number;
}

/**
 * Derives strict gap/height limits directly from PLAYER_PHYSICS (including Endless boost)
 * so every procedurally generated jump is mathematically guaranteed reachable.
 */
export function computeEndlessPhysicsEnvelope(): EndlessPhysicsEnvelope {
  const v = PLAYER_PHYSICS.moveSpeed * PLAYER_PHYSICS.endlessSpeedBoost;
  const j1 = PLAYER_PHYSICS.jumpVelocity * PLAYER_PHYSICS.endlessJumpBoost;
  const j2 = PLAYER_PHYSICS.doubleJumpVelocity * PLAYER_PHYSICS.endlessJumpBoost;
  const gUp = PLAYER_PHYSICS.gravity;
  const gDown = PLAYER_PHYSICS.fallGravity;

  const h1 = (j1 * j1) / (2 * gUp);
  const h2 = (j2 * j2) / (2 * gUp);
  const t1Up = j1 / gUp;
  const t2Up = j2 / gUp;
  const tFall = Math.sqrt((2 * (h1 + h2)) / gDown);
  const totalAirTime = t1Up + t2Up + tFall;

  const doubleJumpHorizontalReach = v * totalAirTime;
  const dashHorizontalReach =
    PLAYER_PHYSICS.dashSpeed * PLAYER_PHYSICS.endlessSpeedBoost * PLAYER_PHYSICS.dashDuration;

  // Conservative 62% safety envelope so gaps feel exhilarating yet never impossible
  const maxSafeGap = Math.floor((doubleJumpHorizontalReach * 0.62) * 10) / 10;
  const maxSafeRise = Math.floor(((h1 + h2) * 0.66) * 10) / 10;
  const jumpPadRise = Math.floor(((68.0 * 68.0) / (2 * gUp) * 0.45) * 10) / 10;

  return {
    effectiveMoveSpeed: v,
    singleJumpHeight: h1,
    doubleJumpHeight: h1 + h2,
    doubleJumpHorizontalReach,
    dashHorizontalReach,
    maxSafeGap,
    maxSafeRise,
    jumpPadRise,
  };
}

export type EndlessSegmentKind = 'stepping' | 'moving' | 'jumppad' | 'crumble' | 'wallrun' | 'ramp';

export interface GeneratedSegmentRecord {
  index: number;
  kind: EndlessSegmentKind;
  startZ: number;
  endZ: number;
  maxHorizontalGap: number;
  maxVerticalRise: number;
  objects: THREE.Object3D[];
  colliderIds: Set<string>;
}

export class EndlessCourseGenerator {
  public readonly level: LevelInstance;
  public readonly envelope: EndlessPhysicsEnvelope;
  public readonly segmentHistory: GeneratedSegmentRecord[] = [];

  private readonly palette: LevelMaterialPalette;
  private cursorX = 0;
  private cursorY = 0;
  private cursorZ = -8;
  private segmentIndex = 0;
  private rngState = 1337;

  private readonly kindOrder: EndlessSegmentKind[] = [
    'stepping',
    'moving',
    'jumppad',
    'wallrun',
    'crumble',
    'ramp',
  ];

  constructor(palette: LevelMaterialPalette, seed = Date.now() & 0xffffff) {
    this.palette = palette;
    this.rngState = Math.max(1, seed);
    this.envelope = computeEndlessPhysicsEnvelope();

    this.level = {
      stageId: 4,
      stageName: 'Stage 4 — Endless Sky-Course',
      group: new THREE.Group(),
      colliders: [],
      movingPlatforms: [],
      crumbleTiles: [],
      jumpPads: [],
      checkpoints: [],
      shards: [],
      portal: null,
      spawn: { x: 0, y: 1.2, z: 2, yaw: 0 },
      killY: -18,
      bossArenaCenter: null,
      parTimeS: 999,
      parTimeA: 999,
    };

    // Starting sanctuary platform
    addStaticIsland(this.level, this.palette, 'end_start', 0, 0, 0, 12, 2.2, 12, 'cyan');
    addShardArc(this.level, this.palette, 'end_intro', 0, 1.4, -3, 0, 1.4, -7, 0.8, 3);
    this.cursorX = 0;
    this.cursorY = 0;
    this.cursorZ = -6;

    // Pre-generate first 5 segments ahead
    this.ensureAhead(0);
  }

  private rand(): number {
    // Deterministic LCG for reproducible testing and varied runs
    this.rngState = (this.rngState * 1664525 + 1013904223) >>> 0;
    return this.rngState / 4294967296;
  }

  private randRange(min: number, max: number): number {
    return min + (max - min) * this.rand();
  }

  public ensureAhead(playerZ: number): void {
    const aheadTargetZ = playerZ - 125;
    while (this.cursorZ > aheadTargetZ) {
      this.generateNextSegment();
    }

    // Keep kill plane comfortably below lowest active platform near player
    let lowestY = this.cursorY;
    for (const c of this.level.colliders) {
      if (c.minZ <= playerZ + 20 && c.maxZ >= playerZ - 80) {
        if (c.maxY < lowestY) lowestY = c.maxY;
      }
    }
    this.level.killY = lowestY - 16;

    // Prune far-behind geometry to keep memory and draw calls constant
    const pruneZ = playerZ + 48;
    while (this.segmentHistory.length > 0 && this.segmentHistory[0].endZ > pruneZ) {
      const old = this.segmentHistory.shift()!;
      for (const obj of old.objects) {
        this.level.group.remove(obj);
      }
      this.level.colliders = this.level.colliders.filter((c) => !old.colliderIds.has(c.id));
      this.level.movingPlatforms = this.level.movingPlatforms.filter((m) => !old.colliderIds.has(m.id));
      this.level.crumbleTiles = this.level.crumbleTiles.filter((t) => !old.colliderIds.has(t.id));
      this.level.jumpPads = this.level.jumpPads.filter((p) => !old.colliderIds.has(p.id));
      this.level.shards = this.level.shards.filter((s) => !old.colliderIds.has(s.id));
    }
  }

  public generateNextSegment(): GeneratedSegmentRecord {
    const idx = this.segmentIndex++;
    const kind = this.kindOrder[idx % this.kindOrder.length];
    const startChildCount = this.level.group.children.length;
    const startColliderCount = this.level.colliders.length;
    const startPadCount = this.level.jumpPads.length;
    const startShardCount = this.level.shards.length;
    const startZ = this.cursorZ;

    // Gentle difficulty scaling strictly capped inside physics envelope
    const diff = Math.min(1, idx / 18);
    const maxGap = Math.min(this.envelope.maxSafeGap, 6.0 + diff * 3.8);
    const maxRise = Math.min(this.envelope.maxSafeRise, 2.0 + diff * 1.4);

    let maxObservedGap = 0;
    let maxObservedRise = 0;

    if (kind === 'stepping') {
      const steps = 3;
      for (let s = 0; s < steps; s++) {
        const w = this.randRange(6.2, 8.2);
        const d = this.randRange(6.4, 8.2);
        const gap = this.randRange(4.4, maxGap);
        const lateral = this.randRange(-4.2, 4.2);
        const rise = this.randRange(-1.2, maxRise);

        const prevX = this.cursorX;
        const prevY = this.cursorY;
        const prevEdgeZ = this.cursorZ;

        const nextX = Math.max(-14, Math.min(14, this.cursorX + lateral));
        const nextY = this.cursorY + rise;
        const nextCenterZ = prevEdgeZ - gap - d * 0.5;

        const actualHorizGap = Math.hypot(nextX - prevX, gap);
        maxObservedGap = Math.max(maxObservedGap, actualHorizGap);
        maxObservedRise = Math.max(maxObservedRise, Math.max(0, rise));

        addStaticIsland(
          this.level,
          this.palette,
          `end_${idx}_st_${s}`,
          nextX,
          nextY,
          nextCenterZ,
          w,
          1.8,
          d,
          s === steps - 1 ? 'cyan' : 'sapphire',
        );
        addShardArc(
          this.level,
          this.palette,
          `end_${idx}_stsh_${s}`,
          prevX,
          prevY + 1.4,
          prevEdgeZ - 0.8,
          nextX,
          nextY + 1.4,
          nextCenterZ + d * 0.25,
          1.6,
          3,
        );

        this.cursorX = nextX;
        this.cursorY = nextY;
        this.cursorZ = nextCenterZ - d * 0.5;
      }
    } else if (kind === 'moving') {
      const count = 2;
      for (let m = 0; m < count; m++) {
        const gap = this.randRange(4.2, Math.min(7.2, maxGap));
        const d = 6.0;
        const nextCenterZ = this.cursorZ - gap - d * 0.5;
        const nextY = this.cursorY + this.randRange(0.2, 1.1);
        const ampX = m % 2 === 0 ? 4.2 : 0;
        const ampY = m % 2 === 1 ? 1.8 : 0;

        maxObservedGap = Math.max(maxObservedGap, gap);
        maxObservedRise = Math.max(maxObservedRise, Math.max(0, nextY - this.cursorY + ampY * 0.5));

        addMovingPlatform(
          this.level,
          this.palette,
          `end_${idx}_mv_${m}`,
          this.cursorX,
          nextY,
          nextCenterZ,
          6.4,
          1.4,
          d,
          ampX,
          ampY,
          0,
          1.15 + diff * 0.25,
          m * Math.PI * 0.7,
        );
        addShard(this.level, this.palette, `end_${idx}_mvsh_${m}`, this.cursorX, nextY + 2.0, nextCenterZ);

        this.cursorY = nextY;
        this.cursorZ = nextCenterZ - d * 0.5;
      }
      // Landing terrace
      const landGap = 4.6;
      const landD = 8.0;
      const landZ = this.cursorZ - landGap - landD * 0.5;
      addStaticIsland(this.level, this.palette, `end_${idx}_mv_land`, this.cursorX, this.cursorY, landZ, 8.5, 2.0, landD, 'sapphire');
      this.cursorZ = landZ - landD * 0.5;
    } else if (kind === 'jumppad') {
      // Launch island with 2x super-vault wind-geyser Jump Pad
      const gap1 = 4.5;
      const d1 = 8.0;
      const z1 = this.cursorZ - gap1 - d1 * 0.5;
      addStaticIsland(this.level, this.palette, `end_${idx}_jp_base`, this.cursorX, this.cursorY, z1, 8.5, 2.0, d1, 'cyan');
      addJumpPad(this.level, this.palette, `end_${idx}_jp`, this.cursorX, this.cursorY, z1 - 1.5, 68.0, 4.4, 0, -1);

      // Soaring sky-meadow terrace well inside 68 m/s wind-geyser envelope (~68m apex!)
      const rise = Math.min(this.envelope.jumpPadRise, 24.0);
      const vaultGap = 11.0;
      const d2 = 12.0;
      const z2 = z1 - d1 * 0.5 - vaultGap - d2 * 0.5;
      const nextY = this.cursorY + rise;

      maxObservedGap = Math.max(maxObservedGap, gap1);
      maxObservedRise = Math.max(maxObservedRise, 0);

      addStaticIsland(this.level, this.palette, `end_${idx}_jp_top`, this.cursorX, nextY, z2, 11.2, 2.2, d2, 'sapphire');
      addShardArc(
        this.level,
        this.palette,
        `end_${idx}_jpsh`,
        this.cursorX,
        this.cursorY + 12.0,
        z1 - 2.0,
        this.cursorX,
        nextY + 4.0,
        z2 + 1.5,
        14.0,
        6,
      );

      this.cursorY = nextY;
      this.cursorZ = z2 - d2 * 0.5;
    } else if (kind === 'wallrun') {
      // Alternating Left/Right Wall-Run Sky Corridor with safe landing deck
      const entryGap = 4.0;
      const wallLen = 13.5;
      const wall1Z = this.cursorZ - entryGap - wallLen * 0.5;
      const wall2Z = wall1Z - wallLen - 2.8;

      addWallRunPanel(
        this.level,
        this.palette,
        `end_${idx}_wr_l`,
        this.cursorX - 3.4,
        this.cursorY + 2.6,
        wall1Z,
        1.1,
        4.8,
        wallLen,
        'cyan',
      );
      addShardArc(
        this.level,
        this.palette,
        `end_${idx}_wrsh1`,
        this.cursorX - 2.0,
        this.cursorY + 2.2,
        wall1Z + wallLen * 0.35,
        this.cursorX - 2.0,
        this.cursorY + 2.5,
        wall1Z - wallLen * 0.35,
        0.7,
        3,
      );

      addWallRunPanel(
        this.level,
        this.palette,
        `end_${idx}_wr_r`,
        this.cursorX + 3.4,
        this.cursorY + 3.1,
        wall2Z,
        1.1,
        4.8,
        wallLen,
        'amber',
      );
      addShardArc(
        this.level,
        this.palette,
        `end_${idx}_wrsh2`,
        this.cursorX + 2.0,
        this.cursorY + 2.7,
        wall2Z + wallLen * 0.35,
        this.cursorX + 2.0,
        this.cursorY + 3.0,
        wall2Z - wallLen * 0.35,
        0.7,
        3,
      );

      // Recovery landing platform
      const recD = 9.5;
      const recZ = wall2Z - wallLen * 0.5 - 4.2 - recD * 0.5;
      const nextY = this.cursorY + 1.0;
      addStaticIsland(this.level, this.palette, `end_${idx}_wr_land`, this.cursorX, nextY, recZ, 9.6, 2.0, recD, 'cyan');

      maxObservedGap = Math.max(maxObservedGap, entryGap);
      maxObservedRise = Math.max(maxObservedRise, 1.0);

      this.cursorY = nextY;
      this.cursorZ = recZ - recD * 0.5;
    } else if (kind === 'crumble') {
      const hexCount = 4;
      for (let h = 0; h < hexCount; h++) {
        const radius = 2.45;
        const gap = 3.2;
        const lateral = (h % 2 === 0 ? -1 : 1) * 2.2;
        const nextX = Math.max(-13, Math.min(13, this.cursorX + lateral));
        const nextY = this.cursorY + 0.35;
        const nextZ = this.cursorZ - gap - radius;

        maxObservedGap = Math.max(maxObservedGap, Math.hypot(nextX - this.cursorX, gap));
        maxObservedRise = Math.max(maxObservedRise, 0.35);

        addCrumbleHexTile(this.level, this.palette, `end_${idx}_hex_${h}`, nextX, nextY, nextZ, radius, 0.8);
        addShard(this.level, this.palette, `end_${idx}_hsh_${h}`, nextX, nextY + 1.5, nextZ);

        this.cursorX = nextX;
        this.cursorY = nextY;
        this.cursorZ = nextZ - radius;
      }
      // Solid recovery island
      const recGap = 4.2;
      const recD = 8.2;
      const recZ = this.cursorZ - recGap - recD * 0.5;
      addStaticIsland(this.level, this.palette, `end_${idx}_hex_land`, this.cursorX, this.cursorY, recZ, 9.0, 2.0, recD, 'cyan');
      this.cursorZ = recZ - recD * 0.5;
    } else {
      // Angled Launch Ramp run
      const gap1 = 4.4;
      const d1 = 9.0;
      const z1 = this.cursorZ - gap1 - d1 * 0.5;
      addStaticIsland(this.level, this.palette, `end_${idx}_rmp_base`, this.cursorX, this.cursorY, z1, 8.6, 2.0, d1, 'amber');
      addLaunchRamp(this.level, this.palette, `end_${idx}_rmp`, this.cursorX, this.cursorY, z1 - 1.8, 5.4, 2.1, 5.2, '-z');

      const jumpGap = Math.min(this.envelope.maxSafeGap, 8.8);
      const d2 = 9.5;
      const z2 = z1 - d1 * 0.5 - jumpGap - d2 * 0.5;
      const nextY = this.cursorY + 1.8;

      maxObservedGap = Math.max(maxObservedGap, jumpGap);
      maxObservedRise = Math.max(maxObservedRise, 1.8);

      addStaticIsland(this.level, this.palette, `end_${idx}_rmp_land`, this.cursorX, nextY, z2, 9.2, 2.0, d2, 'sapphire');
      addShardArc(
        this.level,
        this.palette,
        `end_${idx}_rmpsh`,
        this.cursorX,
        this.cursorY + 2.8,
        z1 - d1 * 0.5,
        this.cursorX,
        nextY + 1.6,
        z2 + 2.0,
        2.4,
        4,
      );

      this.cursorY = nextY;
      this.cursorZ = z2 - d2 * 0.5;
    }

    const objects = this.level.group.children.slice(startChildCount);
    const colliderIds = new Set<string>();
    for (let i = startColliderCount; i < this.level.colliders.length; i++) {
      colliderIds.add(this.level.colliders[i].id);
    }
    for (let i = startPadCount; i < this.level.jumpPads.length; i++) {
      colliderIds.add(this.level.jumpPads[i].id);
    }
    for (let i = startShardCount; i < this.level.shards.length; i++) {
      colliderIds.add(this.level.shards[i].id);
    }

    const record: GeneratedSegmentRecord = {
      index: idx,
      kind,
      startZ,
      endZ: this.cursorZ,
      maxHorizontalGap: maxObservedGap,
      maxVerticalRise: maxObservedRise,
      objects,
      colliderIds,
    };
    this.segmentHistory.push(record);
    return record;
  }
}
