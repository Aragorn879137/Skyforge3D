import * as THREE from 'three';
import { RaycastHit } from '../engine/Physics';

interface DashGhost {
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  life: number;
  maxLife: number;
}

export class PlayerMesh {
  public readonly root = new THREE.Group();
  public readonly worldGroup = new THREE.Group(); // shadow ring & dash trail live in world space

  private readonly rig = new THREE.Group();
  private readonly torso = new THREE.Group();
  private readonly head = new THREE.Group();
  private readonly leftArm = new THREE.Group();
  private readonly rightArm = new THREE.Group();
  private readonly leftLeg = new THREE.Group();
  private readonly rightLeg = new THREE.Group();
  private readonly scarfTail: THREE.Mesh;

  // Projected landing shadow ring
  private readonly shadowGroup = new THREE.Group();
  private readonly shadowOuterRing: THREE.Mesh;
  private readonly shadowInnerDisc: THREE.Mesh;
  private readonly shadowRingMat: THREE.MeshBasicMaterial;
  private readonly shadowDiscMat: THREE.MeshBasicMaterial;

  // Dash afterimage trail
  private readonly ghosts: DashGhost[] = [];
  private ghostCursor = 0;
  private ghostTimer = 0;

  // Animation springs
  private scaleX = 1;
  private scaleY = 1;
  private scaleZ = 1;
  private runCycle = 0;
  private facingYaw = Math.PI;
  private tiltForward = 0;
  private tiltSide = 0;
  private flipAngle = 0;
  private flashTimer = 0;

  private readonly visorMat: THREE.MeshStandardMaterial;
  private readonly accentMat: THREE.MeshStandardMaterial;

  constructor() {
    const armorMat = new THREE.MeshStandardMaterial({
      color: 0x162238,
      roughness: 0.35,
      metalness: 0.65,
    });
    const darkJointMat = new THREE.MeshStandardMaterial({
      color: 0x0b1220,
      roughness: 0.6,
      metalness: 0.4,
    });
    this.accentMat = new THREE.MeshStandardMaterial({
      color: 0x1e78ff,
      emissive: 0x1e78ff,
      emissiveIntensity: 1.4,
      roughness: 0.25,
      metalness: 0.3,
    });
    this.visorMat = new THREE.MeshStandardMaterial({
      color: 0x8ae6ff,
      emissive: 0x38b6ff,
      emissiveIntensity: 2.3,
      roughness: 0.1,
      metalness: 0.1,
    });

    // Legs (pivoted at hips y = 0.78)
    const buildLeg = (xOffset: number): THREE.Group => {
      const leg = new THREE.Group();
      leg.position.set(xOffset, 0.78, 0);
      const thigh = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.42, 0.24), armorMat);
      thigh.position.y = -0.2;
      thigh.castShadow = true;
      leg.add(thigh);

      const shin = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.38, 0.22), darkJointMat);
      shin.position.y = -0.56;
      shin.castShadow = true;
      leg.add(shin);

      const bootTrim = new THREE.Mesh(new THREE.BoxGeometry(0.21, 0.08, 0.28), this.visorMat);
      bootTrim.position.set(0, -0.73, 0.03);
      leg.add(bootTrim);
      return leg;
    };

    this.leftLeg = buildLeg(-0.15);
    this.rightLeg = buildLeg(0.15);
    this.rig.add(this.leftLeg, this.rightLeg);

    // Torso (pivoted at waist y = 0.8)
    this.torso.position.set(0, 0.8, 0);
    const chest = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.62, 0.32), armorMat);
    chest.position.y = 0.33;
    chest.castShadow = true;
    this.torso.add(chest);

    const chestCore = new THREE.Mesh(new THREE.OctahedronGeometry(0.11, 0), this.visorMat);
    chestCore.position.set(0, 0.38, 0.17);
    this.torso.add(chestCore);

    const spineStrip = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.46, 0.08), this.accentMat);
    spineStrip.position.set(0, 0.34, -0.17);
    this.torso.add(spineStrip);

    // Pauldrons
    const pauldronGeo = new THREE.BoxGeometry(0.22, 0.16, 0.36);
    const leftPauldron = new THREE.Mesh(pauldronGeo, armorMat);
    leftPauldron.position.set(-0.36, 0.56, 0);
    leftPauldron.rotation.z = 0.18;
    const rightPauldron = new THREE.Mesh(pauldronGeo, armorMat);
    rightPauldron.position.set(0.36, 0.56, 0);
    rightPauldron.rotation.z = -0.18;
    this.torso.add(leftPauldron, rightPauldron);

    // Energy trail scarf / cape tail
    const scarfMat = new THREE.MeshBasicMaterial({
      color: 0x38b6ff,
      transparent: true,
      opacity: 0.72,
      side: THREE.DoubleSide,
    });
    this.scarfTail = new THREE.Mesh(new THREE.PlaneGeometry(0.28, 0.75), scarfMat);
    this.scarfTail.position.set(0, 0.35, -0.26);
    this.scarfTail.rotation.x = 0.42;
    this.torso.add(this.scarfTail);

    // Arms (pivoted at shoulders)
    const buildArm = (xOffset: number): THREE.Group => {
      const arm = new THREE.Group();
      arm.position.set(xOffset, 0.54, 0);
      const upper = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.48, 0.18), armorMat);
      upper.position.y = -0.24;
      upper.castShadow = true;
      arm.add(upper);

      const gauntlet = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.14, 0.2), this.accentMat);
      gauntlet.position.y = -0.46;
      arm.add(gauntlet);
      return arm;
    };

    this.leftArm = buildArm(-0.37);
    this.rightArm = buildArm(0.37);
    this.torso.add(this.leftArm, this.rightArm);

    // Head + glowing curved visor
    this.head.position.set(0, 0.74, 0);
    const helmet = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.36, 0.4), armorMat);
    helmet.position.y = 0.18;
    helmet.castShadow = true;
    this.head.add(helmet);

    const visor = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.13, 0.14), this.visorMat);
    visor.position.set(0, 0.2, 0.17);
    this.head.add(visor);

    const crest = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.14, 0.34), this.accentMat);
    crest.position.set(0, 0.39, -0.02);
    this.head.add(crest);

    this.torso.add(this.head);
    this.rig.add(this.torso);
    this.root.add(this.rig);

    // Projected Landing Shadow Ring
    this.shadowRingMat = new THREE.MeshBasicMaterial({
      color: 0x38b6ff,
      transparent: true,
      opacity: 0.9,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const outerGeo = new THREE.RingGeometry(0.46, 0.62, 32);
    outerGeo.rotateX(-Math.PI / 2);
    this.shadowOuterRing = new THREE.Mesh(outerGeo, this.shadowRingMat);

    this.shadowDiscMat = new THREE.MeshBasicMaterial({
      color: 0x020612,
      transparent: true,
      opacity: 0.58,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const discGeo = new THREE.CircleGeometry(0.46, 28);
    discGeo.rotateX(-Math.PI / 2);
    this.shadowInnerDisc = new THREE.Mesh(discGeo, this.shadowDiscMat);
    this.shadowInnerDisc.position.y = -0.005;

    this.shadowGroup.add(this.shadowInnerDisc, this.shadowOuterRing);
    this.shadowGroup.visible = false;
    this.worldGroup.add(this.shadowGroup);

    // Dash afterimage ghost pool
    const ghostGeo = new THREE.CapsuleGeometry(0.34, 0.95, 4, 8);
    for (let i = 0; i < 10; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: 0x38b6ff,
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const mesh = new THREE.Mesh(ghostGeo, mat);
      mesh.visible = false;
      this.worldGroup.add(mesh);
      this.ghosts.push({ mesh, mat, life: 0, maxLife: 0.24 });
    }
  }

  public triggerJumpSquash(isDouble = false): void {
    this.scaleX = 0.8;
    this.scaleY = 1.28;
    this.scaleZ = 0.8;
    if (isDouble) {
      this.flipAngle = Math.PI * 2;
    }
  }

  public triggerLandSquash(impactSpeed: number): void {
    const strength = Math.min(0.35, impactSpeed * 0.018);
    this.scaleX = 1 + strength;
    this.scaleY = 1 - strength * 1.05;
    this.scaleZ = 1 + strength;
  }

  public triggerDashPose(): void {
    this.scaleX = 0.84;
    this.scaleY = 0.9;
    this.scaleZ = 1.32;
  }

  public triggerDamageFlash(): void {
    this.flashTimer = 0.5;
  }

  public update(params: {
    x: number;
    y: number;
    z: number;
    vx: number;
    vy: number;
    vz: number;
    grounded: boolean;
    dashing: boolean;
    sliding?: boolean;
    wallRunning?: boolean;
    wallRunSide?: -1 | 0 | 1;
    shadowHit: RaycastHit | null;
    elapsed: number;
    dt: number;
  }): void {
    const {
      x,
      y,
      z,
      vx,
      vy,
      vz,
      grounded,
      dashing,
      sliding = false,
      wallRunning = false,
      wallRunSide = 0,
      shadowHit,
      elapsed,
      dt,
    } = params;

    this.root.position.set(x, y, z);

    const hSpeed = Math.hypot(vx, vz);
    if (hSpeed > 0.45) {
      const targetYaw = Math.atan2(vx, vz);
      let diff = targetYaw - this.facingYaw;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      const turnRate = 1 - Math.exp(-16 * dt);
      this.facingYaw += diff * turnRate;
      this.tiltSide += (Math.max(-0.35, Math.min(0.35, -diff * 0.5)) - this.tiltSide) * turnRate;
    } else {
      this.tiltSide *= Math.exp(-10 * dt);
    }

    this.root.rotation.y = this.facingYaw;

    // Squash & stretch recovery
    const spring = 1 - Math.exp(-14 * dt);
    this.scaleX += (1 - this.scaleX) * spring;
    this.scaleY += (1 - this.scaleY) * spring;
    this.scaleZ += (1 - this.scaleZ) * spring;
    this.rig.scale.set(this.scaleX, this.scaleY, this.scaleZ);

    // Dynamic run tilt, slide recline, wall-run banking, & double-jump front flip
    const targetForwardTilt = sliding
      ? -0.68
      : dashing
        ? 0.55
        : wallRunning
          ? 0.28
          : Math.min(0.24, hSpeed * 0.02);
    this.tiltForward += (targetForwardTilt - this.tiltForward) * (1 - Math.exp(-14 * dt));

    const targetRigRoll = wallRunning ? wallRunSide * -0.58 : 0;
    this.rig.rotation.z += (targetRigRoll - this.rig.rotation.z) * (1 - Math.exp(-14 * dt));

    if (this.flipAngle > 0.01) {
      this.flipAngle = Math.max(0, this.flipAngle - dt * 15.5);
    }

    this.torso.rotation.x = this.tiltForward + this.flipAngle;
    this.torso.rotation.z = wallRunning ? 0 : this.tiltSide;

    // Limb articulation
    if (sliding) {
      // Sleek low power-slide pose
      this.rig.position.y += (-0.42 - this.rig.position.y) * (1 - Math.exp(-18 * dt));
      this.leftLeg.rotation.x = -1.25;
      this.rightLeg.rotation.x = 0.72;
      this.leftArm.rotation.x = 0.85;
      this.rightArm.rotation.x = -0.65;
      this.scarfTail.rotation.x = 1.35 + Math.sin(elapsed * 28) * 0.12;
    } else if (dashing) {
      this.rig.position.y += (0 - this.rig.position.y) * (1 - Math.exp(-14 * dt));
      this.leftArm.rotation.x = -1.25;
      this.rightArm.rotation.x = -1.25;
      this.leftLeg.rotation.x = -0.65;
      this.rightLeg.rotation.x = -0.35;
      this.scarfTail.rotation.x = 1.25 + Math.sin(elapsed * 32) * 0.14;
    } else if (wallRunning) {
      // Rapid angled stride along the wall
      this.runCycle += dt * 19.5;
      const swing = Math.sin(this.runCycle) * 1.05;
      this.leftLeg.rotation.x = swing;
      this.rightLeg.rotation.x = -swing;
      this.leftArm.rotation.x = -swing * 0.9;
      this.rightArm.rotation.x = swing * 0.9;
      this.rig.position.y += (0.1 + Math.abs(Math.sin(this.runCycle)) * 0.07 - this.rig.position.y) * (1 - Math.exp(-16 * dt));
      this.scarfTail.rotation.x = 1.15 + Math.sin(elapsed * 26) * 0.14;
    } else if (grounded) {
      if (hSpeed > 0.4) {
        this.runCycle += dt * (4.5 + hSpeed * 0.85);
        const swing = Math.sin(this.runCycle) * Math.min(0.95, hSpeed * 0.085);
        this.leftLeg.rotation.x = swing;
        this.rightLeg.rotation.x = -swing;
        this.leftArm.rotation.x = -swing * 0.85;
        this.rightArm.rotation.x = swing * 0.85;
        this.rig.position.y = Math.abs(Math.sin(this.runCycle)) * 0.08;
        this.scarfTail.rotation.x = 0.55 + hSpeed * 0.04 + Math.sin(elapsed * 18) * 0.1;
      } else {
        const idle = Math.sin(elapsed * 2.8) * 0.05;
        this.leftLeg.rotation.x *= Math.exp(-12 * dt);
        this.rightLeg.rotation.x *= Math.exp(-12 * dt);
        this.leftArm.rotation.x = idle;
        this.rightArm.rotation.x = -idle;
        this.rig.position.y = Math.sin(elapsed * 2.8) * 0.025;
        this.scarfTail.rotation.x = 0.35 + Math.sin(elapsed * 3.5) * 0.08;
      }
    } else {
      // Airborne pose
      const airPitch = Math.max(-0.7, Math.min(0.7, -vy * 0.045));
      this.leftLeg.rotation.x = 0.45 + airPitch * 0.5;
      this.rightLeg.rotation.x = -0.3 + airPitch * 0.4;
      this.leftArm.rotation.x = -0.85 + airPitch * 0.5;
      this.rightArm.rotation.x = -0.65 - airPitch * 0.3;
      this.rig.position.y += (0 - this.rig.position.y) * (1 - Math.exp(-12 * dt));
      this.scarfTail.rotation.x = 0.9 + Math.sin(elapsed * 22) * 0.16;
    }

    // Damage flash feedback
    if (this.flashTimer > 0) {
      this.flashTimer = Math.max(0, this.flashTimer - dt);
      const blink = Math.floor(this.flashTimer * 24) % 2 === 0;
      this.visorMat.emissive.setHex(blink ? 0xff4b4b : 0x38b6ff);
    } else {
      this.visorMat.emissive.setHex(0x38b6ff);
    }

    // Spawn glowing afterimages during dash, slide, or wall-run
    if (dashing || sliding || wallRunning) {
      this.ghostTimer += dt;
      const interval = dashing ? 0.025 : 0.065;
      if (this.ghostTimer >= interval) {
        this.ghostTimer = 0;
        const g = this.ghosts[this.ghostCursor];
        this.ghostCursor = (this.ghostCursor + 1) % this.ghosts.length;
        g.life = 0;
        g.mesh.position.set(x, y + (sliding ? 0.5 : 0.9), z);
        g.mesh.rotation.y = this.facingYaw;
        g.mesh.scale.set(1, sliding ? 0.65 : 1, 1);
        g.mat.color.setHex(sliding ? 0xffa73b : 0x38b6ff);
        g.mat.opacity = dashing ? 0.55 : 0.32;
        g.mesh.visible = true;
      }
    }

    for (let i = 0; i < this.ghosts.length; i++) {
      const g = this.ghosts[i];
      if (!g.mesh.visible) continue;
      g.life += dt;
      if (g.life >= g.maxLife) {
        g.mesh.visible = false;
      } else {
        const t = 1 - g.life / g.maxLife;
        g.mat.opacity = t * 0.5;
        g.mesh.scale.setScalar(0.75 + t * 0.25);
      }
    }

    // Projected Landing Shadow Ring directly on surface below player
    if (shadowHit) {
      this.shadowGroup.visible = true;
      this.shadowGroup.position.set(x, shadowHit.y + 0.035, z);
      // Scales cleanly with altitude: crisp tight circle near floor, slightly wider & brighter cyan targeting reticle higher up
      const altitude = shadowHit.distance;
      const altT = Math.min(1, altitude / 16);
      const ringScale = 0.92 + altT * 0.65;
      this.shadowOuterRing.scale.setScalar(ringScale);
      this.shadowOuterRing.rotation.z = elapsed * 1.6;
      this.shadowRingMat.opacity = Math.max(0.28, 0.92 - altT * 0.45);
      this.shadowDiscMat.opacity = Math.max(0.14, 0.62 - altT * 0.42);
      this.shadowInnerDisc.scale.setScalar(Math.max(0.45, 1.0 - altT * 0.4));
    } else {
      this.shadowGroup.visible = false;
    }
  }

  public clearTrails(): void {
    for (const g of this.ghosts) {
      g.mesh.visible = false;
      g.life = g.maxLife;
    }
  }
}
