import type { BuilderHudState } from './racebuilder/RaceBuilderManager';
import type { RaceFinishSummary, RaceHudState } from './racebuilder/RaceController';

export type { BuilderHudState, RaceFinishSummary, RaceHudState };

export type GraphicsPreset = 'low' | 'medium' | 'high';

export type StageId = 1 | 2 | 3 | 4;

export type RankMedal = 'S' | 'A' | 'B';

export type GameScreen =
  | 'title'
  | 'stage-select'
  | 'playing'
  | 'paused'
  | 'settings'
  | 'stage-clear'
  | 'endless-over'
  | 'race-finish'
  | 'course-save';

export interface GameSettings {
  fullscreen: boolean;
  graphicsPreset: GraphicsPreset;
  bloomEnabled: boolean;
  fov: number; // 70 - 105
  showFps: boolean;
  mouseSensitivity: number; // 0.2 - 3.0
  invertY: boolean;
  masterVolume: number; // 0 - 1
  sfxVolume: number; // 0 - 1
  musicVolume: number; // 0 - 1
  unlockEndlessOverride: boolean;
}

export interface StageRecord {
  cleared: boolean;
  bestTime: number | null;
  bestShards: number;
  totalShards: number;
  bestRank: RankMedal | null;
}

export interface EndlessRunRecord {
  distance: number;
  shards: number;
  maxCombo: number;
  date: string;
}

export interface OpenWorldSaveData {
  unlockedBeacons: string[];
  collectedRelics: string[];
  collectedShards: string[];
  completedChallenges: string[];
  worldSentinelDefeated: boolean;
}

export interface SaveData {
  version: number;
  campaignCleared: boolean;
  endlessUnlocked: boolean;
  stages: Record<'1' | '2' | '3', StageRecord>;
  endlessLeaderboard: EndlessRunRecord[];
  openWorld: OpenWorldSaveData;
  settings: GameSettings;
}

export interface StageClearSummary {
  stageId: 1 | 2 | 3;
  stageName: string;
  clearTime: number;
  shardsCollected: number;
  totalShards: number;
  retries: number;
  rank: RankMedal;
  isNewBest: boolean;
  unlockedEndlessNow: boolean;
}

export interface EndlessSummary {
  distance: number;
  shards: number;
  maxCombo: number;
  timeSurvived: number;
  isNewRecord: boolean;
  leaderboard: EndlessRunRecord[];
}

export interface BossHudState {
  active: boolean;
  name: string;
  hp: number;
  maxHp: number;
  defeated: boolean;
  hint: string;
}

export interface OpenWorldHudState {
  active: boolean;
  regionName: string;
  relicsCollected: number;
  totalRelics: number;
  beaconsUnlocked: number;
  totalBeacons: number;
  gliding: boolean;
  wingsuitActive?: boolean;
  wingsuitSpeedKmh?: number;
  inThermal: boolean;
  onLaunchRail: boolean;
  challengeActive: boolean;
  challengeName: string;
  challengeProgress: string;
  challengeTimeLeft: number;
  grappleTarget: { visible: boolean; screenX: number; screenY: number } | null;
  playerYaw: number;
  compassMarkers: Array<{ label: string; angle: number; color: string }>;
}

export interface HudSnapshot {
  stageId: StageId;
  stageName: string;
  runTime: number;
  shardsCollected: number;
  totalShards: number;
  dashCooldownProgress: number; // 0..1 (1 = ready)
  canDoubleJump: boolean;
  sliding: boolean;
  wallRunning: boolean;
  checkpointIndex: number;
  checkpointBannerTimer: number;
  checkpointBannerText: string;
  fps: number;
  pointerLocked: boolean;
  boss: BossHudState;
  endless: {
    active: boolean;
    distance: number;
    bestDistance: number;
    combo: number;
    comboTimer: number;
  };
  openWorld?: OpenWorldHudState;
  race?: RaceHudState;
  builder?: BuilderHudState;
}

export const DEFAULT_SETTINGS: GameSettings = {
  fullscreen: false,
  graphicsPreset: 'high',
  bloomEnabled: true,
  fov: 82,
  showFps: false,
  mouseSensitivity: 1.0,
  invertY: false,
  masterVolume: 0.85,
  sfxVolume: 0.9,
  musicVolume: 0.65,
  unlockEndlessOverride: false,
};

export function createDefaultOpenWorldSave(): OpenWorldSaveData {
  return {
    unlockedBeacons: ['hub'],
    collectedRelics: [],
    collectedShards: [],
    completedChallenges: [],
    worldSentinelDefeated: false,
  };
}

export function createDefaultSaveData(): SaveData {
  return {
    version: 1,
    campaignCleared: false,
    endlessUnlocked: false,
    stages: {
      '1': { cleared: false, bestTime: null, bestShards: 0, totalShards: 0, bestRank: null },
      '2': { cleared: false, bestTime: null, bestShards: 0, totalShards: 0, bestRank: null },
      '3': { cleared: false, bestTime: null, bestShards: 0, totalShards: 0, bestRank: null },
    },
    endlessLeaderboard: [],
    openWorld: createDefaultOpenWorldSave(),
    settings: { ...DEFAULT_SETTINGS },
  };
}
