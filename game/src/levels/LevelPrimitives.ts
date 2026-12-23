import * as THREE from 'three';
import {
  createBoxCollider,
  createCylinderCollider,
  createRampCollider,
  PlatformCollider,
  RampDirection,
} from '../engine/Physics';

export interface MovingPlatformEntity {
  id: string;
  mesh: THREE.Object3D;
  collider: PlatformCollider;
  originX: number;
  originY: number;
  originZ: number;
  ampX: number;
  ampY: number;
  ampZ: number;
  speed: number;
  phase: number;
}

export interface CrumbleTileEntity {
  id: string;
  mesh: THREE.Group;
  rimMat: THREE.MeshStandardMaterial;
  collider: PlatformCollider;
  baseX: number;
  baseY: number;
  baseZ: number;
  state: 'solid' | 'shaking' | 'fallen';
  timer: number;
  shakeDuration: number; // 0.8s
  respawnDuration: number; // 3.0s
}

export interface JumpPadEntity {
  id: string;
  mesh: THREE.Group;
  ringMesh: THREE.Mesh;
  x: number;
  y: number;
  z: number;
  radius: number;
  boostVy: number;
  forwardBoost: number;
  dirX: number;
  dirZ: number;
  cooldown: number;
}

export interface CheckpointEntity {
  id: string;
  index: number;
  mesh: THREE.Group;
  crystal: THREE.Mesh;
  beam: THREE.Mesh;
  crystalMat: THREE.MeshStandardMaterial;
  x: number;
  y: number;
  z: number;
  activated: boolean;
}

export interface ShardEntity {
  id: string;
  mesh: THREE.Mesh;
  x: number;
  y: number;
  z: number;
  baseY: number;
  phase: number;
  collected: boolean;
}

export interface ExitPortalEntity {
  mesh: THREE.Group;
  ringMat: THREE.MeshStandardMaterial;
  vortexMat: THREE.MeshBasicMaterial;
  barrierGroup: THREE.Group;
  x: number;
  y: number;
  z: number;
  radius: number;
  locked: boolean;
}

export interface LevelInstance {
  stageId: 1 | 2 | 3 | 4;
  stageName: string;
  group: THREE.Group;
  colliders: PlatformCollider[];
  movingPlatforms: MovingPlatformEntity[];
  crumbleTiles: CrumbleTileEntity[];
  jumpPads: JumpPadEntity[];
  checkpoints: CheckpointEntity[];
  shards: ShardEntity[];
  portal: ExitPortalEntity | null;
  spawn: { x: number; y: number; z: number; yaw: number };
  killY: number;
  bossArenaCenter: { x: number; y: number; z: number; radius: number } | null;
  parTimeS: number;
  parTimeA: number;
}

// Offline procedural grass meadow texture (zero external network assets)
let cachedGrassTexture: THREE.CanvasTexture | null = null;
function getGrassTexture(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  if (cachedGrassTexture) return cachedGrassTexture;

  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  ctx.fillStyle = '#4aa844';
  ctx.fillRect(0, 0, 256, 256);

  // Dappled sunlit meadow patches & grass strokes
  const tones = ['#5bc24d', '#3b8c37', '#6fd056', '#337a32', '#7de062'];
  for (let i = 0; i < 650; i++) {
    const x = (i * 53) % 256;
    const y = (i * 97) % 256;
    ctx.fillStyle = tones[i % tones.length];
    ctx.fillRect(x, y, 4 + (i % 5), 2 + (i % 4));
  }

  // Tiny wildflower & clover flecks
  for (let i = 0; i < 42; i++) {
    const x = (i * 71 + 19) % 256;
    const y = (i * 113 + 7) % 256;
    ctx.fillStyle = i % 3 === 0 ? '#ffe566' : i % 3 === 1 ? '#ffffff' : '#9ce8ff';
    ctx.fillRect(x, y, 3, 3);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(2, 2);
  cachedGrassTexture = tex;
  return tex;
}

// Offline procedural weathered stone texture
let cachedStoneTexture: THREE.CanvasTexture | null = null;
function getStoneTexture(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  if (cachedStoneTexture) return cachedStoneTexture;

  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  ctx.fillStyle = '#8b8070';
  ctx.fillRect(0, 0, 256, 256);

  // Carved stone blocks + subtle moss mottling
  ctx.strokeStyle = 'rgba(56, 48, 38, 0.35)';
  ctx.lineWidth = 3;
  for (let row = 0; row < 4; row++) {
    const y = row * 64;
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(256, y);
    ctx.stroke();
    const offset = (row % 2) * 64;
    for (let col = 0; col < 3; col++) {
      const x = (col * 128 + offset) % 256;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x, y + 64);
      ctx.stroke();
    }
  }

  for (let i = 0; i < 180; i++) {
    const x = (i * 41) % 256;
    const y = (i * 83) % 256;
    ctx.fillStyle = i % 5 === 0 ? 'rgba(72, 148, 66, 0.28)' : 'rgba(255, 248, 232, 0.08)';
    ctx.fillRect(x, y, 8 + (i % 10), 6 + (i % 8));
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  cachedStoneTexture = tex;
  return tex;
}

export class LevelMaterialPalette {
  public readonly grass: THREE.MeshStandardMaterial;
  public readonly dirt: THREE.MeshStandardMaterial;
  public readonly stone: THREE.MeshStandardMaterial;
  public readonly wood: THREE.MeshStandardMaterial;
  public readonly trunk: THREE.MeshStandardMaterial;
  public readonly foliageDark: THREE.MeshStandardMaterial;
  public readonly foliageLight: THREE.MeshStandardMaterial;
  // Keep semantic rim names for seamless stage integration while themed for vibrant outdoors!
  public readonly sapphireRim: THREE.MeshStandardMaterial; // Lush emerald-jade turf edge
  public readonly cyanRim: THREE.MeshStandardMaterial; // Radiant wind-turquoise rune glow
  public readonly amberRim: THREE.MeshStandardMaterial; // Sunlit golden-amber wood/stone edge
  public readonly shardMat: THREE.MeshStandardMaterial; // Sparkling golden sun-crystal shard
  public readonly flowerColors: THREE.MeshStandardMaterial[];

  constructor() {
    const grassTex = getGrassTexture();
    const stoneTex = getStoneTexture();

    this.grass = new THREE.MeshStandardMaterial({
      color: 0x56bd4b,
      ...(grassTex ? { map: grassTex } : {}),
      roughness: 0.78,
      metalness: 0.02,
    });
    this.dirt = new THREE.MeshStandardMaterial({
      color: 0x7b5d43,
      roughness: 0.9,
      metalness: 0.04,
    });
    this.stone = new THREE.MeshStandardMaterial({
      color: 0x9b9284,
      ...(stoneTex ? { map: stoneTex } : {}),
      roughness: 0.76,
      metalness: 0.08,
    });
    this.wood = new THREE.MeshStandardMaterial({
      color: 0xb37840,
      roughness: 0.72,
      metalness: 0.05,
    });
    this.trunk = new THREE.MeshStandardMaterial({
      color: 0x6b4528,
      roughness: 0.88,
    });
    this.foliageDark = new THREE.MeshStandardMaterial({
      color: 0x2c8337,
      roughness: 0.78,
    });
    this.foliageLight = new THREE.MeshStandardMaterial({
      color: 0x4db848,
      roughness: 0.72,
    });
    this.sapphireRim = new THREE.MeshStandardMaterial({
      color: 0x68d44a,
      emissive: 0x1b6622,
      emissiveIntensity: 0.25,
      roughness: 0.65,
    });
    this.cyanRim = new THREE.MeshStandardMaterial({
      color: 0x20e2c9,
      emissive: 0x14d4bc,
      emissiveIntensity: 1.35,
      roughness: 0.22,
    });
    this.amberRim = new THREE.MeshStandardMaterial({
      color: 0xffb833,
      emissive: 0xf08c18,
      emissiveIntensity: 0.85,
      roughness: 0.3,
    });
    this.shardMat = new THREE.MeshStandardMaterial({
      color: 0xffe875,
      emissive: 0xffaa18,
      emissiveIntensity: 1.65,
      roughness: 0.14,
      metalness: 0.25,
    });
    this.flowerColors = [
      new THREE.MeshStandardMaterial({ color: 0xffe45e, roughness: 0.5 }),
      new THREE.MeshStandardMaterial({ color: 0xff7b89, roughness: 0.5 }),
      new THREE.MeshStandardMaterial({ color: 0x7bdfff, roughness: 0.5 }),
      new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.5 }),
    ];
  }
}

function createStylizedTree(palette: LevelMaterialPalette, seed: number): THREE.Group {
  const tree = new THREE.Group();
  const scale = 0.85 + (seed % 4) * 0.16;

  const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.28, 1.8, 6), palette.trunk);
  trunk.position.y = 0.9;
  trunk.castShadow = true;
  tree.add(trunk);

  if (seed % 2 === 0) {
    // Layered alpine pine tree
    const c1 = new THREE.Mesh(new THREE.ConeGeometry(1.35, 2.2, 7), palette.foliageDark);
    c1.position.y = 2.2;
    c1.castShadow = true;
    const c2 = new THREE.Mesh(new THREE.ConeGeometry(1.02, 1.9, 7), palette.foliageLight);
    c2.position.y = 3.35;
    c2.castShadow = true;
    const c3 = new THREE.Mesh(new THREE.ConeGeometry(0.65, 1.4, 7), palette.foliageLight);
    c3.position.y = 4.3;
    tree.add(c1, c2, c3);
  } else {
    // Sunlit broadleaf meadow tree
    const canopy1 = new THREE.Mesh(new THREE.DodecahedronGeometry(1.25, 0), palette.foliageLight);
    canopy1.position.set(0, 2.6, 0);
    canopy1.castShadow = true;
    const canopy2 = new THREE.Mesh(new THREE.DodecahedronGeometry(0.85, 0), palette.foliageDark);
    canopy2.position.set(0.65, 2.25, 0.35);
    tree.add(canopy1, canopy2);
  }

  tree.scale.setScalar(scale);
  return tree;
}

function decorateIslandSurface(
  g: THREE.Group,
  w: number,
  h: number,
  d: number,
  palette: LevelMaterialPalette,
  seed: number,
): void {
  const topY = h * 0.5;
  const edgeX = w * 0.5 - 1.05;
  const edgeZ = d * 0.5 - 1.05;

  // Place 1-2 stylized trees neatly at far outer corners of wide islands (keeps center runway clear!)
  if (w >= 8.5 && d >= 8.5) {
    const corners: Array<[number, number]> = [
      [-edgeX, -edgeZ],
      [edgeX, -edgeZ],
      [-edgeX, edgeZ],
      [edgeX, edgeZ],
    ];
    const firstCorner = corners[seed % 4];
    const t1 = createStylizedTree(palette, seed);
    t1.position.set(firstCorner[0], topY, firstCorner[1]);
    g.add(t1);

    if (w >= 10.5 && d >= 10.5) {
      const secondCorner = corners[(seed + 2) % 4];
      const t2 = createStylizedTree(palette, seed + 3);
      t2.position.set(secondCorner[0], topY, secondCorner[1]);
      g.add(t2);
    }
  }

  // Scatter decorative grass tufts, small mossy rocks & wildflowers along edges
  const tuftGeo = new THREE.ConeGeometry(0.18, 0.55, 4);
  const flowerGeo = new THREE.OctahedronGeometry(0.13, 0);
  const propCount = Math.min(10, Math.floor((w + d) * 0.45));

  for (let i = 0; i < propCount; i++) {
    const side = i % 4;
    const t = ((i * 37 + seed * 13) % 100) / 100 - 0.5;
    let px = 0;
    let pz = 0;
    if (side === 0) {
      px = -w * 0.5 + 0.55;
      pz = t * (d - 1.4);
    } else if (side === 1) {
      px = w * 0.5 - 0.55;
      pz = t * (d - 1.4);
    } else if (side === 2) {
      px = t * (w - 1.4);
      pz = -d * 0.5 + 0.55;
    } else {
      px = t * (w - 1.4);
      pz = d * 0.5 - 0.55;
    }

    const blade = new THREE.Mesh(tuftGeo, i % 2 === 0 ? palette.foliageLight : palette.foliageDark);
    blade.position.set(px, topY + 0.25, pz);
    blade.rotation.y = i * 1.1;
    g.add(blade);

    if (i % 2 === 0) {
      const fl = new THREE.Mesh(flowerGeo, palette.flowerColors[(i + seed) % palette.flowerColors.length]);
      fl.position.set(px + 0.2, topY + 0.32, pz - 0.15);
      g.add(fl);
    }
  }
}

export function createBeveledIslandMesh(
  w: number,
  h: number,
  d: number,
  palette: LevelMaterialPalette,
  accent: 'sapphire' | 'cyan' | 'amber' = 'sapphire',
  decorate = true,
): THREE.Group {
  const g = new THREE.Group();

  // Lush overhanging emerald grass turf top layer
  const turfH = Math.min(0.65, Math.max(0.38, h * 0.34));
  const turf = new THREE.Mesh(new THREE.BoxGeometry(w + 0.18, turfH, d + 0.18), palette.grass);
  turf.position.y = h * 0.5 - turfH * 0.5;
  turf.castShadow = true;
  turf.receiveShadow = true;
  g.add(turf);

  // Warm earthy soil band directly underneath turf
  const soilH = Math.max(0.45, h * 0.55);
  const soil = new THREE.Mesh(new THREE.BoxGeometry(w * 0.96, soilH, d * 0.96), palette.dirt);
  soil.position.y = h * 0.5 - turfH - soilH * 0.45;
  soil.castShadow = true;
  soil.receiveShadow = true;
  g.add(soil);

  // Tapered limestone floating cliff rock keel underneath
  const keelH = Math.max(0.65, h * 0.85);
  const keel = new THREE.Mesh(
    new THREE.BoxGeometry(w * 0.78, keelH, d * 0.78),
    palette.stone,
  );
  keel.position.y = -h * 0.48;
  keel.castShadow = true;
  keel.receiveShadow = true;
  g.add(keel);

  // Natural mossy/wind-rune accent trim along turf overhang
  const rimMat =
    accent === 'amber'
      ? palette.amberRim
      : accent === 'cyan'
        ? palette.cyanRim
        : palette.sapphireRim;

  const rimThickness = 0.14;
  const rimY = h * 0.5 - turfH - 0.04;
  const frontBack = new THREE.BoxGeometry(w + 0.22, rimThickness, 0.12);
  const leftRight = new THREE.BoxGeometry(0.12, rimThickness, d + 0.22);

  const fRim = new THREE.Mesh(frontBack, rimMat);
  fRim.position.set(0, rimY, d * 0.5 + 0.08);
  const bRim = new THREE.Mesh(frontBack, rimMat);
  bRim.position.set(0, rimY, -d * 0.5 - 0.08);
  const lRim = new THREE.Mesh(leftRight, rimMat);
  lRim.position.set(-w * 0.5 - 0.08, rimY, 0);
  const rRim = new THREE.Mesh(leftRight, rimMat);
  rRim.position.set(w * 0.5 + 0.08, rimY, 0);
  g.add(fRim, bRim, lRim, rRim);

  if (decorate) {
    const seed = Math.abs(Math.round(w * 17 + d * 31 + h * 11));
    decorateIslandSurface(g, w, h, d, palette, seed);
  }

  return g;
}

export function addStaticIsland(
  level: LevelInstance,
  palette: LevelMaterialPalette,
  id: string,
  cx: number,
  topY: number,
  cz: number,
  w: number,
  h: number,
  d: number,
  accent: 'sapphire' | 'cyan' | 'amber' = 'sapphire',
): PlatformCollider {
  const cy = topY - h * 0.5;
  const mesh = createBeveledIslandMesh(w, h, d, palette, accent, true);
  mesh.position.set(cx, cy, cz);
  level.group.add(mesh);

  const collider = createBoxCollider(id, cx, cy, cz, w, h, d, 'normal');
  level.colliders.push(collider);
  return collider;
}

export function addCylinderIsland(
  level: LevelInstance,
  palette: LevelMaterialPalette,
  id: string,
  cx: number,
  topY: number,
  cz: number,
  radius: number,
  h: number,
  tag: 'normal' | 'arena' = 'normal',
  accent: 'sapphire' | 'cyan' | 'amber' = 'sapphire',
): PlatformCollider {
  const cy = topY - h * 0.5;
  const g = new THREE.Group();

  // Grassy top meadow cap
  const turfH = Math.min(0.65, h * 0.35);
  const topMesh = new THREE.Mesh(
    new THREE.CylinderGeometry(radius + 0.15, radius, turfH, 36),
    palette.grass,
  );
  topMesh.position.y = h * 0.5 - turfH * 0.5;
  topMesh.castShadow = true;
  topMesh.receiveShadow = true;
  g.add(topMesh);

  // Earthy cliff wall + tapered floating rock underside
  const bodyMesh = new THREE.Mesh(
    new THREE.CylinderGeometry(radius * 0.96, radius * 0.85, h - turfH + 0.2, 32),
    palette.dirt,
  );
  bodyMesh.position.y = -turfH * 0.5;
  bodyMesh.castShadow = true;
  bodyMesh.receiveShadow = true;
  g.add(bodyMesh);

  const underMesh = new THREE.Mesh(
    new THREE.CylinderGeometry(radius * 0.84, radius * 0.38, h * 1.4, 18),
    palette.stone,
  );
  underMesh.position.y = -h * 0.95;
  g.add(underMesh);

  const rimMat =
    accent === 'amber'
      ? palette.amberRim
      : accent === 'cyan'
        ? palette.cyanRim
        : palette.sapphireRim;

  const rim = new THREE.Mesh(new THREE.TorusGeometry(radius + 0.12, 0.14, 10, 48), rimMat);
  rim.rotation.x = Math.PI / 2;
  rim.position.y = h * 0.5 - turfH;
  g.add(rim);

  if (tag === 'arena') {
    // Ancient stone sanctuary ring inlaid into the grassy arena meadow
    const innerRing = new THREE.Mesh(
      new THREE.RingGeometry(radius * 0.36, radius * 0.42, 48),
      new THREE.MeshStandardMaterial({ color: 0xc2b8a3, roughness: 0.72, side: THREE.DoubleSide }),
    );
    innerRing.rotation.x = -Math.PI / 2;
    innerRing.position.y = h * 0.5 + 0.025;
    g.add(innerRing);

    // Decorative ancient trees perched along outer arena perimeter (between the 4 N/S/E/W jump pads)
    for (let i = 0; i < 4; i++) {
      const a = Math.PI / 4 + i * (Math.PI / 2);
      const tree = createStylizedTree(palette, i + 2);
      tree.position.set(Math.cos(a) * (radius - 2.3), h * 0.5, Math.sin(a) * (radius - 2.3));
      g.add(tree);
    }
  } else {
    // Meadow flowers & pine trees around sanctuary perimeter
    for (let i = 0; i < 3; i++) {
      const a = 0.7 + i * 2.1;
      const tree = createStylizedTree(palette, i + 5);
      tree.position.set(Math.cos(a) * (radius - 1.8), h * 0.5, Math.sin(a) * (radius - 1.8));
      g.add(tree);
    }
  }

  g.position.set(cx, cy, cz);
  level.group.add(g);

  const collider = createCylinderCollider(id, cx, cy, cz, radius, h, tag);
  level.colliders.push(collider);
  return collider;
}

export function addLaunchRamp(
  level: LevelInstance,
  palette: LevelMaterialPalette,
  id: string,
  cx: number,
  baseY: number,
  cz: number,
  w: number,
  rise: number,
  d: number,
  rampDir: RampDirection,
): PlatformCollider {
  const g = new THREE.Group();
  const shape = new THREE.Shape();
  const run = rampDir === '+x' || rampDir === '-x' ? w : d;
  const span = rampDir === '+x' || rampDir === '-x' ? d : w;

  shape.moveTo(-run * 0.5, 0);
  shape.lineTo(run * 0.5, 0);
  shape.lineTo(run * 0.5, rise);
  shape.lineTo(-run * 0.5, 0);

  const extrudeGeo = new THREE.ExtrudeGeometry(shape, {
    depth: span,
    bevelEnabled: false,
  });
  extrudeGeo.translate(0, 0, -span * 0.5);

  const wedge = new THREE.Mesh(extrudeGeo, palette.wood);
  wedge.castShadow = true;
  wedge.receiveShadow = true;
  g.add(wedge);

  // Sunlit golden-amber launch lip & timber side rails
  const lip = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.18, span + 0.1), palette.amberRim);
  lip.position.set(run * 0.5 - 0.1, rise + 0.03, 0);
  g.add(lip);

  const slopeAngle = Math.atan2(rise, run);
  const slopeLen = Math.hypot(run, rise);
  for (const side of [-1, 1]) {
    const rail = new THREE.Mesh(new THREE.BoxGeometry(slopeLen, 0.14, 0.14), palette.amberRim);
    rail.position.set(0, rise * 0.5 + 0.07, side * (span * 0.5 + 0.03));
    rail.rotation.z = slopeAngle;
    g.add(rail);
  }

  if (rampDir === '+x') g.rotation.y = 0;
  else if (rampDir === '-x') g.rotation.y = Math.PI;
  else if (rampDir === '-z') g.rotation.y = Math.PI / 2;
  else if (rampDir === '+z') g.rotation.y = -Math.PI / 2;

  g.position.set(cx, baseY, cz);
  level.group.add(g);

  const collider = createRampCollider(id, cx, baseY, cz, w, rise, d, rampDir);
  level.colliders.push(collider);
  return collider;
}

export function addMovingPlatform(
  level: LevelInstance,
  palette: LevelMaterialPalette,
  id: string,
  cx: number,
  topY: number,
  cz: number,
  w: number,
  h: number,
  d: number,
  ampX: number,
  ampY: number,
  ampZ: number,
  speed: number,
  phase = 0,
): MovingPlatformEntity {
  const cy = topY - h * 0.5;
  const mesh = createBeveledIslandMesh(w, h, d, palette, 'cyan', false);
  mesh.position.set(cx, cy, cz);
  level.group.add(mesh);

  const collider = createBoxCollider(id, cx, cy, cz, w, h, d, 'moving');
  level.colliders.push(collider);

  const entity: MovingPlatformEntity = {
    id,
    mesh,
    collider,
    originX: cx,
    originY: cy,
    originZ: cz,
    ampX,
    ampY,
    ampZ,
    speed,
    phase,
  };
  level.movingPlatforms.push(entity);
  return entity;
}

export function addCrumbleHexTile(
  level: LevelInstance,
  palette: LevelMaterialPalette,
  id: string,
  cx: number,
  topY: number,
  cz: number,
  radius = 2.1,
  h = 0.75,
): CrumbleTileEntity {
  const cy = topY - h * 0.5;
  const g = new THREE.Group();

  const body = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius * 0.85, h, 6), palette.stone);
  body.castShadow = true;
  body.receiveShadow = true;
  g.add(body);

  const rimMat = palette.amberRim.clone();
  const rim = new THREE.Mesh(new THREE.CylinderGeometry(radius + 0.08, radius + 0.08, 0.16, 6), rimMat);
  rim.position.y = h * 0.5 - 0.1;
  g.add(rim);

  g.position.set(cx, cy, cz);
  level.group.add(g);

  const collider = createCylinderCollider(id, cx, cy, cz, radius, h, 'crumble');
  level.colliders.push(collider);

  const tile: CrumbleTileEntity = {
    id,
    mesh: g,
    rimMat,
    collider,
    baseX: cx,
    baseY: cy,
    baseZ: cz,
    state: 'solid',
    timer: 0,
    shakeDuration: 0.8,
    respawnDuration: 3.0,
  };
  level.crumbleTiles.push(tile);
  return tile;
}

export function addWallRunPanel(
  level: LevelInstance,
  palette: LevelMaterialPalette,
  id: string,
  cx: number,
  cy: number,
  cz: number,
  w: number,
  h: number,
  d: number,
  accent: 'cyan' | 'amber' = 'cyan',
): PlatformCollider {
  const g = new THREE.Group();

  // Ancient carved mossy stone wall slab
  const panel = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), palette.stone);
  panel.castShadow = true;
  panel.receiveShadow = true;
  g.add(panel);

  // Mossy turf crown along top of wall
  const mossCap = new THREE.Mesh(new THREE.BoxGeometry(w + 0.24, 0.34, d + 0.24), palette.grass);
  mossCap.position.y = h * 0.5 + 0.1;
  g.add(mossCap);

  const rimMat = accent === 'amber' ? palette.amberRim : palette.cyanRim;
  // Bright wind-rune rails & kinetic center guide stripe
  const topRail = new THREE.Mesh(new THREE.BoxGeometry(w + 0.16, 0.18, d + 0.16), rimMat);
  topRail.position.y = h * 0.5 - 0.26;
  const botRail = new THREE.Mesh(new THREE.BoxGeometry(w + 0.16, 0.18, d + 0.16), rimMat);
  botRail.position.y = -h * 0.5 + 0.22;
  const midStripe = new THREE.Mesh(new THREE.BoxGeometry(w + 0.18, 0.26, d + 0.18), rimMat);
  g.add(topRail, botRail, midStripe);

  g.position.set(cx, cy, cz);
  level.group.add(g);

  const collider = createBoxCollider(id, cx, cy, cz, w, h, d, 'wall');
  level.colliders.push(collider);
  return collider;
}

export function addJumpPad(
  level: LevelInstance,
  palette: LevelMaterialPalette,
  id: string,
  x: number,
  y: number,
  z: number,
  boostVy = 68.0, // Doubled super-vault wind geyser launch!
  forwardBoost = 0,
  dirX = 0,
  dirZ = -1,
): JumpPadEntity {
  const g = new THREE.Group();

  const base = new THREE.Mesh(new THREE.CylinderGeometry(1.75, 2.0, 0.34, 6), palette.stone);
  base.position.y = 0.17;
  g.add(base);

  const core = new THREE.Mesh(new THREE.CylinderGeometry(1.35, 1.35, 0.22, 6), palette.cyanRim);
  core.position.y = 0.3;
  g.add(core);

  const ringMesh = new THREE.Mesh(new THREE.TorusGeometry(1.48, 0.11, 8, 24), palette.cyanRim);
  ringMesh.rotation.x = Math.PI / 2;
  ringMesh.position.y = 0.75;
  g.add(ringMesh);

  g.position.set(x, y, z);
  level.group.add(g);

  const pad: JumpPadEntity = {
    id,
    mesh: g,
    ringMesh,
    x,
    y,
    z,
    radius: 1.9,
    boostVy,
    forwardBoost,
    dirX,
    dirZ,
    cooldown: 0,
  };
  level.jumpPads.push(pad);
  return pad;
}

export function addCheckpoint(
  level: LevelInstance,
  palette: LevelMaterialPalette,
  id: string,
  index: number,
  x: number,
  y: number,
  z: number,
): CheckpointEntity {
  const g = new THREE.Group();

  const plinth = new THREE.Mesh(new THREE.CylinderGeometry(1.35, 1.65, 0.34, 8), palette.stone);
  plinth.position.y = 0.17;
  g.add(plinth);

  const crystalMat = new THREE.MeshStandardMaterial({
    color: 0x20e2c9,
    emissive: 0x10a894,
    emissiveIntensity: 1.1,
    roughness: 0.2,
  });
  const crystal = new THREE.Mesh(new THREE.OctahedronGeometry(0.58, 0), crystalMat);
  crystal.position.y = 2.1;
  g.add(crystal);

  const beamMat = new THREE.MeshBasicMaterial({
    color: 0xffe478,
    transparent: true,
    opacity: 0.0,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.9, 14, 16, 1, true), beamMat);
  beam.position.y = 7.2;
  g.add(beam);

  g.position.set(x, y, z);
  level.group.add(g);

  const cp: CheckpointEntity = {
    id,
    index,
    mesh: g,
    crystal,
    beam,
    crystalMat,
    x,
    y,
    z,
    activated: false,
  };
  level.checkpoints.push(cp);
  return cp;
}

export function addShard(
  level: LevelInstance,
  palette: LevelMaterialPalette,
  id: string,
  x: number,
  y: number,
  z: number,
): ShardEntity {
  const mesh = new THREE.Mesh(new THREE.OctahedronGeometry(0.46, 0), palette.shardMat);
  mesh.scale.set(0.78, 1.38, 0.78);
  mesh.position.set(x, y, z);
  level.group.add(mesh);

  const shard: ShardEntity = {
    id,
    mesh,
    x,
    y,
    z,
    baseY: y,
    phase: (x + z) * 0.4,
    collected: false,
  };
  level.shards.push(shard);
  return shard;
}

export function addShardArc(
  level: LevelInstance,
  palette: LevelMaterialPalette,
  prefix: string,
  startX: number,
  startY: number,
  startZ: number,
  endX: number,
  endY: number,
  endZ: number,
  arcHeight: number,
  count: number,
): void {
  for (let i = 0; i < count; i++) {
    const t = count === 1 ? 0.5 : i / (count - 1);
    const x = startX + (endX - startX) * t;
    const z = startZ + (endZ - startZ) * t;
    const linearY = startY + (endY - startY) * t;
    const parabola = 4 * t * (1 - t) * arcHeight;
    addShard(level, palette, `${prefix}_${i}`, x, linearY + parabola, z);
  }
}

export function addExitPortal(
  level: LevelInstance,
  palette: LevelMaterialPalette,
  x: number,
  y: number,
  z: number,
  locked = false,
): ExitPortalEntity {
  const g = new THREE.Group();

  const plinth = new THREE.Mesh(new THREE.CylinderGeometry(2.65, 3.05, 0.42, 12), palette.stone);
  plinth.position.y = 0.21;
  g.add(plinth);

  const ringMat = new THREE.MeshStandardMaterial({
    color: locked ? 0xe63946 : 0x20e2c9,
    emissive: locked ? 0xd62839 : 0x16c9b2,
    emissiveIntensity: 1.85,
    roughness: 0.25,
  });
  const arch = new THREE.Mesh(new THREE.TorusGeometry(2.35, 0.28, 12, 36), ringMat);
  arch.position.y = 2.8;
  g.add(arch);

  const vortexMat = new THREE.MeshBasicMaterial({
    color: locked ? 0xff2b40 : 0x7efce8,
    transparent: true,
    opacity: locked ? 0.42 : 0.65,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const vortex = new THREE.Mesh(new THREE.CircleGeometry(2.08, 32), vortexMat);
  vortex.position.y = 2.8;
  g.add(vortex);

  const barrierGroup = new THREE.Group();
  const barMat = new THREE.MeshBasicMaterial({ color: 0xff3b4d });
  for (let i = -1; i <= 1; i++) {
    const bar = new THREE.Mesh(new THREE.BoxGeometry(0.18, 4.1, 0.18), barMat);
    bar.position.set(i * 0.9, 2.8, 0);
    barrierGroup.add(bar);
  }
  barrierGroup.visible = locked;
  g.add(barrierGroup);

  g.position.set(x, y, z);
  level.group.add(g);

  const portal: ExitPortalEntity = {
    mesh: g,
    ringMat,
    vortexMat,
    barrierGroup,
    x,
    y,
    z,
    radius: 2.5,
    locked,
  };
  level.portal = portal;
  return portal;
}

export function setPortalLocked(portal: ExitPortalEntity, locked: boolean): void {
  portal.locked = locked;
  portal.barrierGroup.visible = locked;
  if (locked) {
    portal.ringMat.color.setHex(0xe63946);
    portal.ringMat.emissive.setHex(0xd62839);
    portal.vortexMat.color.setHex(0xff2b40);
    portal.vortexMat.opacity = 0.42;
  } else {
    portal.ringMat.color.setHex(0x20e2c9);
    portal.ringMat.emissive.setHex(0x16c9b2);
    portal.vortexMat.color.setHex(0x7efce8);
    portal.vortexMat.opacity = 0.68;
  }
}

export function updateLevelDynamics(
  level: LevelInstance,
  elapsed: number,
  dt: number,
  playerGroundPlatformId: string | null,
  onCrumbleWarn?: () => void,
  onCrumbleBreak?: () => void,
): void {
  // 1. Update moving platforms & record frame deltas for player velocity inheritance
  for (let i = 0; i < level.movingPlatforms.length; i++) {
    const mp = level.movingPlatforms[i];
    const t = Math.sin(elapsed * mp.speed + mp.phase);
    const nextX = mp.originX + mp.ampX * t;
    const nextY = mp.originY + mp.ampY * t;
    const nextZ = mp.originZ + mp.ampZ * t;

    const dx = nextX - mp.mesh.position.x;
    const dy = nextY - mp.mesh.position.y;
    const dz = nextZ - mp.mesh.position.z;

    mp.mesh.position.set(nextX, nextY, nextZ);
    mp.collider.minX += dx;
    mp.collider.maxX += dx;
    mp.collider.minY += dy;
    mp.collider.maxY += dy;
    mp.collider.minZ += dz;
    mp.collider.maxZ += dz;
    mp.collider.cx = nextX;
    mp.collider.cz = nextZ;
    mp.collider.frameDeltaX = dx;
    mp.collider.frameDeltaY = dy;
    mp.collider.frameDeltaZ = dz;
  }

  // 2. Update crumbling hex tiles (vibrate 0.8s on touch, drop, then regenerate)
  for (let i = 0; i < level.crumbleTiles.length; i++) {
    const tile = level.crumbleTiles[i];
    if (tile.state === 'solid') {
      if (playerGroundPlatformId === tile.id) {
        tile.state = 'shaking';
        tile.timer = 0;
        onCrumbleWarn?.();
      }
    } else if (tile.state === 'shaking') {
      tile.timer += dt;
      const intensity = 0.08 + (tile.timer / tile.shakeDuration) * 0.14;
      tile.mesh.position.set(
        tile.baseX + (Math.random() - 0.5) * intensity * 2,
        tile.baseY,
        tile.baseZ + (Math.random() - 0.5) * intensity * 2,
      );
      tile.rimMat.emissive.setHex(Math.floor(tile.timer * 18) % 2 === 0 ? 0xff4b3b : 0xf08c18);

      if (tile.timer >= tile.shakeDuration) {
        tile.state = 'fallen';
        tile.timer = 0;
        tile.collider.active = false;
        tile.mesh.visible = false;
        onCrumbleBreak?.();
      }
    } else if (tile.state === 'fallen') {
      tile.timer += dt;
      if (tile.timer >= tile.respawnDuration) {
        tile.state = 'solid';
        tile.timer = 0;
        tile.collider.active = true;
        tile.mesh.visible = true;
        tile.mesh.position.set(tile.baseX, tile.baseY, tile.baseZ);
        tile.rimMat.emissive.setHex(0xf08c18);
      }
    }
  }

  // 3. Animate wind-geyser jump pads with tall soaring updraft rings
  for (let i = 0; i < level.jumpPads.length; i++) {
    const pad = level.jumpPads[i];
    if (pad.cooldown > 0) pad.cooldown = Math.max(0, pad.cooldown - dt);
    const pulse = (elapsed * 2.4 + i * 0.5) % 1;
    pad.ringMesh.position.y = 0.4 + pulse * 2.6;
    pad.ringMesh.scale.setScalar(1 - pulse * 0.3);
  }

  // 4. Animate sun-crystal shards
  for (let i = 0; i < level.shards.length; i++) {
    const s = level.shards[i];
    if (s.collected) continue;
    s.mesh.rotation.y = elapsed * 2.4 + s.phase;
    s.mesh.position.y = s.baseY + Math.sin(elapsed * 3.1 + s.phase) * 0.24;
  }

  // 5. Animate checkpoints
  for (let i = 0; i < level.checkpoints.length; i++) {
    const cp = level.checkpoints[i];
    cp.crystal.rotation.y = elapsed * (cp.activated ? 2.6 : 1.1);
    cp.crystal.position.y = 2.1 + Math.sin(elapsed * 2.5 + cp.index) * 0.22;
  }

  // 6. Animate exit portal
  if (level.portal) {
    level.portal.mesh.children[1].rotation.z = elapsed * (level.portal.locked ? 0.3 : 1.2);
  }
}
