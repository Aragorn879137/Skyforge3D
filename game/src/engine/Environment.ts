import * as THREE from 'three';

export class SkyEnvironment {
  public readonly group = new THREE.Group();
  private readonly starMat: THREE.ShaderMaterial;
  private readonly monolithGroup = new THREE.Group();
  private readonly dirLight: THREE.DirectionalLight;
  private readonly lightTarget = new THREE.Object3D();

  constructor(scene: THREE.Scene) {
    // Atmospheric midnight-navy depth fog
    scene.fog = new THREE.FogExp2(0x050b1d, 0.0042);
    scene.background = new THREE.Color(0x030714);

    // Gradient sky dome (midnight navy zenith -> deep sapphire horizon)
    const skyGeo = new THREE.SphereGeometry(420, 32, 24);
    const skyMat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      uniforms: {
        uTopColor: { value: new THREE.Color(0x020512) },
        uMidColor: { value: new THREE.Color(0x081633) },
        uHorizonColor: { value: new THREE.Color(0x0f2754) },
        uBottomColor: { value: new THREE.Color(0x030817) },
      },
      vertexShader: `
        varying vec3 vWorldPos;
        void main() {
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vWorldPos = normalize(position);
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: `
        uniform vec3 uTopColor;
        uniform vec3 uMidColor;
        uniform vec3 uHorizonColor;
        uniform vec3 uBottomColor;
        varying vec3 vWorldPos;
        void main() {
          float h = vWorldPos.y;
          vec3 col;
          if (h >= 0.0) {
            float t1 = smoothstep(0.0, 0.28, h);
            float t2 = smoothstep(0.25, 0.85, h);
            col = mix(uHorizonColor, uMidColor, t1);
            col = mix(col, uTopColor, t2);
          } else {
            float tb = smoothstep(0.0, -0.45, h);
            col = mix(uHorizonColor, uBottomColor, tb);
          }
          gl_FragColor = vec4(col, 1.0);
        }
      `,
    });
    const skyDome = new THREE.Mesh(skyGeo, skyMat);
    this.group.add(skyDome);

    // Twinkling starfield
    const starCount = 1400;
    const positions = new Float32Array(starCount * 3);
    const phases = new Float32Array(starCount);
    const sizes = new Float32Array(starCount);
    const colors = new Float32Array(starCount * 3);
    const palette = [
      new THREE.Color(0xd8ecff),
      new THREE.Color(0x8fd2ff),
      new THREE.Color(0x38b6ff),
      new THREE.Color(0xffdfa8),
    ];

    for (let i = 0; i < starCount; i++) {
      const u = Math.random();
      const v = Math.random();
      const theta = 2 * Math.PI * u;
      const phi = Math.acos(2 * v - 1);
      const r = 280 + Math.random() * 90;
      positions[i * 3] = r * Math.sin(phi) * Math.cos(theta);
      positions[i * 3 + 1] = Math.abs(r * Math.cos(phi)) * 0.85 - 15;
      positions[i * 3 + 2] = r * Math.sin(phi) * Math.sin(theta);
      phases[i] = Math.random() * Math.PI * 2;
      sizes[i] = 1.6 + Math.random() * 2.8;
      const c = palette[Math.floor(Math.random() * palette.length)];
      colors[i * 3] = c.r;
      colors[i * 3 + 1] = c.g;
      colors[i * 3 + 2] = c.b;
    }

    const starGeo = new THREE.BufferGeometry();
    starGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    starGeo.setAttribute('aPhase', new THREE.BufferAttribute(phases, 1));
    starGeo.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));
    starGeo.setAttribute('aColor', new THREE.BufferAttribute(colors, 3));

    this.starMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      fog: false,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uTime: { value: 0 },
      },
      vertexShader: `
        attribute float aPhase;
        attribute float aSize;
        attribute vec3 aColor;
        uniform float uTime;
        varying vec3 vColor;
        varying float vAlpha;
        void main() {
          vColor = aColor;
          vAlpha = 0.45 + 0.55 * sin(uTime * 1.9 + aPhase);
          vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
          gl_PointSize = aSize * (260.0 / -mvPosition.z);
          gl_Position = projectionMatrix * mvPosition;
        }
      `,
      fragmentShader: `
        varying vec3 vColor;
        varying float vAlpha;
        void main() {
          float d = length(gl_PointCoord - vec2(0.5));
          if (d > 0.5) discard;
          float glow = smoothstep(0.5, 0.05, d);
          gl_FragColor = vec4(vColor, glow * vAlpha);
        }
      `,
    });
    const stars = new THREE.Points(starGeo, this.starMat);
    this.group.add(stars);

    // Distant floating monoliths / glowing sky-city spires
    this.buildMonolithRing();
    this.group.add(this.monolithGroup);

    // Lighting rig
    const hemi = new THREE.HemisphereLight(0x6eb6ff, 0x0b1630, 0.85);
    scene.add(hemi);

    const rim = new THREE.DirectionalLight(0x38b6ff, 0.55);
    rim.position.set(-45, 22, -60);
    scene.add(rim);

    this.dirLight = new THREE.DirectionalLight(0xd9ecff, 1.45);
    this.dirLight.position.set(35, 65, 30);
    this.dirLight.castShadow = true;
    this.dirLight.shadow.mapSize.set(2048, 2048);
    this.dirLight.shadow.camera.near = 5;
    this.dirLight.shadow.camera.far = 180;
    const shadowRange = 46;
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

  private buildMonolithRing(): void {
    const bodyMat = new THREE.MeshStandardMaterial({
      color: 0x0c1528,
      roughness: 0.72,
      metalness: 0.4,
    });
    const blueGlowMat = new THREE.MeshBasicMaterial({ color: 0x1e78ff });
    const cyanGlowMat = new THREE.MeshBasicMaterial({ color: 0x38b6ff });
    const amberGlowMat = new THREE.MeshBasicMaterial({ color: 0xffa73b });

    const spireCount = 34;
    for (let i = 0; i < spireCount; i++) {
      const angle = (i / spireCount) * Math.PI * 2 + (i % 3) * 0.04;
      const dist = 145 + (i % 5) * 24;
      const width = 6 + (i % 4) * 3.5;
      const height = 55 + ((i * 29) % 85);

      const spire = new THREE.Group();
      const mainMesh = new THREE.Mesh(new THREE.BoxGeometry(width, height, width), bodyMat);
      spire.add(mainMesh);

      // Emissive vertical strip facing inward
      const stripMat = i % 5 === 0 ? amberGlowMat : i % 2 === 0 ? cyanGlowMat : blueGlowMat;
      const strip = new THREE.Mesh(new THREE.BoxGeometry(width * 0.14, height * 0.78, 0.5), stripMat);
      strip.position.set(0, height * 0.04, width * 0.5 + 0.15);
      spire.add(strip);

      // Crown beacon ring
      const crown = new THREE.Mesh(
        new THREE.BoxGeometry(width * 1.08, 1.1, width * 1.08),
        i % 3 === 0 ? cyanGlowMat : blueGlowMat,
      );
      crown.position.y = height * 0.42;
      spire.add(crown);

      spire.position.set(
        Math.cos(angle) * dist,
        -28 + ((i * 17) % 34),
        Math.sin(angle) * dist,
      );
      spire.lookAt(0, spire.position.y, 0);
      this.monolithGroup.add(spire);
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
    this.starMat.uniforms.uTime.value = elapsed;
    // Keep sky dome and horizon spires centered around player so endless runs stay atmospheric
    this.group.position.set(focusX, 0, focusZ);
    // Keep shadow frustum locked near the player for crisp shadows anywhere in the world
    this.lightTarget.position.set(focusX, focusY, focusZ);
    this.dirLight.position.set(focusX + 35, focusY + 65, focusZ + 30);
  }
}
