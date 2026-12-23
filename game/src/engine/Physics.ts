export type PlatformShape = 'box' | 'cylinder' | 'ramp';
export type RampDirection = '+x' | '-x' | '+z' | '-z';
export type PlatformTag = 'normal' | 'ramp' | 'moving' | 'crumble' | 'jumppad' | 'arena' | 'wall';

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface PlatformCollider {
  id: string;
  shape: PlatformShape;
  tag: PlatformTag;
  active: boolean;
  // World-space bounds (for cylinder, cx=(minX+maxX)/2, cz=(minZ+maxZ)/2, radius=(maxX-minX)/2)
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  minZ: number;
  maxZ: number;
  // Cylinder specifics
  cx: number;
  cz: number;
  radius: number;
  // Ramp specifics
  rampBaseY: number;
  rampTopY: number;
  rampDir: RampDirection;
  // Moving platform delta applied during the current tick
  frameDeltaX: number;
  frameDeltaY: number;
  frameDeltaZ: number;
}

export interface PlayerCollisionState {
  x: number;
  y: number; // feet Y
  z: number;
  vx: number;
  vy: number;
  vz: number;
  radius: number;
  height: number;
  grounded: boolean;
  groundPlatformId: string | null;
  groundPlatformTag: PlatformTag | null;
  landedThisFrame: boolean;
  landingSpeed: number;
}

export interface RaycastHit {
  y: number;
  distance: number;
  platformId: string;
  tag: PlatformTag;
}

export function createBoxCollider(
  id: string,
  cx: number,
  cy: number,
  cz: number,
  w: number,
  h: number,
  d: number,
  tag: PlatformTag = 'normal',
): PlatformCollider {
  return {
    id,
    shape: 'box',
    tag,
    active: true,
    minX: cx - w * 0.5,
    maxX: cx + w * 0.5,
    minY: cy - h * 0.5,
    maxY: cy + h * 0.5,
    minZ: cz - d * 0.5,
    maxZ: cz + d * 0.5,
    cx,
    cz,
    radius: Math.max(w, d) * 0.5,
    rampBaseY: cy + h * 0.5,
    rampTopY: cy + h * 0.5,
    rampDir: '-z',
    frameDeltaX: 0,
    frameDeltaY: 0,
    frameDeltaZ: 0,
  };
}

export function createCylinderCollider(
  id: string,
  cx: number,
  cy: number,
  cz: number,
  radius: number,
  h: number,
  tag: PlatformTag = 'normal',
): PlatformCollider {
  return {
    id,
    shape: 'cylinder',
    tag,
    active: true,
    minX: cx - radius,
    maxX: cx + radius,
    minY: cy - h * 0.5,
    maxY: cy + h * 0.5,
    minZ: cz - radius,
    maxZ: cz + radius,
    cx,
    cz,
    radius,
    rampBaseY: cy + h * 0.5,
    rampTopY: cy + h * 0.5,
    rampDir: '-z',
    frameDeltaX: 0,
    frameDeltaY: 0,
    frameDeltaZ: 0,
  };
}

export function createRampCollider(
  id: string,
  cx: number,
  baseY: number,
  cz: number,
  w: number,
  rise: number,
  d: number,
  rampDir: RampDirection,
  thickness = 1.0,
): PlatformCollider {
  return {
    id,
    shape: 'ramp',
    tag: 'ramp',
    active: true,
    minX: cx - w * 0.5,
    maxX: cx + w * 0.5,
    minY: baseY - thickness,
    maxY: baseY + rise,
    minZ: cz - d * 0.5,
    maxZ: cz + d * 0.5,
    cx,
    cz,
    radius: Math.max(w, d) * 0.5,
    rampBaseY: baseY,
    rampTopY: baseY + rise,
    rampDir,
    frameDeltaX: 0,
    frameDeltaY: 0,
    frameDeltaZ: 0,
  };
}

export function getRampSurfaceY(p: PlatformCollider, x: number, z: number): number {
  let t = 0;
  switch (p.rampDir) {
    case '+x':
      t = (x - p.minX) / Math.max(0.001, p.maxX - p.minX);
      break;
    case '-x':
      t = (p.maxX - x) / Math.max(0.001, p.maxX - p.minX);
      break;
    case '+z':
      t = (z - p.minZ) / Math.max(0.001, p.maxZ - p.minZ);
      break;
    case '-z':
      t = (p.maxZ - z) / Math.max(0.001, p.maxZ - p.minZ);
      break;
  }
  const clamped = Math.max(0, Math.min(1, t));
  return p.rampBaseY + (p.rampTopY - p.rampBaseY) * clamped;
}

export function overlapsHorizontal(p: PlatformCollider, x: number, z: number, radius: number): boolean {
  if (p.shape === 'cylinder') {
    const dx = x - p.cx;
    const dz = z - p.cz;
    const sumR = p.radius + radius;
    return dx * dx + dz * dz <= sumR * sumR;
  }
  return (
    x + radius > p.minX &&
    x - radius < p.maxX &&
    z + radius > p.minZ &&
    z - radius < p.maxZ
  );
}

/**
 * Resolves 3D cylinder-vs-platform collisions with moving platform velocity inheritance,
 * smooth ramp traversal, step-up forgiveness, and ground/ceiling separation.
 */
export function resolvePlayerCollisions(
  state: PlayerCollisionState,
  platforms: PlatformCollider[],
  dt: number,
): void {
  const wasGrounded = state.grounded;
  const prevVy = state.vy;
  state.landedThisFrame = false;
  state.landingSpeed = 0;

  // 1. Platform velocity inheritance: carry player with the platform they stood on last tick
  if (wasGrounded && state.groundPlatformId) {
    for (let i = 0; i < platforms.length; i++) {
      const p = platforms[i];
      if (p.active && p.id === state.groundPlatformId) {
        state.x += p.frameDeltaX;
        state.y += p.frameDeltaY;
        state.z += p.frameDeltaZ;
        break;
      }
    }
  }

  // 2. Integrate horizontal motion first, resolve side walls (skipping step-up / ramp faces)
  const prevY = state.y;
  state.x += state.vx * dt;
  state.z += state.vz * dt;

  const STEP_UP_HEIGHT = 0.42;

  for (let i = 0; i < platforms.length; i++) {
    const p = platforms[i];
    if (!p.active) continue;
    if (!overlapsHorizontal(p, state.x, state.z, state.radius)) continue;

    if (p.shape === 'ramp') {
      const surfaceY = getRampSurfaceY(p, state.x, state.z);
      // If player feet are already near or above the ramp slope, let vertical pass snap smoothly
      if (state.y + STEP_UP_HEIGHT >= surfaceY && state.y <= p.maxY + 0.5) {
        continue;
      }
      // Underneath ramp bottom
      if (state.y + state.height <= p.minY + 0.05) continue;
    } else {
      // Only treat as side wall if player's feet are significantly below top surface
      // and head is above platform bottom
      if (state.y >= p.maxY - STEP_UP_HEIGHT || state.y + state.height <= p.minY + 0.05) {
        continue;
      }
    }

    // Push horizontally out of solid platform
    if (p.shape === 'cylinder') {
      const dx = state.x - p.cx;
      const dz = state.z - p.cz;
      const dist = Math.hypot(dx, dz);
      const minDist = p.radius + state.radius;
      if (dist < minDist) {
        if (dist > 0.0001) {
          const nx = dx / dist;
          const nz = dz / dist;
          state.x = p.cx + nx * minDist;
          state.z = p.cz + nz * minDist;
          const vn = state.vx * nx + state.vz * nz;
          if (vn < 0) {
            state.vx -= vn * nx;
            state.vz -= vn * nz;
          }
        } else {
          state.z = p.cz + minDist;
        }
      }
    } else {
      const nearestX = Math.max(p.minX, Math.min(state.x, p.maxX));
      const nearestZ = Math.max(p.minZ, Math.min(state.z, p.maxZ));
      const dx = state.x - nearestX;
      const dz = state.z - nearestZ;
      const distSq = dx * dx + dz * dz;
      if (distSq < state.radius * state.radius) {
        if (distSq > 0.000001) {
          const dist = Math.sqrt(distSq);
          const nx = dx / dist;
          const nz = dz / dist;
          const push = state.radius - dist;
          state.x += nx * push;
          state.z += nz * push;
          const vn = state.vx * nx + state.vz * nz;
          if (vn < 0) {
            state.vx -= vn * nx;
            state.vz -= vn * nz;
          }
        } else {
          // Inside AABB: push along shallowest axis
          const penLeft = state.x + state.radius - p.minX;
          const penRight = p.maxX - (state.x - state.radius);
          const penBack = state.z + state.radius - p.minZ;
          const penFront = p.maxZ - (state.z - state.radius);
          const minPen = Math.min(penLeft, penRight, penBack, penFront);
          if (minPen === penLeft) {
            state.x = p.minX - state.radius;
            if (state.vx > 0) state.vx = 0;
          } else if (minPen === penRight) {
            state.x = p.maxX + state.radius;
            if (state.vx < 0) state.vx = 0;
          } else if (minPen === penBack) {
            state.z = p.minZ - state.radius;
            if (state.vz > 0) state.vz = 0;
          } else {
            state.z = p.maxZ + state.radius;
            if (state.vz < 0) state.vz = 0;
          }
        }
      }
    }
  }

  // 3. Integrate vertical motion and resolve floor/ceiling
  state.y += state.vy * dt;
  state.grounded = false;
  state.groundPlatformId = null;
  state.groundPlatformTag = null;

  let bestFloorY = -Infinity;
  let bestFloorPlatform: PlatformCollider | null = null;

  for (let i = 0; i < platforms.length; i++) {
    const p = platforms[i];
    if (!p.active) continue;
    if (!overlapsHorizontal(p, state.x, state.z, state.radius * 0.92)) continue;

    const topY = p.shape === 'ramp' ? getRampSurfaceY(p, state.x, state.z) : p.maxY;

    // Ceiling bump while moving upward
    if (state.vy > 0 && prevY + state.height <= p.minY + 0.15 && state.y + state.height > p.minY) {
      state.y = p.minY - state.height;
      state.vy = 0;
      continue;
    }

    // Floor landing / ramp adhesion
    const snapTolerance = p.shape === 'ramp' ? 0.55 : wasGrounded ? 0.45 : 0.25;
    const crossedTop =
      state.vy <= 0.5 &&
      prevY >= topY - STEP_UP_HEIGHT - Math.abs(p.frameDeltaY) - 0.15 &&
      state.y <= topY + (wasGrounded && p.shape === 'ramp' ? 0.35 : 0.08);

    const stepUpSnap =
      state.vy <= 0.5 &&
      state.y >= topY - snapTolerance &&
      state.y <= topY + 0.08;

    if (crossedTop || stepUpSnap) {
      if (topY > bestFloorY) {
        bestFloorY = topY;
        bestFloorPlatform = p;
      }
    }
  }

  if (bestFloorPlatform) {
    state.y = bestFloorY;
    if (state.vy < 0) {
      state.vy = 0;
    }
    state.grounded = true;
    state.groundPlatformId = bestFloorPlatform.id;
    state.groundPlatformTag = bestFloorPlatform.tag;
    if (!wasGrounded && prevVy < -2.5) {
      state.landedThisFrame = true;
      state.landingSpeed = Math.abs(prevVy);
    }
  }
}

/**
 * Casts a vertical ray straight down from (x, y, z) to find the closest platform surface below,
 * used to render the projected landing shadow ring.
 */
export function raycastDown(
  x: number,
  y: number,
  z: number,
  maxDist: number,
  platforms: PlatformCollider[],
): RaycastHit | null {
  let bestY = -Infinity;
  let bestPlatform: PlatformCollider | null = null;
  const originY = y + 0.15;

  for (let i = 0; i < platforms.length; i++) {
    const p = platforms[i];
    if (!p.active) continue;

    if (p.shape === 'cylinder') {
      const dx = x - p.cx;
      const dz = z - p.cz;
      if (dx * dx + dz * dz > p.radius * p.radius) continue;
    } else {
      if (x < p.minX || x > p.maxX || z < p.minZ || z > p.maxZ) continue;
    }

    const surfaceY = p.shape === 'ramp' ? getRampSurfaceY(p, x, z) : p.maxY;
    if (surfaceY <= originY && originY - surfaceY <= maxDist && surfaceY > bestY) {
      bestY = surfaceY;
      bestPlatform = p;
    }
  }

  if (!bestPlatform) return null;
  return {
    y: bestY,
    distance: Math.max(0, y - bestY),
    platformId: bestPlatform.id,
    tag: bestPlatform.tag,
  };
}

/**
 * Segment-vs-AABB/Cylinder intersection test for third-person camera collision avoidance.
 * Returns normalized t in [0, 1] for the closest blocking point along segment A -> B.
 */
export function raycastSegmentPlatforms(
  ax: number,
  ay: number,
  az: number,
  bx: number,
  by: number,
  bz: number,
  platforms: PlatformCollider[],
  padding = 0.35,
): number {
  const dx = bx - ax;
  const dy = by - ay;
  const dz = bz - az;
  let closestT = 1.0;

  for (let i = 0; i < platforms.length; i++) {
    const p = platforms[i];
    if (!p.active) continue;

    const minX = p.minX - padding;
    const maxX = p.maxX + padding;
    const minY = p.minY - padding;
    const maxY = p.maxY + padding;
    const minZ = p.minZ - padding;
    const maxZ = p.maxZ + padding;

    let tmin = 0.0;
    let tmax = closestT;

    const checkAxis = (a: number, d: number, lo: number, hi: number): boolean => {
      if (Math.abs(d) < 1e-6) {
        return a >= lo && a <= hi;
      }
      let t1 = (lo - a) / d;
      let t2 = (hi - a) / d;
      if (t1 > t2) {
        const tmp = t1;
        t1 = t2;
        t2 = tmp;
      }
      if (t1 > tmin) tmin = t1;
      if (t2 < tmax) tmax = t2;
      return tmin <= tmax;
    };

    if (
      checkAxis(ax, dx, minX, maxX) &&
      checkAxis(ay, dy, minY, maxY) &&
      checkAxis(az, dz, minZ, maxZ)
    ) {
      if (tmin > 0.05 && tmin < closestT) {
        closestT = tmin;
      }
    }
  }

  return closestT;
}

export interface WallContact {
  platformId: string;
  tag: PlatformTag;
  normalX: number;
  normalZ: number;
  wallSurfaceX: number;
  wallSurfaceZ: number;
}

/**
 * Detects a nearby vertical wall face suitable for wall running.
 * Checks solid boxes (including dedicated wall-run panels and tall island walls)
 * where the player's body overlaps the wall vertically and is within attach reach.
 */
export function detectWallContact(
  x: number,
  y: number,
  z: number,
  radius: number,
  height: number,
  platforms: PlatformCollider[],
  reach = 0.42,
): WallContact | null {
  let best: WallContact | null = null;
  let bestDist = Infinity;

  for (let i = 0; i < platforms.length; i++) {
    const p = platforms[i];
    if (!p.active || p.shape !== 'box') continue;

    // Require wall to have enough vertical height to run along
    const wallHeight = p.maxY - p.minY;
    if (wallHeight < 1.6) continue;

    // Player torso must vertically overlap the wall face (not standing on top or underneath)
    const bodyBottom = y + 0.25;
    const bodyTop = y + height - 0.15;
    if (bodyTop <= p.minY + 0.15 || bodyBottom >= p.maxY - 0.15) continue;

    const maxProbe = radius + reach;

    // Check X faces (minX and maxX) if Z overlaps wall span
    if (z >= p.minZ - 0.15 && z <= p.maxZ + 0.15) {
      const distLeft = p.minX - x;
      if (distLeft >= radius * 0.5 && distLeft <= maxProbe && distLeft < bestDist) {
        bestDist = distLeft;
        best = {
          platformId: p.id,
          tag: p.tag,
          normalX: -1,
          normalZ: 0,
          wallSurfaceX: p.minX,
          wallSurfaceZ: z,
        };
      }
      const distRight = x - p.maxX;
      if (distRight >= radius * 0.5 && distRight <= maxProbe && distRight < bestDist) {
        bestDist = distRight;
        best = {
          platformId: p.id,
          tag: p.tag,
          normalX: 1,
          normalZ: 0,
          wallSurfaceX: p.maxX,
          wallSurfaceZ: z,
        };
      }
    }

    // Check Z faces (minZ and maxZ) if X overlaps wall span
    if (x >= p.minX - 0.15 && x <= p.maxX + 0.15) {
      const distBack = p.minZ - z;
      if (distBack >= radius * 0.5 && distBack <= maxProbe && distBack < bestDist) {
        bestDist = distBack;
        best = {
          platformId: p.id,
          tag: p.tag,
          normalX: 0,
          normalZ: -1,
          wallSurfaceX: x,
          wallSurfaceZ: p.minZ,
        };
      }
      const distFront = z - p.maxZ;
      if (distFront >= radius * 0.5 && distFront <= maxProbe && distFront < bestDist) {
        bestDist = distFront;
        best = {
          platformId: p.id,
          tag: p.tag,
          normalX: 0,
          normalZ: 1,
          wallSurfaceX: x,
          wallSurfaceZ: p.maxZ,
        };
      }
    }
  }

  return best;
}

