import { MOBS, MOB_NAMES } from '../mobs/index.js';
import { IDLE_APPEAR_CHOICES, IDLE_SLEEP_CHOICES, SIZE_CHOICES } from '../core/Settings.js';

const MARGIN_PX = 8;
const OFFSET_PX = 14;

const mobChoices = () => MOB_NAMES.map((name) => ({ label: MOBS[name].label, value: name }));
const onOff = [
  { label: 'On', value: true },
  { label: 'Off', value: false },
];

/** The next value in a list of choices, wrapping round; falls back to the first one. */
function cycle(choices, current) {
  const i = choices.findIndex((c) => c.value === current);
  return choices[(i + 1) % choices.length].value;
}

const labelFor = (choices, current) => choices.find((c) => c.value === current)?.label ?? String(current);

/**
 * The pet's own settings panel, opened by right-clicking it. Every row shows what the setting
 * is now; clicking the row steps to the next value, so the panel stays one column wide and
 * needs no submenus.
 */
export class MobMenu {
  constructor({ settings, save, host = null, parent = document.body }) {
    this.settings = settings;
    this.save = save;
    this.host = host;
    this.isOpen = false;

    this.rows = [
      { key: 'mob', label: 'Mob', choices: mobChoices() },
      { key: 'petSize', label: 'Size', choices: SIZE_CHOICES },
      { key: 'autoWalk', label: 'Wanders around', choices: onOff },
      { key: 'idleAppearMin', label: 'Comes out when idle', choices: IDLE_APPEAR_CHOICES, hostOnly: true },
      { key: 'idleSleepMin', label: 'Sleeps when idle', choices: IDLE_SLEEP_CHOICES },
      { key: 'openAtLogin', label: 'Starts with the computer', choices: onOff, hostOnly: true },
    ].filter((row) => !row.hostOnly || host);

    this.el = document.createElement('div');
    this.el.className = 'mob-menu';
    this.focus = { active: false, minutesLeft: 0, lengths: [25, 50] };

    this.el.innerHTML = `
      ${this.rows
        .map(
          (row) => `
        <button type="button" class="mob-menu__row" data-key="${row.key}">
          <span>${row.label}</span>
          <span class="mob-menu__value"></span>
        </button>`,
        )
        .join('')}
      <div class="mob-menu__sep"></div>
      <button type="button" class="mob-menu__row mob-menu__focus">
        <span>Focus session</span>
        <span class="mob-menu__value"></span>
      </button>
      <div class="mob-menu__sep"></div>
      <button type="button" class="mob-menu__row mob-menu__hide">
        <span>Hide pet</span>
        <span class="mob-menu__value mob-menu__hint"></span>
      </button>
    `;

    for (const row of this.rows) {
      const button = this.el.querySelector(`[data-key="${row.key}"]`);
      row.value = button.querySelector('.mob-menu__value');
      // The panel stays open so several settings can be stepped through in one go.
      button.addEventListener('click', () => {
        this.save({ [row.key]: cycle(row.choices, this.settings[row.key]) });
        this.#refresh();
      });
    }

    const focusRow = this.el.querySelector('.mob-menu__focus');
    this.focusValue = focusRow.querySelector('.mob-menu__value');
    focusRow.addEventListener('click', () => {
      if (this.focus.active) host?.stopFocus?.();
      else host?.startFocus?.(this.focus.lengths[0]);
      this.close();
    });
    if (!host?.startFocus) {
      focusRow.style.display = 'none';
      focusRow.nextElementSibling?.remove();
    }

    const hide = this.el.querySelector('.mob-menu__hide');
    this.hint = this.el.querySelector('.mob-menu__hint');
    hide.addEventListener('click', () => {
      this.close();
      this.host?.hidePet?.();
    });
    // Nothing to hide when the page runs in a plain browser.
    if (!host?.hidePet) hide.style.display = 'none';

    window.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') this.close();
    });
    parent.appendChild(this.el);

    // Tells people how to get the pet back once it is hidden.
    host?.getShowShortcut?.().then((accelerator) => {
      if (accelerator) this.hint.textContent = accelerator;
    });
    host?.getFocusState?.().then((state) => this.setFocus(state));
  }

  contains(node) {
    return this.el.contains(node);
  }

  /** Told by the page when the main process starts or ends a block, so the row stays honest. */
  setFocus(state) {
    Object.assign(this.focus, state);
    if (this.isOpen) this.#refresh();
  }

  #focusLabel() {
    const done = this.settings.focusDay === new Date().toISOString().slice(0, 10) ? this.settings.focusDone : 0;
    if (this.focus.active) return `${this.focus.minutesLeft} min left — stop`;
    return done > 0 ? `Start ${this.focus.lengths[0]} min · ${done} done today` : `Start ${this.focus.lengths[0]} min`;
  }

  #refresh() {
    for (const row of this.rows) row.value.textContent = labelFor(row.choices, this.settings[row.key]);
    if (this.focusValue) this.focusValue.textContent = this.#focusLabel();
  }

  open(px, py) {
    this.#refresh();
    this.isOpen = true;
    this.el.classList.add('open');
    // Sit to the right of the cursor, vertically centred on it, kept inside the window.
    const { offsetWidth: w, offsetHeight: h } = this.el;
    const x = Math.max(MARGIN_PX, Math.min(px + OFFSET_PX, window.innerWidth - w - MARGIN_PX));
    const y = Math.max(MARGIN_PX, Math.min(py - h / 2, window.innerHeight - h - MARGIN_PX));
    this.el.style.left = `${x}px`;
    this.el.style.top = `${y}px`;
  }

  close() {
    if (!this.isOpen) return;
    this.isOpen = false;
    this.el.classList.remove('open');
  }
}
