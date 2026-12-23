import * as THREE from 'three';

export type RegionId = 'hub' | 'east' | 'north' | 'west' | 'south';

export interface FastTravelBeacon {
  id: RegionId;
  name: string;
  x: number;
  y: number;
  z: number;
  unlocked: boolean;
  mesh: THREE.Group;
  crystal: THREE.Mesh;
  crystalMat: THREE.MeshStandardMaterial;
  beam: THREE.Mesh;
}

export interface CoreRelic {
  id: string;
  regionId: RegionId;
  name: string;
  x: number;
  y: number;
  z: number;
  lockedBySentinel: boolean;
  collected: boolean;
  mesh: THREE.Group;
  gem: THREE.Mesh;
  ring: THREE.Mesh;
}

export interface RelicShrine {
  group: THREE.Group;
  x: number;
  y: number;
  z: number;
  sockets: THREE.MeshStandardMaterial[];
  haloRing: THREE.Mesh;
}

export interface PatrolLaserDrone {
  id: string;
  mesh: THREE.Group;
  originX: number;
  originY: number;
  originZ: number;
  patrolRadius: number;
  speed: number;
  phase: number;
  beamAngle: number;
  beamLength: number;
}

export interface TimedRingChallenge {
  id: string;
  name: string;
  regionId: RegionId;
  startPos: THREE.Vector3;
  timeLimit: number;
  ringPositions: THREE.Vector3[];
  completed: boolean;
  startGateMesh: THREE.Group;
  ringMeshes: THREE.Mesh[];
}

export interface ChallengeTickResult {
  unlockedBeacon: FastTravelBeacon | null;
  collectedRelic: CoreRelic | null;
  droneHit: { knockX: number; knockZ: number } | null;
  challengeStarted: string | null;
  challengeRingPassed: boolean;
  challengeCompleted: string | null;
  challengeFailed: string | null;
}

export class WorldChallenges {
  public readonly group = new THREE.Group();
  public readonly beacons: FastTravelBeacon[] = [];
  public readonly relics: CoreRelic[] = [];
  public readonly drones: PatrolLaserDrone[] = [];
  public readonly timedChallenges: TimedRingChallenge[] = [];
  public shrine: RelicShrine | null = null;

  public activeChallenge: TimedRingChallenge | null = null;
  public activeRingIndex = 0;
  public activeChallengeTimer = 0;

  public buildRelicShrine(x: number, y: number, z: number): RelicShrine {
    const g = new THREE.Group();
    const stoneMat = new THREE.MeshStandardMaterial({ color: 0x9b9284, roughness: 0.72 });
    const base = new THREE.Mesh(new THREE.CylinderGeometry(5.5, 6.4, 1.0, 12), stoneMat);
    base.position.y = 0.5;
    base.receiveShadow = true;
    g.add(base);

    const centralPillar = new THREE.Mesh(new THREE.CylinderGeometry(1.1, 1.5, 4.6, 8), stoneMat);
    centralPillar.position.y = 2.8;
    centralPillar.castShadow = true;
    g.add(centralPillar);

    const haloMat = new THREE.MeshStandardMaterial({
      color: 0x20e2c9,
      emissive: 0x18d6be,
      emissiveIntensity: 1.4,
      roughness: 0.2,
    });
    const haloRing = new THREE.Mesh(new THREE.TorusGeometry(2.6, 0.16, 10, 36), haloMat);
    haloRing.position.y = 5.9;
    g.add(haloRing);

    // 5 Relic progress sockets around the Shrine pedestal
    const sockets: THREE.MeshStandardMaterial[] = [];
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2;
      const ped = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.6, 1.4, 6), stoneMat);
      ped.position.set(Math.cos(a) * 3.8, 1.4, Math.sin(a) * 3.8);
      g.add(ped);

      const orbMat = new THREE.MeshStandardMaterial({
        color: 0x3b4d54,
        emissive: 0x162428,
        emissiveIntensity: 0.3,
        roughness: 0.25,
      });
      const orb = new THREE.Mesh(new THREE.OctahedronGeometry(0.42, 0), orbMat);
      orb.position.set(Math.cos(a) * 3.8, 2.55, Math.sin(a) * 3.8);
      g.add(orb);
      sockets.push(orbMat);
    }

    g.position.set(x, y, z);
    this.group.add(g);
    this.shrine = { group: g, x, y, z, sockets, haloRing };
    return this.shrine;
  }

  public addBeacon(
    id: RegionId,
    name: string,
    x: number,
    y: number,
    z: number,
    initiallyUnlocked = false,
  ): FastTravelBeacon {
    const g = new THREE.Group();
    const stoneMat = new THREE.MeshStandardMaterial({ color: 0x8e8679, roughness: 0.75 });
    const plinth = new THREE.Mesh(new THREE.CylinderGeometry(2.1, 2.6, 0.45, 8), stoneMat);
    plinth.position.y = 0.22;
    g.add(plinth);

    const crystalMat = new THREE.MeshStandardMaterial({
      color: initiallyUnlocked ? 0x20e2c9 : 0x627a88,
      emissive: initiallyUnlocked ? 0x14d4bc : 0x223642,
      emissiveIntensity: initiallyUnlocked ? 2.0 : 0.4,
      roughness: 0.2,
    });
    const crystal = new THREE.Mesh(new THREE.OctahedronGeometry(0.95, 0), crystalMat);
    crystal.scale.set(0.85, 1.55, 0.85);
    crystal.position.y = 3.0;
    g.add(crystal);

    // Tall sky-visible beacon light spire so players spot unlocked landmarks across 1,200 units
    const beamMat = new THREE.MeshBasicMaterial({
      color: 0x52f7e2,
      transparent: true,
      opacity: initiallyUnlocked ? 0.26 : 0.06,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 1.4, 95, 12, 1, true), beamMat);
    beam.position.y = 48;
    g.add(beam);

    g.position.set(x, y, z);
    this.group.add(g);

    const beacon: FastTravelBeacon = {
      id,
      name,
      x,
      y,
      z,
      unlocked: initiallyUnlocked,
      mesh: g,
      crystal,
      crystalMat,
      beam,
    };
    this.beacons.push(beacon);
    return beacon;
  }

  public addRelic(
    id: string,
    regionId: RegionId,
    name: string,
    x: number,
    y: number,
    z: number,
    lockedBySentinel = false,
  ): CoreRelic {
    const g = new THREE.Group();
    const gemMat = new THREE.MeshStandardMaterial({
      color: lockedBySentinel ? 0xff5a6a : 0xffdf59,
      emissive: lockedBySentinel ? 0xd92638 : 0xff9f1a,
      emissiveIntensity: 2.0,
      roughness: 0.14,
      metalness: 0.3,
    });
    const gem = new THREE.Mesh(new THREE.OctahedronGeometry(1.1, 0), gemMat);
    gem.scale.set(0.88, 1.4, 0.88);
    g.add(gem);

    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(1.75, 0.12, 8, 28),
      new THREE.MeshBasicMaterial({ color: lockedBySentinel ? 0xff4b5c : 0xffe478 }),
    );
    g.add(ring);

    g.position.set(x, y, z);
    this.group.add(g);

    const relic: CoreRelic = {
      id,
      regionId,
      name,
      x,
      y,
      z,
      lockedBySentinel,
      collected: false,
      mesh: g,
      gem,
      ring,
    };
    this.relics.push(relic);
    return relic;
  }

  public unlockSentinelRelic(): void {
    for (const r of this.relics) {
      if (r.lockedBySentinel) {
        r.lockedBySentinel = false;
        const gMat = r.gem.material as THREE.MeshStandardMaterial;
        gMat.color.setHex(0xffdf59);
        gMat.emissive.setHex(0xff9f1a);
        (r.ring.material as THREE.MeshBasicMaterial).color.setHex(0xffe478);
      }
    }
  }

  public addPatrolDrone(
    id: string,
    originX: number,
    originY: number,
    originZ: number,
    patrolRadius = 11,
    speed = 0.85,
    phase = 0,
    beamLength = 9.5,
  ): PatrolLaserDrone {
    const g = new THREE.Group();
    const body = new THREE.Mesh(
      new THREE.OctahedronGeometry(1.0, 1),
      new THREE.MeshStandardMaterial({ color: 0x3b4858, roughness: 0.35, metalness: 0.6 }),
    );
    g.add(body);

    const eye = new THREE.Mesh(
      new THREE.SphereGeometry(0.45, 10, 10),
      new THREE.MeshBasicMaterial({ color: 0xff4b5c }),
    );
    g.add(eye);

    const beamMat = new THREE.MeshBasicMaterial({
      color: 0xff4b5c,
      transparent: true,
      opacity: 0.82,
      blending: THREE.AdditiveBlending,
    });
    const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.14, beamLength, 8), beamMat);
    beam.rotation.z = Math.PI / 2;
    beam.position.x = beamLength * 0.5;
    g.add(beam);

    g.position.set(originX, originY, originZ);
    this.group.add(g);

    const drone: PatrolLaserDrone = {
      id,
      mesh: g,
      originX,
      originY,
      originZ,
      patrolRadius,
      speed,
      phase,
      beamAngle: phase,
      beamLength,
    };
    this.drones.push(drone);
    return drone;
  }

  public addTimedChallenge(
    id: string,
    name: string,
    regionId: RegionId,
    startPos: [number, number, number],
    ringCoords: Array<[number, number, number]>,
    timeLimit: number,
  ): TimedRingChallenge {
    const startGate = new THREE.Group();
    const gateMat = new THREE.MeshStandardMaterial({
      color: 0xffc845,
      emissive: 0xf59e0b,
      emissiveIntensity: 1.6,
      roughness: 0.25,
    });
    const gateRing = new THREE.Mesh(new THREE.TorusGeometry(2.6, 0.22, 10, 28), gateMat);
    gateRing.position.y = 2.8;
    startGate.add(gateRing);

    const flag = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.6, 0),
      new THREE.MeshBasicMaterial({ color: 0xfff08a }),
    );
    flag.position.y = 5.9;
    startGate.add(flag);

    startGate.position.set(startPos[0], startPos[1], startPos[2]);
    this.group.add(startGate);

    const ringGeo = new THREE.TorusGeometry(3.4, 0.24, 10, 28);
    const ringMeshes: THREE.Mesh[] = [];
    const ringPositions = ringCoords.map(([rx, ry, rz]) => new THREE.Vector3(rx, ry, rz));

    for (let i = 0; i < ringPositions.length; i++) {
      const m = new THREE.Mesh(
        ringGeo,
        new THREE.MeshBasicMaterial({
          color: 0xffd15c,
          transparent: true,
          opacity: 0.9,
        }),
      );
      m.position.copy(ringPositions[i]);
      if (i + 1 < ringPositions.length) {
        m.lookAt(ringPositions[i + 1]);
      }
      m.visible = false;
      this.group.add(m);
      ringMeshes.push(m);
    }

    const challenge: TimedRingChallenge = {
      id,
      name,
      regionId,
      startPos: new THREE.Vector3(startPos[0], startPos[1], startPos[2]),
      timeLimit,
      ringPositions,
      completed: false,
      startGateMesh: startGate,
      ringMeshes,
    };
    this.timedChallenges.push(challenge);
    return challenge;
  }

  public syncFromSave(opts: {
    unlockedBeacons: string[];
    collectedRelics: string[];
    completedChallenges: string[];
    sentinelDefeated: boolean;
  }): void {
    const bSet = new Set(opts.unlockedBeacons);
    for (const b of this.beacons) {
      if (bSet.has(b.id)) {
        this.applyBeaconUnlockedVisual(b);
      }
    }

    const rSet = new Set(opts.collectedRelics);
    for (const r of this.relics) {
      if (rSet.has(r.id)) {
        r.collected = true;
        r.mesh.visible = false;
      }
    }
    if (opts.sentinelDefeated) {
      this.unlockSentinelRelic();
    }

    const cSet = new Set(opts.completedChallenges);
    for (const c of this.timedChallenges) {
      if (cSet.has(c.id)) {
        c.completed = true;
      }
    }

    this.refreshShrineVisuals();
  }

  public refreshShrineVisuals(): void {
    if (!this.shrine) return;
    const count = this.relics.filter((r) => r.collected).length;
    for (let i = 0; i < this.shrine.sockets.length; i++) {
      const mat = this.shrine.sockets[i];
      if (i < count) {
        mat.color.setHex(0xffdf59);
        mat.emissive.setHex(0xffa61a);
        mat.emissiveIntensity = 2.0;
      } else {
        mat.color.setHex(0x3b4d54);
        mat.emissive.setHex(0x162428);
        mat.emissiveIntensity = 0.25;
      }
    }
  }

  private applyBeaconUnlockedVisual(b: FastTravelBeacon): void {
    b.unlocked = true;
    b.crystalMat.color.setHex(0x20e2c9);
    b.crystalMat.emissive.setHex(0x14d4bc);
    b.crystalMat.emissiveIntensity = 2.1;
    (b.beam.material as THREE.MeshBasicMaterial).opacity = 0.28;
  }

  public update(
    playerX: number,
    playerY: number,
    playerZ: number,
    playerInvuln: boolean,
    elapsed: number,
    dt: number,
  ): ChallengeTickResult {
    const res: ChallengeTickResult = {
      unlockedBeacon: null,
      collectedRelic: null,
      droneHit: null,
      challengeStarted: null,
      challengeRingPassed: false,
      challengeCompleted: null,
      challengeFailed: null,
    };

    if (this.shrine) {
      this.shrine.haloRing.rotation.z = elapsed * 0.7;
      this.shrine.haloRing.rotation.y = elapsed * 0.45;
    }

    // 1. Fast-Travel Beacons
    for (let i = 0; i < this.beacons.length; i++) {
      const b = this.beacons[i];
      b.crystal.rotation.y = elapsed * (b.unlocked ? 2.0 : 0.8);
      b.crystal.position.y = 3.0 + Math.sin(elapsed * 2.2 + i) * 0.28;
      if (!b.unlocked) {
        const d = Math.hypot(playerX - b.x, playerZ - b.z);
        if (d <= 4.2 && Math.abs(playerY - b.y) <= 3.5) {
          this.applyBeaconUnlockedVisual(b);
          res.unlockedBeacon = b;
        }
      }
    }

    // 2. Core Relics
    for (let i = 0; i < this.relics.length; i++) {
      const r = this.relics[i];
      if (r.collected) continue;
      r.gem.rotation.y = elapsed * 2.2 + i;
      r.ring.rotation.x = elapsed * 1.4;
      r.ring.rotation.y = elapsed * 1.1;
      r.mesh.position.y = r.y + Math.sin(elapsed * 2.5 + i) * 0.35;

      if (!r.lockedBySentinel) {
        const d = Math.hypot(playerX - r.x, playerY + 0.9 - r.mesh.position.y, playerZ - r.z);
        if (d <= 2.65) {
          r.collected = true;
          r.mesh.visible = false;
          this.refreshShrineVisuals();
          res.collectedRelic = r;
        }
      }
    }

    // 3. Patrolling Sweep-Laser Drones (Sentinel Crater)
    for (let i = 0; i < this.drones.length; i++) {
      const dr = this.drones[i];
      const orbitA = elapsed * dr.speed + dr.phase;
      const dx = dr.originX + Math.cos(orbitA) * dr.patrolRadius;
      const dz = dr.originZ + Math.sin(orbitA) * dr.patrolRadius;
      const dy = dr.originY + Math.sin(elapsed * 2.2 + dr.phase) * 0.45;
      dr.mesh.position.set(dx, dy, dz);
      dr.beamAngle = elapsed * 1.35 + dr.phase;
      dr.mesh.rotation.y = dr.beamAngle;

      if (!playerInvuln) {
        const relX = playerX - dx;
        const relZ = playerZ - dz;
        const dist = Math.hypot(relX, relZ);
        if (dist <= dr.beamLength && Math.abs(playerY + 0.9 - dy) <= 1.2) {
          const bDirX = Math.cos(-dr.beamAngle);
          const bDirZ = Math.sin(-dr.beamAngle);
          const along = relX * bDirX + relZ * bDirZ;
          const perp = Math.abs(relX * -bDirZ + relZ * bDirX);
          if (along > 0.3 && along < dr.beamLength && perp < 0.72) {
            const norm = Math.max(0.1, dist);
            res.droneHit = { knockX: relX / norm, knockZ: relZ / norm };
          }
        }
      }
    }

    // 4. Timed Ring-Rush Challenges
    if (this.activeChallenge) {
      this.activeChallengeTimer -= dt;
      const targetPos = this.activeChallenge.ringPositions[this.activeRingIndex];
      const targetMesh = this.activeChallenge.ringMeshes[this.activeRingIndex];
      if (targetMesh) {
        targetMesh.rotation.z = elapsed * 2.2;
      }

      if (targetPos) {
        const dist = Math.hypot(
          playerX - targetPos.x,
          playerY + 0.9 - targetPos.y,
          playerZ - targetPos.z,
        );
        if (dist <= 4.3) {
          targetMesh.visible = false;
          this.activeRingIndex++;
          res.challengeRingPassed = true;

          if (this.activeRingIndex >= this.activeChallenge.ringPositions.length) {
            this.activeChallenge.completed = true;
            res.challengeCompleted = this.activeChallenge.name;
            this.activeChallenge = null;
          } else {
            this.activeChallenge.ringMeshes[this.activeRingIndex].visible = true;
          }
        }
      }

      if (this.activeChallenge && this.activeChallengeTimer <= 0) {
        for (const m of this.activeChallenge.ringMeshes) m.visible = false;
        res.challengeFailed = this.activeChallenge.name;
        this.activeChallenge = null;
      }
    } else {
      for (let i = 0; i < this.timedChallenges.length; i++) {
        const ch = this.timedChallenges[i];
        ch.startGateMesh.children[0].rotation.z = elapsed * 1.1;
        const d = Math.hypot(
          playerX - ch.startPos.x,
          playerY + 0.9 - (ch.startPos.y + 2.6),
          playerZ - ch.startPos.z,
        );
        if (d <= 3.1) {
          this.activeChallenge = ch;
          this.activeRingIndex = 0;
          this.activeChallengeTimer = ch.timeLimit;
          for (let r = 0; r < ch.ringMeshes.length; r++) {
            ch.ringMeshes[r].visible = r <= 1; // Show active + next preview ring
          }
          res.challengeStarted = ch.name;
          break;
        }
      }
    }

    return res;
  }
}
