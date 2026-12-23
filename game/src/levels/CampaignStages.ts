import * as THREE from 'three';
import {
  addCheckpoint,
  addCrumbleHexTile,
  addCylinderIsland,
  addExitPortal,
  addJumpPad,
  addLaunchRamp,
  addMovingPlatform,
  addShard,
  addShardArc,
  addStaticIsland,
  addWallRunPanel,
  createBeveledIslandMesh,
  LevelInstance,
  LevelMaterialPalette,
} from './LevelPrimitives';

export interface TitleShowcase {
  group: THREE.Group;
  center: THREE.Vector3;
  update: (elapsed: number) => void;
}

export function buildTitleShowcase(palette: LevelMaterialPalette): TitleShowcase {
  const group = new THREE.Group();
  const center = new THREE.Vector3(0, 1.5, 0);

  // Main beveled hero island
  const mainIsland = createBeveledIslandMesh(13, 2.4, 13, palette, 'sapphire');
  mainIsland.position.set(0, -1.2, 0);
  group.add(mainIsland);

  // Glowing archway centerpiece
  const arch = new THREE.Mesh(new THREE.TorusGeometry(3.4, 0.26, 12, 42), palette.cyanRim);
  arch.position.set(0, 3.4, -2.5);
  group.add(arch);

  const innerCrystal = new THREE.Mesh(new THREE.OctahedronGeometry(1.15, 0), palette.shardMat);
  innerCrystal.position.set(0, 3.6, -2.5);
  group.add(innerCrystal);

  // Surrounding orbiting mini sky-islands and amber shards
  const orbitIslands: THREE.Object3D[] = [];
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    const dist = 10.5 + (i % 2) * 2.5;
    const mini = createBeveledIslandMesh(
      3.4,
      1.1,
      3.4,
      palette,
      i % 3 === 0 ? 'amber' : 'cyan',
    );
    mini.position.set(Math.cos(a) * dist, -0.4 + (i % 3) * 1.4, Math.sin(a) * dist);
    group.add(mini);
    orbitIslands.push(mini);
  }

  return {
    group,
    center,
    update: (elapsed: number) => {
      innerCrystal.rotation.y = elapsed * 1.4;
      innerCrystal.rotation.x = Math.sin(elapsed * 1.2) * 0.25;
      innerCrystal.position.y = 3.6 + Math.sin(elapsed * 2.0) * 0.35;
      arch.rotation.z = elapsed * 0.35;
      for (let i = 0; i < orbitIslands.length; i++) {
        orbitIslands[i].position.y = -0.4 + (i % 3) * 1.4 + Math.sin(elapsed * 1.5 + i * 1.1) * 0.4;
      }
    },
  };
}

function createEmptyLevel(
  stageId: 1 | 2 | 3,
  stageName: string,
  parTimeS: number,
  parTimeA: number,
): LevelInstance {
  return {
    stageId,
    stageName,
    group: new THREE.Group(),
    colliders: [],
    movingPlatforms: [],
    crumbleTiles: [],
    jumpPads: [],
    checkpoints: [],
    shards: [],
    portal: null,
    spawn: { x: 0, y: 1.5, z: 0, yaw: 0 },
    killY: -18,
    bossArenaCenter: null,
    parTimeS,
    parTimeA,
  };
}

/**
 * Stage 1 — Sapphire Courtyard
 * Wide floating sky-islands, angled launch ramps, shard trails guiding jump arcs,
 * glowing wall-run panels, high-vault cyan Jump Pads, and checkpoint beacons.
 */
export function buildStage1(palette: LevelMaterialPalette): LevelInstance {
  const lvl = createEmptyLevel(1, 'Stage 1 — Sapphire Courtyard', 42, 65);
  lvl.spawn = { x: 0, y: 1.2, z: 2, yaw: 0 };
  lvl.killY = -16;

  // Starting plaza
  addStaticIsland(lvl, palette, 's1_start', 0, 0, 0, 12, 2.2, 12, 'sapphire');
  addShardArc(lvl, palette, 's1_intro', 0, 1.3, -4, 0, 1.3, -10, 1.4, 3);

  // Island 2 with angled launch ramp (great for slide-jump!)
  addStaticIsland(lvl, palette, 's1_isl2', 0, 0.5, -16, 10, 2.0, 11, 'sapphire');
  addLaunchRamp(lvl, palette, 's1_ramp1', 0, 0.5, -19.8, 5.4, 2.1, 5.2, '-z');
  addShardArc(lvl, palette, 's1_arc1', 0, 3.2, -23.5, 0, 3.4, -31.5, 2.2, 4);

  // Island 3 — First Checkpoint & Wall-Run Shortcut Option
  addStaticIsland(lvl, palette, 's1_isl3', 0, 2.2, -37, 11, 2.2, 11, 'cyan');
  addCheckpoint(lvl, palette, 's1_cp1', 1, 0, 2.2, -37);

  // Diagonal stepping islands + glowing Wall-Run Panel along left flank for kinetic express route
  addWallRunPanel(lvl, palette, 's1_wall1', -5.2, 5.4, -52.5, 1.1, 4.6, 17.5, 'cyan');
  addShardArc(lvl, palette, 's1_wall_sh', -3.6, 4.8, -45.5, -3.6, 5.2, -59.5, 1.0, 4);

  addStaticIsland(lvl, palette, 's1_step1', 7.5, 3.0, -47, 7.5, 1.8, 7.5, 'sapphire');
  addShardArc(lvl, palette, 's1_arc2', 2.5, 3.6, -42, 7.0, 4.2, -46.5, 1.6, 3);

  addStaticIsland(lvl, palette, 's1_step2', 14, 4.0, -58, 7.5, 1.8, 7.5, 'sapphire');
  addShardArc(lvl, palette, 's1_arc3', 9.5, 4.5, -51, 13.5, 5.3, -57, 1.8, 3);

  // High-Vault Jump Pad Terrace (both stepping route & wall-run express connect here!)
  addStaticIsland(lvl, palette, 's1_pad_isl', 6.5, 4.5, -71, 15, 2.2, 10, 'cyan');
  addJumpPad(lvl, palette, 's1_pad1', 6.5, 4.5, -73.2, 68.0, 4.2, -0.2, -0.98);
  addShardArc(lvl, palette, 's1_pad_arc', 6.0, 18.0, -76, 2.0, 32.0, -86, 16.0, 6);

  // Upper Sky-Meadow Terrace + Checkpoint 2 (soaring 24m climb!)
  addStaticIsland(lvl, palette, 's1_upper1', 2, 28.5, -94, 13, 2.4, 14, 'sapphire');
  addCheckpoint(lvl, palette, 's1_cp2', 2, 2, 28.5, -91.5);
  addLaunchRamp(lvl, palette, 's1_ramp2', 2, 28.5, -98.8, 5.4, 2.2, 5.2, '-z');

  // Final super-vault speedway into Summit Meadow Courtyard
  addStaticIsland(lvl, palette, 's1_final_hop', 0, 30.2, -112, 9.5, 1.8, 10.0, 'amber');
  addShardArc(lvl, palette, 's1_arc4', 1.5, 31.6, -102, 0, 31.8, -110, 2.2, 4);

  addJumpPad(lvl, palette, 's1_pad2', 0, 30.2, -114.8, 66.0, 4.5, 0, -1);
  addShardArc(lvl, palette, 's1_arc5', 0, 44.0, -118, 0, 56.0, -130, 14.0, 5);

  // Summit Exit Meadow
  addCylinderIsland(lvl, palette, 's1_goal_plaza', 0, 52.0, -139, 11.0, 2.6, 'normal', 'cyan');
  addExitPortal(lvl, palette, 0, 52.0, -144.0, false);

  return lvl;
}

/**
 * Stage 2 — Kinetic Spires
 * Horizontally and vertically moving sky-platforms, vibrating Crumbling Hex Tiles,
 * alternating Wall-Run Panels, sky-vaulting chained jump-pad climbs, and staggered checkpoints.
 */
export function buildStage2(palette: LevelMaterialPalette): LevelInstance {
  const lvl = createEmptyLevel(2, 'Stage 2 — Kinetic Spires', 56, 85);
  lvl.spawn = { x: 0, y: 1.2, z: 2, yaw: 0 };
  lvl.killY = -18;

  // Start platform
  addStaticIsland(lvl, palette, 's2_start', 0, 0, 0, 11, 2.2, 11, 'sapphire');

  // Section 1: Horizontal moving sky-platforms
  addMovingPlatform(lvl, palette, 's2_mv1', 0, 0.5, -13, 6.2, 1.4, 5.6, 5.5, 0, 0, 1.15, 0);
  addShard(lvl, palette, 's2_sh1', 0, 2.2, -13);
  addMovingPlatform(lvl, palette, 's2_mv2', 0, 1.2, -25, 6.2, 1.4, 5.6, 5.5, 0, 0, 1.15, Math.PI);
  addShard(lvl, palette, 's2_sh2', 0, 2.9, -25);

  // Checkpoint 1 Island
  addStaticIsland(lvl, palette, 's2_cp1_isl', 0, 1.8, -37, 10, 2.2, 10, 'cyan');
  addCheckpoint(lvl, palette, 's2_cp1', 1, 0, 1.8, -37);

  // Section 2: Vibrating Crumbling Hex Tile Run + Side Wall-Run Panels
  addWallRunPanel(lvl, palette, 's2_wall_l', -5.4, 5.2, -52.0, 1.1, 4.6, 14.0, 'cyan');
  addWallRunPanel(lvl, palette, 's2_wall_r', 5.4, 5.8, -66.5, 1.1, 4.6, 14.0, 'amber');

  const hexCoords: Array<[number, number, number]> = [
    [-2.5, 2.0, -47],
    [2.5, 2.3, -53],
    [-2.0, 2.6, -59.5],
    [2.0, 3.0, -66],
    [0, 3.2, -72.5],
  ];
  hexCoords.forEach(([hx, hy, hz], idx) => {
    addCrumbleHexTile(lvl, palette, `s2_hex_${idx}`, hx, hy, hz, 2.45, 0.8);
    addShard(lvl, palette, `s2_hex_sh_${idx}`, hx, hy + 1.5, hz);
  });

  // Checkpoint 2 + Vertical Moving Lift Spire
  addStaticIsland(lvl, palette, 's2_cp2_isl', 0, 3.4, -83, 10.5, 2.2, 10.5, 'sapphire');
  addCheckpoint(lvl, palette, 's2_cp2', 2, 0, 3.4, -82);

  addMovingPlatform(lvl, palette, 's2_lift1', 0, 7.2, -95.5, 6.5, 1.5, 6.5, 0, 4.0, 0, 1.05, -Math.PI / 2);
  addShardArc(lvl, palette, 's2_lift_sh', 0, 6.0, -92, 0, 11.8, -99, 1.5, 4);

  // Super-Vault Jump-Pad Spire Chain (2x launch strength!)
  addStaticIsland(lvl, palette, 's2_spire1', 0, 11.0, -108, 9.5, 2.0, 9.5, 'cyan');
  addJumpPad(lvl, palette, 's2_pad1', 0, 11.0, -110.2, 70.0, 4.2, 0.25, -0.97);
  addShardArc(lvl, palette, 's2_chain1', 0, 26.0, -114, 7, 42.0, -124, 16.0, 5);

  addStaticIsland(lvl, palette, 's2_spire2', 7, 38.0, -130, 10.5, 2.0, 10.5, 'cyan');
  addJumpPad(lvl, palette, 's2_pad2', 7, 38.0, -132.2, 70.0, 4.2, -0.25, -0.97);
  addShardArc(lvl, palette, 's2_chain2', 6.5, 53.0, -136, 0, 69.0, -146, 16.0, 5);

  // Checkpoint 3 — Sky Crown Approach
  addStaticIsland(lvl, palette, 's2_cp3_isl', 0, 64.0, -153, 11.5, 2.2, 11.5, 'sapphire');
  addCheckpoint(lvl, palette, 's2_cp3', 3, 0, 64.0, -152);

  // Final kinetic bridge: crumbling hexes + moving shuttle
  addCrumbleHexTile(lvl, palette, 's2_fin_hex1', 0, 64.2, -162.5, 2.5, 0.8);
  addShard(lvl, palette, 's2_fin_sh1', 0, 65.9, -162.5);
  addMovingPlatform(lvl, palette, 's2_fin_mv', 0, 64.7, -172.5, 6.5, 1.4, 5.8, 4.5, 0, 0, 1.25, 0.4);
  addShard(lvl, palette, 's2_fin_sh2', 0, 66.5, -172.5);
  addCrumbleHexTile(lvl, palette, 's2_fin_hex2', 0, 65.1, -182.5, 2.5, 0.8);
  addShard(lvl, palette, 's2_fin_sh3', 0, 66.9, -182.5);

  // Goal Spire Sanctuary
  addCylinderIsland(lvl, palette, 's2_goal', 0, 65.5, -196, 10.0, 2.8, 'normal', 'cyan');
  addExitPortal(lvl, palette, 0, 65.5, -200.5, false);

  return lvl;
}

/**
 * Stage 3 — Citadel Gauntlet & Boss Arena
 * High-speed obstacle course (ramps, wall-run panels, crumbling hexes, moving spires, 2x jump pads)
 * leading into the circular Boss Arena guarded by the Aegis Sentinel.
 */
export function buildStage3(palette: LevelMaterialPalette): LevelInstance {
  const lvl = createEmptyLevel(3, 'Stage 3 — Citadel Gauntlet', 75, 110);
  lvl.spawn = { x: 0, y: 1.2, z: 2, yaw: 0 };
  lvl.killY = -18;

  // Gauntlet Launch Deck
  addStaticIsland(lvl, palette, 's3_start', 0, 0, 0, 11, 2.2, 12, 'sapphire');
  addLaunchRamp(lvl, palette, 's3_ramp1', 0, 0, -4.5, 5.6, 2.2, 5.5, '-z');
  addShardArc(lvl, palette, 's3_arc1', 0, 3.0, -8.5, 0, 3.4, -17.5, 2.2, 4);

  // High-speed crumbling hex runway flanked by dual glowing wall-run panels
  addStaticIsland(lvl, palette, 's3_isl2', 0, 1.8, -22, 9, 2.0, 8, 'amber');
  addWallRunPanel(lvl, palette, 's3_wall_l', -5.4, 5.2, -35.5, 1.1, 4.8, 16.0, 'cyan');
  addWallRunPanel(lvl, palette, 's3_wall_r', 5.4, 5.6, -42.5, 1.1, 4.8, 16.0, 'amber');

  addCrumbleHexTile(lvl, palette, 's3_hex1', -2.2, 2.2, -30.5, 2.4, 0.8);
  addShard(lvl, palette, 's3_sh1', -2.2, 3.8, -30.5);
  addCrumbleHexTile(lvl, palette, 's3_hex2', 2.2, 2.6, -37.5, 2.4, 0.8);
  addShard(lvl, palette, 's3_sh2', 2.2, 4.2, -37.5);
  addCrumbleHexTile(lvl, palette, 's3_hex3', 0, 3.0, -44.5, 2.5, 0.8);
  addShard(lvl, palette, 's3_sh3', 0, 4.6, -44.5);

  // Checkpoint 1 + Moving Kinetic Crossing
  addStaticIsland(lvl, palette, 's3_cp1_isl', 0, 3.4, -55, 10, 2.2, 10, 'cyan');
  addCheckpoint(lvl, palette, 's3_cp1', 1, 0, 3.4, -54.5);

  addMovingPlatform(lvl, palette, 's3_mv1', 0, 4.0, -67.5, 6.2, 1.4, 5.8, 5.8, 0, 0, 1.35, 0);
  addShard(lvl, palette, 's3_sh4', 0, 5.7, -67.5);
  addMovingPlatform(lvl, palette, 's3_mv2', 0, 6.5, -80, 6.2, 1.4, 5.8, 0, 2.8, 0, 1.2, 0.8);
  addShard(lvl, palette, 's3_sh5', 0, 8.6, -80);

  // Gauntlet Super Jump-Pad Vault up to Boss Threshold (2x launch power!)
  addStaticIsland(lvl, palette, 's3_vault_isl', 0, 8.2, -93, 9.5, 2.2, 9.5, 'sapphire');
  addJumpPad(lvl, palette, 's3_pad_vault', 0, 8.2, -95.2, 70.0, 4.5, 0, -1);
  addShardArc(lvl, palette, 's3_vault_arc', 0, 24.0, -99, 0, 40.0, -112, 16.0, 6);

  // Arena Entry Checkpoint (Right outside Boss Arena)
  addStaticIsland(lvl, palette, 's3_arena_gate', 0, 36.0, -119, 12.5, 2.4, 12.5, 'cyan');
  addCheckpoint(lvl, palette, 's3_cp_boss', 2, 0, 36.0, -119);

  // Bridge into Boss Arena
  addStaticIsland(lvl, palette, 's3_bridge', 0, 36.0, -130, 6.6, 1.6, 11.5, 'amber');

  // Grand Circular Boss Arena (radius 22m)
  const arenaX = 0;
  const arenaY = 36.0;
  const arenaZ = -157;
  const arenaRadius = 22;
  addCylinderIsland(lvl, palette, 's3_boss_arena', arenaX, arenaY, arenaZ, arenaRadius, 3.2, 'arena', 'sapphire');
  lvl.bossArenaCenter = { x: arenaX, y: arenaY, z: arenaZ, radius: arenaRadius };

  // Four 2x-strength wind-geyser Jump Pads ringing the Boss Arena for massive dive-slams onto the Sentinel's top core
  const padDist = 15.2;
  const padDirs: Array<[number, number]> = [
    [0, -1],
    [0, 1],
    [-1, 0],
    [1, 0],
  ];
  const padOffsets: Array<[number, number]> = [
    [0, padDist],
    [0, -padDist],
    [padDist, 0],
    [-padDist, 0],
  ];
  padOffsets.forEach(([ox, oz], idx) => {
    const [dx, dz] = padDirs[idx];
    addJumpPad(
      lvl,
      palette,
      `s3_arena_pad_${idx}`,
      arenaX + ox,
      arenaY,
      arenaZ + oz,
      66.0,
      5.2,
      dx,
      dz,
    );
    addShard(lvl, palette, `s3_arena_sh_${idx}`, arenaX + ox * 0.65, arenaY + 14.0, arenaZ + oz * 0.65);
  });

  // Locked Exit Portal on the far rim of the Boss Arena (stays red/locked until Sentinel is shattered!)
  addExitPortal(lvl, palette, arenaX, arenaY, arenaZ - (arenaRadius - 3.2), true);

  return lvl;
}
