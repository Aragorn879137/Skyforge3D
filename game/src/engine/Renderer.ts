import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { GraphicsPreset } from '../types';

export class GameRenderer {
  public readonly renderer: THREE.WebGLRenderer;
  public readonly scene: THREE.Scene;
  public readonly camera: THREE.PerspectiveCamera;

  private readonly composer: EffectComposer;
  private readonly bloomPass: UnrealBloomPass;
  private bloomEnabled = true;
  private preset: GraphicsPreset = 'high';
  private baseFov = 82;

  constructor(canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      powerPreference: 'high-performance',
    });
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.04;

    this.scene = new THREE.Scene();
    const width = Math.max(1, window.innerWidth);
    const height = Math.max(1, window.innerHeight);

    this.camera = new THREE.PerspectiveCamera(this.baseFov, width / height, 0.2, 920);

    this.composer = new EffectComposer(this.renderer);
    const renderPass = new RenderPass(this.scene, this.camera);
    this.bloomPass = new UnrealBloomPass(
      new THREE.Vector2(width, height),
      0.32, // crisp subtle sunlit glow without washing out daytime clouds
      0.38,
      0.84,
    );
    const outputPass = new OutputPass();

    this.composer.addPass(renderPass);
    this.composer.addPass(this.bloomPass);
    this.composer.addPass(outputPass);

    this.applyGraphics(this.preset, this.bloomEnabled);
    this.resize();
    window.addEventListener('resize', () => this.resize());
  }

  public applyGraphics(preset: GraphicsPreset, bloomEnabled: boolean): { shadows: boolean; shadowSize: number } {
    this.preset = preset;
    this.bloomEnabled = bloomEnabled;

    const dpr = window.devicePixelRatio || 1;
    let maxDpr = 2.0;
    let shadows = true;
    let shadowSize = 2048;

    if (preset === 'low') {
      maxDpr = 1.0;
      shadows = false;
      shadowSize = 512;
      this.bloomPass.strength = 0.2;
      this.bloomPass.radius = 0.25;
    } else if (preset === 'medium') {
      maxDpr = 1.5;
      shadows = true;
      shadowSize = 1024;
      this.bloomPass.strength = 0.26;
      this.bloomPass.radius = 0.32;
    } else {
      maxDpr = 2.0;
      shadows = true;
      shadowSize = 2048;
      this.bloomPass.strength = 0.34;
      this.bloomPass.radius = 0.4;
    }

    this.renderer.shadowMap.enabled = shadows;
    this.renderer.setPixelRatio(Math.min(dpr, maxDpr));
    this.resize();
    return { shadows, shadowSize };
  }

  public setBaseFov(fov: number): void {
    this.baseFov = Math.max(70, Math.min(105, fov));
    this.camera.fov = this.baseFov;
    this.camera.updateProjectionMatrix();
  }

  public setDynamicFovOffset(offset: number): void {
    const target = Math.max(68, Math.min(115, this.baseFov + offset));
    if (Math.abs(this.camera.fov - target) > 0.02) {
      this.camera.fov += (target - this.camera.fov) * 0.18;
      this.camera.updateProjectionMatrix();
    }
  }

  public resize(): void {
    const width = Math.max(1, window.innerWidth);
    const height = Math.max(1, window.innerHeight);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(width, height, false);
    this.composer.setSize(width, height);
    this.bloomPass.setSize(width, height);
  }

  public render(): void {
    if (this.bloomEnabled) {
      this.composer.render();
    } else {
      this.renderer.render(this.scene, this.camera);
    }
  }
}
