import * as THREE from 'three';
import { AegisSentinel } from '../boss/AegisSentinel';
import {
  addCrumbleHexTile,
  addCylinderIsland,
  addJumpPad,
  addLaunchRamp,
  addMovingPlatform,
  addShard,
  addShardArc,
  addStaticIsland,
  addWallRunPanel,
  LevelInstance,
  LevelMaterialPalette,
} from '../levels/LevelPrimitives';
import { SpatialGrid } from './SpatialGrid';
import { TraversalSystems } from './TraversalSystems';
import { RegionId, WorldChallenges } from './WorldChallenges';

export interface RegionInfo {
  id: RegionId;
  name: string;
  centerX: number;
  centerZ: number;
  radius: number;
  detailGroup: THREE.Group;
}

export interface WindmillRotator {
  mesh: THREE.Object3D;
  speed: number;
}

export interface ArchipelagoWorld {
  level: LevelInstance;
  grid: SpatialGrid;
  traversal: TraversalSystems;
  challenges: WorldChallenges;
  regions: RegionInfo[];
  windmills: WindmillRotator[];
  worldSentinel: AegisSentinel;
  cloudDeckMesh: THREE.Mesh;
  cloudDeckY: number;
}

/**
 * Builds the interconnected ~1,200 x 1,200 Sky Archipelago open world with 5 distinct landmarks:
 *  1. Sapphire Nexus (Central Hub)
 *  2. Kinetic Windmills (East)
 *  3. Glacial Spire (North)
 *  4. Sunken Monoliths (West)
 *  5. Sentinel Crater (South)
 * Uses THREE.InstancedMesh for decorative rocks/crystals/foliage and region LOD groups.
 */
export function buildSkyArchipelago(palette: LevelMaterialPalette): ArchipelagoWorld {
  const level: LevelInstance = {
    stageId: 1,
    stageName: 'Open World — Sky Archipelago',
    group: new THREE.Group(),
    colliders: [],
    movingPlatforms: [],
    crumbleTiles: [],
    jumpPads: [],
    checkpoints: [],
    shards: [],
    portal: null,
    spawn: { x: 0, y: 2.0, z: 16, yaw: 0 },
    killY: -44,
    bossArenaCenter: null,
    parTimeS: 999,
    parTimeA: 999,
  };

  const traversal = new TraversalSystems();
  const challenges = new WorldChallenges();
  const windmills: WindmillRotator[] = [];
  const regions: RegionInfo[] = [];

  const makeRegion = (id: RegionId, name: string, cx: number, cz: number, radius: number): RegionInfo => {
    const detailGroup = new THREE.Group();
    level.group.add(detailGroup);
    const info: RegionInfo = { id, name, centerX: cx, centerZ: cz, radius, detailGroup };
    regions.push(info);
    return info;
  };

  const hubReg = makeRegion('hub', 'Sapphire Nexus', 0, 0, 145);
  const eastReg = makeRegion('east', 'Kinetic Windmills', 330, 0, 210);
  const northReg = makeRegion('north', 'Glacial Spire', 0, -330, 210);
  const westReg = makeRegion('west', 'Sunken Monoliths', -330, 0, 210);
  const southReg = makeRegion('south', 'Sentinel Crater', 0, 330, 210);

  // =========================================================================
  // 1. SAPPHIRE NEXUS (Central Hub at 0, 0, 0)
  // =========================================================================
  addCylinderIsland(level, palette, 'ow_hub_main', 0, 0, 0, 34, 4.2, 'normal', 'sapphire');
  challenges.buildRelicShrine(0, 0, 0);
  challenges.addBeacon('hub', 'Sapphire Nexus', 13, 0, 14, true);

  // 4 cardinal launch terraces radiating from Hub
  addStaticIsland(level, palette, 'ow_hub_n', 0, 1.0, -48, 16, 2.2, 18, 'cyan');
  addStaticIsland(level, palette, 'ow_hub_e', 48, 1.0, 0, 18, 2.2, 16, 'cyan');
  addStaticIsland(level, palette, 'ow_hub_w', -48, 1.0, 0, 18, 2.2, 16, 'cyan');
  addStaticIsland(level, palette, 'ow_hub_s', 0, 1.0, 48, 16, 2.2, 18, 'cyan');

  // High sky-crown island floating directly above the Hub (reachable via Hub Jump Pad / Thermal + Glider!)
  addJumpPad(level, palette, 'ow_hub_pad', 14, 0, -14, 68.0, 2.0, -0.7, 0.7);
  traversal.addThermal('ow_th_hub', -16, -8, 52, -16, 7.5, 52);
  addCylinderIsland(level, palette, 'ow_hub_crown', 0, 42, -8, 12, 2.6, 'normal', 'amber');
  challenges.addRelic('relic_hub', 'hub', 'Nexus Sky Crown', 0, 45.2, -8, false);
  addShardArc(level, palette, 'ow_sh_hub_crown', 12, 14, -12, 0, 45, -8, 14, 5);

  // 4 Bidirectional Boost Gate Launch Rails radiating to each major island zone!
  traversal.addBoostRail('rail_hub_east', 'East Windmill Express', [
    [56, 4.5, 0],
    [115, 28, -10],
    [178, 34, 8],
    [232, 12, 0],
  ]);
  traversal.addBoostRail('rail_east_hub', 'Return to Nexus (East)', [
    [234, 8, -16],
    [168, 32, -26],
    [102, 24, -18],
    [42, 6, -12],
  ]);

  traversal.addBoostRail('rail_hub_north', 'Glacial Spire Express', [
    [0, 4.5, -56],
    [-12, 28, -118],
    [10, 36, -178],
    [0, 12, -234],
  ]);
  traversal.addBoostRail('rail_north_hub', 'Return to Nexus (North)', [
    [16, 8, -234],
    [24, 34, -168],
    [18, 24, -104],
    [12, 6, -42],
  ]);

  traversal.addBoostRail('rail_hub_west', 'Sunken Monoliths Express', [
    [-56, 4.5, 0],
    [-118, 26, 12],
    [-180, 30, -10],
    [-234, 12, 0],
  ]);
  traversal.addBoostRail('rail_west_hub', 'Return to Nexus (West)', [
    [-234, 8, 16],
    [-168, 30, 26],
    [-104, 24, 18],
    [-42, 6, 12],
  ]);

  traversal.addBoostRail('rail_hub_south', 'Sentinel Crater Express', [
    [0, 4.5, 56],
    [12, 26, 118],
    [-10, 30, 178],
    [0, 12, 234],
  ]);
  traversal.addBoostRail('rail_south_hub', 'Return to Nexus (South)', [
    [-16, 8, 234],
    [-24, 30, 168],
    [-18, 24, 104],
    [-12, 6, 42],
  ]);

  // Stepping sky-islands & Thermals between Hub and regions for gliding/parkour exploration without rails
  addStaticIsland(level, palette, 'ow_mid_e', 142, 6, 22, 16, 2.2, 16, 'sapphire');
  traversal.addThermal('ow_th_mid_e', 188, -12, 54, 18, 7.5, 50);
  addStaticIsland(level, palette, 'ow_mid_n', -22, 6, -142, 16, 2.2, 16, 'sapphire');
  traversal.addThermal('ow_th_mid_n', -18, -12, 56, -188, 7.5, 50);
  addStaticIsland(level, palette, 'ow_mid_w', -142, 6, -22, 16, 2.2, 16, 'sapphire');
  traversal.addThermal('ow_th_mid_w', -188, -12, 54, -18, 7.5, 50);
  addStaticIsland(level, palette, 'ow_mid_s', 22, 6, 142, 16, 2.2, 16, 'sapphire');
  traversal.addThermal('ow_th_mid_s', 18, -12, 54, 188, 7.5, 50);

  // =========================================================================
  // 2. KINETIC WINDMILLS (East: x = +240 .. +440)
  // =========================================================================
  addCylinderIsland(level, palette, 'ow_east_entry', 252, 4, 0, 22, 3.2, 'normal', 'cyan');
  challenges.addBeacon('east', 'Kinetic Windmills', 252, 4, 12, false);

  // Giant slowly rotating neon/gold windmill rings (visible across the whole sky!)
  const buildWindmillLandmark = (wx: number, wy: number, wz: number, radius: number, speed: number): void => {
    const g = new THREE.Group();
    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(radius, 0.9, 10, 36),
      palette.cyanRim,
    );
    g.add(ring);
    for (let b = 0; b < 4; b++) {
      const blade = new THREE.Mesh(
        new THREE.BoxGeometry(radius * 1.9, 1.1, 0.7),
        b % 2 === 0 ? palette.amberRim : palette.wood,
      );
      blade.rotation.z = (b * Math.PI) / 4;
      g.add(blade);
    }
    g.position.set(wx, wy, wz);
    g.rotation.y = Math.PI / 2;
    level.group.add(g);
    windmills.push({ mesh: g, speed });
  };

  buildWindmillLandmark(318, 36, -26, 22, 0.32);
  buildWindmillLandmark(366, 48, 28, 26, -0.26);
  buildWindmillLandmark(412, 62, 0, 20, 0.38);

  // Moving gondola platforms + chained jump pads + vertical wind-tunnel updrafts
  addMovingPlatform(level, palette, 'ow_east_gond1', 286, 8, -4, 10, 1.8, 10, 0, 0, 16, 0.85, 0);
  addMovingPlatform(level, palette, 'ow_east_gond2', 316, 16, 6, 10, 1.8, 10, 0, 9, 0, 0.95, 1.1);
  addStaticIsland(level, palette, 'ow_east_mid', 348, 22, 0, 18, 2.4, 18, 'sapphire');
  addJumpPad(level, palette, 'ow_east_pad1', 352, 22, 0, 68.0, 5.0, 1, 0);
  traversal.addThermal('ow_th_east1', 302, -6, 66, 26, 8.0, 54);
  traversal.addThermal('ow_th_east2', 376, 8, 86, -20, 8.5, 56);

  // Windmill Summit Platform & East Core Relic
  addCylinderIsland(level, palette, 'ow_east_summit', 404, 48, 0, 18, 3.0, 'normal', 'amber');
  challenges.addRelic('relic_east', 'east', 'Windmill Gale Relic', 404, 51.2, 0, false);
  addShardArc(level, palette, 'ow_sh_east', 274, 12, 0, 344, 26, 0, 10, 6);
  addShardArc(level, palette, 'ow_sh_east_hi', 356, 36, 0, 400, 52, 0, 14, 5);

  // Timed Challenge 1: East Windmill Glide Rush
  challenges.addTimedChallenge(
    'ch_east_glide',
    'Windmill Glide Rush',
    'east',
    [252, 4, -14],
    [
      [278, 18, -14],
      [304, 30, 8],
      [338, 36, -6],
      [372, 44, 10],
      [404, 54, 0],
    ],
    24,
  );

  // =========================================================================
  // 3. GLACIAL SPIRE (North: z = -240 .. -460, vertical mountain up to y = 104)
  // =========================================================================
  const snowCapMat = new THREE.MeshStandardMaterial({ color: 0xeef8ff, roughness: 0.65 });
  const iceCrystalMat = new THREE.MeshStandardMaterial({
    color: 0x8ef5ff,
    emissive: 0x22c8e8,
    emissiveIntensity: 1.1,
    roughness: 0.18,
  });

  addCylinderIsland(level, palette, 'ow_north_base', 0, 4, -254, 24, 3.4, 'normal', 'cyan');
  challenges.addBeacon('north', 'Glacial Spire', -12, 4, -254, false);

  // Dramatic tall alpine mountain core visible across the whole archipelago!
  const mountainCore = new THREE.Mesh(
    new THREE.ConeGeometry(42, 118, 8),
    new THREE.MeshStandardMaterial({ color: 0x768594, roughness: 0.84 }),
  );
  mountainCore.position.set(0, 46, -348);
  level.group.add(mountainCore);

  const mountainSnow = new THREE.Mesh(new THREE.ConeGeometry(22, 54, 8), snowCapMat);
  mountainSnow.position.set(0, 82, -348);
  level.group.add(mountainSnow);

  // Switchback climbing ledges, crumbling hex tiles, wall-run panels, and dash gaps up the Spire!
  addLaunchRamp(level, palette, 'ow_n_ramp1', 0, 4, -274, 7, 3.2, 8, '-z');
  addStaticIsland(level, palette, 'ow_n_ledge1', -24, 14, -296, 16, 2.2, 16, 'cyan');
  addCrumbleHexTile(level, palette, 'ow_n_hex1', -38, 17, -314, 3.2, 0.9);
  addCrumbleHexTile(level, palette, 'ow_n_hex2', -44, 21, -328, 3.2, 0.9);
  addCrumbleHexTile(level, palette, 'ow_n_hex3', -38, 25, -342, 3.2, 0.9);
  addStaticIsland(level, palette, 'ow_n_ledge2', -24, 28, -366, 16, 2.4, 16, 'sapphire');
  addJumpPad(level, palette, 'ow_n_pad1', -24, 28, -370, 68.0, 4.5, 0.5, -0.5);

  // Mid-mountain wall-run + thermal updraft route
  addStaticIsland(level, palette, 'ow_n_ledge3', 28, 56, -378, 18, 2.4, 16, 'cyan');
  addWallRunPanel(level, palette, 'ow_n_wall1', 42, 62, -352, 1.4, 6.0, 22, 'cyan');
  addStaticIsland(level, palette, 'ow_n_ledge4', 32, 66, -322, 16, 2.4, 16, 'amber');
  addJumpPad(level, palette, 'ow_n_pad2', 32, 66, -322, 68.0, 4.0, -0.7, -0.7);
  traversal.addThermal('ow_th_north1', -46, 8, 86, -348, 8.5, 58);
  traversal.addThermal('ow_th_north2', 46, 36, 114, -348, 8.5, 58);

  // Summit Observatory & North Core Relic (y = 98!)
  addCylinderIsland(level, palette, 'ow_north_summit', 0, 98, -348, 19, 3.0, 'normal', 'cyan');
  const dome = new THREE.Mesh(new THREE.TorusGeometry(9.5, 0.45, 10, 36), iceCrystalMat);
  dome.position.set(0, 106, -348);
  northReg.detailGroup.add(dome);
  challenges.addRelic('relic_north', 'north', 'Glacial Summit Relic', 0, 101.4, -348, false);
  addShardArc(level, palette, 'ow_sh_north1', -24, 17, -296, -24, 31, -366, 8, 5);
  addShardArc(level, palette, 'ow_sh_north2', 32, 74, -322, 0, 103, -348, 14, 5);

  // Timed Challenge 2: Spire Thermal Ascent
  challenges.addTimedChallenge(
    'ch_north_ascent',
    'Glacial Spire Ascent',
    'north',
    [14, 4, -254],
    [
      [-14, 24, -292],
      [-42, 48, -338],
      [-28, 72, -366],
      [0, 103, -348],
    ],
    26,
  );

  // =========================================================================
  // 4. SUNKEN MONOLITHS (West: x = -240 .. -450, ruins + under-island + grapple canyon)
  // =========================================================================
  addCylinderIsland(level, palette, 'ow_west_entry', -254, 4, 0, 22, 3.2, 'normal', 'amber');
  challenges.addBeacon('west', 'Sunken Monoliths', -254, 4, -12, false);

  // Fractured pillar parkour & towering mossy monolith ruins
  const pillarSpots: Array<[number, number, number, number]> = [
    [-286, 6, -12, 7],
    [-306, 9, 10, 7],
    [-328, 11, -14, 7],
    [-352, 13, 8, 8],
  ];
  pillarSpots.forEach(([px, py, pz, sz], i) => {
    addStaticIsland(level, palette, `ow_west_pil_${i}`, px, py, pz, sz, 10, sz, i % 2 === 0 ? 'amber' : 'sapphire');
    addShard(level, palette, `ow_sh_west_p_${i}`, px, py + 2.2, pz);
  });

  // Aerial Grapple Anchor Chasm!
  traversal.addGrappleAnchor('gr_west_1', -296, 18, 0);
  traversal.addGrappleAnchor('gr_west_2', -324, 23, 0);
  traversal.addGrappleAnchor('gr_west_3', -356, 26, -6);
  traversal.addGrappleAnchor('gr_west_4', -388, 28, 0);

  // Main West Ruins Plateau + HIDDEN UNDER-ISLAND VAULT tucked beneath it!
  addCylinderIsland(level, palette, 'ow_west_ruins', -406, 16, 0, 26, 3.6, 'normal', 'amber');
  // Tall ruined archway landmark visible from Nexus
  const westArch = new THREE.Mesh(new THREE.TorusGeometry(15, 1.3, 8, 28, Math.PI), palette.stone);
  westArch.position.set(-406, 16, 0);
  westArch.rotation.y = Math.PI / 2;
  level.group.add(westArch);

  // Hidden Under-Island Platform directly underneath the main West Ruins (y = -8!)
  addCylinderIsland(level, palette, 'ow_west_under', -406, -8, 0, 15, 2.4, 'normal', 'cyan');
  challenges.addRelic('relic_west', 'west', 'Sunken Vault Relic', -406, -4.6, 0, false);
  addShardArc(level, palette, 'ow_sh_west_under', -416, -5.5, 0, -396, -5.5, 0, 2.5, 5);
  // Upward Thermal Column right beside the under-island so player escapes effortlessly!
  traversal.addThermal('ow_th_west_escape', -384, -14, 34, 12, 7.5, 54);
  addJumpPad(level, palette, 'ow_west_pad_out', -406, -8, 10, 66.0, 4.0, 0, 1);

  // Timed Challenge 3: Monolith Grapple Sprint
  challenges.addTimedChallenge(
    'ch_west_grapple',
    'Monolith Grapple Sprint',
    'west',
    [-254, 4, 14],
    [
      [-296, 18, 0],
      [-324, 23, 0],
      [-356, 26, -6],
      [-388, 28, 0],
      [-406, 22, 0],
    ],
    22,
  );

  // =========================================================================
  // 5. SENTINEL CRATER (South: z = +240 .. +440, laser drones + World Sentinel)
  // =========================================================================
  addCylinderIsland(level, palette, 'ow_south_entry', 0, 4, 254, 20, 3.2, 'normal', 'amber');
  challenges.addBeacon('south', 'Sentinel Crater', 12, 4, 254, false);

  // Bridge into Crater Basin
  addStaticIsland(level, palette, 'ow_south_bridge', 0, 3, 290, 12, 2.2, 46, 'amber');
  addWallRunPanel(level, palette, 'ow_s_wall_l', -11, 8, 290, 1.3, 5.2, 26, 'cyan');
  addWallRunPanel(level, palette, 'ow_s_wall_r', 11, 8, 290, 1.3, 5.2, 26, 'amber');
  addShardArc(level, palette, 'ow_sh_south_br', 0, 5.2, 272, 0, 5.2, 310, 2.4, 5);

  // Giant Circular Sentinel Crater Arena (radius 30m!)
  const craterX = 0;
  const craterY = 2;
  const craterZ = 346;
  const craterR = 30;
  addCylinderIsland(level, palette, 'ow_south_crater', craterX, craterY, craterZ, craterR, 3.8, 'arena', 'cyan');

  // 4 Ringing Jump Pads for World Sentinel core-slamming
  const cPadDist = 20;
  const cPadDirs: Array<[number, number]> = [
    [0, -1],
    [0, 1],
    [-1, 0],
    [1, 0],
  ];
  const cPadOffs: Array<[number, number]> = [
    [0, cPadDist],
    [0, -cPadDist],
    [cPadDist, 0],
    [-cPadDist, 0],
  ];
  cPadOffs.forEach(([ox, oz], idx) => {
    const [dx, dz] = cPadDirs[idx];
    addJumpPad(level, palette, `ow_crater_pad_${idx}`, craterX + ox, craterY, craterZ + oz, 46.0, 6.8, dx, dz);
  });

  // Patrolling Sweep-Laser Drones around crater rim
  challenges.addPatrolDrone('ow_drone_1', craterX, craterY + 1.4, craterZ, 23, 0.55, 0, 9.5);
  challenges.addPatrolDrone('ow_drone_2', craterX, craterY + 1.4, craterZ, 23, 0.55, Math.PI, 9.5);

  // Optional Roaming World Sentinel Mini-Boss protecting the South Core Relic!
  const worldSentinel = new AegisSentinel(craterX, craterY, craterZ, craterR);
  level.group.add(worldSentinel.group);
  challenges.addRelic('relic_south', 'south', 'Sentinel Crater Core', craterX, craterY + 3.8, craterZ + 24, true);

  // =========================================================================
  // INSTANCED SCENERY (Floating Rocks, Sky Crystals & Foliage Clusters)
  // =========================================================================
  const dummy = new THREE.Object3D();
  const rockCount = 160;
  const rockInst = new THREE.InstancedMesh(new THREE.DodecahedronGeometry(1.0, 0), palette.stone, rockCount);
  const crystalCount = 110;
  const crystalInst = new THREE.InstancedMesh(new THREE.OctahedronGeometry(1.0, 0), palette.cyanRim, crystalCount);

  for (let i = 0; i < rockCount; i++) {
    const angle = (i / rockCount) * Math.PI * 2 * 3.7;
    const dist = 62 + ((i * 73) % 480);
    const rx = Math.cos(angle) * dist;
    const rz = Math.sin(angle) * dist;
    const ry = -24 + ((i * 41) % 115);
    const sx = 2.0 + (i % 5) * 1.4;
    const sy = 1.6 + ((i * 3) % 4) * 1.2;
    const sz = 2.0 + ((i * 7) % 5) * 1.3;
    dummy.position.set(rx, ry, rz);
    dummy.rotation.set(i * 0.4, i * 0.7, i * 0.2);
    dummy.scale.set(sx, sy, sz);
    dummy.updateMatrix();
    rockInst.setMatrixAt(i, dummy.matrix);
  }
  rockInst.instanceMatrix.needsUpdate = true;
  level.group.add(rockInst);

  for (let i = 0; i < crystalCount; i++) {
    const angle = (i / crystalCount) * Math.PI * 2 * 5.3;
    const dist = 55 + ((i * 89) % 440);
    dummy.position.set(Math.cos(angle) * dist, -8 + ((i * 37) % 105), Math.sin(angle) * dist);
    dummy.rotation.set(0.2, i * 0.9, 0.15);
    dummy.scale.set(0.9 + (i % 3) * 0.5, 2.2 + (i % 4) * 0.9, 0.9 + (i % 3) * 0.5);
    dummy.updateMatrix();
    crystalInst.setMatrixAt(i, dummy.matrix);
  }
  crystalInst.instanceMatrix.needsUpdate = true;
  level.group.add(crystalInst);

  // Region-level decorative props (toggled by camera distance LOD!)
  const addDetailCrystalRing = (reg: RegionInfo, x: number, y: number, z: number) => {
    const ring = new THREE.Mesh(new THREE.TorusGeometry(4.2, 0.14, 8, 24), palette.amberRim);
    ring.position.set(x, y, z);
    ring.rotation.x = Math.PI / 2;
    reg.detailGroup.add(ring);
  };
  addDetailCrystalRing(hubReg, 0, 10, 0);
  addDetailCrystalRing(eastReg, 404, 58, 0);
  addDetailCrystalRing(westReg, -406, 26, 0);
  addDetailCrystalRing(southReg, 0, 22, 346);

  // Soft lower cloud-deck safety visual plane below the archipelago (y = -42)
  const cloudDeckY = -42;
  const cloudDeckMat = new THREE.MeshBasicMaterial({
    color: 0xe6f6ff,
    transparent: true,
    opacity: 0.52,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const cloudDeckMesh = new THREE.Mesh(new THREE.CircleGeometry(720, 48), cloudDeckMat);
  cloudDeckMesh.rotation.x = -Math.PI / 2;
  cloudDeckMesh.position.y = cloudDeckY;
  level.group.add(cloudDeckMesh);

  level.group.add(traversal.group);
  level.group.add(challenges.group);

  // Index all colliders in our 32-unit SpatialGrid!
  const grid = new SpatialGrid(32);
  grid.insertAll(level.colliders);

  return {
    level,
    grid,
    traversal,
    challenges,
    regions,
    windmills,
    worldSentinel,
    cloudDeckMesh,
    cloudDeckY,
  };
}
