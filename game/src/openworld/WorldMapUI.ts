import { RaceCourse } from '../racebuilder/CourseStorage';
import { CoreRelic, FastTravelBeacon, RegionId, TimedRingChallenge } from './WorldChallenges';

export interface WorldMapSnapshot {
  playerX: number;
  playerZ: number;
  playerYaw: number;
  beacons: FastTravelBeacon[];
  relics: CoreRelic[];
  challenges: TimedRingChallenge[];
  shardsCollected: number;
  totalShards: number;
  sentinelDefeated: boolean;
  courses?: RaceCourse[];
}

export interface WorldMapCallbacks {
  onFastTravel: (beaconId: RegionId) => void;
  onFastTravelToPoint?: (x: number, y: number, z: number, yaw: number, label: string) => void;
  onStartRaceCourse?: (courseId: string) => void;
  onEditCourse?: (courseId: string) => void;
  onCreateNewCourse?: () => void;
  onDeleteCourse?: (courseId: string) => void;
  onExportCourse?: (courseId: string) => string | null;
  onImportCourse?: (codeText: string) => { ok: true; course: RaceCourse } | { ok: false; error: string };
  onClose: () => void;
}

function formatRaceTime(sec: number | null): string {
  if (sec === null || !Number.isFinite(sec)) return 'No PB';
  const m = Math.floor(sec / 60);
  const rem = sec % 60;
  const s = Math.floor(rem);
  const ms = Math.floor((rem - s) * 1000);
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}.${String(ms).padStart(3, '0')}`;
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * Interactive Sky Archipelago World Map, Fast-Travel & Wingsuit Course Browser (M / Tab).
 * Maps world coordinates [-520..+520] onto an interactive SVG radar schematic with
 * checkered-ring markers for all Showcase and Custom courses.
 */
export class WorldMapUI {
  private overlay: HTMLElement | null = null;
  private isOpen = false;
  private activeTab: 'beacons' | 'courses' = 'beacons';
  private showImportBox = false;
  private statusNotice = '';
  private lastParent: HTMLElement | null = null;
  private lastSnap: WorldMapSnapshot | null = null;
  private readonly callbacks: WorldMapCallbacks;

  constructor(callbacks: WorldMapCallbacks) {
    this.callbacks = callbacks;
  }

  public isVisible(): boolean {
    return this.isOpen;
  }

  public close(): void {
    if (this.overlay) {
      this.overlay.remove();
      this.overlay = null;
    }
    this.isOpen = false;
    this.statusNotice = '';
    this.showImportBox = false;
  }

  public open(parent: HTMLElement, snap: WorldMapSnapshot, initialTab?: 'beacons' | 'courses'): void {
    this.lastParent = parent;
    this.lastSnap = snap;
    if (initialTab) this.activeTab = initialTab;
    this.isOpen = true;
    this.render();
  }

  public refreshCourses(courses: RaceCourse[]): void {
    if (!this.isOpen || !this.lastSnap) return;
    this.lastSnap = { ...this.lastSnap, courses };
    this.render();
  }

  private render(): void {
    if (!this.lastParent || !this.lastSnap) return;
    if (this.overlay) {
      this.overlay.remove();
      this.overlay = null;
    }

    const snap = this.lastSnap;
    const courses = snap.courses ?? [];

    const toMapX = (wx: number): number => 210 + (wx / 500) * 175;
    const toMapY = (wz: number): number => 210 + (wz / 500) * 175;

    const px = toMapX(snap.playerX);
    const py = toMapY(snap.playerZ);
    const rotDeg = (-snap.playerYaw * 180) / Math.PI;

    const collectedRelics = snap.relics.filter((r) => r.collected).length;
    const completedChallenges = snap.challenges.filter((c) => c.completed).length;

    const wrap = document.createElement('div');
    wrap.className = 'screen-overlay center-overlay';
    wrap.id = 'world-map-overlay';
    wrap.innerHTML = `
      <section class="glass-panel modal-panel" style="width:min(940px,96vw);">
        <div class="modal-header">
          <div>
            <div class="brand-eyebrow">Sky Archipelago · Interactive Map & Course Browser</div>
            <h2 class="modal-title">World Map & Wingsuit Courses</h2>
            <p class="modal-subtitle">Warp to Beacons or Course Start Gates, race built-in or custom ring courses, or press <strong>B</strong> for Course Builder.</p>
          </div>
          <div style="display:flex;gap:8px;align-items:center;">
            <button id="btn-map-create-course" class="btn"><span>+ Course Builder</span><span>B</span></button>
            <button id="btn-map-close" class="btn btn-primary">Close Map</button>
          </div>
        </div>

        <div class="world-map-grid">
          <div class="world-map-radar">
            <svg viewBox="0 0 420 420" width="100%" height="100%" aria-label="Sky Archipelago Map">
              <defs>
                <pattern id="checkerPattern" width="6" height="6" patternUnits="userSpaceOnUse">
                  <rect width="3" height="3" fill="#ffffff"/>
                  <rect x="3" y="3" width="3" height="3" fill="#ffffff"/>
                  <rect x="3" y="0" width="3" height="3" fill="#0d2244"/>
                  <rect x="0" y="3" width="3" height="3" fill="#0d2244"/>
                </pattern>
              </defs>

              <!-- Outer compass rings -->
              <circle cx="210" cy="210" r="185" fill="rgba(8,28,34,0.65)" stroke="rgba(47,230,200,0.22)" stroke-width="1.5"/>
              <circle cx="210" cy="210" r="120" fill="none" stroke="rgba(47,230,200,0.14)" stroke-dasharray="4 6"/>
              <line x1="210" y1="25" x2="210" y2="395" stroke="rgba(47,230,200,0.14)"/>
              <line x1="25" y1="210" x2="395" y2="210" stroke="rgba(47,230,200,0.14)"/>

              <!-- Launch Rail routes -->
              <line x1="210" y1="210" x2="${toMapX(252)}" y2="${toMapY(0)}" stroke="rgba(47,230,200,0.45)" stroke-width="2" stroke-dasharray="5 4"/>
              <line x1="210" y1="210" x2="${toMapX(0)}" y2="${toMapY(-254)}" stroke="rgba(47,230,200,0.45)" stroke-width="2" stroke-dasharray="5 4"/>
              <line x1="210" y1="210" x2="${toMapX(-254)}" y2="${toMapY(0)}" stroke="rgba(47,230,200,0.45)" stroke-width="2" stroke-dasharray="5 4"/>
              <line x1="210" y1="210" x2="${toMapX(0)}" y2="${toMapY(254)}" stroke="rgba(47,230,200,0.45)" stroke-width="2" stroke-dasharray="5 4"/>

              <!-- Cardinal Labels -->
              <text x="210" y="18" fill="#2fe6c8" font-size="12" font-weight="700" text-anchor="middle">N · GLACIAL SPIRE</text>
              <text x="210" y="412" fill="#ffc043" font-size="12" font-weight="700" text-anchor="middle">S · SENTINEL CRATER</text>
              <text x="398" y="202" fill="#2fe6c8" font-size="11" font-weight="700" text-anchor="end">E · WINDMILLS</text>
              <text x="22" y="202" fill="#ffc043" font-size="11" font-weight="700" text-anchor="start">W · MONOLITHS</text>

              <!-- Region zone islands -->
              <circle cx="210" cy="210" r="22" fill="rgba(74,184,72,0.38)" stroke="#45e898" stroke-width="1.5"/>
              <circle cx="${toMapX(330)}" cy="${toMapY(0)}" r="34" fill="rgba(47,230,200,0.22)" stroke="#2fe6c8" stroke-width="1.2"/>
              <circle cx="${toMapX(0)}" cy="${toMapY(-330)}" r="34" fill="rgba(164,235,255,0.25)" stroke="#8ef5ff" stroke-width="1.2"/>
              <circle cx="${toMapX(-330)}" cy="${toMapY(0)}" r="34" fill="rgba(255,192,67,0.22)" stroke="#ffc043" stroke-width="1.2"/>
              <circle cx="${toMapX(0)}" cy="${toMapY(330)}" r="34" fill="rgba(255,92,108,0.22)" stroke="#ff5c6c" stroke-width="1.2"/>

              <!-- Core Relics -->
              ${snap.relics
                .map((r) => {
                  const rx = toMapX(r.x);
                  const ry = toMapY(r.z);
                  const fill = r.collected ? '#45e898' : r.lockedBySentinel ? '#ff5c6c' : '#ffd15c';
                  return `<polygon points="${rx},${ry - 6} ${rx + 6},${ry} ${rx},${ry + 6} ${rx - 6},${ry}" fill="${fill}" stroke="#08181c" stroke-width="1.2"/>`;
                })
                .join('')}

              <!-- Fast-Travel Beacons -->
              ${snap.beacons
                .map((b) => {
                  const bx = toMapX(b.x);
                  const by = toMapY(b.z);
                  const stroke = b.unlocked ? '#2fe6c8' : '#7ca89a';
                  const fill = b.unlocked ? '#2fe6c8' : 'rgba(124,168,154,0.25)';
                  return `<circle cx="${bx}" cy="${by}" r="5.5" fill="${fill}" stroke="${stroke}" stroke-width="2"/>`;
                })
                .join('')}

              <!-- Checkered-Ring Race Course Start Markers -->
              ${courses
                .map((c) => {
                  const cx = Math.max(26, Math.min(394, toMapX(c.start.x)));
                  const cy = Math.max(26, Math.min(394, toMapY(c.start.z)));
                  const ringColor = c.isShowcase ? '#5ef2ff' : '#ffd166';
                  return `
                    <g class="map-course-marker" data-course-id="${escapeHtml(c.id)}" style="cursor:pointer;">
                      <circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="9" fill="url(#checkerPattern)" stroke="${ringColor}" stroke-width="2.4"/>
                      <circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="4.2" fill="rgba(6,20,42,0.9)" stroke="${ringColor}" stroke-width="1.3"/>
                      <title>${escapeHtml(c.name)} (${c.rings.length} rings) — Click to Start</title>
                    </g>
                  `;
                })
                .join('')}

              <!-- Player live directional marker -->
              <g transform="translate(${px.toFixed(1)}, ${py.toFixed(1)}) rotate(${rotDeg.toFixed(1)})">
                <polygon points="0,-9 6,7 0,4 -6,7" fill="#ffffff" stroke="#08181c" stroke-width="1.5"/>
              </g>
            </svg>
          </div>

          <div class="world-map-sidebar">
            <div class="summary-grid tabular" style="grid-template-columns:repeat(3,1fr);">
              <div class="summary-box">
                <div class="lbl">Core Relics</div>
                <div class="val" style="color:var(--amber)">${collectedRelics} / ${snap.relics.length}</div>
              </div>
              <div class="summary-box">
                <div class="lbl">Sky Shards</div>
                <div class="val" style="color:var(--cyan)">${snap.shardsCollected} / ${snap.totalShards}</div>
              </div>
              <div class="summary-box">
                <div class="lbl">Courses</div>
                <div class="val" style="color:var(--success)">${courses.length}</div>
              </div>
            </div>

            <div class="map-tabs">
              <button id="tab-map-beacons" class="map-tab-btn ${this.activeTab === 'beacons' ? 'active' : ''}">
                Fast-Travel Beacons
              </button>
              <button id="tab-map-courses" class="map-tab-btn ${this.activeTab === 'courses' ? 'active' : ''}">
                Sky Courses (${courses.length})
              </button>
            </div>

            ${
              this.activeTab === 'beacons'
                ? `
              <div class="menu-stack">
                ${snap.beacons
                  .map(
                    (b) => `
                    <button class="btn beacon-warp-btn" data-beacon="${b.id}" ${b.unlocked ? '' : 'disabled'}>
                      <span>${escapeHtml(b.name)}</span>
                      <span class="btn-tag ${b.unlocked ? '' : 'locked'}">${b.unlocked ? 'Fast Travel ✦' : 'Undiscovered'}</span>
                    </button>
                  `,
                  )
                  .join('')}
              </div>
              <div style="font-size:12px;color:var(--text-secondary);line-height:1.5;">
                <strong style="color:var(--text-primary);">Traversal & Racing:</strong> Hold <kbd>Space</kbd> mid-air to glide (press <kbd>F</kbd> while gliding for <strong>Wingsuit Dive</strong>) · Press <kbd>B</kbd> anywhere to launch <strong>Course Builder</strong> · Trials Cleared: ${completedChallenges}/${snap.challenges.length}.
              </div>
              `
                : `
              <div style="display:flex;gap:8px;align-items:center;justify-content:space-between;">
                <span style="font-size:11px;color:var(--text-secondary);letter-spacing:0.08em;text-transform:uppercase;">
                  Checkered Ring Markers on Map
                </span>
                <button id="btn-toggle-import" class="btn-xs">${this.showImportBox ? 'Hide Import' : 'Import Course Code'}</button>
              </div>

              ${
                this.statusNotice
                  ? `<div style="font-size:12px;color:#5ef2ff;background:rgba(16,44,82,0.7);border:1px solid rgba(94,242,255,0.35);border-radius:8px;padding:6px 10px;">${escapeHtml(this.statusNotice)}</div>`
                  : ''
              }

              ${
                this.showImportBox
                  ? `
                <div style="display:flex;flex-direction:column;gap:6px;">
                  <textarea id="input-import-code" class="course-code-textarea" placeholder='Paste Skyforge3D Course Code JSON here...'></textarea>
                  <div style="display:flex;gap:6px;justify-content:flex-end;">
                    <button id="btn-paste-clipboard" class="btn-xs">Paste Clipboard</button>
                    <button id="btn-confirm-import" class="btn-xs primary">Import & Save Course</button>
                  </div>
                </div>
                `
                  : ''
              }

              <div class="course-list tabular">
                ${courses
                  .map(
                    (c) => `
                  <div class="course-card">
                    <div class="course-card-head">
                      <div>
                        <div class="course-card-title">${escapeHtml(c.name)}</div>
                        <div class="course-card-meta">
                          ${c.isShowcase ? 'Showcase' : 'Custom'} · ${c.mode === 'wingsuit' ? 'Wingsuit' : 'Hybrid'} · ${c.rings.length} Rings · PB: <strong style="color:var(--cyan)">${formatRaceTime(c.bestTimeSec)}</strong>
                        </div>
                      </div>
                    </div>
                    <div class="course-card-actions">
                      <button class="btn-xs primary course-race-btn" data-id="${escapeHtml(c.id)}">Race Now</button>
                      <button class="btn-xs course-warp-btn" data-id="${escapeHtml(c.id)}">Fast Travel</button>
                      <button class="btn-xs course-edit-btn" data-id="${escapeHtml(c.id)}">${c.isShowcase ? 'Remix (B)' : 'Edit (B)'}</button>
                      <button class="btn-xs course-export-btn" data-id="${escapeHtml(c.id)}">Export Code</button>
                      ${
                        !c.isShowcase
                          ? `<button class="btn-xs danger course-delete-btn" data-id="${escapeHtml(c.id)}">Delete</button>`
                          : ''
                      }
                    </div>
                  </div>
                `,
                  )
                  .join('')}
              </div>
              `
            }
          </div>
        </div>
      </section>
    `;

    this.lastParent.appendChild(wrap);
    this.overlay = wrap;

    wrap.querySelector('#btn-map-close')?.addEventListener('click', () => {
      this.close();
      this.callbacks.onClose();
    });

    wrap.querySelector('#btn-map-create-course')?.addEventListener('click', () => {
      this.close();
      this.callbacks.onCreateNewCourse?.();
    });

    wrap.querySelector('#tab-map-beacons')?.addEventListener('click', () => {
      this.activeTab = 'beacons';
      this.render();
    });
    wrap.querySelector('#tab-map-courses')?.addEventListener('click', () => {
      this.activeTab = 'courses';
      this.render();
    });

    wrap.querySelectorAll('.beacon-warp-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = (btn as HTMLElement).dataset.beacon as RegionId;
        this.close();
        this.callbacks.onFastTravel(id);
      });
    });

    // Clicking a checkered-ring marker on the SVG starts that course directly
    wrap.querySelectorAll('.map-course-marker').forEach((el) => {
      el.addEventListener('click', () => {
        const id = (el as HTMLElement).dataset.courseId;
        if (!id) return;
        this.close();
        this.callbacks.onStartRaceCourse?.(id);
      });
    });

    wrap.querySelectorAll('.course-race-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = (btn as HTMLElement).dataset.id;
        if (!id) return;
        this.close();
        this.callbacks.onStartRaceCourse?.(id);
      });
    });

    wrap.querySelectorAll('.course-warp-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = (btn as HTMLElement).dataset.id;
        const found = courses.find((c) => c.id === id);
        if (!found) return;
        this.close();
        this.callbacks.onFastTravelToPoint?.(
          found.start.x,
          found.start.y + 1.5,
          found.start.z,
          found.start.yaw,
          `Start Gate: ${found.name}`,
        );
      });
    });

    wrap.querySelectorAll('.course-edit-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = (btn as HTMLElement).dataset.id;
        if (!id) return;
        this.close();
        this.callbacks.onEditCourse?.(id);
      });
    });

    wrap.querySelectorAll('.course-export-btn').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const id = (btn as HTMLElement).dataset.id;
        if (!id || !this.callbacks.onExportCourse) return;
        const code = this.callbacks.onExportCourse(id);
        if (!code) return;
        try {
          if (navigator.clipboard?.writeText) {
            await navigator.clipboard.writeText(code);
            this.statusNotice = 'Course Code copied to clipboard!';
          } else {
            this.statusNotice = `Course Code ready (${code.length} chars)`;
          }
        } catch {
          this.statusNotice = `Course Code generated (${code.length} chars)`;
        }
        this.showImportBox = true;
        this.render();
        const ta = this.overlay?.querySelector('#input-import-code') as HTMLTextAreaElement | null;
        if (ta) {
          ta.value = code;
          ta.select();
        }
      });
    });

    wrap.querySelectorAll('.course-delete-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = (btn as HTMLElement).dataset.id;
        if (!id) return;
        this.callbacks.onDeleteCourse?.(id);
        this.statusNotice = 'Deleted custom course.';
      });
    });

    wrap.querySelector('#btn-toggle-import')?.addEventListener('click', () => {
      this.showImportBox = !this.showImportBox;
      this.render();
    });

    wrap.querySelector('#btn-paste-clipboard')?.addEventListener('click', async () => {
      const ta = wrap.querySelector('#input-import-code') as HTMLTextAreaElement | null;
      if (!ta) return;
      try {
        if (navigator.clipboard?.readText) {
          ta.value = await navigator.clipboard.readText();
        }
      } catch {
        this.statusNotice = 'Clipboard read blocked — press Ctrl+V into the box.';
        this.render();
      }
    });

    wrap.querySelector('#btn-confirm-import')?.addEventListener('click', () => {
      const ta = wrap.querySelector('#input-import-code') as HTMLTextAreaElement | null;
      if (!ta || !this.callbacks.onImportCourse) return;
      const res = this.callbacks.onImportCourse(ta.value);
      if (res.ok) {
        this.statusNotice = `Imported "${res.course.name}" (${res.course.rings.length} rings)!`;
        this.showImportBox = false;
      } else {
        this.statusNotice = res.error;
      }
      this.render();
    });
  }
}
