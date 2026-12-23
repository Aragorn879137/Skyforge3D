import * as THREE from 'three';
import { InputSnapshot } from '../engine/InputManager';
import { PlayerController } from '../player/PlayerController';

export interface ThermalColumn {
  id: string;
  x: number;
  baseY: number;
  topY: number;
  z: number;
  radius: number;
  liftStrength: number;
  mesh: THREE.Group;
  rings: THREE.Mesh[];
}

export interface BoostRail {
  id: string;
  name: string;
  curve: THREE.CatmullRomCurve3;
  length: number;
  entryPos: THREE.Vector3;
  entryRadius: number;
  speed: number;
  mesh: THREE.Group;
  ringMeshes: THREE.Mesh[];
}

export interface GrappleAnchor {
  id: string;
  x: number;
  y: number;
  z: number;
  mesh: THREE.Group;
  core: THREE.Mesh;
  ring: THREE.Mesh;
}

export interface TraversalStepResult {
  gliding: boolean;
  gliderJustOpened: boolean;
  inThermal: boolean;
  onLaunchRail: boolean;
  railJustEntered: boolean;
  grappleJustFired: boolean;
  activeGrappleTarget: { x: number; y: number; z: number } | null;
  lockedReticle: { visible: boolean; screenX: number; screenY: number } | null;
}

export class TraversalSystems {
  public readonly group = new THREE.Group();
  public readonly thermals: ThermalColumn[] = [];
  public readonly boostRails: BoostRail[] = [];
  public readonly grappleAnchors: GrappleAnchor[] = [];

  // Active state
  public gliding = false;
  public airTime = 0;
  private activeRail: BoostRail | null = null;
  private railProgress = 0;
  private railCooldown = 0;

  private activeGrapple: GrappleAnchor | null = null;
  private grappleTimer = 0;
  private grappleCooldown = 0;

  private readonly tmpVec = new THREE.Vector3();
  private readonly tmpVec2 = new THREE.Vector3();

  public addThermal(
    id: string,
    x: number,
    baseY: number,
    topY: number,
    z: number,
    radius = 6.5,
    liftStrength = 48,
  ): ThermalColumn {
    const height = Math.max(8, topY - baseY);
    const g = new THREE.Group();

    // Translucent vertical shimmering wind column
    const colMat = new THREE.MeshBasicMaterial({
      color: 0x62f2ff,
      transparent: true,
      opacity: 0.14,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const colMesh = new THREE.Mesh(
      new THREE.CylinderGeometry(radius * 0.85, radius, height, 18, 1, true),
      colMat,
    );
    colMesh.position.y = height * 0.5;
    g.add(colMesh);

    // Rising wind rings
    const rings: THREE.Mesh[] = [];
    const ringGeo = new THREE.TorusGeometry(radius * 0.72, 0.14, 8, 24);
    ringGeo.rotateX(Math.PI / 2);
    const ringMat = new THREE.MeshBasicMaterial({
      color: 0x8ef8ff,
      transparent: true,
      opacity: 0.52,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const ringCount = Math.max(3, Math.floor(height / 14));
    for (let i = 0; i < ringCount; i++) {
      const r = new THREE.Mesh(ringGeo, ringMat);
      r.position.y = (i / ringCount) * height;
      g.add(r);
      rings.push(r);
    }

    g.position.set(x, baseY, z);
    this.group.add(g);

    const thermal: ThermalColumn = {
      id,
      x,
      baseY,
      topY,
      z,
      radius,
      liftStrength,
      mesh: g,
      rings,
    };
    this.thermals.push(thermal);
    return thermal;
  }

  public addBoostRail(
    id: string,
    name: string,
    points: Array<[number, number, number]>,
    speed = 74,
    ringCount = 7,
  ): BoostRail {
    const vecs = points.map(([x, y, z]) => new THREE.Vector3(x, y, z));
    const curve = new THREE.CatmullRomCurve3(vecs);
    const length = curve.getLength();
    const g = new THREE.Group();
    const ringMeshes: THREE.Mesh[] = [];

    // Glowing guide stream tube along the spline
    const tubeGeo = new THREE.TubeGeometry(curve, Math.max(24, ringCount * 5), 0.16, 6, false);
    const tubeMat = new THREE.MeshBasicMaterial({
      color: 0x38f0ff,
      transparent: true,
      opacity: 0.42,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    g.add(new THREE.Mesh(tubeGeo, tubeMat));

    // Glowing ring gates along the launch rail
    const entryMat = new THREE.MeshStandardMaterial({
      color: 0xffd15c,
      emissive: 0xffa61e,
      emissiveIntensity: 1.8,
      roughness: 0.2,
    });
    const ringMat = new THREE.MeshStandardMaterial({
      color: 0x20e2c9,
      emissive: 0x16d6be,
      emissiveIntensity: 1.5,
      roughness: 0.2,
    });
    const ringGeo = new THREE.TorusGeometry(3.2, 0.22, 10, 28);

    for (let i = 0; i < ringCount; i++) {
      const t = i / Math.max(1, ringCount - 1);
      const pos = curve.getPointAt(t);
      const tan = curve.getTangentAt(t);
      const mesh = new THREE.Mesh(ringGeo, i === 0 ? entryMat : ringMat);
      mesh.position.copy(pos);
      mesh.lookAt(pos.clone().add(tan));
      g.add(mesh);
      ringMeshes.push(mesh);
    }

    this.group.add(g);
    const rail: BoostRail = {
      id,
      name,
      curve,
      length,
      entryPos: vecs[0].clone(),
      entryRadius: 4.0,
      speed,
      mesh: g,
      ringMeshes,
    };
    this.boostRails.push(rail);
    return rail;
  }

  public addGrappleAnchor(id: string, x: number, y: number, z: number): GrappleAnchor {
    const g = new THREE.Group();
    const coreMat = new THREE.MeshStandardMaterial({
      color: 0x7efce8,
      emissive: 0x20e2c9,
      emissiveIntensity: 2.0,
      roughness: 0.15,
    });
    const core = new THREE.Mesh(new THREE.OctahedronGeometry(0.85, 0), coreMat);
    g.add(core);

    const ringMat = new THREE.MeshBasicMaterial({
      color: 0xffd15c,
      transparent: true,
      opacity: 0.85,
    });
    const ring = new THREE.Mesh(new THREE.TorusGeometry(1.55, 0.12, 8, 24), ringMat);
    g.add(ring);

    g.position.set(x, y, z);
    this.group.add(g);

    const anchor: GrappleAnchor = { id, x, y, z, mesh: g, core, ring };
    this.grappleAnchors.push(anchor);
    return anchor;
  }

  public reset(): void {
    this.gliding = false;
    this.airTime = 0;
    this.activeRail = null;
    this.railProgress = 0;
    this.railCooldown = 0;
    this.activeGrapple = null;
    this.grappleTimer = 0;
    this.grappleCooldown = 0;
  }

  public isControllingPlayer(): boolean {
    return this.activeRail !== null;
  }

  /**
   * Finds the closest visible grapple anchor within reach and projects it to screen coords.
   */
  public findBestGrappleAnchor(
    playerX: number,
    playerY: number,
    playerZ: number,
    camera: THREE.PerspectiveCamera | null,
    maxRange = 42,
  ): { anchor: GrappleAnchor; screenX: number; screenY: number } | null {
    let best: GrappleAnchor | null = null;
    let bestScore = Infinity;
    let bestScreenX = 0.5;
    let bestScreenY = 0.45;

    for (let i = 0; i < this.grappleAnchors.length; i++) {
      const a = this.grappleAnchors[i];
      const dx = a.x - playerX;
      const dy = a.y - (playerY + 1.2);
      const dz = a.z - playerZ;
      const dist = Math.hypot(dx, dy, dz);
      if (dist < 4.5 || dist > maxRange) continue;

      let sx = 0.5;
      let sy = 0.45;
      if (camera) {
        this.tmpVec.set(a.x, a.y, a.z).project(camera);
        // Must be in front of camera and roughly within center viewport
        if (this.tmpVec.z > 1 || this.tmpVec.z < -1) continue;
        if (Math.abs(this.tmpVec.x) > 0.78 || Math.abs(this.tmpVec.y) > 0.78) continue;
        sx = (this.tmpVec.x + 1) * 0.5;
        sy = (1 - this.tmpVec.y) * 0.5;
        const centerBias = Math.hypot(this.tmpVec.x, this.tmpVec.y) * 18;
        const score = dist + centerBias;
        if (score < bestScore) {
          bestScore = score;
          best = a;
          bestScreenX = sx;
          bestScreenY = sy;
        }
      } else if (dist < bestScore) {
        bestScore = dist;
        best = a;
      }
    }

    return best ? { anchor: best, screenX: bestScreenX, screenY: bestScreenY } : null;
  }

  /**
   * Updates thermal animations, glider, boost rail propulsion, and aerial grapple hooks.
   */
  public update(
    player: PlayerController,
    input: InputSnapshot,
    cameraYaw: number,
    camera: THREE.PerspectiveCamera | null,
    elapsed: number,
    dt: number,
  ): TraversalStepResult {
    const res: TraversalStepResult = {
      gliding: false,
      gliderJustOpened: false,
      inThermal: false,
      onLaunchRail: false,
      railJustEntered: false,
      grappleJustFired: false,
      activeGrappleTarget: null,
      lockedReticle: null,
    };

    if (this.railCooldown > 0) this.railCooldown = Math.max(0, this.railCooldown - dt);
    if (this.grappleCooldown > 0) this.grappleCooldown = Math.max(0, this.grappleCooldown - dt);

    // Animate thermals, boost rings, and grapple anchors
    for (let i = 0; i < this.thermals.length; i++) {
      const th = this.thermals[i];
      const height = th.topY - th.baseY;
      for (let r = 0; r < th.rings.length; r++) {
        const phase = ((elapsed * 0.65 + r / th.rings.length) % 1);
        th.rings[r].position.y = phase * height;
        th.rings[r].rotation.z = elapsed * 1.4 + r;
      }
    }
    for (let i = 0; i < this.grappleAnchors.length; i++) {
      const a = this.grappleAnchors[i];
      a.core.rotation.y = elapsed * 2.2 + i;
      a.ring.rotation.x = elapsed * 1.6 + i;
      a.ring.rotation.y = elapsed * 1.1;
    }

    // 1. Active Boost Rail spline ride
    if (this.activeRail) {
      this.gliding = false;
      this.activeGrapple = null;
      const stepT = (this.activeRail.speed * dt) / Math.max(1, this.activeRail.length);
      this.railProgress += stepT;

      if (this.railProgress >= 1) {
        const endPos = this.activeRail.curve.getPointAt(1);
        const endTan = this.activeRail.curve.getTangentAt(1);
        player.state.x = endPos.x;
        player.state.y = endPos.y;
        player.state.z = endPos.z;
        player.state.vx = endTan.x * 22;
        player.state.vy = Math.max(10, endTan.y * 22 + 8);
        player.state.vz = endTan.z * 22;
        player.canDoubleJump = true;
        this.activeRail = null;
        this.railCooldown = 0.85;
      } else {
        const pos = this.activeRail.curve.getPointAt(this.railProgress);
        const tan = this.activeRail.curve.getTangentAt(this.railProgress);
        player.state.x = pos.x;
        player.state.y = pos.y - 0.9;
        player.state.z = pos.z;
        player.state.vx = tan.x * this.activeRail.speed;
        player.state.vy = tan.y * this.activeRail.speed;
        player.state.vz = tan.z * this.activeRail.speed;
        player.state.grounded = false;
        player.canDoubleJump = true;
        res.onLaunchRail = true;
        return res;
      }
    }

    // Check entry into any Boost Gate Launch Rail
    if (this.railCooldown <= 0) {
      for (let i = 0; i < this.boostRails.length; i++) {
        const rail = this.boostRails[i];
        const d = Math.hypot(
          player.state.x - rail.entryPos.x,
          player.state.y + 0.9 - rail.entryPos.y,
          player.state.z - rail.entryPos.z,
        );
        if (d <= rail.entryRadius) {
          this.activeRail = rail;
          this.railProgress = 0.02;
          this.gliding = false;
          this.activeGrapple = null;
          const tan = rail.curve.getTangentAt(0.02);
          player.state.vx = tan.x * rail.speed;
          player.state.vy = tan.y * rail.speed;
          player.state.vz = tan.z * rail.speed;
          res.onLaunchRail = true;
          res.railJustEntered = true;
          return res;
        }
      }
    }

    // 2. Active Aerial Grapple Pull
    if (this.activeGrapple) {
      this.grappleTimer -= dt;
      const dx = this.activeGrapple.x - player.state.x;
      const dy = this.activeGrapple.y + 1.2 - player.state.y;
      const dz = this.activeGrapple.z - player.state.z;
      const dist = Math.hypot(dx, dy, dz);

      if (this.grappleTimer <= 0 || dist < 2.8) {
        // Release slingshot upward & forward past the anchor
        const norm = Math.max(0.1, dist);
        player.state.vx = (dx / norm) * 18.0;
        player.state.vz = (dz / norm) * 18.0;
        player.state.vy = 18.5;
        player.canDoubleJump = true;
        this.activeGrapple = null;
        this.grappleCooldown = 0.35;
      } else {
        const pullSpeed = 42.0;
        player.state.vx = (dx / dist) * pullSpeed;
        player.state.vy = (dy / dist) * pullSpeed;
        player.state.vz = (dz / dist) * pullSpeed;
        player.state.grounded = false;
        res.activeGrappleTarget = {
          x: this.activeGrapple.x,
          y: this.activeGrapple.y,
          z: this.activeGrapple.z,
        };
      }
    }

    // Locate closest grapple anchor & fire on input
    const candidate = this.findBestGrappleAnchor(
      player.state.x,
      player.state.y,
      player.state.z,
      camera,
    );
    if (candidate && !this.activeGrapple) {
      res.lockedReticle = {
        visible: true,
        screenX: candidate.screenX,
        screenY: candidate.screenY,
      };
      if (input.grapplePressed && this.grappleCooldown <= 0 && (!player.state.grounded || true)) {
        this.activeGrapple = candidate.anchor;
        this.grappleTimer = 0.44;
        this.gliding = false;
        player.canDoubleJump = true;
        res.grappleJustFired = true;
        res.activeGrappleTarget = {
          x: candidate.anchor.x,
          y: candidate.anchor.y,
          z: candidate.anchor.z,
        };
      }
    }

    // 3. Track airborne time for Energy Glider deployment
    if (player.state.grounded || player.isWallRunning() || player.isDashing()) {
      this.airTime = 0;
      this.gliding = false;
    } else {
      this.airTime += dt;
      const wantsGlide =
        input.jumpHeld &&
        this.airTime > 0.24 &&
        player.state.vy < 2.0 &&
        !this.activeGrapple;

      if (wantsGlide) {
        if (!this.gliding) {
          this.gliding = true;
          res.gliderJustOpened = true;
        }
        // Smooth controllable forward glide
        const forwardX = -Math.sin(cameraYaw);
        const forwardZ = -Math.cos(cameraYaw);
        const rightX = Math.cos(cameraYaw);
        const rightZ = -Math.sin(cameraYaw);
        let dirX = rightX * input.moveX + forwardX * Math.max(0.35, input.moveZ);
        let dirZ = rightZ * input.moveX + forwardZ * Math.max(0.35, input.moveZ);
        const len = Math.hypot(dirX, dirZ);
        if (len > 0.01) {
          dirX /= len;
          dirZ /= len;
        } else {
          dirX = forwardX;
          dirZ = forwardZ;
        }
        const glideSpeed = 17.5;
        const steerRate = 1 - Math.exp(-5.5 * dt);
        player.state.vx += (dirX * glideSpeed - player.state.vx) * steerRate;
        player.state.vz += (dirZ * glideSpeed - player.state.vz) * steerRate;
        // Soft sink rate while gliding (crisp air-catch when unfolding wings mid-fall)
        if (player.state.vy < -3.2) {
          player.state.vy += (-3.2 - player.state.vy) * (1 - Math.exp(-20 * dt));
        }
      } else {
        this.gliding = false;
      }
    }

    // 4. Thermal Updraft Columns
    for (let i = 0; i < this.thermals.length; i++) {
      const th = this.thermals[i];
      const distXZ = Math.hypot(player.state.x - th.x, player.state.z - th.z);
      if (distXZ <= th.radius && player.state.y >= th.baseY - 2 && player.state.y <= th.topY) {
        res.inThermal = true;
        const mult = this.gliding ? 1.45 : 0.95;
        const maxUp = this.gliding ? 26.0 : 18.0;
        player.state.vy = Math.min(maxUp, player.state.vy + th.liftStrength * mult * dt);
        player.state.grounded = false;
        player.canDoubleJump = true;
        this.tmpVec2.set(player.state.vx, player.state.vy, player.state.vz);
        break;
      }
    }

    res.gliding = this.gliding;
    return res;
  }
}
