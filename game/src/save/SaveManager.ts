import {
  createDefaultOpenWorldSave,
  createDefaultSaveData,
  DEFAULT_SETTINGS,
  EndlessRunRecord,
  GameSettings,
  OpenWorldSaveData,
  RankMedal,
  SaveData,
} from '../types';

interface WebView2Host {
  postMessage: (msg: unknown) => void;
  addEventListener: (event: string, listener: (e: { data: unknown }) => void) => void;
}

declare global {
  interface Window {
    chrome?: {
      webview?: WebView2Host;
    };
  }
}

const STORAGE_KEY = 'skyforge3d_save_v1';

export class SaveManager {
  private data: SaveData = createDefaultSaveData();
  private readonly isNativeHost: boolean;
  private onSaveSyncedCb?: (data: SaveData) => void;
  private onFullscreenChangeCb?: (fullscreen: boolean) => void;

  constructor() {
    this.isNativeHost = Boolean(window.chrome?.webview?.postMessage);
    this.loadFromLocalStorage();

    if (this.isNativeHost && window.chrome?.webview) {
      window.chrome.webview.addEventListener('message', (event) => {
        const msg = event.data as Record<string, unknown> | null;
        if (!msg || typeof msg !== 'object') return;

        if (msg.type === 'saveLoaded' && msg.data && typeof msg.data === 'object') {
          this.data = this.mergeSaveData(msg.data as Partial<SaveData>);
          this.saveToLocalStorage();
          this.onSaveSyncedCb?.(this.data);
        } else if (msg.type === 'fullscreenState' && typeof msg.value === 'boolean') {
          this.data.settings.fullscreen = msg.value;
          this.onFullscreenChangeCb?.(msg.value);
        }
      });

      // Request authoritative %AppData%\Skyforge3D\save.json from the native Windows launcher
      window.chrome.webview.postMessage({ type: 'loadSave' });
      window.chrome.webview.postMessage({ type: 'getFullscreen' });
    }
  }

  public hasNativeHost(): boolean {
    return this.isNativeHost;
  }

  public setListeners(opts: {
    onSaveSynced?: (data: SaveData) => void;
    onFullscreenChange?: (fullscreen: boolean) => void;
  }): void {
    this.onSaveSyncedCb = opts.onSaveSynced;
    this.onFullscreenChangeCb = opts.onFullscreenChange;
  }

  public getData(): SaveData {
    return this.data;
  }

  public getSettings(): GameSettings {
    return this.data.settings;
  }

  public isEndlessAvailable(): boolean {
    return this.data.endlessUnlocked || this.data.settings.unlockEndlessOverride;
  }

  public updateSettings(partial: Partial<GameSettings>): GameSettings {
    this.data.settings = { ...this.data.settings, ...partial };
    this.persist();
    return this.data.settings;
  }

  public setNativeFullscreen(fullscreen: boolean): void {
    this.data.settings.fullscreen = fullscreen;
    this.persist();
    if (this.isNativeHost && window.chrome?.webview) {
      window.chrome.webview.postMessage({ type: 'setFullscreen', value: fullscreen });
    } else {
      if (fullscreen && !document.fullscreenElement) {
        document.documentElement.requestFullscreen?.().catch(() => {});
      } else if (!fullscreen && document.fullscreenElement) {
        document.exitFullscreen?.().catch(() => {});
      }
    }
  }

  public quitToDesktop(): void {
    this.persist();
    if (this.isNativeHost && window.chrome?.webview) {
      window.chrome.webview.postMessage({ type: 'quit' });
    } else {
      window.close();
    }
  }

  public recordStageClear(
    stageId: 1 | 2 | 3,
    clearTime: number,
    shardsCollected: number,
    totalShards: number,
    rank: RankMedal,
  ): { isNewBest: boolean; unlockedEndlessNow: boolean } {
    const key = String(stageId) as '1' | '2' | '3';
    const rec = this.data.stages[key];
    const rankWeight: Record<RankMedal, number> = { S: 3, A: 2, B: 1 };

    let isNewBest = false;
    if (!rec.cleared || rec.bestTime === null || clearTime < rec.bestTime) {
      rec.bestTime = Number(clearTime.toFixed(2));
      isNewBest = true;
    }
    if (shardsCollected > rec.bestShards) {
      rec.bestShards = shardsCollected;
    }
    rec.totalShards = Math.max(rec.totalShards, totalShards);
    if (!rec.bestRank || rankWeight[rank] > rankWeight[rec.bestRank]) {
      rec.bestRank = rank;
    }
    rec.cleared = true;

    let unlockedEndlessNow = false;
    if (stageId === 3) {
      this.data.campaignCleared = true;
      if (!this.data.endlessUnlocked) {
        this.data.endlessUnlocked = true;
        unlockedEndlessNow = true;
      }
    }

    this.persist();
    return { isNewBest, unlockedEndlessNow };
  }

  public recordEndlessRun(distance: number, shards: number, maxCombo: number): {
    isNewRecord: boolean;
    leaderboard: EndlessRunRecord[];
  } {
    const roundedDist = Math.max(0, Math.round(distance));
    const prevBest = this.data.endlessLeaderboard[0]?.distance ?? 0;
    const isNewRecord = roundedDist > prevBest && roundedDist > 0;

    if (roundedDist > 0) {
      const entry: EndlessRunRecord = {
        distance: roundedDist,
        shards,
        maxCombo,
        date: new Date().toISOString().slice(0, 10),
      };
      this.data.endlessLeaderboard.push(entry);
      this.data.endlessLeaderboard.sort((a, b) => b.distance - a.distance || b.shards - a.shards);
      this.data.endlessLeaderboard = this.data.endlessLeaderboard.slice(0, 10);
      this.persist();
    }

    return {
      isNewRecord,
      leaderboard: [...this.data.endlessLeaderboard],
    };
  }

  public getBestEndlessDistance(): number {
    return this.data.endlessLeaderboard[0]?.distance ?? 0;
  }

  public getOpenWorldSave(): OpenWorldSaveData {
    return this.data.openWorld;
  }

  public updateOpenWorldSave(mutator: (ow: OpenWorldSaveData) => void): void {
    mutator(this.data.openWorld);
    this.persist();
  }

  private persist(): void {
    this.saveToLocalStorage();
    if (this.isNativeHost && window.chrome?.webview) {
      window.chrome.webview.postMessage({
        type: 'writeSave',
        data: this.data,
      });
    }
  }

  private loadFromLocalStorage(): void {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw) as Partial<SaveData>;
      this.data = this.mergeSaveData(parsed);
    } catch {
      this.data = createDefaultSaveData();
    }
  }

  private saveToLocalStorage(): void {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(this.data));
    } catch {
      // Ignore quota / privacy mode errors
    }
  }

  private mergeSaveData(incoming: Partial<SaveData>): SaveData {
    const base = createDefaultSaveData();
    const defaultOw = createDefaultOpenWorldSave();
    const incomingOw = incoming.openWorld;
    return {
      version: 1,
      campaignCleared: Boolean(incoming.campaignCleared),
      endlessUnlocked: Boolean(incoming.endlessUnlocked),
      stages: {
        '1': { ...base.stages['1'], ...(incoming.stages?.['1'] ?? {}) },
        '2': { ...base.stages['2'], ...(incoming.stages?.['2'] ?? {}) },
        '3': { ...base.stages['3'], ...(incoming.stages?.['3'] ?? {}) },
      },
      endlessLeaderboard: Array.isArray(incoming.endlessLeaderboard)
        ? incoming.endlessLeaderboard.slice(0, 10)
        : [],
      openWorld: {
        unlockedBeacons: Array.isArray(incomingOw?.unlockedBeacons)
          ? Array.from(new Set(['hub', ...incomingOw.unlockedBeacons]))
          : defaultOw.unlockedBeacons,
        collectedRelics: Array.isArray(incomingOw?.collectedRelics)
          ? incomingOw.collectedRelics
          : [],
        collectedShards: Array.isArray(incomingOw?.collectedShards)
          ? incomingOw.collectedShards
          : [],
        completedChallenges: Array.isArray(incomingOw?.completedChallenges)
          ? incomingOw.completedChallenges
          : [],
        worldSentinelDefeated: Boolean(incomingOw?.worldSentinelDefeated),
      },
      settings: {
        ...DEFAULT_SETTINGS,
        ...(incoming.settings ?? {}),
      },
    };
  }
}
