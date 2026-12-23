import {
  EndlessSummary,
  GameScreen,
  GameSettings,
  GraphicsPreset,
  HudSnapshot,
  SaveData,
  StageClearSummary,
  StageId,
} from '../types';

export interface UiCallbacks {
  onPlayCampaign: () => void;
  onStartOpenWorld: () => void;
  onStartStage: (stageId: StageId) => void;
  onResume: () => void;
  onRestartStage: () => void;
  onToggleWorldMap: () => void;
  onReturnToTitle: () => void;
  onQuitToDesktop: () => void;
  onSettingsChanged: (partial: Partial<GameSettings>) => void;
  onToggleFullscreen: (fullscreen: boolean) => void;
  onRequestPointerLock: () => void;
  onUiClick: () => void;
}

function formatTime(sec: number): string {
  const clamped = Math.max(0, sec);
  const mins = Math.floor(clamped / 60);
  const rem = clamped % 60;
  const whole = Math.floor(rem);
  const centis = Math.floor((rem - whole) * 100);
  return `${String(mins).padStart(2, '0')}:${String(whole).padStart(2, '0')}.${String(centis).padStart(2, '0')}`;
}

export class UiManager {
  private readonly root: HTMLElement;
  private readonly callbacks: UiCallbacks;
  private screen: GameScreen = 'title';
  private returnScreenFromSettings: 'title' | 'paused' = 'title';
  private settingsTab: 'display' | 'controls' | 'audio' = 'display';
  private isOpenWorldMode = false;

  private saveData: SaveData;
  private lastStageSummary: StageClearSummary | null = null;
  private lastEndlessSummary: EndlessSummary | null = null;

  // Live HUD DOM refs for 60fps zero-rebuild updates
  private hudRefs: {
    container: HTMLElement;
    stageTitle: HTMLElement;
    checkpointMeta: HTMLElement;
    fpsMeta: HTMLElement;
    timerLabel: HTMLElement;
    timerVal: HTMLElement;
    shardsVal: HTMLElement;
    bossWrap: HTMLElement;
    bossSegs: HTMLElement[];
    bossHint: HTMLElement;
    endlessWrap: HTMLElement;
    endlessDist: HTMLElement;
    endlessBest: HTMLElement;
    endlessCombo: HTMLElement;
    owWrap: HTMLElement;
    owHeading: HTMLElement;
    owRelics: HTMLElement;
    owChallenge: HTMLElement;
    grappleReticle: HTMLElement;
    toast: HTMLElement;
    dashCircle: SVGCircleElement;
    dashLabel: HTMLElement;
    doubleJumpPip: HTMLElement;
    movementPip: HTMLElement;
    controlsHintPip: HTMLElement;
    pointerPrompt: HTMLElement;
  } | null = null;

  constructor(root: HTMLElement, initialSave: SaveData, callbacks: UiCallbacks) {
    this.root = root;
    this.saveData = initialSave;
    this.callbacks = callbacks;
    this.render();
  }

  public getRoot(): HTMLElement {
    return this.root;
  }

  public setOpenWorldMode(active: boolean): void {
    this.isOpenWorldMode = active;
  }

  public getScreen(): GameScreen {
    return this.screen;
  }

  public syncSaveData(saveData: SaveData): void {
    this.saveData = saveData;
    if (this.screen !== 'playing') {
      this.render();
    }
  }

  public setScreen(screen: GameScreen, opts?: { returnFromSettings?: 'title' | 'paused' }): void {
    if (opts?.returnFromSettings) {
      this.returnScreenFromSettings = opts.returnFromSettings;
    }
    this.screen = screen;
    this.render();
  }

  public showStageClear(summary: StageClearSummary): void {
    this.lastStageSummary = summary;
    this.screen = 'stage-clear';
    this.render();
  }

  public showEndlessSummary(summary: EndlessSummary): void {
    this.lastEndlessSummary = summary;
    this.screen = 'endless-over';
    this.render();
  }

  public updateHud(snap: HudSnapshot): void {
    if (this.screen !== 'playing' || !this.hudRefs) return;
    const h = this.hudRefs;
    const ow = snap.openWorld;

    if (ow?.active) {
      h.stageTitle.textContent = ow.regionName.toUpperCase();
      h.checkpointMeta.textContent = `BEACONS ${ow.beaconsUnlocked}/${ow.totalBeacons} · [M] MAP`;
      h.timerLabel.textContent = 'Core Relics';
      h.timerVal.textContent = `${ow.relicsCollected} / ${ow.totalRelics}`;
      h.shardsVal.textContent = `${snap.shardsCollected} / ${snap.totalShards}`;
      h.controlsHintPip.textContent = '[HOLD SPACE] GLIDE · [E] GRAPPLE · [M] MAP · [ESC] PAUSE';
    } else {
      h.stageTitle.textContent = snap.stageName;
      h.checkpointMeta.textContent =
        snap.stageId === 4
          ? 'ENDLESS FLOW'
          : snap.checkpointIndex > 0
            ? `CHECKPOINT ${snap.checkpointIndex}`
            : 'START ZONE';
      h.timerLabel.textContent = 'Run Time';
      h.timerVal.textContent = formatTime(snap.runTime);
      h.shardsVal.textContent =
        snap.stageId === 4
          ? `${snap.shardsCollected}`
          : `${snap.shardsCollected} / ${snap.totalShards}`;
      h.controlsHintPip.textContent = '[C/CTRL] SLIDE · [R] RESPAWN · [ESC] PAUSE';
    }

    if (this.saveData.settings.showFps) {
      h.fpsMeta.classList.remove('hidden');
      h.fpsMeta.textContent = `${Math.round(snap.fps)} FPS`;
    } else {
      h.fpsMeta.classList.add('hidden');
    }

    // Boss overhead HP bar
    if (snap.boss.active) {
      h.bossWrap.classList.remove('hidden');
      for (let i = 0; i < h.bossSegs.length; i++) {
        h.bossSegs[i].classList.toggle('filled', i < snap.boss.hp);
      }
      h.bossHint.textContent = snap.boss.hint;
    } else {
      h.bossWrap.classList.add('hidden');
    }

    // Open World Compass & Timed Challenge Strip (hidden while boss bar is active)
    if (ow?.active && !snap.boss.active) {
      h.owWrap.classList.remove('hidden');
      const normDeg = (((-ow.playerYaw * 180) / Math.PI) % 360 + 360) % 360;
      const dirs = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
      const cardinal = dirs[Math.round(normDeg / 45) % 8];
      h.owHeading.textContent = `${cardinal} · ${Math.round(normDeg)}°`;
      h.owRelics.textContent = `◆ ${ow.relicsCollected}/${ow.totalRelics} RELICS`;
      if (ow.challengeActive) {
        h.owChallenge.classList.remove('hidden');
        h.owChallenge.textContent = `${ow.challengeName} · RINGS ${ow.challengeProgress} · ${ow.challengeTimeLeft.toFixed(1)}s`;
      } else {
        h.owChallenge.classList.add('hidden');
      }
    } else {
      h.owWrap.classList.add('hidden');
    }

    // Crisp on-screen Grapple Lock-On Reticle
    if (ow?.grappleTarget?.visible) {
      h.grappleReticle.classList.remove('hidden');
      h.grappleReticle.style.left = `${(ow.grappleTarget.screenX * 100).toFixed(2)}%`;
      h.grappleReticle.style.top = `${(ow.grappleTarget.screenY * 100).toFixed(2)}%`;
    } else {
      h.grappleReticle.classList.add('hidden');
    }

    // Endless banner
    if (snap.endless.active) {
      h.endlessWrap.classList.remove('hidden');
      h.endlessDist.textContent = `${Math.round(snap.endless.distance)} m`;
      h.endlessBest.textContent = `BEST ${Math.round(Math.max(snap.endless.bestDistance, snap.endless.distance))} m`;
      h.endlessCombo.textContent = snap.endless.combo > 1 ? `×${snap.endless.combo} STREAK` : 'FLOW READY';
    } else {
      h.endlessWrap.classList.add('hidden');
    }

    // Checkpoint / Portal / Beacon / Relic toast
    if (snap.checkpointBannerTimer > 0 && snap.checkpointBannerText) {
      h.toast.classList.remove('hidden');
      h.toast.textContent = snap.checkpointBannerText;
    } else {
      h.toast.classList.add('hidden');
    }

    // Air Dash Cooldown SVG Ring
    const circ = 2 * Math.PI * 28;
    const offset = circ * (1 - snap.dashCooldownProgress);
    h.dashCircle.style.strokeDashoffset = `${offset.toFixed(1)}`;
    h.dashCircle.style.stroke = snap.dashCooldownProgress >= 0.999 ? '#2fe6c8' : '#ffc043';
    h.dashLabel.textContent = snap.dashCooldownProgress >= 0.999 ? 'DASH' : 'WAIT';

    h.doubleJumpPip.classList.toggle('spent', !snap.canDoubleJump);
    if (ow?.onLaunchRail) {
      h.movementPip.classList.remove('hidden');
      h.movementPip.textContent = 'BOOST LAUNCH RAIL';
      h.movementPip.style.color = '#ffc043';
      h.movementPip.style.borderColor = 'rgba(255, 192, 67, 0.8)';
    } else if (ow?.inThermal) {
      h.movementPip.classList.remove('hidden');
      h.movementPip.textContent = 'THERMAL UPDRAFT · SOARING';
      h.movementPip.style.color = '#2fe6c8';
      h.movementPip.style.borderColor = 'rgba(47, 230, 200, 0.8)';
    } else if (ow?.gliding) {
      h.movementPip.classList.remove('hidden');
      h.movementPip.textContent = 'ENERGY GLIDER ACTIVE';
      h.movementPip.style.color = '#2fe6c8';
      h.movementPip.style.borderColor = 'rgba(47, 230, 200, 0.75)';
    } else if (snap.wallRunning) {
      h.movementPip.classList.remove('hidden');
      h.movementPip.textContent = 'WALL RUN · SPACE TO WALL-JUMP';
      h.movementPip.style.color = '#2fe6c8';
      h.movementPip.style.borderColor = 'rgba(47, 230, 200, 0.7)';
    } else if (snap.sliding) {
      h.movementPip.classList.remove('hidden');
      h.movementPip.textContent = 'SLIDING · SPACE FOR BOOST JUMP';
      h.movementPip.style.color = '#ffc043';
      h.movementPip.style.borderColor = 'rgba(255, 192, 67, 0.7)';
    } else {
      h.movementPip.classList.add('hidden');
    }
    h.pointerPrompt.classList.toggle('hidden', snap.pointerLocked);
  }

  private render(): void {
    this.hudRefs = null;
    this.root.innerHTML = '';

    switch (this.screen) {
      case 'title':
        this.renderTitleScreen();
        break;
      case 'stage-select':
        this.renderStageSelect();
        break;
      case 'playing':
        this.renderHud();
        break;
      case 'paused':
        this.renderPauseMenu();
        break;
      case 'settings':
        this.renderSettingsModal();
        break;
      case 'stage-clear':
        this.renderStageClear();
        break;
      case 'endless-over':
        this.renderEndlessOver();
        break;
    }
  }

  private renderTitleScreen(): void {
    const endlessAvailable =
      this.saveData.endlessUnlocked || this.saveData.settings.unlockEndlessOverride;
    const bestEndless = this.saveData.endlessLeaderboard[0]?.distance ?? 0;
    const owRelics = this.saveData.openWorld?.collectedRelics?.length ?? 0;

    const wrap = document.createElement('div');
    wrap.className = 'screen-overlay title-screen';
    wrap.innerHTML = `
      <main class="glass-panel title-card">
        <div>
          <div class="brand-eyebrow">Standalone 3D Sky-Meadow Platformer</div>
          <h1 class="brand-title">SKYFORGE<span>3D</span></h1>
          <p class="brand-sub">Soar across sunlit floating sky-meadows, slide & wall-run ancient ruins, shatter the Aegis Sentinel, or freely explore the Sky Archipelago.</p>
        </div>
        <nav class="menu-stack" aria-label="Main Menu">
          <button id="btn-open-world" class="btn btn-primary">
            <span>Open World — Sky Archipelago</span>
            <span class="btn-tag">${owRelics}/5 Relics</span>
          </button>
          <button id="btn-play-campaign" class="btn">
            <span>Play Campaign</span>
            <span class="btn-tag">3 Stages</span>
          </button>
          <button id="btn-stage-select" class="btn">
            <span>Stage Select</span>
            <span class="btn-tag">Records</span>
          </button>
          <button id="btn-endless" class="btn" ${endlessAvailable ? '' : 'disabled'}>
            <span>Endless Mode</span>
            <span class="btn-tag ${endlessAvailable ? '' : 'locked'}">
              ${endlessAvailable ? (bestEndless > 0 ? `${bestEndless}m Best` : 'Unlocked') : 'Beat Stage 3'}
            </span>
          </button>
          <button id="btn-settings" class="btn">
            <span>Settings</span>
            <span class="btn-tag">Display · Audio</span>
          </button>
          <button id="btn-quit" class="btn btn-danger">
            <span>Quit to Desktop</span>
            <span class="btn-tag">Exit</span>
          </button>
        </nav>
      </main>
      <div class="controls-footer">
        <span><kbd>WASD</kbd> Move</span>
        <span><kbd>Space</kbd> Jump / Glide</span>
        <span><kbd>C</kbd> / <kbd>Ctrl</kbd> Slide</span>
        <span><kbd>Shift</kbd> / <kbd>RMB</kbd> Dash</span>
        <span><kbd>E</kbd> / <kbd>MMB</kbd> Grapple</span>
        <span><kbd>M</kbd> World Map</span>
        <span><kbd>Esc</kbd> Pause</span>
      </div>
    `;

    this.root.appendChild(wrap);

    wrap.querySelector('#btn-open-world')?.addEventListener('click', () => {
      this.callbacks.onUiClick();
      this.callbacks.onStartOpenWorld();
    });
    wrap.querySelector('#btn-play-campaign')?.addEventListener('click', () => {
      this.callbacks.onUiClick();
      this.callbacks.onPlayCampaign();
    });
    wrap.querySelector('#btn-stage-select')?.addEventListener('click', () => {
      this.callbacks.onUiClick();
      this.setScreen('stage-select');
    });
    wrap.querySelector('#btn-endless')?.addEventListener('click', () => {
      if (!endlessAvailable) return;
      this.callbacks.onUiClick();
      this.callbacks.onStartStage(4);
    });
    wrap.querySelector('#btn-settings')?.addEventListener('click', () => {
      this.callbacks.onUiClick();
      this.setScreen('settings', { returnFromSettings: 'title' });
    });
    wrap.querySelector('#btn-quit')?.addEventListener('click', () => {
      this.callbacks.onUiClick();
      this.callbacks.onQuitToDesktop();
    });
  }

  private renderStageSelect(): void {
    const stages = [
      {
        id: 1 as const,
        num: 'STAGE 01',
        name: 'Sapphire Courtyard',
        desc: 'Wide floating sky-islands, angled amber launch ramps, shard trails, and cyan jump pads.',
      },
      {
        id: 2 as const,
        num: 'STAGE 02',
        name: 'Kinetic Spires',
        desc: 'Moving sky-platforms, vibrating crumbling hex tiles, and chained high-altitude jump climbs.',
      },
      {
        id: 3 as const,
        num: 'STAGE 03',
        name: 'Citadel Gauntlet & Boss Arena',
        desc: 'High-speed sky gauntlet culminating in the circular Boss Arena against the Aegis Sentinel.',
      },
    ];
    const endlessAvailable =
      this.saveData.endlessUnlocked || this.saveData.settings.unlockEndlessOverride;
    const bestEndless = this.saveData.endlessLeaderboard[0]?.distance ?? 0;

    const wrap = document.createElement('div');
    wrap.className = 'screen-overlay center-overlay';
    wrap.innerHTML = `
      <section class="glass-panel modal-panel">
        <div class="modal-header">
          <div>
            <h2 class="modal-title">Stage Select</h2>
            <p class="modal-subtitle">Choose a sky-citadel stage or launch into the endless procedural course.</p>
          </div>
          <button id="btn-back-title" class="btn">Back</button>
        </div>
        <div class="stage-grid">
          ${stages
            .map((s) => {
              const rec = this.saveData.stages[String(s.id) as '1' | '2' | '3'];
              const medalHtml = rec.bestRank
                ? `<span class="medal-badge medal-${rec.bestRank}">${rec.bestRank}</span>`
                : `<span class="medal-badge" style="color:var(--text-muted)">—</span>`;
              return `
                <article class="stage-card">
                  <div class="stage-card-head">
                    <div>
                      <div class="stage-num">${s.num}</div>
                      <h3 class="stage-name">${s.name}</h3>
                    </div>
                    ${medalHtml}
                  </div>
                  <p class="stage-desc">${s.desc}</p>
                  <div class="stage-stats tabular">
                    <span>Best: <strong>${rec.bestTime !== null ? formatTime(rec.bestTime) : '--:--.--'}</strong></span>
                    <span>Shards: <strong>${rec.bestShards}${rec.totalShards ? `/${rec.totalShards}` : ''}</strong></span>
                  </div>
                  <button class="btn btn-primary stage-launch" data-stage="${s.id}">
                    <span>Launch Stage ${s.id}</span>
                    <span>▶</span>
                  </button>
                </article>
              `;
            })
            .join('')}
          <article class="stage-card">
            <div class="stage-card-head">
              <div>
                <div class="stage-num">STAGE 04 · ENDLESS</div>
                <h3 class="stage-name">Endless Sky-Course</h3>
              </div>
              <span class="btn-tag ${endlessAvailable ? '' : 'locked'}">${endlessAvailable ? 'OPEN' : 'LOCKED'}</span>
            </div>
            <p class="stage-desc">Physics-verified infinite procedural islands, moving bridges, jump-pad towers, and crumbling hex runs.</p>
            <div class="stage-stats tabular">
              <span>Record: <strong>${bestEndless} m</strong></span>
              <span>Runs Saved: <strong>${this.saveData.endlessLeaderboard.length}/10</strong></span>
            </div>
            <button id="btn-launch-endless" class="btn btn-primary" ${endlessAvailable ? '' : 'disabled'}>
              <span>${endlessAvailable ? 'Enter Endless Mode' : 'Defeat Boss or Toggle in Settings'}</span>
              <span>∞</span>
            </button>
          </article>
        </div>
      </section>
    `;

    this.root.appendChild(wrap);
    wrap.querySelector('#btn-back-title')?.addEventListener('click', () => {
      this.callbacks.onUiClick();
      this.setScreen('title');
    });
    wrap.querySelectorAll('.stage-launch').forEach((el) => {
      el.addEventListener('click', () => {
        const id = Number((el as HTMLElement).dataset.stage) as StageId;
        this.callbacks.onUiClick();
        this.callbacks.onStartStage(id);
      });
    });
    wrap.querySelector('#btn-launch-endless')?.addEventListener('click', () => {
      if (!endlessAvailable) return;
      this.callbacks.onUiClick();
      this.callbacks.onStartStage(4);
    });
  }

  private renderHud(): void {
    const circ = (2 * Math.PI * 28).toFixed(1);
    const wrap = document.createElement('div');
    wrap.className = 'hud-layer';
    wrap.innerHTML = `
      <div class="hud-top">
        <div class="hud-pill">
          <div id="hud-stage-title" class="hud-stage-title">SKYFORGE3D</div>
          <div class="hud-sub-meta tabular">
            <span id="hud-checkpoint-meta">START ZONE</span>
            <span id="hud-fps-meta" class="hidden">60 FPS</span>
          </div>
        </div>

        <div id="hud-boss-wrap" class="hud-pill boss-bar-wrap hidden">
          <div class="boss-name">AEGIS SENTINEL</div>
          <div class="boss-segments">
            <div class="boss-seg filled" data-seg="0"></div>
            <div class="boss-seg filled" data-seg="1"></div>
            <div class="boss-seg filled" data-seg="2"></div>
          </div>
          <div id="hud-boss-hint" class="boss-hint">Use arena Jump Pads to slam the exposed amber Top Core!</div>
        </div>

        <div id="hud-ow-wrap" class="hud-pill ow-compass-pill tabular hidden">
          <div class="ow-compass-row">
            <span id="hud-ow-heading" style="color:var(--cyan)">N · 0°</span>
            <span style="opacity:0.35">|</span>
            <span id="hud-ow-relics" style="color:var(--amber)">◆ 0/5 RELICS</span>
          </div>
          <div id="hud-ow-challenge" class="ow-challenge-bar hidden">TRIAL ACTIVE</div>
        </div>

        <div id="hud-endless-wrap" class="hud-pill endless-banner tabular hidden">
          <div>
            <div class="hud-stat-label">Distance</div>
            <div id="hud-endless-dist" class="endless-dist">0 m</div>
          </div>
          <div>
            <div id="hud-endless-best" class="hud-stat-label">BEST 0 m</div>
            <div id="hud-endless-combo" class="endless-combo">FLOW READY</div>
          </div>
        </div>

        <div class="hud-right-group">
          <div class="hud-pill hud-stat tabular">
            <div id="hud-timer-label" class="hud-stat-label">Run Time</div>
            <div id="hud-timer-val" class="hud-stat-val">00:00.00</div>
          </div>
          <div class="hud-pill hud-stat tabular">
            <div class="hud-stat-label">Shards</div>
            <div id="hud-shards-val" class="hud-stat-val">0 / 0</div>
          </div>
        </div>
      </div>

      <div id="hud-grapple-reticle" class="grapple-reticle hidden">
        <div class="grapple-reticle-ring"></div>
        <div class="grapple-reticle-label">[E] GRAPPLE</div>
      </div>

      <button id="hud-pointer-prompt" class="pointer-prompt">
        Click Viewport to Engage 360° Mouse-Look · Press Esc for Menu
      </button>

      <div class="hud-bottom">
        <div id="hud-toast" class="hud-toast hidden">Checkpoint Reached</div>
        <div class="ability-cluster">
          <div class="jump-pips">
            <div id="hud-movement-pip" class="pip-badge hidden">SLIDING</div>
            <div id="hud-double-jump" class="pip-badge">DOUBLE JUMP</div>
            <div id="hud-controls-hint" class="pip-badge" style="color:var(--text-secondary);border-color:rgba(92,168,255,0.2)">[C/CTRL] SLIDE · [R] RESPAWN · [ESC] PAUSE</div>
          </div>
          <div class="dash-ring-box" aria-label="Air Dash Cooldown">
            <svg width="68" height="68" viewBox="0 0 68 68">
              <circle cx="34" cy="34" r="28" fill="none" stroke="rgba(255,255,255,0.1)" stroke-width="5"></circle>
              <circle id="hud-dash-circle" cx="34" cy="34" r="28" fill="none" stroke="#2fe6c8" stroke-width="5" stroke-linecap="round" stroke-dasharray="${circ}" stroke-dashoffset="0"></circle>
            </svg>
            <div id="hud-dash-label" class="dash-ring-label">DASH</div>
          </div>
        </div>
      </div>
    `;

    this.root.appendChild(wrap);
    const pointerPrompt = wrap.querySelector('#hud-pointer-prompt') as HTMLElement;
    pointerPrompt.addEventListener('click', () => {
      this.callbacks.onRequestPointerLock();
    });

    this.hudRefs = {
      container: wrap,
      stageTitle: wrap.querySelector('#hud-stage-title') as HTMLElement,
      checkpointMeta: wrap.querySelector('#hud-checkpoint-meta') as HTMLElement,
      fpsMeta: wrap.querySelector('#hud-fps-meta') as HTMLElement,
      timerLabel: wrap.querySelector('#hud-timer-label') as HTMLElement,
      timerVal: wrap.querySelector('#hud-timer-val') as HTMLElement,
      shardsVal: wrap.querySelector('#hud-shards-val') as HTMLElement,
      bossWrap: wrap.querySelector('#hud-boss-wrap') as HTMLElement,
      bossSegs: Array.from(wrap.querySelectorAll('.boss-seg')),
      bossHint: wrap.querySelector('#hud-boss-hint') as HTMLElement,
      endlessWrap: wrap.querySelector('#hud-endless-wrap') as HTMLElement,
      endlessDist: wrap.querySelector('#hud-endless-dist') as HTMLElement,
      endlessBest: wrap.querySelector('#hud-endless-best') as HTMLElement,
      endlessCombo: wrap.querySelector('#hud-endless-combo') as HTMLElement,
      owWrap: wrap.querySelector('#hud-ow-wrap') as HTMLElement,
      owHeading: wrap.querySelector('#hud-ow-heading') as HTMLElement,
      owRelics: wrap.querySelector('#hud-ow-relics') as HTMLElement,
      owChallenge: wrap.querySelector('#hud-ow-challenge') as HTMLElement,
      grappleReticle: wrap.querySelector('#hud-grapple-reticle') as HTMLElement,
      toast: wrap.querySelector('#hud-toast') as HTMLElement,
      dashCircle: wrap.querySelector('#hud-dash-circle') as unknown as SVGCircleElement,
      dashLabel: wrap.querySelector('#hud-dash-label') as HTMLElement,
      doubleJumpPip: wrap.querySelector('#hud-double-jump') as HTMLElement,
      movementPip: wrap.querySelector('#hud-movement-pip') as HTMLElement,
      controlsHintPip: wrap.querySelector('#hud-controls-hint') as HTMLElement,
      pointerPrompt,
    };
  }

  private renderPauseMenu(): void {
    const wrap = document.createElement('div');
    wrap.className = 'screen-overlay center-overlay';
    wrap.innerHTML = `
      <section class="glass-panel modal-panel compact">
        <div class="modal-header">
          <div>
            <h2 class="modal-title">Paused</h2>
            <p class="modal-subtitle">Pointer Lock released — adjust settings or resume your run.</p>
          </div>
        </div>
        <div class="menu-stack">
          <button id="btn-resume" class="btn btn-primary"><span>Resume Gameplay</span><span>Esc</span></button>
          ${
            this.isOpenWorldMode
              ? `<button id="btn-pause-map" class="btn"><span>Open World Map & Fast Travel</span><span>M</span></button>`
              : `<button id="btn-restart" class="btn"><span>Restart Stage</span><span>↺</span></button>`
          }
          <button id="btn-pause-settings" class="btn"><span>Settings</span><span>Display · Audio</span></button>
          <button id="btn-return-title" class="btn"><span>Return to Title</span><span>⌂</span></button>
          <button id="btn-pause-quit" class="btn btn-danger"><span>Quit to Desktop</span><span>Exit</span></button>
        </div>
      </section>
    `;
    this.root.appendChild(wrap);

    wrap.querySelector('#btn-resume')?.addEventListener('click', () => {
      this.callbacks.onUiClick();
      this.callbacks.onResume();
    });
    wrap.querySelector('#btn-pause-map')?.addEventListener('click', () => {
      this.callbacks.onUiClick();
      this.callbacks.onToggleWorldMap();
    });
    wrap.querySelector('#btn-restart')?.addEventListener('click', () => {
      this.callbacks.onUiClick();
      this.callbacks.onRestartStage();
    });
    wrap.querySelector('#btn-pause-settings')?.addEventListener('click', () => {
      this.callbacks.onUiClick();
      this.setScreen('settings', { returnFromSettings: 'paused' });
    });
    wrap.querySelector('#btn-return-title')?.addEventListener('click', () => {
      this.callbacks.onUiClick();
      this.callbacks.onReturnToTitle();
    });
    wrap.querySelector('#btn-pause-quit')?.addEventListener('click', () => {
      this.callbacks.onUiClick();
      this.callbacks.onQuitToDesktop();
    });
  }

  private renderSettingsModal(): void {
    const s = this.saveData.settings;
    const wrap = document.createElement('div');
    wrap.className = 'screen-overlay center-overlay';

    let bodyHtml = '';
    if (this.settingsTab === 'display') {
      const presets: GraphicsPreset[] = ['low', 'medium', 'high'];
      bodyHtml = `
        <div class="settings-list">
          <div class="setting-row">
            <div class="setting-label">
              <strong>Window Mode</strong>
              <span>Switch between Borderless Fullscreen (F11 / Alt+Enter) and Windowed.</span>
            </div>
            <div class="setting-control">
              <button id="set-fullscreen" class="toggle-btn ${s.fullscreen ? 'on' : ''}">
                ${s.fullscreen ? 'Fullscreen' : 'Windowed'}
              </button>
            </div>
          </div>

          <div class="setting-row">
            <div class="setting-label">
              <strong>Graphics Preset</strong>
              <span>Scales shadow map resolution, pixel ratio, and bloom quality.</span>
            </div>
            <div class="setting-control">
              <div class="segmented">
                ${presets
                  .map(
                    (p) =>
                      `<button data-preset="${p}" class="${s.graphicsPreset === p ? 'active' : ''}">${p[0].toUpperCase() + p.slice(1)}</button>`,
                  )
                  .join('')}
              </div>
            </div>
          </div>

          <div class="setting-row">
            <div class="setting-label">
              <strong>Neon Rim Bloom</strong>
              <span>UnrealBloomPass emissive glow on islands, shards, and portals.</span>
            </div>
            <div class="setting-control">
              <button id="set-bloom" class="toggle-btn ${s.bloomEnabled ? 'on' : ''}">
                ${s.bloomEnabled ? 'ON' : 'OFF'}
              </button>
            </div>
          </div>

          <div class="setting-row">
            <div class="setting-label">
              <strong>Field of View (FOV)</strong>
              <span>Camera vertical viewing angle (70°–105°).</span>
            </div>
            <div class="setting-control">
              <input id="set-fov" type="range" min="70" max="105" step="1" value="${s.fov}" />
              <span id="val-fov" class="setting-value tabular">${s.fov}°</span>
            </div>
          </div>

          <div class="setting-row">
            <div class="setting-label">
              <strong>Show FPS Counter</strong>
              <span>Display live frame rate in the top-left HUD.</span>
            </div>
            <div class="setting-control">
              <button id="set-fps" class="toggle-btn ${s.showFps ? 'on' : ''}">
                ${s.showFps ? 'ON' : 'OFF'}
              </button>
            </div>
          </div>

          <div class="setting-row">
            <div class="setting-label">
              <strong>Unlock Endless Mode Immediately</strong>
              <span>Testing override to access Stage 4 Endless Sky-Course without clearing Stage 3 first.</span>
            </div>
            <div class="setting-control">
              <button id="set-unlock-endless" class="toggle-btn ${s.unlockEndlessOverride ? 'on' : ''}">
                ${s.unlockEndlessOverride ? 'UNLOCKED' : 'CAMPAIGN'}
              </button>
            </div>
          </div>
        </div>
      `;
    } else if (this.settingsTab === 'controls') {
      bodyHtml = `
        <div class="settings-list">
          <div class="setting-row">
            <div class="setting-label">
              <strong>Mouse & Stick Sensitivity</strong>
              <span>Adjusts 360° orbit camera turn speed.</span>
            </div>
            <div class="setting-control">
              <input id="set-sens" type="range" min="0.2" max="3.0" step="0.1" value="${s.mouseSensitivity.toFixed(1)}" />
              <span id="val-sens" class="setting-value tabular">${s.mouseSensitivity.toFixed(1)}x</span>
            </div>
          </div>

          <div class="setting-row">
            <div class="setting-label">
              <strong>Invert Y-Axis</strong>
              <span>Inverts vertical pitch look for mouse and right analog stick.</span>
            </div>
            <div class="setting-control">
              <button id="set-invert-y" class="toggle-btn ${s.invertY ? 'on' : ''}">
                ${s.invertY ? 'INVERTED' : 'NORMAL'}
              </button>
            </div>
          </div>

          <div class="setting-row">
            <div class="setting-label">
              <strong>Movement & Gamepad Controls (Auto-Detected)</strong>
              <span>Slide: C / Ctrl (Gamepad X / LB) · Wall Run: Jump alongside glowing walls & press Space to Wall-Jump · Dash: Shift / RMB (B / RB)</span>
            </div>
          </div>
        </div>
      `;
    } else {
      bodyHtml = `
        <div class="settings-list">
          <div class="setting-row">
            <div class="setting-label">
              <strong>Master Volume</strong>
              <span>Overall audio gain for synthesized SFX and ambient synth.</span>
            </div>
            <div class="setting-control">
              <input id="set-vol-master" type="range" min="0" max="100" step="1" value="${Math.round(s.masterVolume * 100)}" />
              <span id="val-vol-master" class="setting-value tabular">${Math.round(s.masterVolume * 100)}%</span>
            </div>
          </div>

          <div class="setting-row">
            <div class="setting-label">
              <strong>SFX Volume</strong>
              <span>Jumps, air-dash whoosh, shard arpeggios, checkpoints, and boss impacts.</span>
            </div>
            <div class="setting-control">
              <input id="set-vol-sfx" type="range" min="0" max="100" step="1" value="${Math.round(s.sfxVolume * 100)}" />
              <span id="val-vol-sfx" class="setting-value tabular">${Math.round(s.sfxVolume * 100)}%</span>
            </div>
          </div>

          <div class="setting-row">
            <div class="setting-label">
              <strong>Ambient Music Volume</strong>
              <span>Procedural dark-synth pulse that swells during the Aegis Sentinel fight.</span>
            </div>
            <div class="setting-control">
              <input id="set-vol-music" type="range" min="0" max="100" step="1" value="${Math.round(s.musicVolume * 100)}" />
              <span id="val-vol-music" class="setting-value tabular">${Math.round(s.musicVolume * 100)}%</span>
            </div>
          </div>
        </div>
      `;
    }

    wrap.innerHTML = `
      <section class="glass-panel modal-panel">
        <div class="modal-header">
          <div>
            <h2 class="modal-title">Settings</h2>
            <p class="modal-subtitle">Changes apply live and save automatically.</p>
          </div>
          <button id="btn-settings-done" class="btn btn-primary">Done</button>
        </div>
        <div class="tab-bar">
          <button class="tab-btn ${this.settingsTab === 'display' ? 'active' : ''}" data-tab="display">Display</button>
          <button class="tab-btn ${this.settingsTab === 'controls' ? 'active' : ''}" data-tab="controls">Controls</button>
          <button class="tab-btn ${this.settingsTab === 'audio' ? 'active' : ''}" data-tab="audio">Audio</button>
        </div>
        ${bodyHtml}
      </section>
    `;

    this.root.appendChild(wrap);

    wrap.querySelector('#btn-settings-done')?.addEventListener('click', () => {
      this.callbacks.onUiClick();
      this.setScreen(this.returnScreenFromSettings);
    });

    wrap.querySelectorAll('.tab-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.callbacks.onUiClick();
        this.settingsTab = (btn as HTMLElement).dataset.tab as 'display' | 'controls' | 'audio';
        this.render();
      });
    });

    // Display bindings
    wrap.querySelector('#set-fullscreen')?.addEventListener('click', () => {
      this.callbacks.onUiClick();
      const next = !this.saveData.settings.fullscreen;
      this.callbacks.onToggleFullscreen(next);
      this.render();
    });
    wrap.querySelectorAll('[data-preset]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.callbacks.onUiClick();
        const preset = (btn as HTMLElement).dataset.preset as GraphicsPreset;
        this.callbacks.onSettingsChanged({ graphicsPreset: preset });
        this.render();
      });
    });
    wrap.querySelector('#set-bloom')?.addEventListener('click', () => {
      this.callbacks.onUiClick();
      this.callbacks.onSettingsChanged({ bloomEnabled: !this.saveData.settings.bloomEnabled });
      this.render();
    });
    wrap.querySelector('#set-fps')?.addEventListener('click', () => {
      this.callbacks.onUiClick();
      this.callbacks.onSettingsChanged({ showFps: !this.saveData.settings.showFps });
      this.render();
    });
    wrap.querySelector('#set-unlock-endless')?.addEventListener('click', () => {
      this.callbacks.onUiClick();
      this.callbacks.onSettingsChanged({
        unlockEndlessOverride: !this.saveData.settings.unlockEndlessOverride,
      });
      this.render();
    });

    const fovInput = wrap.querySelector('#set-fov') as HTMLInputElement | null;
    const fovVal = wrap.querySelector('#val-fov');
    fovInput?.addEventListener('input', () => {
      const v = Number(fovInput.value);
      if (fovVal) fovVal.textContent = `${v}°`;
      this.callbacks.onSettingsChanged({ fov: v });
    });

    // Controls bindings
    const sensInput = wrap.querySelector('#set-sens') as HTMLInputElement | null;
    const sensVal = wrap.querySelector('#val-sens');
    sensInput?.addEventListener('input', () => {
      const v = Number(sensInput.value);
      if (sensVal) sensVal.textContent = `${v.toFixed(1)}x`;
      this.callbacks.onSettingsChanged({ mouseSensitivity: v });
    });
    wrap.querySelector('#set-invert-y')?.addEventListener('click', () => {
      this.callbacks.onUiClick();
      this.callbacks.onSettingsChanged({ invertY: !this.saveData.settings.invertY });
      this.render();
    });

    // Audio bindings
    const bindVol = (id: string, valId: string, key: 'masterVolume' | 'sfxVolume' | 'musicVolume') => {
      const inp = wrap.querySelector(id) as HTMLInputElement | null;
      const out = wrap.querySelector(valId);
      inp?.addEventListener('input', () => {
        const pct = Number(inp.value);
        if (out) out.textContent = `${pct}%`;
        this.callbacks.onSettingsChanged({ [key]: pct / 100 });
      });
    };
    bindVol('#set-vol-master', '#val-vol-master', 'masterVolume');
    bindVol('#set-vol-sfx', '#val-vol-sfx', 'sfxVolume');
    bindVol('#set-vol-music', '#val-vol-music', 'musicVolume');
  }

  private renderStageClear(): void {
    const sum = this.lastStageSummary;
    if (!sum) return;

    const hasNextCampaign = sum.stageId < 3;
    const endlessReady =
      this.saveData.endlessUnlocked || this.saveData.settings.unlockEndlessOverride;

    const wrap = document.createElement('div');
    wrap.className = 'screen-overlay center-overlay';
    wrap.innerHTML = `
      <section class="glass-panel modal-panel">
        <div class="modal-header">
          <div>
            <div class="brand-eyebrow">${sum.stageId === 3 ? 'Campaign Complete · Sentinel Shattered' : 'Stage Complete'}</div>
            <h2 class="modal-title">${sum.stageName}</h2>
          </div>
          ${sum.isNewBest ? '<span class="btn-tag">NEW BEST TIME</span>' : ''}
        </div>

        <div class="medal-hero">
          <div class="medal-badge medal-${sum.rank}">${sum.rank}</div>
          <div>
            <div style="font-size:18px;font-weight:700;">Rank ${sum.rank} Achieved</div>
            <div style="font-size:13px;color:var(--text-secondary);">
              ${sum.unlockedEndlessNow ? 'Stage 4 — Endless Sky-Course is now unlocked!' : 'Precision sky-runner clearance recorded.'}
            </div>
          </div>
        </div>

        <div class="summary-grid tabular">
          <div class="summary-box">
            <div class="lbl">Clear Time</div>
            <div class="val">${formatTime(sum.clearTime)}</div>
          </div>
          <div class="summary-box">
            <div class="lbl">Shards Collected</div>
            <div class="val">${sum.shardsCollected} / ${sum.totalShards}</div>
          </div>
          <div class="summary-box">
            <div class="lbl">Retries</div>
            <div class="val">${sum.retries}</div>
          </div>
        </div>

        <div class="action-row">
          <button id="btn-clear-title" class="btn">Title Menu</button>
          <button id="btn-clear-replay" class="btn">Replay Stage</button>
          ${
            hasNextCampaign
              ? `<button id="btn-clear-next" class="btn btn-primary">Next Stage ▶</button>`
              : ''
          }
          ${
            endlessReady
              ? `<button id="btn-clear-endless" class="btn btn-primary">Enter Endless Mode ∞</button>`
              : ''
          }
        </div>
      </section>
    `;

    this.root.appendChild(wrap);
    wrap.querySelector('#btn-clear-title')?.addEventListener('click', () => {
      this.callbacks.onUiClick();
      this.callbacks.onReturnToTitle();
    });
    wrap.querySelector('#btn-clear-replay')?.addEventListener('click', () => {
      this.callbacks.onUiClick();
      this.callbacks.onStartStage(sum.stageId);
    });
    wrap.querySelector('#btn-clear-next')?.addEventListener('click', () => {
      this.callbacks.onUiClick();
      this.callbacks.onStartStage((sum.stageId + 1) as StageId);
    });
    wrap.querySelector('#btn-clear-endless')?.addEventListener('click', () => {
      this.callbacks.onUiClick();
      this.callbacks.onStartStage(4);
    });
  }

  private renderEndlessOver(): void {
    const sum = this.lastEndlessSummary;
    if (!sum) return;

    const wrap = document.createElement('div');
    wrap.className = 'screen-overlay center-overlay';
    wrap.innerHTML = `
      <section class="glass-panel modal-panel">
        <div class="modal-header">
          <div>
            <div class="brand-eyebrow">Stage 4 — Endless Sky-Course</div>
            <h2 class="modal-title">Run Complete</h2>
          </div>
          ${sum.isNewRecord ? '<span class="btn-tag">NEW RECORD!</span>' : ''}
        </div>

        <div class="summary-grid tabular">
          <div class="summary-box">
            <div class="lbl">Distance</div>
            <div class="val" style="color:var(--cyan)">${Math.round(sum.distance)} m</div>
          </div>
          <div class="summary-box">
            <div class="lbl">Shards</div>
            <div class="val">${sum.shards}</div>
          </div>
          <div class="summary-box">
            <div class="lbl">Max Streak</div>
            <div class="val" style="color:var(--amber)">×${sum.maxCombo}</div>
          </div>
        </div>

        <div>
          <div style="font-size:12px;font-weight:700;letter-spacing:0.14em;text-transform:uppercase;color:var(--text-secondary);margin-bottom:8px;">
            Top 10 Best Runs (Local Save)
          </div>
          <table class="leaderboard-table tabular">
            <thead>
              <tr>
                <th>#</th>
                <th>Distance</th>
                <th>Shards</th>
                <th>Max Streak</th>
                <th>Date</th>
              </tr>
            </thead>
            <tbody>
              ${
                sum.leaderboard.length === 0
                  ? '<tr><td colspan="5" style="color:var(--text-muted)">No completed runs recorded yet.</td></tr>'
                  : sum.leaderboard
                      .map(
                        (r, i) => `
                  <tr>
                    <td>#${i + 1}</td>
                    <td><strong>${r.distance} m</strong></td>
                    <td>${r.shards}</td>
                    <td>×${r.maxCombo}</td>
                    <td style="color:var(--text-secondary)">${r.date}</td>
                  </tr>
                `,
                      )
                      .join('')
              }
            </tbody>
          </table>
        </div>

        <div class="action-row">
          <button id="btn-endless-title" class="btn">Title Menu</button>
          <button id="btn-endless-retry" class="btn btn-primary">Run Again ∞</button>
        </div>
      </section>
    `;

    this.root.appendChild(wrap);
    wrap.querySelector('#btn-endless-title')?.addEventListener('click', () => {
      this.callbacks.onUiClick();
      this.callbacks.onReturnToTitle();
    });
    wrap.querySelector('#btn-endless-retry')?.addEventListener('click', () => {
      this.callbacks.onUiClick();
      this.callbacks.onStartStage(4);
    });
  }
}
