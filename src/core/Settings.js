// Mirrors electron/settings.js; used as a fallback when running in a plain browser (npx vite).

/** The choices the pet's own settings panel cycles through, in order. */
export const SIZE_CHOICES = [
  { label: 'Small', value: 150 },
  { label: 'Medium', value: 210 },
  { label: 'Large', value: 290 },
];

export const IDLE_APPEAR_CHOICES = [
  { label: 'Never (always out)', value: 0 },
  { label: 'After 2 min', value: 2 },
  { label: 'After 5 min', value: 5 },
  { label: 'After 15 min', value: 15 },
  { label: 'After 30 min', value: 30 },
];

export const IDLE_SLEEP_CHOICES = [
  { label: 'Never', value: 0 },
  { label: 'After 2 min', value: 2 },
  { label: 'After 5 min', value: 5 },
  { label: 'After 15 min', value: 15 },
];

export const DEFAULTS = {
  mob: 'bee',
  petSize: 210,
  autoWalk: true,
  walkSpeed: 1,
  idleSleepMin: 5,
  openAtLogin: false,
  idleAppearMin: 5,
};

const STORAGE_KEY = 'minecraft_mob.settings.v1';

/** Settings live in the Electron main process; in a browser they fall back to localStorage. */
export async function connectSettings() {
  const host = window.mobHost;
  const settings = { ...DEFAULTS };
  if (host) {
    Object.assign(settings, await host.getSettings());
    host.onSettings((next) => Object.assign(settings, next));
    return { settings, save: (patch) => host.setSettings(patch) };
  }
  try {
    Object.assign(settings, JSON.parse(localStorage.getItem(STORAGE_KEY)) ?? {});
  } catch {}
  return {
    settings,
    save: (patch) => {
      Object.assign(settings, patch);
      localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
    },
  };
}
