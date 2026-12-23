export interface InputSnapshot {
  moveX: number; // -1..1 (right positive)
  moveZ: number; // -1..1 (forward positive)
  lookDeltaX: number;
  lookDeltaY: number;
  jumpPressed: boolean;
  jumpHeld: boolean;
  dashPressed: boolean;
  slidePressed: boolean;
  slideHeld: boolean;
  grapplePressed?: boolean;
  mapPressed?: boolean;
  respawnPressed: boolean;
  pausePressed: boolean;
}

export class InputManager {
  private readonly canvas: HTMLCanvasElement;
  private keys = new Set<string>();
  private jumpQueued = false;
  private dashQueued = false;
  private slideQueued = false;
  private grappleQueued = false;
  private mapQueued = false;
  private respawnQueued = false;
  private pauseQueued = false;

  private mouseDeltaX = 0;
  private mouseDeltaY = 0;
  private pointerLocked = false;
  private pointerLockEnabled = false;

  private sensitivity = 1.0;
  private invertY = false;

  // Gamepad previous frame button states for edge detection
  private prevGpJump = false;
  private prevGpDash = false;
  private prevGpSlide = false;
  private prevGpMap = false;
  private prevGpPause = false;
  private prevGpRespawn = false;

  private onPointerLockChangeCb?: (locked: boolean) => void;
  private onUserGestureCb?: () => void;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    this.bindEvents();
  }

  public setCallbacks(opts: {
    onPointerLockChange?: (locked: boolean) => void;
    onUserGesture?: () => void;
  }): void {
    this.onPointerLockChangeCb = opts.onPointerLockChange;
    this.onUserGestureCb = opts.onUserGesture;
  }

  public setSensitivity(value: number): void {
    this.sensitivity = value;
  }

  public setInvertY(invert: boolean): void {
    this.invertY = invert;
  }

  public setPointerLockEnabled(enabled: boolean): void {
    this.pointerLockEnabled = enabled;
    if (!enabled && document.pointerLockElement === this.canvas) {
      document.exitPointerLock();
    }
  }

  public isPointerLocked(): boolean {
    return this.pointerLocked;
  }

  public requestPointerLock(): void {
    if (!this.pointerLockEnabled) return;
    if (document.pointerLockElement !== this.canvas && this.canvas.requestPointerLock) {
      try {
        const res = this.canvas.requestPointerLock() as unknown as Promise<void> | undefined;
        if (res && typeof res.catch === 'function') {
          res.catch(() => {
            // Ignored when user cancels or browser rejects outside gesture
          });
        }
      } catch {
        // Ignore in headless/non-interactive contexts
      }
    }
  }

  public releasePointerLock(): void {
    if (document.pointerLockElement) {
      document.exitPointerLock();
    }
  }

  public clearTransient(): void {
    this.jumpQueued = false;
    this.dashQueued = false;
    this.slideQueued = false;
    this.grappleQueued = false;
    this.mapQueued = false;
    this.respawnQueued = false;
    this.pauseQueued = false;
    this.mouseDeltaX = 0;
    this.mouseDeltaY = 0;
  }

  private bindEvents(): void {
    window.addEventListener('keydown', (e) => {
      this.onUserGestureCb?.();
      if (['Space', 'Tab', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) {
        e.preventDefault();
      }
      if (!e.repeat) {
        if (e.code === 'Space') this.jumpQueued = true;
        if (e.code === 'ShiftLeft' || e.code === 'ShiftRight') this.dashQueued = true;
        if (e.code === 'KeyC' || e.code === 'ControlLeft' || e.code === 'ControlRight') {
          this.slideQueued = true;
        }
        if (e.code === 'KeyE') this.grappleQueued = true;
        if (e.code === 'KeyM' || e.code === 'Tab') this.mapQueued = true;
        if (e.code === 'KeyR') this.respawnQueued = true;
        if (e.code === 'Escape') this.pauseQueued = true;
      }
      this.keys.add(e.code);
    });

    window.addEventListener('keyup', (e) => {
      this.keys.delete(e.code);
    });

    window.addEventListener('blur', () => {
      this.keys.clear();
      this.clearTransient();
    });

    this.canvas.addEventListener('mousedown', (e) => {
      this.onUserGestureCb?.();
      if (this.pointerLockEnabled && !this.pointerLocked) {
        this.requestPointerLock();
      }
      if (e.button === 1 && this.pointerLockEnabled) {
        e.preventDefault();
        this.grappleQueued = true;
      }
      if (e.button === 2 && this.pointerLockEnabled) {
        this.dashQueued = true;
      }
    });

    this.canvas.addEventListener('contextmenu', (e) => {
      e.preventDefault();
    });

    document.addEventListener('mousemove', (e) => {
      if (this.pointerLocked) {
        const mx = Math.max(-180, Math.min(180, e.movementX));
        const my = Math.max(-180, Math.min(180, e.movementY));
        this.mouseDeltaX += mx;
        this.mouseDeltaY += my;
      }
    });

    document.addEventListener('pointerlockchange', () => {
      const nowLocked = document.pointerLockElement === this.canvas;
      const wasLocked = this.pointerLocked;
      this.pointerLocked = nowLocked;
      this.onPointerLockChangeCb?.(nowLocked);
      if (wasLocked && !nowLocked && this.pointerLockEnabled) {
        this.pauseQueued = true;
      }
    });
  }

  public poll(dt: number): InputSnapshot {
    let moveX = 0;
    let moveZ = 0;

    if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) moveX -= 1;
    if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) moveX += 1;
    if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) moveZ += 1;
    if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) moveZ -= 1;

    const baseSens = 0.0024 * this.sensitivity;
    let lookDeltaX = this.mouseDeltaX * baseSens;
    let lookDeltaY = this.mouseDeltaY * baseSens * (this.invertY ? -1 : 1);
    this.mouseDeltaX = 0;
    this.mouseDeltaY = 0;

    let jumpPressed = this.jumpQueued;
    let jumpHeld = this.keys.has('Space');
    let dashPressed = this.dashQueued;
    let slidePressed = this.slideQueued;
    let slideHeld =
      this.keys.has('KeyC') || this.keys.has('ControlLeft') || this.keys.has('ControlRight');
    let grapplePressed = this.grappleQueued;
    let mapPressed = this.mapQueued;
    let respawnPressed = this.respawnQueued;
    let pausePressed = this.pauseQueued;

    this.jumpQueued = false;
    this.dashQueued = false;
    this.slideQueued = false;
    this.grappleQueued = false;
    this.mapQueued = false;
    this.respawnQueued = false;
    this.pauseQueued = false;

    // Poll HTML5 Gamepad API
    const gamepads = navigator.getGamepads ? navigator.getGamepads() : [];
    for (let i = 0; i < gamepads.length; i++) {
      const gp = gamepads[i];
      if (!gp || !gp.connected) continue;

      const deadzone = (v: number): number => (Math.abs(v) < 0.16 ? 0 : (v - Math.sign(v) * 0.16) / 0.84);
      const lx = deadzone(gp.axes[0] ?? 0);
      const ly = deadzone(gp.axes[1] ?? 0);
      if (Math.hypot(lx, ly) > 0.01) {
        moveX += lx;
        moveZ -= ly;
      }

      const rx = deadzone(gp.axes[2] ?? 0);
      const ry = deadzone(gp.axes[3] ?? 0);
      const stickSpeed = 2.6 * this.sensitivity * dt;
      lookDeltaX += rx * stickSpeed;
      lookDeltaY += ry * stickSpeed * (this.invertY ? -1 : 1);

      const btn = (idx: number): boolean => Boolean(gp.buttons[idx]?.pressed);
      const gpJump = btn(0); // A / Cross
      const gpDash = btn(1) || btn(5) || btn(7); // B / RB / RT
      const gpSlide = btn(2) || btn(4) || btn(6); // X / LB / LT (also triggers Grapple when airborne!)
      const gpRespawn = btn(3); // Y / Triangle
      const gpMap = btn(8); // View / Back / Select
      const gpPause = btn(9); // Start / Options

      if (gpJump && !this.prevGpJump) jumpPressed = true;
      if (gpJump) jumpHeld = true;
      if (gpDash && !this.prevGpDash) dashPressed = true;
      if (gpSlide && !this.prevGpSlide) {
        slidePressed = true;
        grapplePressed = true;
      }
      if (gpSlide) slideHeld = true;
      if (gpRespawn && !this.prevGpRespawn) respawnPressed = true;
      if (gpMap && !this.prevGpMap) mapPressed = true;
      if (gpPause && !this.prevGpPause) pausePressed = true;

      this.prevGpJump = gpJump;
      this.prevGpDash = gpDash;
      this.prevGpSlide = gpSlide;
      this.prevGpRespawn = gpRespawn;
      this.prevGpMap = gpMap;
      this.prevGpPause = gpPause;
      break;
    }

    const moveLen = Math.hypot(moveX, moveZ);
    if (moveLen > 1) {
      moveX /= moveLen;
      moveZ /= moveLen;
    }

    return {
      moveX,
      moveZ,
      lookDeltaX,
      lookDeltaY,
      jumpPressed,
      jumpHeld,
      dashPressed,
      slidePressed,
      slideHeld,
      grapplePressed,
      mapPressed,
      respawnPressed,
      pausePressed,
    };
  }
}
