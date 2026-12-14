import fs from 'node:fs';
import path from 'node:path';
import { app } from 'electron';

export const SIZES = { small: 150, medium: 210, large: 290 };
export const MOBS = { bee: 'Bee', axolotl: 'Axolotl' };

export const IDLE_APPEAR = { never: 0, '2 min': 2, '5 min': 5, '15 min': 15, '30 min': 30 };

export const DEFAULTS = {
  mob: 'bee',
  petSize: SIZES.medium,
  autoWalk: true,
  walkSpeed: 1,
  idleSleepMin: 5,
  openAtLogin: false,
  // Minutes of no keyboard or mouse before the pet comes out on its own; 0 keeps it always on
  // screen. Once it is out it stays out until you hide it from its menu.
  idleAppearMin: 5,
  // How many focus blocks have been finished, and on which day, so the count resets itself.
  focusDone: 0,
  focusDay: '',
  // What the pet does with whatever you copied when you press the sidekick hotkey.
  clipboardAction: 'auto',
  // Which local model answers; empty means the smallest one installed.
  ollamaModel: '',
};

/** The lengths offered for a focus block, in minutes. */
export const FOCUS_LENGTHS = [25, 50];

const file = () => path.join(app.getPath('userData'), 'settings.json');

export function loadSettings() {
  let stored = {};
  try {
    stored = JSON.parse(fs.readFileSync(file(), 'utf8'));
  } catch {
    stored = {};
  }
  const settings = { ...DEFAULTS };
  for (const key of Object.keys(DEFAULTS)) if (key in stored) settings[key] = stored[key];
  return settings;
}

export function saveSettings(settings) {
  fs.mkdirSync(path.dirname(file()), { recursive: true });
  fs.writeFileSync(file(), JSON.stringify(settings, null, 2));
}
