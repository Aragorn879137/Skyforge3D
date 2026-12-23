import * as THREE from 'three';
import { AudioEngine } from '../audio/AudioEngine';
import { AegisSentinel } from '../boss/AegisSentinel';
import {
  buildStage1,
  buildStage2,
  buildStage3,
  buildTitleShowcase,
  TitleShowcase,
} from '../levels/CampaignStages';
import { EndlessCourseGenerator } from '../levels/EndlessGenerator';
import {
  LevelInstance,
  LevelMaterialPalette,
  setPortalLocked,
  updateLevelDynamics,
} from '../levels/LevelPrimitives';
import { OpenWorldManager } from '../openworld/OpenWorldManager';
import { RegionId } from '../openworld/WorldChallenges';
import { WorldMapUI } from '../openworld/WorldMapUI';
import { PlayerController } from '../player/PlayerController';
import { PlayerMesh } from '../player/PlayerMesh';
import { CourseStorage, RaceCourse } from '../racebuilder/CourseStorage';
import { BuilderSlot, RaceBuilderManager } from '../racebuilder/RaceBuilderManager';
import { RaceController } from '../racebuilder/RaceController';
import { createShowcaseCourses } from '../racebuilder/ShowcaseCourses';
import { WingsuitPhysics } from '../racebuilder/WingsuitPhysics';
import { SaveManager } from '../save/SaveManager';
import { GameSettings, HudSnapshot, RankMedal, StageId } from '../types';
import { UiManager } from '../ui/UiManager';
import { SkyEnvironment } from './Environment';
import { InputManager } from './InputManager';
import { ParticleSystem } from './Particles';
import { raycastDown, resolvePlayerCollisions } from './Physics';
import { GameRenderer } from './Renderer';
import { ThirdPersonCamera } from './ThirdPersonCamera';

export function computeRankMedal(
  clearTime: number,
  parTimeS: number,
  parTimeA: number,
  shardsCollected: number,
  totalShards: number,
  retries: number,
): RankMedal {
  const shardRatio = totalShards > 0 ? shardsCollected / totalShards : 1;
  if (clearTime <= parTimeS && retries <= 1 && shardRatio >= 0.7) {
    return 'S';
  }
  if (clearTime <= parTimeA && retries <= 4) {
    return 'A';
  }
  return 'B';
}

export class GameEngine {
  private readonly renderer: GameRenderer;
  private readonly env: SkyEnvironment;
  private readonly particles: ParticleSystem;
  private readonly input: InputManager;
  private readonly cameraRig: ThirdPersonCamera;
  private readonly player: PlayerController;
  private readonly playerMesh: PlayerMesh;
  private readonly audio: AudioEngine;
  private readonly save: SaveManager;
  private readonly ui: UiManager;
  private readonly palette: LevelMaterialPalette;
  private readonly worldMap: WorldMapUI;
  private readonly courseStorage: CourseStorage;
  private readonly wingsuit: WingsuitPhysics;
  private readonly raceController: RaceController;
  private readonly raceBuilder: RaceBuilderManager;

  private titleShowcase: TitleShowcase;
  private activeLevel: LevelInstance | null = null;
  private endlessGen: EndlessCourseGenerator | null = null;
  private openWorld: OpenWorldManager | null = null;
  private boss: AegisSentinel | null = null;

  private currentStageId: StageId = 1;
  private runTime = 0;
  private retries = 0;
  private shardsCollected = 0;
  private checkpointIndex = 0;
  private bannerTimer = 0;
  private bannerText = '';

  // Slow-motion burst when Aegis Sentinel shatters
  private slowMoTimer = 0;

  // Endless mode trackers
  private endlessMaxDistance = 0;
  private endlessCombo = 0;
  private endlessMaxCombo = 0;
  private endlessComboTimer = 0;

  // Frame timing & FPS smoothing
  private lastFrameMs = 0;
  private elapsed = 0;
  private fpsSmoothed = 60;
  private rafId = 0;

  constructor(canvas: HTMLCanvasElement, uiRoot: HTMLElement) {
    this.save = new SaveManager();
    this.audio = new AudioEngine();
    this.renderer = new GameRenderer(canvas);
    this.env = new SkyEnvironment(this.renderer.scene);
    this.particles = new ParticleSystem();
    this.renderer.scene.add(this.particles.group);

    this.input = new InputManager(canvas);
    this.cameraRig = new ThirdPersonCamera();
    this.player = new PlayerController();
    this.playerMesh = new PlayerMesh();
    this.palette = new LevelMaterialPalette();

    this.courseStorage = new CourseStorage(createShowcaseCourses());
    this.wingsuit = new WingsuitPhysics();
    this.raceController = new RaceController(
      this.courseStorage,
      this.wingsuit,
      this.audio,
      this.particles,
    );
    this.raceBuilder = new RaceBuilderManager(this.courseStorage, this.audio);
    this.renderer.scene.add(this.raceController.group);
    this.renderer.scene.add(this.raceBuilder.group);

    this.renderer.scene.add(this.playerMesh.root);
    this.renderer.scene.add(this.playerMesh.worldGroup);
    this.playerMesh.root.visible = false;
    this.playerMesh.worldGroup.visible = false;

    this.titleShowcase = buildTitleShowcase(this.palette);
    this.renderer.scene.add(this.titleShowcase.group);

    this.worldMap = new WorldMapUI({
      onFastTravel: (beaconId: RegionId) => {
        this.raceController.stopRace();
        this.raceBuilder.exit();
        this.ui.setRaceActiveMode(false);
        this.wingsuit.exit();
        this.playerMesh.root.visible = true;
        this.playerMesh.worldGroup.visible = true;
        if (this.openWorld) {
          this.openWorld.fastTravelToBeacon(
            beaconId,
            this.player,
            this.cameraRig,
            this.playerMesh,
            (msg, dur) => this.showToast(msg, dur),
          );
        }
        this.resumeGameplay();
      },
      onFastTravelToPoint: (x, y, z, yaw, label) => {
        this.raceController.stopRace();
        this.raceBuilder.exit();
        this.ui.setRaceActiveMode(false);
        this.wingsuit.exit();
        this.playerMesh.root.visible = true;
        this.playerMesh.worldGroup.visible = true;
        this.player.setSpawn(x, y, z);
        this.player.respawn();
        this.cameraRig.reset(x, y, z, yaw);
        if (this.openWorld) {
          this.openWorld.lastSafeX = x;
          this.openWorld.lastSafeY = y;
          this.openWorld.lastSafeZ = z;
        }
        this.showToast(`Warped to ${label}`, 2.4);
        this.resumeGameplay();
      },
      onStartRaceCourse: (courseId: string) => {
        const c = this.courseStorage.getCourse(courseId);
        if (c) this.startRaceCourse(c, false);
      },
      onEditCourse: (courseId: string) => {
        const c = this.courseStorage.getCourse(courseId);
        if (c) this.enterCourseBuilder({ courseToEdit: c, keepUnlocked: true });
      },
      onCreateNewCourse: () => {
        this.enterCourseBuilder({ createNew: true, keepUnlocked: true });
      },
      onDeleteCourse: (courseId: string) => {
        this.courseStorage.deleteCourse(courseId);
        this.worldMap.refreshCourses(this.courseStorage.getAllCourses());
      },
      onExportCourse: (courseId: string) => this.courseStorage.exportCourseCode(courseId),
      onImportCourse: (codeText: string) => {
        const res = this.courseStorage.importCourseCode(codeText);
        if (res.ok) {
          this.worldMap.refreshCourses(this.courseStorage.getAllCourses());
        }
        return res;
      },
      onClose: () => {
        this.resumeGameplay();
      },
    });

    this.courseStorage.setOnChanged(() => {
      this.worldMap.refreshCourses(this.courseStorage.getAllCourses());
    });

    this.ui = new UiManager(uiRoot, this.save.getData(), {
      onPlayCampaign: () => this.startCampaign(),
      onStartOpenWorld: () => this.loadOpenWorld(),
      onStartStage: (id) => this.loadStage(id),
      onResume: () => this.resumeGameplay(),
      onRestartStage: () => this.loadStage(this.currentStageId),
      onToggleWorldMap: () => this.toggleWorldMap(),
      onToggleCourseBuilder: () => this.toggleCourseBuilder(),
      onBuilderSelectSlot: (slot: BuilderSlot) => this.raceBuilder.selectSlot(slot),
      onBuilderTestRun: () => this.startBuilderTestRun(),
      onBuilderOpenSaveModal: () => this.openBuilderSaveModal(),
      onBuilderSaveCourse: (name, mode, launchTestAfter) => {
        const saved = this.raceBuilder.updateCourseMetaAndSave(name, mode);
        this.showToast(`Saved "${saved.name}"!`, 2.2);
        if (launchTestAfter && this.raceBuilder.canTestRun()) {
          this.startRaceCourse(saved, true);
        } else {
          this.input.clearTransient();
          this.input.setPointerLockEnabled(true);
          this.ui.setScreen('playing');
        }
      },
      onBuilderCancelSaveModal: () => {
        this.input.clearTransient();
        this.input.setPointerLockEnabled(true);
        this.ui.setScreen('playing');
      },
      onRaceRestart: () => {
        if (this.raceController.isActive()) {
          this.raceController.restartRace(this.player, this.cameraRig);
          this.resumeGameplay();
        }
      },
      onRaceToggleGhost: () => {
        const on = this.raceController.toggleGhostEnabled();
        this.showToast(on ? 'PB Ghost Enabled' : 'PB Ghost Hidden', 1.6);
      },
      onRaceEditCourse: () => {
        const active = this.raceController.activeCourse;
        const wasTest = this.raceController.isTestRun;
        this.raceController.stopRace();
        this.ui.setRaceActiveMode(false);
        if (wasTest) {
          this.enterCourseBuilder({ resumeLastPose: true });
        } else if (active) {
          this.enterCourseBuilder({ courseToEdit: active });
        } else {
          this.enterCourseBuilder({});
        }
      },
      onRaceExitToOpenWorld: () => this.exitRaceToOpenWorld(),
      onReturnToTitle: () => this.enterTitleScreen(),
      onQuitToDesktop: () => this.save.quitToDesktop(),
      onSettingsChanged: (partial) => this.applySettings(partial),
      onToggleFullscreen: (fs) => {
        this.save.setNativeFullscreen(fs);
        this.ui.syncSaveData(this.save.getData());
      },
      onRequestPointerLock: () => this.input.requestPointerLock(),
      onUiClick: () => {
        this.audio.unlock();
        this.audio.playUiClick();
      },
    });

    this.input.setCallbacks({
      onUserGesture: () => this.audio.unlock(),
      onPointerLockChange: () => {
        // Handled seamlessly via HUD prompt and Esc pause check
      },
    });

    this.save.setListeners({
      onSaveSynced: (data) => {
        this.applySettings(data.settings, false);
        this.ui.syncSaveData(data);
      },
      onFullscreenChange: () => {
        this.ui.syncSaveData(this.save.getData());
      },
    });

    // Apply initial saved settings
    this.applySettings(this.save.getSettings(), false);

    // Browser/preview F11 / Alt+Enter fullscreen shortcut fallback
    window.addEventListener('keydown', (e) => {
      if (e.code === 'F11' || (e.altKey && e.code === 'Enter')) {
        if (!this.save.hasNativeHost()) {
          e.preventDefault();
          const next = !this.save.getSettings().fullscreen;
          this.save.setNativeFullscreen(next);
          this.ui.syncSaveData(this.save.getData());
        }
      }
    });

    this.lastFrameMs = performance.now();
    this.loop(this.lastFrameMs);
  }

  private applySettings(partial: Partial<GameSettings>, persist = true): void {
    const settings = persist ? this.save.updateSettings(partial) : { ...this.save.getSettings(), ...partial };
    const { shadows, shadowSize } = this.renderer.applyGraphics(
      settings.graphicsPreset,
      settings.bloomEnabled,
    );
    this.env.setShadowQuality(shadows, shadowSize);
    this.renderer.setBaseFov(settings.fov);
    this.input.setSensitivity(settings.mouseSensitivity);
    this.input.setInvertY(settings.invertY);
    this.audio.setVolumes(settings.masterVolume, settings.sfxVolume, settings.musicVolume);
  }

  private startCampaign(): void {
    const stages = this.save.getData().stages;
    let nextStage: StageId = 1;
    if (stages['1'].cleared && !stages['2'].cleared) nextStage = 2;
    else if (stages['1'].cleared && stages['2'].cleared && !stages['3'].cleared) nextStage = 3;
    this.loadStage(nextStage);
  }

  private clearActiveStage(): void {
    this.worldMap.close();
    this.raceController.stopRace();
    this.raceBuilder.exit();
    this.wingsuit.exit();
    this.ui.setRaceActiveMode(false);
    this.audio.setWingsuitWind(0);
    if (this.activeLevel) {
      this.renderer.scene.remove(this.activeLevel.group);
      this.activeLevel = null;
    }
    if (this.boss) {
      this.renderer.scene.remove(this.boss.group);
      this.boss = null;
    }
    this.endlessGen = null;
    this.openWorld = null;
    this.ui.setOpenWorldMode(false);
    this.particles.clear();
    this.playerMesh.clearTrails();
    this.audio.setBossIntensity(0);
  }

  public enterTitleScreen(): void {
    this.clearActiveStage();
    this.titleShowcase.group.visible = true;
    this.playerMesh.root.visible = false;
    this.playerMesh.worldGroup.visible = false;
    this.input.setPointerLockEnabled(false);
    this.input.releasePointerLock();
    this.ui.syncSaveData(this.save.getData());
    this.ui.setScreen('title');
  }

  public loadOpenWorld(): void {
    this.audio.unlock();
    this.clearActiveStage();
    this.titleShowcase.group.visible = false;

    this.openWorld = new OpenWorldManager(this.palette, this.save, this.audio, this.particles);
    this.activeLevel = this.openWorld.world.level;
    this.renderer.scene.add(this.activeLevel.group);

    this.playerMesh.root.visible = true;
    this.playerMesh.worldGroup.visible = true;
    this.player.endlessBoost = false;
    this.player.setSpawn(
      this.activeLevel.spawn.x,
      this.activeLevel.spawn.y,
      this.activeLevel.spawn.z,
    );
    this.player.respawn();
    this.cameraRig.reset(
      this.activeLevel.spawn.x,
      this.activeLevel.spawn.y,
      this.activeLevel.spawn.z,
      this.activeLevel.spawn.yaw,
    );

    this.runTime = 0;
    this.retries = 0;
    this.slowMoTimer = 0;
    this.ui.setOpenWorldMode(true);
    this.showToast('Sky Archipelago — [Space] Glide · [F] Wingsuit · [B] Course Builder · [M] Map', 3.8);

    this.input.clearTransient();
    this.input.setPointerLockEnabled(true);
    this.ui.setScreen('playing');
    this.input.requestPointerLock();
  }

  private toggleWorldMap(initialTab?: 'beacons' | 'courses'): void {
    if (!this.openWorld) return;
    if (this.worldMap.isVisible()) {
      this.worldMap.close();
      this.resumeGameplay();
    } else {
      this.audio.setWingsuitWind(0);
      this.input.setPointerLockEnabled(false);
      this.input.releasePointerLock();
      if (this.ui.getScreen() !== 'playing') {
        this.ui.setScreen('playing');
      }
      const snap = this.openWorld.getMapSnapshot(this.player, this.cameraRig.yaw);
      snap.courses = this.courseStorage.getAllCourses();
      this.worldMap.open(this.ui.getRoot(), snap, initialTab);
    }
  }

  private enterCourseBuilder(opts: {
    courseToEdit?: RaceCourse | null;
    createNew?: boolean;
    resumeLastPose?: boolean;
    keepUnlocked?: boolean;
  }): void {
    if (!this.openWorld) return;
    this.worldMap.close();
    this.raceController.stopRace();
    this.wingsuit.exit();
    this.ui.setRaceActiveMode(false);
    this.audio.setWingsuitWind(0);

    this.raceBuilder.enter({
      playerPos: new THREE.Vector3(this.player.state.x, this.player.state.y, this.player.state.z),
      cameraYaw: this.cameraRig.yaw,
      courseToEdit: opts.courseToEdit,
      createNew: opts.createNew,
      resumeLastPose: opts.resumeLastPose,
    });
    this.playerMesh.root.visible = false;
    this.playerMesh.worldGroup.visible = false;
    this.showToast('Course Builder — Click Viewport for Free-Fly · [1-4] Pieces · [T] Test · [K] Save', 3.4);
    this.input.clearTransient();
    this.input.setPointerLockEnabled(true);
    if (this.ui.getScreen() !== 'playing') {
      this.ui.setScreen('playing');
    }
    if (!opts.keepUnlocked) {
      this.input.requestPointerLock();
    }
  }

  private exitCourseBuilder(): void {
    this.raceBuilder.exit();
    this.playerMesh.root.visible = true;
    this.playerMesh.worldGroup.visible = true;
    this.cameraRig.reset(
      this.player.state.x,
      this.player.state.y,
      this.player.state.z,
      this.raceBuilder.camYaw,
    );
    this.showToast('Returned to Sky Archipelago', 1.8);
  }

  private toggleCourseBuilder(): void {
    if (!this.openWorld) return;
    if (this.raceBuilder.active) {
      this.exitCourseBuilder();
      this.resumeGameplay();
    } else if (this.raceController.isActive()) {
      const wasTest = this.raceController.isTestRun;
      const active = this.raceController.activeCourse;
      this.raceController.stopRace();
      this.ui.setRaceActiveMode(false);
      if (wasTest) {
        this.enterCourseBuilder({ resumeLastPose: true });
      } else if (active) {
        this.enterCourseBuilder({ courseToEdit: active });
      } else {
        this.enterCourseBuilder({});
      }
    } else {
      this.enterCourseBuilder({});
    }
  }

  private startBuilderTestRun(): void {
    if (!this.raceBuilder.canTestRun()) {
      this.showToast('Place at least 1 Checkpoint Ring before testing!', 2.2);
      return;
    }
    const draft = this.raceBuilder.getDraftCourse();
    this.startRaceCourse(draft, true);
  }

  private openBuilderSaveModal(): void {
    if (!this.raceBuilder.active) return;
    const hud = this.raceBuilder.getHudState();
    this.input.setPointerLockEnabled(false);
    this.input.releasePointerLock();
    this.ui.showCourseSaveModal({
      name: hud.courseName,
      mode: hud.courseMode,
      ringCount: hud.ringCount,
    });
  }

  private startRaceCourse(course: RaceCourse, isTestRun: boolean): void {
    if (!this.openWorld) return;
    this.worldMap.close();
    this.raceBuilder.exit();
    this.playerMesh.root.visible = true;
    this.playerMesh.worldGroup.visible = true;
    this.raceController.startRace(course, this.player, this.cameraRig, { isTestRun });
    this.ui.setRaceActiveMode(true);
    this.showToast(`Course: ${course.name} — Get Ready!`, 2.2);
    this.resumeGameplay();
  }

  private exitRaceToOpenWorld(): void {
    this.raceController.stopRace();
    this.wingsuit.exit();
    this.ui.setRaceActiveMode(false);
    this.audio.setWingsuitWind(0);
    this.playerMesh.root.visible = true;
    this.playerMesh.worldGroup.visible = true;
    this.showToast('Returned to Sky Archipelago', 1.8);
    this.resumeGameplay();
  }

  public loadStage(stageId: StageId): void {
    this.audio.unlock();
    this.clearActiveStage();
    this.titleShowcase.group.visible = false;
    this.currentStageId = stageId;

    if (stageId === 1) {
      this.activeLevel = buildStage1(this.palette);
    } else if (stageId === 2) {
      this.activeLevel = buildStage2(this.palette);
    } else if (stageId === 3) {
      this.activeLevel = buildStage3(this.palette);
      if (this.activeLevel.bossArenaCenter) {
        const c = this.activeLevel.bossArenaCenter;
        this.boss = new AegisSentinel(c.x, c.y, c.z, c.radius);
        this.renderer.scene.add(this.boss.group);
      }
    } else {
      this.endlessGen = new EndlessCourseGenerator(this.palette);
      this.activeLevel = this.endlessGen.level;
    }

    this.renderer.scene.add(this.activeLevel.group);
    this.playerMesh.root.visible = true;
    this.playerMesh.worldGroup.visible = true;

    this.player.endlessBoost = stageId === 4;
    this.player.setSpawn(
      this.activeLevel.spawn.x,
      this.activeLevel.spawn.y,
      this.activeLevel.spawn.z,
    );
    this.player.respawn();
    this.cameraRig.reset(
      this.activeLevel.spawn.x,
      this.activeLevel.spawn.y,
      this.activeLevel.spawn.z,
      this.activeLevel.spawn.yaw,
    );

    this.runTime = 0;
    this.retries = 0;
    this.shardsCollected = 0;
    this.checkpointIndex = 0;
    this.slowMoTimer = 0;
    this.endlessMaxDistance = 0;
    this.endlessCombo = 0;
    this.endlessMaxCombo = 0;
    this.endlessComboTimer = 0;

    this.showToast(
      stageId === 4
        ? 'Endless Sky-Course — Chain Shards & Flow Forward!'
        : this.activeLevel.stageName,
      2.6,
    );

    this.input.clearTransient();
    this.input.setPointerLockEnabled(true);
    this.ui.setScreen('playing');
    this.input.requestPointerLock();
  }

  private pauseGameplay(): void {
    if (this.ui.getScreen() !== 'playing') return;
    this.audio.setWingsuitWind(0);
    this.input.setPointerLockEnabled(false);
    this.input.releasePointerLock();
    this.ui.setScreen('paused');
  }

  private resumeGameplay(): void {
    if (!this.activeLevel) return;
    this.input.clearTransient();
    this.input.setPointerLockEnabled(true);
    if (this.ui.getScreen() !== 'playing') {
      this.ui.setScreen('playing');
    }
    this.input.requestPointerLock();
  }

  private showToast(text: string, duration = 2.2): void {
    this.bannerText = text;
    this.bannerTimer = duration;
  }

  private loop = (nowMs: number): void => {
    this.rafId = requestAnimationFrame(this.loop);
    const rawDt = Math.min(0.05, Math.max(0.001, (nowMs - this.lastFrameMs) / 1000));
    this.lastFrameMs = nowMs;

    const instFps = 1 / rawDt;
    this.fpsSmoothed += (instFps - this.fpsSmoothed) * 0.1;

    const screen = this.ui.getScreen();
    const input = this.input.poll(rawDt);

    if (screen === 'title' || screen === 'stage-select' || (screen === 'settings' && !this.activeLevel)) {
      this.elapsed += rawDt;
      this.titleShowcase.update(this.elapsed);
      this.cameraRig.updateTitleOrbit(this.renderer.camera, this.titleShowcase.center, this.elapsed);
      this.env.update(this.elapsed, 0, 0, 0);
      this.renderer.render();
      return;
    }

    if (screen === 'paused') {
      if (input.pausePressed) {
        this.resumeGameplay();
      } else if (this.openWorld && input.mapPressed) {
        this.toggleWorldMap();
      } else if (this.openWorld && input.builderPressed) {
        this.toggleCourseBuilder();
      }
      this.renderer.render();
      return;
    }

    // Quick hotkeys on Race Finish summary (R = Race Ghost Again, B = Edit Course)
    if (screen === 'race-finish') {
      if (input.respawnPressed && this.raceController.isActive()) {
        this.raceController.restartRace(this.player, this.cameraRig);
        this.resumeGameplay();
        return;
      }
      if (input.builderPressed && this.openWorld) {
        const wasTest = this.raceController.isTestRun;
        const active = this.raceController.activeCourse;
        this.raceController.stopRace();
        this.ui.setRaceActiveMode(false);
        this.enterCourseBuilder(wasTest ? { resumeLastPose: true } : { courseToEdit: active });
        return;
      }
      this.elapsed += rawDt * 0.4;
      this.particles.update(rawDt * 0.4);
      this.renderer.render();
      return;
    }

    if (screen === 'course-save') {
      if (input.pausePressed) {
        this.resumeGameplay();
      }
      this.renderer.render();
      return;
    }

    if (screen !== 'playing' || !this.activeLevel) {
      this.elapsed += rawDt * 0.4;
      this.particles.update(rawDt * 0.4);
      this.renderer.render();
      return;
    }

    // Handle World Map toggle (M / Tab) & Esc cleanly in Open World
    if (this.openWorld && this.worldMap.isVisible()) {
      if (input.mapPressed || input.pausePressed) {
        this.toggleWorldMap();
      }
      this.renderer.render();
      return;
    }

    if (this.openWorld && input.mapPressed) {
      this.toggleWorldMap();
      this.renderer.render();
      return;
    }

    // Handle Esc / Gamepad Start pause cleanly
    if (input.pausePressed) {
      this.pauseGameplay();
      this.renderer.render();
      return;
    }

    // Dramatic slow-motion burst when Aegis Sentinel shatters
    let timeScale = 1.0;
    if (this.slowMoTimer > 0) {
      this.slowMoTimer = Math.max(0, this.slowMoTimer - rawDt);
      timeScale = 0.25;
    }
    const dt = rawDt * timeScale;
    this.elapsed += dt;
    this.runTime += dt;
    if (this.bannerTimer > 0) {
      this.bannerTimer = Math.max(0, this.bannerTimer - rawDt);
    }

    // --- Open World ("Sky Archipelago") Update Path (Explore + Builder + Wingsuit Race) ---
    if (this.openWorld) {
      // B key toggles Course Builder or snaps right back from Test Run to Editor Camera!
      if (input.builderPressed) {
        this.toggleCourseBuilder();
        this.renderer.render();
        return;
      }

      // PATH A: Free-Fly Course Builder Mode
      if (this.raceBuilder.active) {
        const bRes = this.raceBuilder.step(input, this.renderer.camera, this.elapsed, dt);
        if (bRes.toastMessage) this.showToast(bRes.toastMessage, 2.0);
        if (bRes.openSaveModalRequested) {
          this.openBuilderSaveModal();
          this.renderer.render();
          return;
        }
        if (bRes.testRunRequested) {
          this.startBuilderTestRun();
          this.renderer.render();
          return;
        }

        this.renderer.setDynamicFovOffset(0);
        this.particles.update(dt);
        this.env.update(this.elapsed, this.raceBuilder.camPos.x, this.raceBuilder.camPos.y, this.raceBuilder.camPos.z);

        this.ui.updateHud({
          stageId: 1,
          stageName: 'Course Builder',
          runTime: this.runTime,
          shardsCollected: 0,
          totalShards: 0,
          dashCooldownProgress: 1,
          canDoubleJump: true,
          sliding: false,
          wallRunning: false,
          checkpointIndex: 0,
          checkpointBannerTimer: this.bannerTimer,
          checkpointBannerText: this.bannerText,
          fps: this.fpsSmoothed,
          pointerLocked: this.input.isPointerLocked(),
          boss: { active: false, name: '', hp: 0, maxHp: 3, defeated: false, hint: '' },
          endless: { active: false, distance: 0, bestDistance: 0, combo: 0, comboTimer: 0 },
          builder: this.raceBuilder.getHudState(),
        });
        this.renderer.render();
        return;
      }

      // PATH B: Active Wingsuit / Hybrid Checkpoint Race Mode
      if (this.raceController.isActive()) {
        this.cameraRig.applyLook(input.lookDeltaX, input.lookDeltaY);
        const nearbyColliders = this.openWorld.getNearbyColliders(
          this.player.state.x,
          this.player.state.z,
          36,
        );
        const raceStep = this.raceController.step(
          input,
          this.player,
          this.cameraRig,
          this.renderer.camera,
          nearbyColliders,
          this.openWorld.world.traversal.thermals,
          this.elapsed,
          dt,
        );
        if (raceStep.toastMessage) this.showToast(raceStep.toastMessage, 1.9);

        this.playerMesh.update({
          x: this.player.state.x,
          y: this.player.state.y,
          z: this.player.state.z,
          vx: this.player.state.vx,
          vy: this.player.state.vy,
          vz: this.player.state.vz,
          grounded: this.player.state.grounded,
          dashing: this.player.isDashing() || raceStep.wingsuitOut.dashTriggered,
          sliding: this.player.isSliding(),
          wallRunning: this.player.isWallRunning(),
          wallRunSide: this.player.wallRunSide,
          gliding: this.wingsuit.active,
          wingsuitRoll: this.wingsuit.active ? this.wingsuit.bankRoll : undefined,
          wingsuitPitch: this.wingsuit.active ? this.wingsuit.pitch : undefined,
          grappleTarget: null,
          shadowHit: this.player.shadowHit,
          elapsed: this.elapsed,
          dt,
        });

        this.cameraRig.updateGameplay(
          this.renderer.camera,
          this.player.state.x,
          this.player.state.y,
          this.player.state.z,
          nearbyColliders,
          dt,
          {
            sliding: this.player.isSliding(),
            wallRunSide: this.player.wallRunSide,
            customRoll: this.wingsuit.active ? raceStep.wingsuitOut.cameraRollRad : undefined,
          },
        );

        this.renderer.setDynamicFovOffset(raceStep.wingsuitOut.fovKickDeg);
        this.particles.update(dt);
        this.env.update(this.elapsed, this.player.state.x, this.player.state.y, this.player.state.z);

        if (raceStep.finishedSummary) {
          this.input.setPointerLockEnabled(false);
          this.input.releasePointerLock();
          this.ui.showRaceFinish(raceStep.finishedSummary);
          this.renderer.render();
          return;
        }

        this.ui.updateHud({
          stageId: 1,
          stageName: this.raceController.activeCourse?.name ?? 'Sky Course',
          runTime: this.raceController.raceTimeSec,
          shardsCollected: this.raceController.nextRingIndex,
          totalShards: this.raceController.activeCourse?.rings.length ?? 0,
          dashCooldownProgress: this.player.getDashCooldownProgress(),
          canDoubleJump: this.player.canDoubleJump,
          sliding: this.player.isSliding(),
          wallRunning: this.player.isWallRunning(),
          checkpointIndex: this.raceController.nextRingIndex,
          checkpointBannerTimer: this.bannerTimer,
          checkpointBannerText: this.bannerText,
          fps: this.fpsSmoothed,
          pointerLocked: this.input.isPointerLocked(),
          boss: { active: false, name: '', hp: 0, maxHp: 3, defeated: false, hint: '' },
          endless: { active: false, distance: 0, bestDistance: 0, combo: 0, comboTimer: 0 },
          race: this.raceController.getHudState(this.renderer.camera),
        });
        this.renderer.render();
        return;
      }

      // PATH C: Seamless Open World Exploration (with toggleable Wingsuit Flight via [F] while airborne!)
      if (input.respawnPressed) {
        this.wingsuit.exit();
        this.audio.setWingsuitWind(0);
        this.openWorld.triggerCloudDeckRespawn(this.player, this.playerMesh, (m, d) => this.showToast(m, d));
      }
      this.cameraRig.applyLook(input.lookDeltaX, input.lookDeltaY);

      // Toggle momentum Wingsuit Flight anytime while airborne in Open World with [F]
      if (!this.player.state.grounded && input.toggleOptionPressed) {
        if (this.wingsuit.active) {
          this.wingsuit.exit();
          this.audio.setWingsuitWind(0);
          this.showToast('Wingsuit Disengaged', 1.2);
        } else {
          this.wingsuit.enter(this.player, this.cameraRig.yaw);
          this.audio.playGliderOpen();
          this.showToast('Wingsuit Flight Engaged — W Dive · S Swoop · A/D Bank', 2.0);
        }
      }

      if (this.wingsuit.active) {
        const nearbyColliders = this.openWorld.getNearbyColliders(
          this.player.state.x,
          this.player.state.z,
          36,
        );
        for (const th of this.openWorld.world.traversal.thermals) {
          const d = Math.hypot(this.player.state.x - th.x, this.player.state.z - th.z);
          if (d <= th.radius + 1.4 && this.player.state.y >= th.baseY - 2 && this.player.state.y <= th.topY + 3) {
            this.wingsuit.applyThermalLift(th.liftStrength * 0.9, dt);
          }
        }
        const wsOut = this.wingsuit.step(
          this.player,
          input,
          this.cameraRig.yaw,
          this.cameraRig.pitch,
          dt,
        );
        if (wsOut.dashTriggered) {
          this.audio.playAirDash();
          this.particles.spawnBurst(this.player.state.x, this.player.state.y + 1, this.player.state.z, 0x62f2ff, 16, 8, 0.35, 1.0, 2);
        }
        this.player.state.grounded = false;
        resolvePlayerCollisions(this.player.state, nearbyColliders, dt);
        this.player.shadowHit = raycastDown(
          this.player.state.x,
          this.player.state.y + 0.5,
          this.player.state.z,
          70,
          nearbyColliders,
        );
        if (this.player.state.grounded) {
          this.wingsuit.exit();
          this.audio.setWingsuitWind(0);
        } else if (this.player.state.y < -28) {
          this.wingsuit.exit();
          this.audio.setWingsuitWind(0);
          this.openWorld.triggerCloudDeckRespawn(this.player, this.playerMesh, (m, d) => this.showToast(m, d));
        } else {
          this.audio.setWingsuitWind(wsOut.windIntensity);
        }

        this.playerMesh.update({
          x: this.player.state.x,
          y: this.player.state.y,
          z: this.player.state.z,
          vx: this.player.state.vx,
          vy: this.player.state.vy,
          vz: this.player.state.vz,
          grounded: this.player.state.grounded,
          dashing: wsOut.dashTriggered,
          sliding: false,
          wallRunning: false,
          wallRunSide: 0,
          gliding: true,
          wingsuitRoll: this.wingsuit.bankRoll,
          wingsuitPitch: this.wingsuit.pitch,
          grappleTarget: null,
          shadowHit: this.player.shadowHit,
          elapsed: this.elapsed,
          dt,
        });
        this.cameraRig.updateGameplay(
          this.renderer.camera,
          this.player.state.x,
          this.player.state.y,
          this.player.state.z,
          nearbyColliders,
          dt,
          { customRoll: wsOut.cameraRollRad },
        );
        this.renderer.setDynamicFovOffset(wsOut.fovKickDeg);
        this.particles.update(dt);
        this.env.update(this.elapsed, this.player.state.x, this.player.state.y, this.player.state.z);

        const owHud = this.openWorld.getMapSnapshot(this.player, this.cameraRig.yaw);
        this.ui.updateHud({
          stageId: 1,
          stageName: this.openWorld.getCurrentRegionName(this.player.state.x, this.player.state.z),
          runTime: this.runTime,
          shardsCollected: owHud.shardsCollected,
          totalShards: owHud.totalShards,
          dashCooldownProgress: this.player.getDashCooldownProgress(),
          canDoubleJump: this.player.canDoubleJump,
          sliding: false,
          wallRunning: false,
          checkpointIndex: 0,
          checkpointBannerTimer: this.bannerTimer,
          checkpointBannerText: this.bannerText,
          fps: this.fpsSmoothed,
          pointerLocked: this.input.isPointerLocked(),
          boss: { active: false, name: '', hp: 0, maxHp: 3, defeated: false, hint: '' },
          endless: { active: false, distance: 0, bestDistance: 0, combo: 0, comboTimer: 0 },
          openWorld: {
            active: true,
            regionName: this.openWorld.getCurrentRegionName(this.player.state.x, this.player.state.z),
            relicsCollected: owHud.relics.filter((r) => r.collected).length,
            totalRelics: owHud.relics.length,
            beaconsUnlocked: owHud.beacons.filter((b) => b.unlocked).length,
            totalBeacons: owHud.beacons.length,
            gliding: true,
            wingsuitActive: true,
            wingsuitSpeedKmh: wsOut.airspeedKmh,
            inThermal: false,
            onLaunchRail: false,
            challengeActive: false,
            challengeName: '',
            challengeProgress: '',
            challengeTimeLeft: 0,
            grappleTarget: null,
            playerYaw: this.cameraRig.yaw,
            compassMarkers: [],
          },
        });
        this.renderer.render();
        return;
      }

      this.audio.setWingsuitWind(0);
      const owStep = this.openWorld.update(
        this.player,
        this.playerMesh,
        this.cameraRig,
        this.renderer.camera,
        input,
        this.elapsed,
        dt,
        {
          onToast: (m, d) => this.showToast(m, d),
          onSlowMo: (d) => {
            this.slowMoTimer = d;
          },
        },
      );

      this.playerMesh.update({
        x: this.player.state.x,
        y: this.player.state.y,
        z: this.player.state.z,
        vx: this.player.state.vx,
        vy: this.player.state.vy,
        vz: this.player.state.vz,
        grounded: this.player.state.grounded,
        dashing: this.player.isDashing(),
        sliding: this.player.isSliding(),
        wallRunning: this.player.isWallRunning(),
        wallRunSide: this.player.wallRunSide,
        gliding: this.openWorld.isGliding(),
        grappleTarget: this.openWorld.getActiveGrappleTarget(),
        shadowHit: this.player.shadowHit,
        elapsed: this.elapsed,
        dt,
      });

      this.cameraRig.updateGameplay(
        this.renderer.camera,
        this.player.state.x,
        this.player.state.y,
        this.player.state.z,
        owStep.nearbyColliders,
        dt,
        {
          sliding: this.player.isSliding(),
          wallRunSide: this.player.wallRunSide,
        },
      );

      const fovKick = this.openWorld.isOnLaunchRail()
        ? 12.0
        : this.player.isDashing()
          ? 9.0
          : this.openWorld.isGliding()
            ? 5.0
            : this.player.state.vy > 20
              ? 8.0
              : this.player.isSliding()
                ? 6.5
                : this.player.isWallRunning()
                  ? 5.5
                  : 0;
      this.renderer.setDynamicFovOffset(fovKick);
      this.particles.update(dt);
      this.env.update(this.elapsed, this.player.state.x, this.player.state.y, this.player.state.z);

      this.ui.updateHud({
        stageId: 1,
        stageName: owStep.openWorldHud.regionName,
        runTime: this.runTime,
        shardsCollected: this.openWorld.getCollectedShardCount(),
        totalShards: this.openWorld.world.level.shards.length,
        dashCooldownProgress: this.player.getDashCooldownProgress(),
        canDoubleJump: this.player.canDoubleJump,
        sliding: this.player.isSliding(),
        wallRunning: this.player.isWallRunning(),
        checkpointIndex: 0,
        checkpointBannerTimer: this.bannerTimer,
        checkpointBannerText: this.bannerText,
        fps: this.fpsSmoothed,
        pointerLocked: this.input.isPointerLocked(),
        boss: owStep.bossHud,
        endless: {
          active: false,
          distance: 0,
          bestDistance: 0,
          combo: 0,
          comboTimer: 0,
        },
        openWorld: owStep.openWorldHud,
      });
      this.renderer.render();
      return;
    }

    // Instant respawn at last activated checkpoint (R)
    if (input.respawnPressed) {
      if (this.currentStageId === 4) {
        this.finishEndlessRun();
        return;
      }
      this.retries++;
      this.player.respawn();
      this.audio.playHurt();
      this.showToast('Respawned at Checkpoint', 1.4);
    }

    // 1. Apply camera mouse-look / right-stick orbit
    this.cameraRig.applyLook(input.lookDeltaX, input.lookDeltaY);

    // 2. Update moving platforms, crumbling hex tiles, jump pads, shards, portal
    updateLevelDynamics(
      this.activeLevel,
      this.elapsed,
      dt,
      this.player.state.groundPlatformId,
      () => this.audio.playCrumbleWarn(),
      () => {
        this.audio.playCrumbleBreak();
        this.particles.spawnBurst(
          this.player.state.x,
          this.player.state.y,
          this.player.state.z,
          0xffa73b,
          12,
          5.5,
          0.45,
          0.9,
          14,
        );
      },
    );

    // 3. Step player physics & collisions
    const events = this.player.step(
      input,
      this.cameraRig.yaw,
      this.activeLevel.colliders,
      this.activeLevel.killY,
      dt,
    );

    if (events.jumped) {
      this.audio.playJump();
      this.playerMesh.triggerJumpSquash(false);
      this.particles.spawnBurst(
        this.player.state.x,
        this.player.state.y + 0.1,
        this.player.state.z,
        events.slideJumped ? 0xffa73b : 0x38b6ff,
        events.slideJumped ? 14 : 8,
        events.slideJumped ? 6.0 : 4.2,
        0.35,
        0.75,
        8,
      );
    }
    if (events.doubleJumped) {
      this.audio.playDoubleJump();
      this.playerMesh.triggerJumpSquash(true);
      this.particles.spawnRing(
        this.player.state.x,
        this.player.state.y + 0.12,
        this.player.state.z,
        0x38b6ff,
        0.45,
        3.1,
        0.34,
        0.3,
      );
      this.particles.spawnBurst(
        this.player.state.x,
        this.player.state.y + 0.12,
        this.player.state.z,
        0x7be4ff,
        14,
        5.5,
        0.4,
        0.85,
        5,
      );
    }
    if (events.slideStarted) {
      this.audio.playSlide();
      this.particles.spawnBurst(
        this.player.state.x,
        this.player.state.y + 0.1,
        this.player.state.z,
        0xffa73b,
        10,
        4.8,
        0.32,
        0.7,
        9,
      );
    }
    if (this.player.isSliding() && Math.random() < 0.65) {
      this.particles.spawnBurst(
        this.player.state.x,
        this.player.state.y + 0.08,
        this.player.state.z,
        0xffa73b,
        2,
        3.2,
        0.22,
        0.55,
        12,
      );
    }
    if (events.wallRunStarted) {
      this.audio.playWallAttach();
      this.particles.spawnBurst(
        this.player.state.x - this.player.wallNormalX * 0.45,
        this.player.state.y + 0.8,
        this.player.state.z - this.player.wallNormalZ * 0.45,
        0x38b6ff,
        10,
        4.5,
        0.32,
        0.7,
        6,
      );
    }
    if (this.player.isWallRunning() && Math.random() < 0.6) {
      this.particles.spawnBurst(
        this.player.state.x - this.player.wallNormalX * 0.42,
        this.player.state.y + 0.45,
        this.player.state.z - this.player.wallNormalZ * 0.42,
        0x7be4ff,
        2,
        3.0,
        0.22,
        0.55,
        8,
      );
    }
    if (events.wallJumped) {
      this.audio.playWallJump();
      this.playerMesh.triggerJumpSquash(false);
      this.particles.spawnRing(
        this.player.state.x,
        this.player.state.y + 0.6,
        this.player.state.z,
        0x38b6ff,
        0.4,
        2.5,
        0.28,
        0.4,
      );
      this.particles.spawnBurst(
        this.player.state.x,
        this.player.state.y + 0.6,
        this.player.state.z,
        0x7be4ff,
        12,
        5.8,
        0.36,
        0.75,
        7,
      );
    }
    if (events.dashed) {
      this.audio.playAirDash();
      this.playerMesh.triggerDashPose();
      this.particles.spawnRing(
        this.player.state.x,
        this.player.state.y + 0.9,
        this.player.state.z,
        0x38b6ff,
        0.35,
        2.2,
        0.24,
        0,
      );
    }
    if (this.player.isDashing()) {
      this.particles.spawnDashStreak(
        this.player.state.x,
        this.player.state.y,
        this.player.state.z,
        this.player.dashDirX,
        this.player.dashDirZ,
      );
    }
    if (events.landed) {
      this.audio.playLand(events.landingSpeed);
      this.playerMesh.triggerLandSquash(events.landingSpeed);
      this.particles.spawnBurst(
        this.player.state.x,
        this.player.state.y + 0.08,
        this.player.state.z,
        0x9bd8ff,
        6,
        3.0,
        0.3,
        0.65,
        9,
      );
    }

    if (events.fellOut) {
      if (this.currentStageId === 4) {
        this.finishEndlessRun();
        return;
      }
      this.retries++;
      this.player.respawn();
      this.audio.playHurt();
      this.playerMesh.triggerDamageFlash();
      this.showToast('Returned to Checkpoint', 1.4);
    }

    // 4. Jump Pads interaction
    for (let i = 0; i < this.activeLevel.jumpPads.length; i++) {
      const pad = this.activeLevel.jumpPads[i];
      if (pad.cooldown > 0) continue;
      const distXZ = Math.hypot(this.player.state.x - pad.x, this.player.state.z - pad.z);
      const dy = this.player.state.y - pad.y;
      if (distXZ <= pad.radius && dy >= -0.6 && dy <= 1.45) {
        pad.cooldown = 0.32;
        this.player.applyJumpPad(pad.boostVy, pad.forwardBoost, pad.dirX, pad.dirZ);
        this.audio.playJumpPad();
        this.playerMesh.triggerJumpSquash(false);
        this.particles.spawnRing(pad.x, pad.y + 0.35, pad.z, 0x38b6ff, 0.85, 4.6, 0.44, 4.8);
        this.particles.spawnRing(pad.x, pad.y + 0.9, pad.z, 0x8ae6ff, 0.65, 3.6, 0.38, 6.2);
        this.particles.spawnBurst(pad.x, pad.y + 0.5, pad.z, 0x38b6ff, 22, 9.2, 0.56, 1.05, 4);
      }
    }

    // 5. Shards collection
    for (let i = 0; i < this.activeLevel.shards.length; i++) {
      const s = this.activeLevel.shards[i];
      if (s.collected) continue;
      const d = Math.hypot(
        this.player.state.x - s.x,
        this.player.state.y + 0.95 - s.mesh.position.y,
        this.player.state.z - s.z,
      );
      if (d <= 1.55) {
        s.collected = true;
        s.mesh.visible = false;
        this.shardsCollected++;
        if (this.currentStageId === 4) {
          this.endlessCombo++;
          this.endlessMaxCombo = Math.max(this.endlessMaxCombo, this.endlessCombo);
          this.endlessComboTimer = 4.2;
        }
        this.audio.playShard(this.currentStageId === 4 ? this.endlessCombo : this.shardsCollected % 8);
        this.particles.spawnBurst(s.x, s.mesh.position.y, s.z, 0x7be4ff, 12, 5.2, 0.42, 0.85, 4);
      }
    }

    // 6. Checkpoint beacons
    for (let i = 0; i < this.activeLevel.checkpoints.length; i++) {
      const cp = this.activeLevel.checkpoints[i];
      if (cp.activated) continue;
      const d = Math.hypot(this.player.state.x - cp.x, this.player.state.z - cp.z);
      if (d <= 2.75 && Math.abs(this.player.state.y - cp.y) <= 2.4) {
        cp.activated = true;
        cp.crystalMat.color.setHex(0x7be4ff);
        cp.crystalMat.emissive.setHex(0x38b6ff);
        cp.crystalMat.emissiveIntensity = 2.6;
        (cp.beam.material as THREE.MeshBasicMaterial).opacity = 0.34;
        this.checkpointIndex = Math.max(this.checkpointIndex, cp.index);
        this.player.setSpawn(cp.x, cp.y + 1.2, cp.z);
        this.audio.playCheckpoint();
        this.particles.spawnRing(cp.x, cp.y + 0.2, cp.z, 0x38b6ff, 0.8, 4.2, 0.48, 1.5);
        this.showToast(`Checkpoint ${cp.index} Activated`, 2.0);
      }
    }

    // 7. Aegis Sentinel Boss encounter (Stage 3)
    if (this.boss && this.activeLevel.portal) {
      const bossRes = this.boss.update(
        this.player.state.x,
        this.player.state.y,
        this.player.state.z,
        this.player.state.vy,
        this.player.invulnTimer > 0,
        this.elapsed,
        dt,
      );

      this.audio.setBossIntensity(this.boss.active && !this.boss.defeated ? 1 : 0);

      if (bossRes.shockwaveSpawned) {
        this.audio.playShockwave();
      }

      if (bossRes.hitCore) {
        const core = this.boss.getCoreWorldPosition();
        const outX = this.player.state.x - core.x;
        const outZ = this.player.state.z - core.z;
        const outLen = Math.max(0.1, Math.hypot(outX, outZ));
        this.player.state.vy = 16.5;
        this.player.state.vx = (outX / outLen) * 10.5;
        this.player.state.vz = (outZ / outLen) * 10.5;
        this.player.canDoubleJump = true;
        this.player.invulnTimer = 1.1;

        this.cameraRig.addShake(0.65, 0.32);

        if (bossRes.bossDefeatedNow) {
          this.slowMoTimer = 1.05;
          this.audio.playBossShatter();
          this.particles.spawnBurst(core.x, core.y, core.z, 0xffa73b, 48, 16, 1.1, 1.8, 7);
          this.particles.spawnBurst(core.x, core.y - 1.5, core.z, 0x38b6ff, 44, 14, 1.0, 1.6, 5);
          this.particles.spawnRing(core.x, core.y - 1.5, core.z, 0xffa73b, 1.0, 16.0, 0.85, 0.5);
          setPortalLocked(this.activeLevel.portal, false);
          this.showToast('AEGIS SENTINEL SHATTERED — EXIT PORTAL UNLOCKED!', 4.0);
        } else {
          this.audio.playBossHit();
          this.particles.spawnBurst(core.x, core.y, core.z, 0xffc857, 26, 10, 0.65, 1.2, 8);
          this.particles.spawnRing(core.x, core.y, core.z, 0x38b6ff, 0.6, 5.4, 0.42, 0.2);
          this.showToast(`Sentinel Core Hit! (${this.boss.hp} Remaining)`, 2.2);
        }
      }

      if (bossRes.playerDamaged) {
        this.player.invulnTimer = 1.05;
        this.player.state.vx = bossRes.knockX * 11.5;
        this.player.state.vz = bossRes.knockZ * 11.5;
        this.player.state.vy = Math.max(this.player.state.vy, 7.5);
        this.audio.playHurt();
        this.playerMesh.triggerDamageFlash();
        this.cameraRig.addShake(0.42, 0.2);
      }
    }

    // 8. Stage 4 Endless streaming & metrics
    if (this.endlessGen) {
      this.endlessGen.ensureAhead(this.player.state.z);
      const dist = Math.max(0, -this.player.state.z);
      if (dist > this.endlessMaxDistance) {
        this.endlessMaxDistance = dist;
      }
      if (this.endlessComboTimer > 0) {
        this.endlessComboTimer = Math.max(0, this.endlessComboTimer - dt);
        if (this.endlessComboTimer === 0) {
          this.endlessCombo = 0;
        }
      }
    }

    // 9. Exit Portal completion check
    if (this.activeLevel.portal) {
      const p = this.activeLevel.portal;
      const distPortal = Math.hypot(
        this.player.state.x - p.x,
        this.player.state.z - p.z,
      );
      if (distPortal <= p.radius && Math.abs(this.player.state.y - p.y) <= 3.5) {
        if (p.locked) {
          this.showToast('Portal Locked — Shatter the Aegis Sentinel First!', 1.5);
        } else {
          this.completeCampaignStage();
          return;
        }
      }
    }

    // 10. Visual updates: Player mesh, camera, FOV kick, particles, sky dome, HUD
    this.playerMesh.update({
      x: this.player.state.x,
      y: this.player.state.y,
      z: this.player.state.z,
      vx: this.player.state.vx,
      vy: this.player.state.vy,
      vz: this.player.state.vz,
      grounded: this.player.state.grounded,
      dashing: this.player.isDashing(),
      sliding: this.player.isSliding(),
      wallRunning: this.player.isWallRunning(),
      wallRunSide: this.player.wallRunSide,
      shadowHit: this.player.shadowHit,
      elapsed: this.elapsed,
      dt,
    });

    this.cameraRig.updateGameplay(
      this.renderer.camera,
      this.player.state.x,
      this.player.state.y,
      this.player.state.z,
      this.activeLevel.colliders,
      dt,
      {
        sliding: this.player.isSliding(),
        wallRunSide: this.player.wallRunSide,
      },
    );

    const fovKick = this.player.isDashing()
      ? 9.0
      : this.player.state.vy > 20
        ? 8.0
        : this.player.isSliding()
          ? 6.5
          : this.player.isWallRunning()
            ? 5.5
            : 0;
    this.renderer.setDynamicFovOffset(fovKick);
    this.particles.update(dt);
    this.env.update(this.elapsed, this.player.state.x, this.player.state.y, this.player.state.z);

    const hudSnap: HudSnapshot = {
      stageId: this.currentStageId,
      stageName: this.activeLevel.stageName,
      runTime: this.runTime,
      shardsCollected: this.shardsCollected,
      totalShards: this.activeLevel.shards.length,
      dashCooldownProgress: this.player.getDashCooldownProgress(),
      canDoubleJump: this.player.canDoubleJump,
      sliding: this.player.isSliding(),
      wallRunning: this.player.isWallRunning(),
      checkpointIndex: this.checkpointIndex,
      checkpointBannerTimer: this.bannerTimer,
      checkpointBannerText: this.bannerText,
      fps: this.fpsSmoothed,
      pointerLocked: this.input.isPointerLocked(),
      boss: this.boss
        ? this.boss.getHudState()
        : { active: false, name: '', hp: 0, maxHp: 3, defeated: false, hint: '' },
      endless: {
        active: this.currentStageId === 4,
        distance: this.endlessMaxDistance,
        bestDistance: this.save.getBestEndlessDistance(),
        combo: this.endlessCombo,
        comboTimer: this.endlessComboTimer,
      },
    };
    this.ui.updateHud(hudSnap);
    this.renderer.render();
  };

  private completeCampaignStage(): void {
    if (!this.activeLevel || this.currentStageId === 4) return;
    const stageId = this.currentStageId as 1 | 2 | 3;
    const totalShards = this.activeLevel.shards.length;
    const rank = computeRankMedal(
      this.runTime,
      this.activeLevel.parTimeS,
      this.activeLevel.parTimeA,
      this.shardsCollected,
      totalShards,
      this.retries,
    );
    const { isNewBest, unlockedEndlessNow } = this.save.recordStageClear(
      stageId,
      this.runTime,
      this.shardsCollected,
      totalShards,
      rank,
    );

    this.audio.setBossIntensity(0);
    this.audio.playVictory();
    this.input.setPointerLockEnabled(false);
    this.input.releasePointerLock();
    this.ui.syncSaveData(this.save.getData());
    this.ui.showStageClear({
      stageId,
      stageName: this.activeLevel.stageName,
      clearTime: this.runTime,
      shardsCollected: this.shardsCollected,
      totalShards,
      retries: this.retries,
      rank,
      isNewBest,
      unlockedEndlessNow,
    });
  }

  private finishEndlessRun(): void {
    const { isNewRecord, leaderboard } = this.save.recordEndlessRun(
      this.endlessMaxDistance,
      this.shardsCollected,
      this.endlessMaxCombo,
    );
    this.audio.playHurt();
    this.input.setPointerLockEnabled(false);
    this.input.releasePointerLock();
    this.ui.syncSaveData(this.save.getData());
    this.ui.showEndlessSummary({
      distance: this.endlessMaxDistance,
      shards: this.shardsCollected,
      maxCombo: this.endlessMaxCombo,
      timeSurvived: this.runTime,
      isNewRecord,
      leaderboard,
    });
  }

  public dispose(): void {
    cancelAnimationFrame(this.rafId);
    this.audio.dispose();
  }
}
