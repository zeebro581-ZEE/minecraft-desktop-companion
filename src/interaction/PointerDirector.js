import * as THREE from 'three';

const SLEEPING = new Set(['sleep', 'sleepy']);
const AIRBORNE = new Set(['carried', 'drop']);
/** How much space around the pet counts as the cursor coming for it. */
const SETTLE_PAD_PX = 110;
/*
  These two must match electron/main.js, which decides when the window stops being click-through:
  GRAB_PAD_PX is its GRAB_MARGIN_PX, CLICK_PAD_PX its RELEASE_MARGIN_PX. If the window can be solid
  somewhere the page does not count as the pet, a click there does nothing at all — it neither moves
  the pet nor reaches whatever is behind the window.
*/
const GRAB_PAD_PX = 20;
const CLICK_PAD_PX = 44;
const DRAG_THRESHOLD_PX = 6;
const PET_WINDOW = 3;
const GAZE_DEPTH = 4;
const VELOCITY_WINDOW_MS = 80;
const MAX_THROW = 14;
/** How often the pet's box is repeated to the main process when it has not moved. */
const RECT_HEARTBEAT_MS = 500;
/** Release speed (world units/s, scale-relative) below which the pet just stays where you left it. */
const THROW_SPEED = 3.5;
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));

export class PointerDirector {
  constructor({ character, screen, host, canvas, menu = null, bubble = null }) {
    this.character = character;
    this.screen = screen;
    this.host = host;
    this.menu = menu;
    this.bubble = bubble;
    this.pointer = null;
    this.over = false;
    this.airborne = false;
    this.press = null;
    this.drag = null;
    this.capture = false;
    this.rectKey = '';
    this.rectSentAt = -Infinity;
    this.pets = [];
    this.attention = new THREE.Vector3();

    const target = canvas.ownerDocument;
    target.addEventListener('pointermove', (e) => this.#move(e));
    target.addEventListener('pointerdown', (e) => this.#down(e));
    target.addEventListener('pointerup', (e) => this.#up(e));
    target.addEventListener('pointercancel', (e) => this.#up(e));
    target.addEventListener('contextmenu', (e) => e.preventDefault());
    target.addEventListener('mouseleave', () => (this.pointer = null));
    target.addEventListener('mouseout', (e) => {
      if (!e.relatedTarget && !this.drag) this.pointer = null;
    });
    window.addEventListener('blur', () => this.#up());
    // The release can land outside the window, or be swallowed as the window flips back to
    // click-through. Without these a drag would never end, and the window would stay solid.
    window.addEventListener('pointerup', () => this.#up());
    window.addEventListener('pointercancel', () => this.#up());
    document.addEventListener('visibilitychange', () => { if (document.hidden) this.#up(); });

    // Windows: a click-through window never sees mouse moves, so the main process reports the
    // cursor instead. The two sources agree, so it is safe to have both running.
    host?.onCursor?.((p) => {
      if (p) this.#at(p.x, p.y);
      else if (!this.drag) this.pointer = null;
    });
  }

  /** Pointer in world x and height above the floor; both stay valid when the window grows upward during a drag. */
  #world(px, py) {
    return { x: this.screen.toWorldX(px), h: this.screen.heightAboveFloor(py, this.character.placement.floorY) };
  }

  /** `padPx` widens the box by that many screen pixels, in every direction. */
  #hits(w, padPx = 0) {
    const c = this.character;
    const { scale } = c.placement;
    const { halfWidth, height } = c.mob;
    const pad = padPx / this.screen.pixelsPerUnit;
    return (
      Math.abs(w.x - c.loco.x) < halfWidth * scale + pad &&
      w.h > c.lift - pad &&
      w.h < c.lift + height * scale + pad
    );
  }

  #move(e) {
    this.#at(e.clientX, e.clientY);
  }

  #at(px, py) {
    this.pointer = { x: px, y: py, t: performance.now() };
    const w = this.#world(px, py);
    if (this.press && !this.drag && Math.hypot(px - this.press.px, py - this.press.py) > DRAG_THRESHOLD_PX) this.#startDrag(w);
    if (this.drag) {
      const d = this.drag;
      const now = performance.now();
      d.x = w.x - d.offsetX;
      d.h = w.h - d.offsetH;
      d.t = now;
      d.history.push({ x: d.x, h: d.h, t: now });
      while (d.history.length > 2 && now - d.history[0].t > VELOCITY_WINDOW_MS) d.history.shift();
    }
  }

  /** Release velocity from the recent pointer trail, so a flick throws and a pause drops. */
  #releaseVelocity(d) {
    const now = performance.now();
    const recent = d.history.filter((p) => now - p.t <= VELOCITY_WINDOW_MS);
    const first = recent[0];
    const last = recent[recent.length - 1];
    if (!first || !last || last.t - first.t < 16 || now - last.t > 90) return { vx: 0, vy: 0 };
    const dt = (last.t - first.t) / 1000;
    const scale = this.character.placement.scale;
    const cap = MAX_THROW * scale;
    return {
      vx: THREE.MathUtils.clamp((last.x - first.x) / dt, -cap, cap),
      vy: THREE.MathUtils.clamp((last.h - first.h) / dt, -cap, cap),
    };
  }

  #down(e) {
    // Clicks on the speech bubble belong to its own buttons.
    if (this.bubble?.isOpen && this.bubble.contains(e.target)) return;
    const menu = this.menu;
    if (menu?.isOpen) {
      if (!menu.contains(e.target)) menu.close();
      return;
    }
    // Judge the press against the pointer's position right now. `over` is only refreshed once a
    // frame, so a click that arrives in the same breath as the pointer would be thrown away.
    const onPet = this.over || this.#hits(this.#world(e.clientX, e.clientY), CLICK_PAD_PX);
    if (e.button === 2) {
      if (onPet && !this.drag) this.menu?.open(e.clientX, e.clientY);
      return;
    }
    if (e.button !== 0 || !onPet) return;
    this.press = { px: e.clientX, py: e.clientY };
  }

  #startDrag(w) {
    const c = this.character;
    this.drag = { offsetX: w.x - c.loco.x, offsetH: w.h - c.lift, x: c.loco.x, h: c.lift, t: performance.now(), history: [] };
    c.carry = { vx: 0 };
    c.trigger('carried', {}, true);
  }

  #up() {
    const c = this.character;
    if (this.drag) {
      const { vx, vy } = this.#releaseVelocity(this.drag);
      const speed = Math.hypot(vx, vy) / c.placement.scale;
      if (speed < THROW_SPEED) {
        c.trigger('settle', { then: 'idle' }, true);
      } else {
        c.trigger('drop', { vx, vy, then: 'idle' }, true);
      }
      c.carry = null;
      this.drag = null;
    } else if (this.press) {
      this.#pet();
    }
    this.press = null;
  }

  #pet() {
    const c = this.character;
    const now = performance.now() / 1000;
    this.pets = this.pets.filter((t) => now - t < PET_WINDOW);
    this.pets.push(now);
    const count = this.pets.length;
    if (SLEEPING.has(c.stateName)) c.trigger('surprised', { then: 'wake' }, true);
    else if (count >= 6 && c.stateName !== 'dance') c.trigger('dance', { then: 'idle' }, true);
    else c.trigger('pet', { count, then: 'idle' }, true);
  }

  /** The pet's box in window pixels, for the main process's own hit testing. */
  #publishRect() {
    const c = this.character;
    const s = this.screen;
    const { scale, floorY } = c.placement;
    const half = c.mob.halfWidth * scale;
    const rect = {
      x1: s.toPixelX(c.loco.x - half),
      x2: s.toPixelX(c.loco.x + half),
      y1: s.toPixelY(c.lift + c.mob.height * scale, floorY),
      y2: s.toPixelY(c.lift, floorY),
    };
    // Repeat even when nothing moved: the main process reads the silence of a wedged page as a
    // reason to let every click through, so a still pet must keep saying it is still here.
    const key = `${rect.x1 | 0},${rect.y1 | 0},${rect.x2 | 0},${rect.y2 | 0}`;
    const now = performance.now();
    if (key === this.rectKey && now - this.rectSentAt < RECT_HEARTBEAT_MS) return;
    this.rectKey = key;
    this.rectSentAt = now;
    this.host?.setPetRect?.(rect);
  }

  update(dt) {
    const c = this.character;
    const w = this.pointer ? this.#world(this.pointer.x, this.pointer.y) : null;

    this.#publishRect();
    // While any of these is true the page needs every click, wherever it lands.
    const capture = !!this.drag || !!this.menu?.isOpen || !!this.bubble?.isOpen;
    if (capture !== this.capture) {
      this.capture = capture;
      this.host?.setPointerCapture?.(capture);
    }

    /*
      A wandering pet is a moving target: reach for it and it has already gone, which reads as
      the pet being unclickable. Once the cursor is close it settles and waits to be caught,
      which is both easier to hit and friendlier than being chased.
    */
    c.settling = !this.drag && !!w && this.#hits(w, SETTLE_PAD_PX);

    const over = capture || (!!w && this.#hits(w, GRAB_PAD_PX));
    if (over !== this.over) {
      this.over = over;
      this.host?.setPointerOver(over);
      document.body.classList.toggle('grab', over);
    }

    const airborne = !!this.drag || AIRBORNE.has(c.stateName) || c.lift > 0.03 || c.restLift > 0.03;
    if (airborne !== this.airborne) {
      this.airborne = airborne;
      this.host?.setExpanded(airborne);
    }

    if (this.drag) {
      const d = this.drag;
      const { minX, maxX } = c.placement;
      c.loco.x = c.loco.targetX = clamp(d.x, minX, maxX);
      c.loco.speed = 0;
      c.lift = Math.max(0, d.h);
      const trail = d.history;
      const a = trail[0];
      const b = trail[trail.length - 1];
      const vx = a && b && b.t > a.t ? ((b.x - a.x) / (b.t - a.t)) * 1000 : 0;
      c.carry.vx += (vx - c.carry.vx) * (1 - Math.exp(-8 * dt));
      c.attention = null;
      return;
    }

    if (w && c.stateName !== 'drop') {
      this.attention.set(w.x, c.placement.floorY + w.h, GAZE_DEPTH);
      c.attention = this.attention;
    } else c.attention = null;
  }
}
