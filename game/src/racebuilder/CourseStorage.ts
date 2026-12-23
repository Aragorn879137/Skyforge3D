export type CourseMode = 'wingsuit' | 'hybrid';
export type RingKind = 'standard' | 'boost';
export type RingSize = 'tight' | 'standard' | 'wide';

export const RING_RADIUS_BY_SIZE: Record<RingSize, number> = {
  tight: 4.4,
  standard: 6.4,
  wide: 9.0,
};

export interface CourseStartGate {
  x: number;
  y: number;
  z: number;
  yaw: number;
  midAirLaunch: boolean;
}

export interface CourseRing {
  id: string;
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
  kind: RingKind;
  size: RingSize;
}

export interface CourseThermal {
  id: string;
  x: number;
  baseY: number;
  topY: number;
  z: number;
  radius: number;
}

export interface CourseFinish {
  x: number;
  y: number;
  z: number;
  yaw: number;
  radius: number;
}

/**
 * Quantized 25 Hz ghost recording stored compactly:
 * frames holds flat tuples of 9 integers per sample:
 * [tMs, x*100, y*100, z*100, qx*1000, qy*1000, qz*1000, qw*1000, state]
 */
export interface SerializedGhost {
  sampleRateHz: number;
  totalTimeSec: number;
  frames: number[];
}

export interface CourseRunRecord {
  timeSec: number;
  date: string;
  splits: number[];
}

export interface RaceCourse {
  id: string;
  name: string;
  mode: CourseMode;
  isShowcase: boolean;
  start: CourseStartGate;
  rings: CourseRing[];
  thermals: CourseThermal[];
  finish: CourseFinish;
  bestTimeSec: number | null;
  pbSplits: number[];
  topRuns: CourseRunRecord[];
  pbGhost: SerializedGhost | null;
  updatedAt: string;
}

const LOCAL_COURSES_KEY = 'skyforge3d_courses_v1';

function clampFinite(val: unknown, min: number, max: number, fallback: number): number {
  const n = typeof val === 'number' ? val : Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

function sanitizeString(val: unknown, maxLen: number, fallback: string): string {
  if (typeof val !== 'string') return fallback;
  const trimmed = val.replace(/[<>]/g, '').trim();
  return trimmed.length > 0 ? trimmed.slice(0, maxLen) : fallback;
}

export function sanitizeCourseId(raw: string): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 60);
  return cleaned.length > 0 ? cleaned : `custom_${Date.now()}`;
}

export function cloneCourse(c: RaceCourse): RaceCourse {
  return JSON.parse(JSON.stringify(c)) as RaceCourse;
}

/**
 * Validates and sanitizes an untrusted course JSON payload (for disk load or clipboard import).
 * Returns null if the core structure (start, finish, >=1 ring) is missing or invalid.
 */
export function validateAndSanitizeCourse(
  raw: unknown,
  opts?: { forceCustomId?: boolean },
): RaceCourse | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;

  const startRaw = obj.start as Record<string, unknown> | undefined;
  const finishRaw = obj.finish as Record<string, unknown> | undefined;
  const ringsRaw = obj.rings;
  if (!startRaw || !finishRaw || !Array.isArray(ringsRaw)) return null;

  const rings: CourseRing[] = [];
  for (let i = 0; i < Math.min(80, ringsRaw.length); i++) {
    const r = ringsRaw[i] as Record<string, unknown> | null;
    if (!r || typeof r !== 'object') continue;
    const kind: RingKind = r.kind === 'boost' ? 'boost' : 'standard';
    const size: RingSize =
      r.size === 'tight' || r.size === 'wide' ? r.size : 'standard';
    rings.push({
      id: sanitizeString(r.id, 32, `ring_${i + 1}`),
      x: clampFinite(r.x, -900, 900, 0),
      y: clampFinite(r.y, -40, 350, 10),
      z: clampFinite(r.z, -900, 900, 0),
      yaw: clampFinite(r.yaw, -Math.PI * 4, Math.PI * 4, 0),
      pitch: clampFinite(r.pitch, -1.4, 1.4, 0),
      kind,
      size,
    });
  }
  if (rings.length === 0) return null;

  const thermals: CourseThermal[] = [];
  if (Array.isArray(obj.thermals)) {
    for (let i = 0; i < Math.min(30, obj.thermals.length); i++) {
      const th = obj.thermals[i] as Record<string, unknown> | null;
      if (!th || typeof th !== 'object') continue;
      const baseY = clampFinite(th.baseY, -50, 260, -10);
      const topY = clampFinite(th.topY, baseY + 12, 340, baseY + 60);
      thermals.push({
        id: sanitizeString(th.id, 32, `th_${i + 1}`),
        x: clampFinite(th.x, -900, 900, 0),
        baseY,
        topY,
        z: clampFinite(th.z, -900, 900, 0),
        radius: clampFinite(th.radius, 4, 18, 8),
      });
    }
  }

  const mode: CourseMode = obj.mode === 'hybrid' ? 'hybrid' : 'wingsuit';
  const baseId = sanitizeCourseId(sanitizeString(obj.id, 60, `custom_${Date.now()}`));
  const finalId = opts?.forceCustomId
    ? `custom_${Date.now().toString(36)}_${Math.floor(Math.random() * 999)}`
    : baseId;

  const topRuns: CourseRunRecord[] = [];
  if (Array.isArray(obj.topRuns) && !opts?.forceCustomId) {
    for (let i = 0; i < Math.min(5, obj.topRuns.length); i++) {
      const run = obj.topRuns[i] as Record<string, unknown> | null;
      if (!run || typeof run !== 'object') continue;
      const t = clampFinite(run.timeSec, 0.5, 36000, -1);
      if (t <= 0) continue;
      const splits = Array.isArray(run.splits)
        ? run.splits.slice(0, 85).map((s) => clampFinite(s, 0, 36000, 0))
        : [];
      topRuns.push({
        timeSec: Number(t.toFixed(3)),
        date: sanitizeString(run.date, 20, new Date().toISOString().slice(0, 10)),
        splits,
      });
    }
    topRuns.sort((a, b) => a.timeSec - b.timeSec);
  }

  let pbGhost: SerializedGhost | null = null;
  if (!opts?.forceCustomId && obj.pbGhost && typeof obj.pbGhost === 'object') {
    const g = obj.pbGhost as Record<string, unknown>;
    if (Array.isArray(g.frames) && g.frames.length >= 9 && g.frames.length <= 25 * 600 * 9) {
      const validFrames = g.frames.every((n) => typeof n === 'number' && Number.isFinite(n));
      if (validFrames) {
        pbGhost = {
          sampleRateHz: clampFinite(g.sampleRateHz, 5, 60, 25),
          totalTimeSec: clampFinite(g.totalTimeSec, 0.5, 3600, 10),
          frames: g.frames as number[],
        };
      }
    }
  }

  const pbSplits =
    !opts?.forceCustomId && Array.isArray(obj.pbSplits)
      ? obj.pbSplits.slice(0, 85).map((s) => clampFinite(s, 0, 36000, 0))
      : [];

  const bestTimeSec =
    !opts?.forceCustomId && typeof obj.bestTimeSec === 'number' && Number.isFinite(obj.bestTimeSec) && obj.bestTimeSec > 0
      ? Number(obj.bestTimeSec.toFixed(3))
      : topRuns[0]?.timeSec ?? null;

  return {
    id: finalId,
    name: sanitizeString(obj.name, 48, 'Untitled Sky Course'),
    mode,
    isShowcase: opts?.forceCustomId ? false : Boolean(obj.isShowcase),
    start: {
      x: clampFinite(startRaw.x, -900, 900, 0),
      y: clampFinite(startRaw.y, -40, 350, 20),
      z: clampFinite(startRaw.z, -900, 900, 0),
      yaw: clampFinite(startRaw.yaw, -Math.PI * 4, Math.PI * 4, 0),
      midAirLaunch: Boolean(startRaw.midAirLaunch),
    },
    rings,
    thermals,
    finish: {
      x: clampFinite(finishRaw.x, -900, 900, 0),
      y: clampFinite(finishRaw.y, -40, 350, 10),
      z: clampFinite(finishRaw.z, -900, 900, -40),
      yaw: clampFinite(finishRaw.yaw, -Math.PI * 4, Math.PI * 4, 0),
      radius: clampFinite(finishRaw.radius, 5, 16, 8.5),
    },
    bestTimeSec,
    pbSplits,
    topRuns,
    pbGhost,
    updatedAt: sanitizeString(obj.updatedAt, 32, new Date().toISOString()),
  };
}

export class CourseStorage {
  private readonly courses = new Map<string, RaceCourse>();
  private readonly isNativeHost: boolean;
  private onChangedCb?: () => void;

  constructor(showcaseCourses: RaceCourse[]) {
    this.isNativeHost = Boolean(
      typeof window !== 'undefined' && window.chrome?.webview?.postMessage,
    );

    // Seed built-in showcase courses first
    for (const sc of showcaseCourses) {
      this.courses.set(sc.id, cloneCourse(sc));
    }

    this.loadFromLocalStorage();

    if (this.isNativeHost && window.chrome?.webview) {
      window.chrome.webview.addEventListener('message', (event) => {
        const msg = event.data as Record<string, unknown> | null;
        if (!msg || typeof msg !== 'object') return;
        if (msg.type === 'coursesLoaded' && Array.isArray(msg.courses)) {
          this.mergeIncomingCourses(msg.courses);
          this.saveToLocalStorage();
          this.onChangedCb?.();
        }
      });
      window.chrome.webview.postMessage({ type: 'listCourses' });
    }
  }

  public setOnChanged(cb: () => void): void {
    this.onChangedCb = cb;
  }

  public getAllCourses(): RaceCourse[] {
    return Array.from(this.courses.values()).sort((a, b) => {
      if (a.isShowcase !== b.isShowcase) return a.isShowcase ? -1 : 1;
      return a.name.localeCompare(b.name);
    });
  }

  public getCourse(id: string): RaceCourse | null {
    const found = this.courses.get(id);
    return found ? cloneCourse(found) : null;
  }

  public saveCourse(course: RaceCourse): RaceCourse {
    const clean = validateAndSanitizeCourse(course) ?? cloneCourse(course);
    clean.updatedAt = new Date().toISOString();
    this.courses.set(clean.id, clean);
    this.persistCourse(clean);
    this.onChangedCb?.();
    return cloneCourse(clean);
  }

  public deleteCourse(id: string): boolean {
    const existing = this.courses.get(id);
    if (!existing || existing.isShowcase) return false;
    this.courses.delete(id);
    this.saveToLocalStorage();
    if (this.isNativeHost && window.chrome?.webview) {
      window.chrome.webview.postMessage({ type: 'deleteCourse', id });
    }
    this.onChangedCb?.();
    return true;
  }

  public recordRunResult(
    courseId: string,
    timeSec: number,
    splits: number[],
    ghost: SerializedGhost | null,
  ): { isNewPb: boolean; pbDelta: number | null; course: RaceCourse | null } {
    const target = this.courses.get(courseId);
    if (!target) return { isNewPb: false, pbDelta: null, course: null };

    const rounded = Number(timeSec.toFixed(3));
    const prevBest = target.bestTimeSec;
    const pbDelta = prevBest !== null ? Number((rounded - prevBest).toFixed(3)) : null;
    const isNewPb = prevBest === null || rounded < prevBest;

    target.topRuns.push({
      timeSec: rounded,
      date: new Date().toISOString().slice(0, 10),
      splits: splits.map((s) => Number(s.toFixed(3))),
    });
    target.topRuns.sort((a, b) => a.timeSec - b.timeSec);
    target.topRuns = target.topRuns.slice(0, 5);

    if (isNewPb) {
      target.bestTimeSec = rounded;
      target.pbSplits = splits.map((s) => Number(s.toFixed(3)));
      if (ghost) {
        target.pbGhost = ghost;
      }
    }

    target.updatedAt = new Date().toISOString();
    this.persistCourse(target);
    this.onChangedCb?.();

    return {
      isNewPb,
      pbDelta,
      course: cloneCourse(target),
    };
  }

  /**
   * Produces a compact, shareable JSON Course Code (layout only, excluding ghost binary frames).
   */
  public exportCourseCode(courseId: string): string | null {
    const c = this.courses.get(courseId);
    if (!c) return null;
    const payload = {
      v: 1,
      name: c.name,
      mode: c.mode,
      start: c.start,
      rings: c.rings,
      thermals: c.thermals,
      finish: c.finish,
    };
    return JSON.stringify(payload);
  }

  /**
   * Parses, validates, sanitizes, and saves an imported Course Code JSON string.
   */
  public importCourseCode(codeText: string): { ok: true; course: RaceCourse } | { ok: false; error: string } {
    try {
      const parsed = JSON.parse(codeText.trim());
      const sanitized = validateAndSanitizeCourse(parsed, { forceCustomId: true });
      if (!sanitized) {
        return {
          ok: false,
          error: 'Invalid course JSON: must include valid start, finish, and at least 1 ring.',
        };
      }
      this.courses.set(sanitized.id, sanitized);
      this.persistCourse(sanitized);
      this.onChangedCb?.();
      return { ok: true, course: cloneCourse(sanitized) };
    } catch {
      return { ok: false, error: 'Malformed JSON string — check clipboard contents and try again.' };
    }
  }

  private persistCourse(course: RaceCourse): void {
    this.saveToLocalStorage();
    if (this.isNativeHost && window.chrome?.webview) {
      window.chrome.webview.postMessage({
        type: 'saveCourse',
        id: course.id,
        data: course,
      });
    }
  }

  private loadFromLocalStorage(): void {
    try {
      if (typeof localStorage === 'undefined') return;
      const raw = localStorage.getItem(LOCAL_COURSES_KEY);
      if (!raw) return;
      const arr = JSON.parse(raw);
      if (Array.isArray(arr)) {
        this.mergeIncomingCourses(arr);
      }
    } catch {
      // Ignore corrupt localStorage entries
    }
  }

  private saveToLocalStorage(): void {
    try {
      if (typeof localStorage === 'undefined') return;
      localStorage.setItem(LOCAL_COURSES_KEY, JSON.stringify(Array.from(this.courses.values())));
    } catch {
      // Ignore storage quota errors
    }
  }

  private mergeIncomingCourses(rawList: unknown[]): void {
    for (const item of rawList) {
      const valid = validateAndSanitizeCourse(item);
      if (!valid) continue;
      const existing = this.courses.get(valid.id);
      if (existing && existing.isShowcase) {
        // Keep canonical showcase layout while restoring saved PB times, splits, and PB ghost!
        existing.bestTimeSec = valid.bestTimeSec;
        existing.pbSplits = valid.pbSplits;
        existing.topRuns = valid.topRuns;
        existing.pbGhost = valid.pbGhost;
      } else {
        this.courses.set(valid.id, valid);
      }
    }
  }
}
