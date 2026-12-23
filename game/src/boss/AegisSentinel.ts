import * as THREE from 'three';
import { BossHudState } from '../types';

export interface BossShockwave {
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  radius: number;
  maxRadius: number;
  speed: number;
  active: boolean;
}

export interface BossUpdateResult {
  hitCore: boolean;
  bossDefeatedNow: boolean;
  playerDamaged: boolean;
  knockX: number;
  knockZ: number;
  shockwaveSpawned: boolean;
}

export class AegisSentinel {
  public readonly group = new THREE.Group();
  public readonly centerX: number;
  public readonly arenaY: number;
  public readonly centerZ: number;
  public readonly arenaRadius: number;

  public active = false;
  public defeated = false;
  public hp = 3;
  public readonly maxHp = 3;

  private readonly bodyGroup = new THREE.Group();
  private readonly rings: THREE.Mesh[] = [];
  private readonly topCore: THREE.Mesh;
  private readonly coreMat: THREE.MeshStandardMaterial;
  private readonly beamGroup = new THREE.Group();
  private readonly beamMeshes: THREE.Mesh[] = [];
  private readonly shockwaves: BossShockwave[] = [];

  private hoverHeight = 4.6;
  private beamAngle = 0;
  private beamActive = false;
  private attackTimer = 1.6;
  private hurtInvulnTimer = 0;
  private hitFlashTimer = 0;
  private phaseTimer = 0;

  constructor(centerX: number, arenaY: number, centerZ: number, arenaRadius = 22) {
    this.centerX = centerX;
    this.arenaY = arenaY;
    this.centerZ = centerZ;
    this.arenaRadius = arenaRadius;

    this.group.position.set(centerX, arenaY, centerZ);

    // Ancient carved stone & bronze octahedral sky guardian
    const chassisMat = new THREE.MeshStandardMaterial({
      color: 0x4b535e,
      roughness: 0.45,
      metalness: 0.45,
    });
    const chassis = new THREE.Mesh(new THREE.OctahedronGeometry(2.35, 1), chassisMat);
    chassis.castShadow = true;
    this.bodyGroup.add(chassis);

    // 3 rotating concentric ancient turquoise & gold rings (one shatters per hit!)
    const ringColors = [0x14b8a6, 0x20e2c9, 0xf59e0b];
    const ringRadii = [3.4, 4.2, 5.0];
    for (let i = 0; i < 3; i++) {
      const rMat = new THREE.MeshStandardMaterial({
        color: ringColors[i],
        emissive: ringColors[i],
        emissiveIntensity: 0.9,
        roughness: 0.25,
        metalness: 0.45,
      });
      const ring = new THREE.Mesh(new THREE.TorusGeometry(ringRadii[i], 0.2, 10, 36), rMat);
      ring.rotation.x = i * 0.7 + 0.4;
      ring.rotation.y = i * 0.9;
      this.bodyGroup.add(ring);
      this.rings.push(ring);
    }

    // Vulnerable exposed top core (amber/cyan beacon above the chassis)
    this.coreMat = new THREE.MeshStandardMaterial({
      color: 0xffd166,
      emissive: 0xff9224,
      emissiveIntensity: 2.6,
      roughness: 0.1,
    });
    this.topCore = new THREE.Mesh(new THREE.OctahedronGeometry(1.15, 0), this.coreMat);
    this.topCore.position.y = 3.25;
    this.bodyGroup.add(this.topCore);

    // Glowing target halo circling top core to telegraph slam point
    const halo = new THREE.Mesh(
      new THREE.TorusGeometry(1.65, 0.08, 8, 28),
      new THREE.MeshBasicMaterial({ color: 0xffc857 }),
    );
    halo.rotation.x = Math.PI / 2;
    halo.position.y = 3.25;
    this.bodyGroup.add(halo);

    this.bodyGroup.position.y = this.hoverHeight;
    this.group.add(this.bodyGroup);

    // Rotating sweep beams (2 opposing beams at jumpable height ~0.95m above floor)
    const beamMat = new THREE.MeshBasicMaterial({
      color: 0xff4b4b,
      transparent: true,
      opacity: 0.85,
      blending: THREE.AdditiveBlending,
    });
    const beamLen = arenaRadius - 2.0;
    for (let i = 0; i < 2; i++) {
      const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.18, beamLen, 10), beamMat);
      beam.rotation.z = Math.PI / 2;
      beam.position.x = (i === 0 ? 1 : -1) * (beamLen * 0.5 + 1.4);
      this.beamGroup.add(beam);
      this.beamMeshes.push(beam);
    }
    this.beamGroup.position.y = 0.95;
    this.beamGroup.visible = false;
    this.group.add(this.beamGroup);

    // Shockwave pool (jumpable expanding floor rings)
    const swGeo = new THREE.TorusGeometry(1.0, 0.26, 10, 48);
    swGeo.rotateX(Math.PI / 2);
    for (let i = 0; i < 3; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: 0xff7a2f,
        transparent: true,
        opacity: 0.9,
        blending: THREE.AdditiveBlending,
      });
      const mesh = new THREE.Mesh(swGeo, mat);
      mesh.position.y = 0.42;
      mesh.visible = false;
      this.group.add(mesh);
      this.shockwaves.push({
        mesh,
        mat,
        radius: 1,
        maxRadius: arenaRadius - 0.5,
        speed: 9.8,
        active: false,
      });
    }
  }

  public getCoreWorldPosition(): { x: number; y: number; z: number } {
    return {
      x: this.centerX,
      y: this.arenaY + this.bodyGroup.position.y + this.topCore.position.y,
      z: this.centerZ,
    };
  }

  public getHudState(): BossHudState {
    return {
      active: this.active && !this.defeated,
      name: 'AEGIS SENTINEL',
      hp: this.hp,
      maxHp: this.maxHp,
      defeated: this.defeated,
      hint: 'Use arena Jump Pads to slam the exposed amber Top Core!',
    };
  }

  public applyCoreHit(): { defeatedNow: boolean } {
    if (this.defeated || this.hurtInvulnTimer > 0) {
      return { defeatedNow: false };
    }
    this.hp = Math.max(0, this.hp - 1);
    this.hurtInvulnTimer = 1.15;
    this.hitFlashTimer = 0.45;

    // Shed one outer rotating ring on each hit
    const ringIdx = this.hp;
    if (this.rings[ringIdx]) {
      this.rings[ringIdx].visible = false;
    }

    if (this.hp <= 0) {
      this.defeated = true;
      this.active = false;
      this.bodyGroup.visible = false;
      this.beamGroup.visible = false;
      for (const sw of this.shockwaves) {
        sw.active = false;
        sw.mesh.visible = false;
      }
      return { defeatedNow: true };
    }
    return { defeatedNow: false };
  }

  public update(
    playerX: number,
    playerY: number,
    playerZ: number,
    playerVy: number,
    playerInvuln: boolean,
    elapsed: number,
    dt: number,
  ): BossUpdateResult {
    const result: BossUpdateResult = {
      hitCore: false,
      bossDefeatedNow: false,
      playerDamaged: false,
      knockX: 0,
      knockZ: 0,
      shockwaveSpawned: false,
    };

    if (this.defeated) return result;

    // Activate boss encounter once player steps onto the circular arena
    const distFromCenter = Math.hypot(playerX - this.centerX, playerZ - this.centerZ);
    if (!this.active && distFromCenter <= this.arenaRadius + 1.5 && playerY >= this.arenaY - 2) {
      this.active = true;
      this.attackTimer = 1.4;
    }

    // Idle hover & ring rotation
    this.phaseTimer += dt;
    const hoverBob = Math.sin(elapsed * 2.1) * 0.45;
    this.bodyGroup.position.y = this.hoverHeight + hoverBob;
    this.topCore.rotation.y = elapsed * 2.8;
    this.topCore.rotation.x = Math.sin(elapsed * 1.9) * 0.35;

    const angerSpeed = 1 + (this.maxHp - this.hp) * 0.38;
    for (let i = 0; i < this.rings.length; i++) {
      if (!this.rings[i].visible) continue;
      this.rings[i].rotation.x += dt * (0.7 + i * 0.35) * angerSpeed;
      this.rings[i].rotation.y += dt * (0.9 - i * 0.25) * angerSpeed;
    }

    if (this.hurtInvulnTimer > 0) {
      this.hurtInvulnTimer = Math.max(0, this.hurtInvulnTimer - dt);
    }
    if (this.hitFlashTimer > 0) {
      this.hitFlashTimer = Math.max(0, this.hitFlashTimer - dt);
      this.coreMat.emissive.setHex(Math.floor(this.hitFlashTimer * 24) % 2 === 0 ? 0xffffff : 0xff3b4d);
    } else {
      this.coreMat.emissive.setHex(0xff9224);
    }

    if (!this.active) return result;

    // 1. Check player slamming / striking the exposed top core
    const core = this.getCoreWorldPosition();
    const coreDx = playerX - core.x;
    const coreDy = playerY + 0.9 - core.y;
    const coreDz = playerZ - core.z;
    const coreDist = Math.hypot(coreDx, coreDy, coreDz);
    const playerAboveMid = playerY >= core.y - 2.1;

    if (this.hurtInvulnTimer <= 0 && coreDist <= 2.95 && (playerAboveMid || playerVy < -1.0)) {
      const { defeatedNow } = this.applyCoreHit();
      result.hitCore = true;
      result.bossDefeatedNow = defeatedNow;
      return result;
    }

    // 2. Shockwave spawning at fair, readable intervals
    this.attackTimer -= dt;
    if (this.attackTimer <= 0) {
      this.attackTimer = Math.max(2.3, 3.4 - (this.maxHp - this.hp) * 0.45);
      const sw = this.shockwaves.find((s) => !s.active);
      if (sw) {
        sw.active = true;
        sw.radius = 2.0;
        sw.speed = 9.6 + (this.maxHp - this.hp) * 1.4;
        sw.mesh.scale.setScalar(sw.radius);
        sw.mat.opacity = 0.92;
        sw.mesh.visible = true;
        result.shockwaveSpawned = true;
      }
    }

    // Update shockwaves & test jumpable ring collision
    for (let i = 0; i < this.shockwaves.length; i++) {
      const sw = this.shockwaves[i];
      if (!sw.active) continue;
      sw.radius += sw.speed * dt;
      sw.mesh.scale.setScalar(sw.radius);
      const lifeRatio = 1 - sw.radius / sw.maxRadius;
      sw.mat.opacity = Math.max(0, lifeRatio * 0.92);

      if (!playerInvuln && distFromCenter <= this.arenaRadius + 0.5) {
        const ringDelta = Math.abs(distFromCenter - sw.radius);
        // Fair jumpable height: feet below arenaY + 1.05m get hit
        if (ringDelta < 0.72 && playerY < this.arenaY + 1.05 && playerY > this.arenaY - 1.0) {
          result.playerDamaged = true;
          const len = Math.max(0.01, distFromCenter);
          result.knockX = (playerX - this.centerX) / len;
          result.knockZ = (playerZ - this.centerZ) / len;
        }
      }

      if (sw.radius >= sw.maxRadius) {
        sw.active = false;
        sw.mesh.visible = false;
      }
    }

    // 3. Rotating sweep beams (engage smoothly after 2.2s in arena)
    if (this.phaseTimer >= 2.2) {
      this.beamActive = true;
      this.beamGroup.visible = true;
      const beamRotSpeed = 0.58 + (this.maxHp - this.hp) * 0.18;
      this.beamAngle += beamRotSpeed * dt;
      this.beamGroup.rotation.y = this.beamAngle;

      if (!playerInvuln && this.beamActive && distFromCenter > 2.0 && distFromCenter < this.arenaRadius - 1.2) {
        // Compute player distance to the rotating beam line in XZ plane
        const dirX = Math.cos(-this.beamAngle);
        const dirZ = Math.sin(-this.beamAngle);
        const relX = playerX - this.centerX;
        const relZ = playerZ - this.centerZ;
        const perpDist = Math.abs(relX * -dirZ + relZ * dirX);

        // Beam is at y = arenaY + 0.95; player can cleanly jump over it!
        if (perpDist < 0.65 && playerY < this.arenaY + 1.25 && playerY + 1.8 > this.arenaY + 0.55) {
          result.playerDamaged = true;
          const len = Math.max(0.01, distFromCenter);
          result.knockX = relX / len;
          result.knockZ = relZ / len;
        }
      }
    }

    return result;
  }
}
