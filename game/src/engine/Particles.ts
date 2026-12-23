import * as THREE from 'three';

interface Particle {
  active: boolean;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  life: number;
  maxLife: number;
  size: number;
  gravity: number;
  color: THREE.Color;
}

interface EnergyRing {
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  active: boolean;
  life: number;
  maxLife: number;
  startScale: number;
  endScale: number;
  riseSpeed: number;
}

const MAX_PARTICLES = 320;
const MAX_RINGS = 20;

export class ParticleSystem {
  public readonly group = new THREE.Group();
  private readonly particles: Particle[] = [];
  private readonly instancedMesh: THREE.InstancedMesh;
  private readonly rings: EnergyRing[] = [];
  private readonly dummy = new THREE.Object3D();
  private cursor = 0;
  private ringCursor = 0;

  constructor() {
    const geo = new THREE.OctahedronGeometry(0.14, 0);
    const mat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.92,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.instancedMesh = new THREE.InstancedMesh(geo, mat, MAX_PARTICLES);
    this.instancedMesh.frustumCulled = false;

    const zeroMatrix = new THREE.Matrix4().makeScale(0, 0, 0);
    const defaultColor = new THREE.Color(0x38b6ff);
    for (let i = 0; i < MAX_PARTICLES; i++) {
      this.particles.push({
        active: false,
        x: 0,
        y: 0,
        z: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        life: 0,
        maxLife: 1,
        size: 1,
        gravity: 0,
        color: defaultColor.clone(),
      });
      this.instancedMesh.setMatrixAt(i, zeroMatrix);
      this.instancedMesh.setColorAt(i, defaultColor);
    }
    this.instancedMesh.instanceMatrix.needsUpdate = true;
    if (this.instancedMesh.instanceColor) this.instancedMesh.instanceColor.needsUpdate = true;
    this.group.add(this.instancedMesh);

    const ringGeo = new THREE.RingGeometry(0.45, 0.72, 32);
    ringGeo.rotateX(-Math.PI / 2);
    for (let i = 0; i < MAX_RINGS; i++) {
      const ringMat = new THREE.MeshBasicMaterial({
        color: 0x38b6ff,
        transparent: true,
        opacity: 0,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const mesh = new THREE.Mesh(ringGeo, ringMat);
      mesh.visible = false;
      this.group.add(mesh);
      this.rings.push({
        mesh,
        mat: ringMat,
        active: false,
        life: 0,
        maxLife: 0.4,
        startScale: 0.4,
        endScale: 2.8,
        riseSpeed: 0,
      });
    }
  }

  public spawnBurst(
    x: number,
    y: number,
    z: number,
    colorHex: number,
    count: number,
    speed: number,
    life = 0.55,
    size = 1.0,
    gravity = 10,
  ): void {
    for (let i = 0; i < count; i++) {
      const p = this.particles[this.cursor];
      this.cursor = (this.cursor + 1) % MAX_PARTICLES;

      const theta = Math.random() * Math.PI * 2;
      const phi = (Math.random() - 0.35) * Math.PI * 0.65;
      const spd = speed * (0.45 + Math.random() * 0.75);

      p.active = true;
      p.x = x + (Math.random() - 0.5) * 0.25;
      p.y = y + (Math.random() - 0.5) * 0.2;
      p.z = z + (Math.random() - 0.5) * 0.25;
      p.vx = Math.cos(theta) * Math.cos(phi) * spd;
      p.vy = Math.sin(phi) * spd + speed * 0.35;
      p.vz = Math.sin(theta) * Math.cos(phi) * spd;
      p.life = 0;
      p.maxLife = life * (0.7 + Math.random() * 0.5);
      p.size = size * (0.65 + Math.random() * 0.7);
      p.gravity = gravity;
      p.color.setHex(colorHex);
    }
  }

  public spawnRing(
    x: number,
    y: number,
    z: number,
    colorHex: number,
    startScale = 0.5,
    endScale = 2.8,
    maxLife = 0.36,
    riseSpeed = 0.5,
  ): void {
    const r = this.rings[this.ringCursor];
    this.ringCursor = (this.ringCursor + 1) % MAX_RINGS;

    r.active = true;
    r.life = 0;
    r.maxLife = maxLife;
    r.startScale = startScale;
    r.endScale = endScale;
    r.riseSpeed = riseSpeed;
    r.mat.color.setHex(colorHex);
    r.mat.opacity = 0.9;
    r.mesh.position.set(x, y, z);
    r.mesh.scale.setScalar(startScale);
    r.mesh.visible = true;
  }

  public spawnDashStreak(x: number, y: number, z: number, dirX: number, dirZ: number): void {
    for (let i = 0; i < 4; i++) {
      const p = this.particles[this.cursor];
      this.cursor = (this.cursor + 1) % MAX_PARTICLES;
      p.active = true;
      p.x = x + (Math.random() - 0.5) * 0.55;
      p.y = y + 0.4 + Math.random() * 1.1;
      p.z = z + (Math.random() - 0.5) * 0.55;
      p.vx = -dirX * (4 + Math.random() * 4) + (Math.random() - 0.5) * 1.5;
      p.vy = (Math.random() - 0.5) * 1.2;
      p.vz = -dirZ * (4 + Math.random() * 4) + (Math.random() - 0.5) * 1.5;
      p.life = 0;
      p.maxLife = 0.25 + Math.random() * 0.14;
      p.size = 0.8 + Math.random() * 0.6;
      p.gravity = 0;
      p.color.setHex(i % 2 === 0 ? 0x38b6ff : 0x8ae2ff);
    }
  }

  public update(dt: number): void {
    let anyParticle = false;
    for (let i = 0; i < MAX_PARTICLES; i++) {
      const p = this.particles[i];
      if (!p.active) continue;
      anyParticle = true;
      p.life += dt;
      if (p.life >= p.maxLife) {
        p.active = false;
        this.dummy.scale.set(0, 0, 0);
        this.dummy.updateMatrix();
        this.instancedMesh.setMatrixAt(i, this.dummy.matrix);
        continue;
      }

      p.vy -= p.gravity * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;

      const ratio = 1 - p.life / p.maxLife;
      const scale = p.size * ratio;
      this.dummy.position.set(p.x, p.y, p.z);
      this.dummy.rotation.set(p.life * 6, p.life * 8, 0);
      this.dummy.scale.setScalar(scale);
      this.dummy.updateMatrix();
      this.instancedMesh.setMatrixAt(i, this.dummy.matrix);
      this.instancedMesh.setColorAt(i, p.color);
    }

    if (anyParticle) {
      this.instancedMesh.instanceMatrix.needsUpdate = true;
      if (this.instancedMesh.instanceColor) this.instancedMesh.instanceColor.needsUpdate = true;
    }

    for (let i = 0; i < MAX_RINGS; i++) {
      const r = this.rings[i];
      if (!r.active) continue;
      r.life += dt;
      if (r.life >= r.maxLife) {
        r.active = false;
        r.mesh.visible = false;
        continue;
      }
      const t = r.life / r.maxLife;
      const eased = 1 - Math.pow(1 - t, 3);
      const scale = r.startScale + (r.endScale - r.startScale) * eased;
      r.mesh.scale.setScalar(scale);
      r.mesh.position.y += r.riseSpeed * dt;
      r.mat.opacity = (1 - t) * 0.85;
    }
  }

  public clear(): void {
    const zero = new THREE.Matrix4().makeScale(0, 0, 0);
    for (let i = 0; i < MAX_PARTICLES; i++) {
      this.particles[i].active = false;
      this.instancedMesh.setMatrixAt(i, zero);
    }
    this.instancedMesh.instanceMatrix.needsUpdate = true;
    for (const r of this.rings) {
      r.active = false;
      r.mesh.visible = false;
    }
  }
}
