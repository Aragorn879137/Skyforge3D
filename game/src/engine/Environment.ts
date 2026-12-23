import * as THREE from 'three';

interface CloudCluster {
  group: THREE.Group;
  baseX: number;
  baseY: number;
  baseZ: number;
  driftSpeed: number;
  bobPhase: number;
}

export class SkyEnvironment {
  public readonly group = new THREE.Group();
  private readonly clouds: CloudCluster[] = [];
  private readonly mesaGroup = new THREE.Group();
  private readonly dirLight: THREE.DirectionalLight;
  private readonly lightTarget = new THREE.Object3D();

  constructor(scene: THREE.Scene) {
    // Crisp sunlit outdoor aerial-perspective fog
    scene.fog = new THREE.FogExp2(0xb8e3ff, 0.0021);
    scene.background = new THREE.Color(0x6eb8ff);

    // Vibrant daytime outdoor gradient sky dome + glowing warm Sun disc
    const skyGeo = new THREE.SphereGeometry(520, 32, 24);
    const skyMat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      uniforms: {
        uZenithColor: { value: new THREE.Color(0x1f6fd8) },
        uMidColor: { value: new THREE.Color(0x63b3ff) },
        uHorizonColor: { value: new THREE.Color(0xdcf3ff) },
        uNadirColor: { value: new THREE.Color(0x9bd2f2) },
        uSunDir: { value: new THREE.Vector3(0.42, 0.56, -0.71).normalize() },
      },
      vertexShader: `
        varying vec3 vDir;
        void main() {
          vDir = normalize(position);
          vec4 wp = modelMatrix * vec4(position, 1.0);
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: `
        uniform vec3 uZenithColor;
        uniform vec3 uMidColor;
        uniform vec3 uHorizonColor;
        uniform vec3 uNadirColor;
        uniform vec3 uSunDir;
        varying vec3 vDir;
        void main() {
          vec3 d = normalize(vDir);
          float h = d.y;
          vec3 col;
          if (h >= 0.0) {
            float t1 = smoothstep(0.0, 0.28, h);
            float t2 = smoothstep(0.24, 0.85, h);
            col = mix(uHorizonColor, uMidColor, t1);
            col = mix(col, uZenithColor, t2);
          } else {
            float tb = smoothstep(0.0, -0.42, h);
            col = mix(uHorizonColor, uNadirColor, tb);
          }

          // Warm golden sun disc and soft atmospheric halo
          float sunDot = max(dot(d, uSunDir), 0.0);
          float halo = pow(sunDot, 10.0) * 0.35;
          float disc = smoothstep(0.9965, 0.9992, sunDot);
          col += vec3(1.0, 0.93, 0.72) * halo;
          col = mix(col, vec3(1.0, 0.98, 0.88), disc);

          gl_FragColor = vec4(col, 1.0);
        }
      `,
    });
    const skyDome = new THREE.Mesh(skyGeo, skyMat);
    this.group.add(skyDome);

    // Distant floating grassy mesas & pine-topped sky cliffs
    this.buildDistantSkyMesas();
    this.group.add(this.mesaGroup);

    // Fluffy sunlit clouds drifting gently across the sky
    this.buildClouds();

    // Outdoor Sunlight Rig: warm golden key light + sky/meadow hemisphere bounce
    const hemi = new THREE.HemisphereLight(0xaee0ff, 0x3f7a38, 1.18);
    scene.add(hemi);

    const bounce = new THREE.DirectionalLight(0x88e6a8, 0.38);
    bounce.position.set(-45, -18, 45);
    scene.add(bounce);

    this.dirLight = new THREE.DirectionalLight(0xfff4d6, 2.05);
    this.dirLight.position.set(50, 85, -40);
    this.dirLight.castShadow = true;
    this.dirLight.shadow.mapSize.set(2048, 2048);
    this.dirLight.shadow.camera.near = 5;
    this.dirLight.shadow.camera.far = 260;
    const shadowRange = 54;
    this.dirLight.shadow.camera.left = -shadowRange;
    this.dirLight.shadow.camera.right = shadowRange;
    this.dirLight.shadow.camera.top = shadowRange;
    this.dirLight.shadow.camera.bottom = -shadowRange;
    this.dirLight.shadow.bias = -0.0005;
    this.dirLight.target = this.lightTarget;
    scene.add(this.dirLight);
    scene.add(this.lightTarget);

    scene.add(this.group);
  }

  private buildDistantSkyMesas(): void {
    const cliffMat = new THREE.MeshStandardMaterial({
      color: 0x7c7265,
      roughness: 0.88,
      metalness: 0.05,
    });
    const grassCapMat = new THREE.MeshStandardMaterial({
      color: 0x4ca946,
      roughness: 0.78,
      metalness: 0.02,
    });
    const pineMat = new THREE.MeshStandardMaterial({
      color: 0x2d7436,
      roughness: 0.82,
    });
    const waterfallMat = new THREE.MeshBasicMaterial({
      color: 0xc8f4ff,
      transparent: true,
      opacity: 0.68,
    });

    const mesaCount = 26;
    for (let i = 0; i < mesaCount; i++) {
      const angle = (i / mesaCount) * Math.PI * 2 + (i % 3) * 0.05;
      const dist = 175 + (i % 4) * 36;
      const radius = 14 + (i % 4) * 7;
      const height = 28 + ((i * 19) % 48);

      const mesa = new THREE.Group();

      // Tapered rocky floating cliff underside
      const rock = new THREE.Mesh(
        new THREE.CylinderGeometry(radius, radius * 0.28, height, 7),
        cliffMat,
      );
      mesa.add(rock);

      // Lush grassy plateau cap
      const cap = new THREE.Mesh(
        new THREE.CylinderGeometry(radius * 1.06, radius * 0.98, 2.8, 7),
        grassCapMat,
      );
      cap.position.y = height * 0.5 + 1.1;
      mesa.add(cap);

      // Stylized distant pine trees on top
      const treeCount = 2 + (i % 3);
      for (let t = 0; t < treeCount; t++) {
        const ta = (t / treeCount) * Math.PI * 2 + i;
        const tr = radius * 0.45;
        const treeH = 7 + ((i + t) % 4) * 2.5;
        const cone = new THREE.Mesh(new THREE.ConeGeometry(2.6, treeH, 6), pineMat);
        cone.position.set(Math.cos(ta) * tr, height * 0.5 + 2.2 + treeH * 0.5, Math.sin(ta) * tr);
        mesa.add(cone);
      }

      // Occasional cascading sky-waterfall ribbon
      if (i % 4 === 0) {
        const fall = new THREE.Mesh(new THREE.BoxGeometry(2.4, height * 1.35, 0.8), waterfallMat);
        fall.position.set(0, -height * 0.15, radius * 0.95);
        mesa.add(fall);
      }

      mesa.position.set(
        Math.cos(angle) * dist,
        -24 + ((i * 17) % 52),
        Math.sin(angle) * dist,
      );
      mesa.lookAt(0, mesa.position.y, 0);
      this.mesaGroup.add(mesa);
    }
  }

  private buildClouds(): void {
    const cloudMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.95,
      metalness: 0.0,
      emissive: 0xe6f4ff,
      emissiveIntensity: 0.18,
    });
    const puffGeo = new THREE.IcosahedronGeometry(1, 1);

    for (let i = 0; i < 32; i++) {
      const g = new THREE.Group();
      const puffs = 4 + (i % 3);
      for (let p = 0; p < puffs; p++) {
        const mesh = new THREE.Mesh(puffGeo, cloudMat);
        const sx = 5.5 + ((i + p * 3) % 5) * 2.2;
        const sy = 3.2 + (p % 2) * 1.6;
        const sz = 4.8 + ((i + p) % 4) * 1.8;
        mesh.scale.set(sx, sy, sz);
        mesh.position.set(
          (p - puffs * 0.5) * 4.8,
          (p % 2) * 1.6,
          ((p * 7) % 3 - 1) * 2.4,
        );
        g.add(mesh);
      }

      const angle = (i / 32) * Math.PI * 2;
      const dist = 95 + (i % 5) * 42;
      const bx = Math.cos(angle) * dist;
      const by = 22 + (i % 6) * 16;
      const bz = Math.sin(angle) * dist;
      g.position.set(bx, by, bz);
      this.group.add(g);

      this.clouds.push({
        group: g,
        baseX: bx,
        baseY: by,
        baseZ: bz,
        driftSpeed: 0.6 + (i % 4) * 0.25,
        bobPhase: i * 0.7,
      });
    }
  }

  public setShadowQuality(enabled: boolean, size: number): void {
    this.dirLight.castShadow = enabled;
    if (enabled && this.dirLight.shadow.mapSize.width !== size) {
      this.dirLight.shadow.mapSize.set(size, size);
      if (this.dirLight.shadow.map) {
        this.dirLight.shadow.map.dispose();
        this.dirLight.shadow.map = null;
      }
    }
  }

  public update(elapsed: number, focusX: number, focusY: number, focusZ: number): void {
    // Keep sky dome, distant mesas, and clouds centered around player horizontally
    this.group.position.set(focusX, 0, focusZ);

    for (let i = 0; i < this.clouds.length; i++) {
      const c = this.clouds[i];
      c.group.position.y = c.baseY + Math.sin(elapsed * 0.35 + c.bobPhase) * 1.4;
      c.group.position.x = c.baseX + Math.sin(elapsed * 0.04 * c.driftSpeed + c.bobPhase) * 14;
    }

    // Keep sunlight shadow frustum locked smoothly near the player
    this.lightTarget.position.set(focusX, focusY, focusZ);
    this.dirLight.position.set(focusX + 50, focusY + 85, focusZ - 40);
  }
}
