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

// Offline procedural panel surface texture (zero external assets)
let cachedSlateTexture: THREE.CanvasTexture | null = null;
function getSlateTexture(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  if (cachedSlateTexture) return cachedSlateTexture;

  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  ctx.fillStyle = '#152036';
  ctx.fillRect(0, 0, 256, 256);

  // Subtle architectural tile seams
  ctx.strokeStyle = 'rgba(56, 182, 255, 0.14)';
  ctx.lineWidth = 2;
  ctx.strokeRect(4, 4, 248, 248);
  ctx.strokeStyle = 'rgba(11, 18, 34, 0.55)';
  ctx.beginPath();
  ctx.moveTo(128, 0);
  ctx.lineTo(128, 256);
  ctx.moveTo(0, 128);
  ctx.lineTo(256, 128);
  ctx.stroke();

  // Subtle metallic micro-sheen
  const grad = ctx.createLinearGradient(0, 0, 256, 256);
  grad.addColorStop(0, 'rgba(255, 255, 255, 0.04)');
  grad.addColorStop(0.5, 'rgba(30, 120, 255, 0.03)');
  grad.addColorStop(1, 'rgba(0, 0, 0, 0.08)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 256, 256);

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(2, 2);
  cachedSlateTexture = tex;
  return tex;
}

export class LevelMaterialPalette {
  public readonly slate: THREE.MeshStandardMaterial;
  public readonly slateDark: THREE.MeshStandardMaterial;
  public readonly sapphireRim: THREE.MeshStandardMaterial;
  public readonly cyanRim: THREE.MeshStandardMaterial;
  public readonly amberRim: THREE.MeshStandardMaterial;
  public readonly shardMat: THREE.MeshStandardMaterial;

  constructor() {
    const tex = getSlateTexture();
    this.slate = new THREE.MeshStandardMaterial({
      color: 0x1a2740,
      ...(tex ? { map: tex } : {}),
      roughness: 0.45,
      metalness: 0.45,
    });
    this.slateDark = new THREE.MeshStandardMaterial({
      color: 0x0e1729,
      roughness: 0.65,
      metalness: 0.5,
    });
    this.sapphireRim = new THREE.MeshStandardMaterial({
      color: 0x1e78ff,
      emissive: 0x1e78ff,
      emissiveIntensity: 1.45,
      roughness: 0.25,
    });
    this.cyanRim = new THREE.MeshStandardMaterial({
      color: 0x38b6ff,
      emissive: 0x38b6ff,
      emissiveIntensity: 1.85,
      roughness: 0.2,
    });
    this.amberRim = new THREE.MeshStandardMaterial({
      color: 0xffa73b,
      emissive: 0xff9224,
      emissiveIntensity: 1.75,
      roughness: 0.22,
    });
    this.shardMat = new THREE.MeshStandardMaterial({
      color: 0x9cecff,
      emissive: 0x38b6ff,
      emissiveIntensity: 2.1,
      roughness: 0.12,
      metalness: 0.25,
    });
  }
}

export function createBeveledIslandMesh(
  w: number,
  h: number,
  d: number,
  palette: LevelMaterialPalette,
  accent: 'sapphire' | 'cyan' | 'amber' = 'sapphire',
): THREE.Group {
  const g = new THREE.Group();

  // Main upper deck slab
  const deckH = Math.max(0.55, h * 0.6);
  const deck = new THREE.Mesh(new THREE.BoxGeometry(w, deckH, d), palette.slate);
  deck.position.y = (h - deckH) * 0.5;
  deck.castShadow = true;
  deck.receiveShadow = true;
  g.add(deck);

  // Beveled lower structural keel
  const keelH = Math.max(0.45, h * 0.62);
  const keel = new THREE.Mesh(
    new THREE.BoxGeometry(w * 0.84, keelH, d * 0.84),
    palette.slateDark,
  );
  keel.position.y = -h * 0.35;
  keel.castShadow = true;
  keel.receiveShadow = true;
  g.add(keel);

  // Glowing rim trim wrapping perimeter just under deck surface
  const rimMat =
    accent === 'amber'
      ? palette.amberRim
      : accent === 'cyan'
        ? palette.cyanRim
        : palette.sapphireRim;

  const rimThickness = 0.14;
  const rimY = h * 0.5 - 0.12;
  const frontBack = new THREE.BoxGeometry(w + 0.08, rimThickness, 0.12);
  const leftRight = new THREE.BoxGeometry(0.12, rimThickness, d + 0.08);

  const fRim = new THREE.Mesh(frontBack, rimMat);
  fRim.position.set(0, rimY, d * 0.5 + 0.01);
  const bRim = new THREE.Mesh(frontBack, rimMat);
  bRim.position.set(0, rimY, -d * 0.5 - 0.01);
  const lRim = new THREE.Mesh(leftRight, rimMat);
  lRim.position.set(-w * 0.5 - 0.01, rimY, 0);
  const rRim = new THREE.Mesh(leftRight, rimMat);
  rRim.position.set(w * 0.5 + 0.01, rimY, 0);
  g.add(fRim, bRim, lRim, rRim);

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
  const mesh = createBeveledIslandMesh(w, h, d, palette, accent);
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
  const topMesh = new THREE.Mesh(
    new THREE.CylinderGeometry(radius, radius * 0.92, h, 36),
    palette.slate,
  );
  topMesh.castShadow = true;
  topMesh.receiveShadow = true;
  g.add(topMesh);

  const underMesh = new THREE.Mesh(
    new THREE.CylinderGeometry(radius * 0.85, radius * 0.48, h * 1.15, 24),
    palette.slateDark,
  );
  underMesh.position.y = -h * 0.8;
  g.add(underMesh);

  const rimMat =
    accent === 'amber'
      ? palette.amberRim
      : accent === 'cyan'
        ? palette.cyanRim
        : palette.sapphireRim;

  const rim = new THREE.Mesh(new THREE.TorusGeometry(radius + 0.04, 0.14, 10, 48), rimMat);
  rim.rotation.x = Math.PI / 2;
  rim.position.y = h * 0.5 - 0.08;
  g.add(rim);

  if (tag === 'arena') {
    const innerRing = new THREE.Mesh(
      new THREE.RingGeometry(radius * 0.38, radius * 0.41, 48),
      new THREE.MeshBasicMaterial({ color: 0x1e78ff, side: THREE.DoubleSide }),
    );
    innerRing.rotation.x = -Math.PI / 2;
    innerRing.position.y = h * 0.5 + 0.02;
    g.add(innerRing);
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
  // Build wedge geometry matching slope direction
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

  const wedge = new THREE.Mesh(extrudeGeo, palette.slate);
  wedge.castShadow = true;
  wedge.receiveShadow = true;
  g.add(wedge);

  // Warm amber highlight bar on the high launch lip & side rails
  const lip = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.16, span + 0.08), palette.amberRim);
  lip.position.set(run * 0.5 - 0.1, rise + 0.02, 0);
  g.add(lip);

  const slopeAngle = Math.atan2(rise, run);
  const slopeLen = Math.hypot(run, rise);
  for (const side of [-1, 1]) {
    const rail = new THREE.Mesh(new THREE.BoxGeometry(slopeLen, 0.12, 0.12), palette.amberRim);
    rail.position.set(0, rise * 0.5 + 0.06, side * (span * 0.5 + 0.02));
    rail.rotation.z = slopeAngle;
    g.add(rail);
  }

  // Orient wedge so +X high end aligns with rampDir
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
  const mesh = createBeveledIslandMesh(w, h, d, palette, 'cyan');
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

  const body = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius * 0.85, h, 6), palette.slate);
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

  const panel = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), palette.slate);
  panel.castShadow = true;
  panel.receiveShadow = true;
  g.add(panel);

  const rimMat = accent === 'amber' ? palette.amberRim : palette.cyanRim;
  // Glowing top and bottom horizontal rails
  const topRail = new THREE.Mesh(new THREE.BoxGeometry(w + 0.14, 0.18, d + 0.14), rimMat);
  topRail.position.y = h * 0.5 - 0.12;
  const botRail = new THREE.Mesh(new THREE.BoxGeometry(w + 0.14, 0.18, d + 0.14), rimMat);
  botRail.position.y = -h * 0.5 + 0.12;
  g.add(topRail, botRail);

  // Horizontal kinetic run-line stripe across the center of both faces
  const midStripe = new THREE.Mesh(new THREE.BoxGeometry(w + 0.16, 0.22, d + 0.16), palette.sapphireRim);
  g.add(midStripe);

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
  boostVy = 33.0,
  forwardBoost = 0,
  dirX = 0,
  dirZ = -1,
): JumpPadEntity {
  const g = new THREE.Group();

  const base = new THREE.Mesh(new THREE.CylinderGeometry(1.65, 1.85, 0.3, 6), palette.slateDark);
  base.position.y = 0.15;
  g.add(base);

  const core = new THREE.Mesh(new THREE.CylinderGeometry(1.25, 1.25, 0.18, 6), palette.cyanRim);
  core.position.y = 0.26;
  g.add(core);

  const ringMesh = new THREE.Mesh(new THREE.TorusGeometry(1.36, 0.09, 8, 24), palette.cyanRim);
  ringMesh.rotation.x = Math.PI / 2;
  ringMesh.position.y = 0.65;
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
    radius: 1.75,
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

  const plinth = new THREE.Mesh(new THREE.CylinderGeometry(1.3, 1.6, 0.3, 8), palette.slateDark);
  plinth.position.y = 0.15;
  g.add(plinth);

  const crystalMat = new THREE.MeshStandardMaterial({
    color: 0x1e78ff,
    emissive: 0x1e78ff,
    emissiveIntensity: 1.2,
    roughness: 0.2,
  });
  const crystal = new THREE.Mesh(new THREE.OctahedronGeometry(0.55, 0), crystalMat);
  crystal.position.y = 2.0;
  g.add(crystal);

  const beamMat = new THREE.MeshBasicMaterial({
    color: 0x38b6ff,
    transparent: true,
    opacity: 0.0,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.85, 12, 16, 1, true), beamMat);
  beam.position.y = 6.2;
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
  const mesh = new THREE.Mesh(new THREE.OctahedronGeometry(0.42, 0), palette.shardMat);
  mesh.scale.set(0.75, 1.35, 0.75);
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

  const plinth = new THREE.Mesh(new THREE.CylinderGeometry(2.6, 3.0, 0.4, 12), palette.slateDark);
  plinth.position.y = 0.2;
  g.add(plinth);

  const ringMat = new THREE.MeshStandardMaterial({
    color: locked ? 0xff3b4d : 0x38b6ff,
    emissive: locked ? 0xff283e : 0x38b6ff,
    emissiveIntensity: 2.2,
    roughness: 0.2,
  });
  const arch = new THREE.Mesh(new THREE.TorusGeometry(2.3, 0.26, 12, 36), ringMat);
  arch.position.y = 2.75;
  g.add(arch);

  const vortexMat = new THREE.MeshBasicMaterial({
    color: locked ? 0xff2b40 : 0x1e78ff,
    transparent: true,
    opacity: locked ? 0.35 : 0.62,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const vortex = new THREE.Mesh(new THREE.CircleGeometry(2.05, 32), vortexMat);
  vortex.position.y = 2.75;
  g.add(vortex);

  // Red lock barrier bars visible while locked
  const barrierGroup = new THREE.Group();
  const barMat = new THREE.MeshBasicMaterial({ color: 0xff3b4d });
  for (let i = -1; i <= 1; i++) {
    const bar = new THREE.Mesh(new THREE.BoxGeometry(0.16, 4.1, 0.16), barMat);
    bar.position.set(i * 0.9, 2.75, 0);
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
    radius: 2.45,
    locked,
  };
  level.portal = portal;
  return portal;
}

export function setPortalLocked(portal: ExitPortalEntity, locked: boolean): void {
  portal.locked = locked;
  portal.barrierGroup.visible = locked;
  if (locked) {
    portal.ringMat.color.setHex(0xff3b4d);
    portal.ringMat.emissive.setHex(0xff283e);
    portal.vortexMat.color.setHex(0xff2b40);
    portal.vortexMat.opacity = 0.35;
  } else {
    portal.ringMat.color.setHex(0x38b6ff);
    portal.ringMat.emissive.setHex(0x38b6ff);
    portal.vortexMat.color.setHex(0x38b6ff);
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
      tile.rimMat.emissive.setHex(Math.floor(tile.timer * 18) % 2 === 0 ? 0xff4b3b : 0xffa73b);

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
        tile.rimMat.emissive.setHex(0xff9224);
      }
    }
  }

  // 3. Animate jump pads
  for (let i = 0; i < level.jumpPads.length; i++) {
    const pad = level.jumpPads[i];
    if (pad.cooldown > 0) pad.cooldown = Math.max(0, pad.cooldown - dt);
    const pulse = (elapsed * 2.1 + i * 0.5) % 1;
    pad.ringMesh.position.y = 0.35 + pulse * 1.55;
    pad.ringMesh.scale.setScalar(1 - pulse * 0.28);
  }

  // 4. Animate shards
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
    cp.crystal.position.y = 2.0 + Math.sin(elapsed * 2.5 + cp.index) * 0.22;
  }

  // 6. Animate exit portal
  if (level.portal) {
    level.portal.mesh.children[1].rotation.z = elapsed * (level.portal.locked ? 0.3 : 1.2);
  }
}
