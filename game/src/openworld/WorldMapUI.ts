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
}

/**
 * Interactive Sky Archipelago World Map & Fast-Travel overlay (toggled via M / Tab).
 * Maps world coordinates [-520..+520] cleanly onto an interactive SVG radar schematic.
 */
export class WorldMapUI {
  private overlay: HTMLElement | null = null;
  private isOpen = false;
  private onFastTravelCb: (beaconId: RegionId) => void;
  private onCloseCb: () => void;

  constructor(opts: {
    onFastTravel: (beaconId: RegionId) => void;
    onClose: () => void;
  }) {
    this.onFastTravelCb = opts.onFastTravel;
    this.onCloseCb = opts.onClose;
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
  }

  public open(parent: HTMLElement, snap: WorldMapSnapshot): void {
    this.close();
    this.isOpen = true;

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
      <section class="glass-panel modal-panel" style="width:min(860px,95vw);">
        <div class="modal-header">
          <div>
            <div class="brand-eyebrow">Sky Archipelago · Interactive Map</div>
            <h2 class="modal-title">World Map & Fast Travel</h2>
            <p class="modal-subtitle">Click any unlocked Beacon to warp instantly. Press M, Tab, or Esc to resume exploring.</p>
          </div>
          <button id="btn-map-close" class="btn btn-primary">Close Map</button>
        </div>

        <div class="world-map-grid">
          <div class="world-map-radar">
            <svg viewBox="0 0 420 420" width="100%" height="100%" aria-label="Sky Archipelago Map">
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
                  return `<circle cx="${bx}" cy="${by}" r="6" fill="${fill}" stroke="${stroke}" stroke-width="2"/>`;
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
                <div class="lbl">Trials</div>
                <div class="val" style="color:var(--success)">${completedChallenges} / ${snap.challenges.length}</div>
              </div>
            </div>

            <div>
              <div style="font-size:11px;font-weight:700;letter-spacing:0.14em;text-transform:uppercase;color:var(--text-secondary);margin-bottom:8px;">
                Fast-Travel Beacons
              </div>
              <div class="menu-stack">
                ${snap.beacons
                  .map(
                    (b) => `
                    <button class="btn beacon-warp-btn" data-beacon="${b.id}" ${b.unlocked ? '' : 'disabled'}>
                      <span>${b.name}</span>
                      <span class="btn-tag ${b.unlocked ? '' : 'locked'}">${b.unlocked ? 'Fast Travel ✦' : 'Undiscovered'}</span>
                    </button>
                  `,
                  )
                  .join('')}
              </div>
            </div>

            <div style="font-size:12px;color:var(--text-secondary);line-height:1.5;">
              <strong style="color:var(--text-primary);">Traversal Tips:</strong> Hold <kbd>Space</kbd> in mid-air to deploy your <strong>Energy Glider</strong> · Ride glowing cyan <strong>Thermals</strong> & <strong>Launch Rails</strong> · Press <kbd>E</kbd> or Middle-Click on locked <strong>Grapple Anchors</strong>.
            </div>
          </div>
        </div>
      </section>
    `;

    parent.appendChild(wrap);
    this.overlay = wrap;

    wrap.querySelector('#btn-map-close')?.addEventListener('click', () => {
      this.close();
      this.onCloseCb();
    });
    wrap.querySelectorAll('.beacon-warp-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = (btn as HTMLElement).dataset.beacon as RegionId;
        this.close();
        this.onFastTravelCb(id);
      });
    });
  }
}
