import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { app, BrowserWindow, Menu, Tray, clipboard, globalShortcut, ipcMain, nativeImage, powerMonitor, screen } from 'electron';
import { FOCUS_LENGTHS, IDLE_APPEAR, MOBS, SIZES, loadSettings, saveSettings } from './settings.js';
import { CLIPBOARD_ACTIONS, askAboutClipboard, describeProvider, hasApiKey, ollamaModels, saveApiKey } from './ai.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DEV_URL = process.env.VITE_DEV_SERVER_URL;
const STRIP_HEIGHT_RATIO = 2.6;
const IDLE_POLL_MS = 2_000;
const ASLEEP = new Set(['sleep', 'sleepy']);

const IS_MAC = process.platform === 'darwin';
const IS_WIN = process.platform === 'win32';
const ASSETS = path.join(__dirname, '..', 'assets');

// Summon the pet from anywhere, for when it is hidden and you want to show it to someone.
// The first one that is free wins; registeredShortcut is what the UI tells people to press.
// The clipboard sidekick: copy something, press this, the pet reads it out.
const ASK_SHORTCUTS = IS_MAC
  ? ['Command+Shift+Space', 'Command+Alt+Space', 'Command+Shift+8']
  : ['Control+Shift+Space', 'Control+Alt+Space', 'Control+Shift+8'];
let askShortcut = null;
let asking = false;

const SHOW_SHORTCUTS = IS_MAC
  ? ['Command+Shift+P', 'Command+Alt+P', 'Command+Shift+9']
  : ['Control+Shift+P', 'Control+Alt+P', 'Control+Shift+9'];
let registeredShortcut = null;

// Electron names this folder after the app, so renaming the project would quietly start the pet
// on a fresh set of defaults and leave the real settings, and the saved API key, orphaned in the
// old one. Pin it to the name the pet was first released under.
app.setPath('userData', path.join(app.getPath('appData'), 'minecraft_pet_v2'));

const settings = loadSettings();
let win = null;
let tray = null;
let beeState = 'boot';
let idleSleeping = false;
let petVisible = false;
let lastCursorPoint = null;
let lastCursorMoveAt = Date.now();
let maxSystemIdleSeen = 0;
let systemIdleUsable = true;
let focusEndsAt = 0;
let focusTimer = null;
let focusGlow = null;
let focusTimerWin = null;
/** How far down the screen the glow's window reaches; the colour is gone before its foot. */
const GLOW_HEIGHT_RATIO = 0.56;
const TIMER_SIZE = { width: 220, height: 76 };
let lastTooltipMinutes = 0;
/** Long enough for the glow's fade-out to finish before its window goes. */
const GLOW_FADE_MS = 1200;
let setupWin = null;
let providerLabel = 'Not set up';
let localModels = [];
let expanded = false;
let quitting = false;

// Windows composites transparent windows through DWM; resizing one mid-drag flickers and can
// drop the alpha channel, so on Windows the window simply covers the whole work area and the
// "expand while carried" trick is not needed.
const RESIZES_WITH_STATE = !IS_WIN;

if (!app.requestSingleInstanceLock()) {
  console.log('Minecraft Mob is already running (check the tray / menu bar). Quitting this copy.');
  quitting = true;
  app.quit();
}

// A short strip along the bottom normally; the full work area while the bee is being carried or falling.
function stripBounds() {
  const { workArea } = screen.getPrimaryDisplay();
  const height =
    !RESIZES_WITH_STATE || expanded
      ? workArea.height
      : Math.min(workArea.height, Math.round(settings.petSize * STRIP_HEIGHT_RATIO));
  return { x: workArea.x, y: workArea.y + workArea.height - height, width: workArea.width, height };
}

function createWindow() {
  win = new BrowserWindow({
    ...stripBounds(),
    transparent: true,
    backgroundColor: '#00000000',
    frame: false,
    hasShadow: false,
    resizable: false,
    movable: false,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    focusable: false,
    skipTaskbar: true,
    alwaysOnTop: true,
    acceptFirstMouse: true,
    hiddenInMissionControl: true,
    thickFrame: false,
    roundedCorners: false,
    show: false,
    webPreferences: {
      // The pet reports where it is from its animation frames; Chromium would otherwise throttle
      // those to a crawl whenever the window is covered, and the pet would stop responding.
      backgroundThrottling: false,
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      sandbox: true,
    },
  });
  // 'screen-saver' keeps the pet above the taskbar and other topmost windows on Windows;
  // macOS uses the gentler 'floating' level.
  win.setAlwaysOnTop(true, IS_WIN ? 'screen-saver' : 'floating');
  if (!IS_WIN) win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  setClickThrough(true);
  // With "come out when idle" on, the pet waits off screen until the computer goes quiet.
  win.once('ready-to-show', () => {
    if (settings.idleAppearMin > 0) hidePet();
    else showPet();
  });
  win.on('closed', () => (win = null));

  if (DEV_URL) win.loadURL(DEV_URL);
  else win.loadFile(path.join(__dirname, '..', 'dist', 'index.html'));
}

const send = (channel, payload) => win?.webContents.send(channel, payload);
const command = (type, extra = {}) => send('command', { type, ...extra });

// --- Focus blocks -------------------------------------------------------------------------
// A quiet work session the pet sits through with you: it comes out, settles down, stops
// wandering about, and celebrates when the block is done. Nothing is ever taken away for
// stopping early or ignoring it.

const today = () => new Date().toISOString().slice(0, 10);
const focusActive = () => focusEndsAt > Date.now();
const focusMinutesLeft = () => Math.max(1, Math.ceil((focusEndsAt - Date.now()) / 60_000));

/** Finished blocks today, resetting on its own when the date rolls over. */
function focusDoneToday() {
  return settings.focusDay === today() ? settings.focusDone : 0;
}

/** Shared shape for the session's two overlays: seen, never touched, never focused. */
function overlayWindow(bounds) {
  const overlay = new BrowserWindow({
    ...bounds,
    frame: false,
    transparent: true,
    backgroundColor: '#00000000',
    resizable: false,
    movable: false,
    minimizable: false,
    maximizable: false,
    closable: false,
    focusable: false,
    skipTaskbar: true,
    hasShadow: false,
    thickFrame: false,
    roundedCorners: false,
    alwaysOnTop: true,
    show: false,
    webPreferences: { backgroundThrottling: false, contextIsolation: true, sandbox: true },
  });
  overlay.setIgnoreMouseEvents(true);
  overlay.setAlwaysOnTop(true, 'screen-saver');
  if (!IS_WIN) overlay.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  return overlay;
}

/**
 * The focus session's glow and timer, in two windows of their own.
 *
 * The glow covers only the top of the display, because that is the only part of it the colour
 * reaches; a transparent window the size of the whole screen has to be composited over the
 * desktop every frame whether or not anything is drawn in it, and that is not free. The timer
 * is a small window of its own near the foot of the screen.
 */
function openFocusGlow(endsAt, totalMs) {
  closeFocusGlow(true);
  const { bounds, workArea } = screen.getPrimaryDisplay();
  const query = { end: String(endsAt), total: String(totalMs) };

  focusGlow = overlayWindow({
    x: bounds.x,
    y: bounds.y,
    width: bounds.width,
    height: Math.round(bounds.height * GLOW_HEIGHT_RATIO),
  });
  focusGlow.loadFile(path.join(__dirname, 'focus-glow.html'), { query });

  focusTimerWin = overlayWindow({
    x: Math.round(bounds.x + (bounds.width - TIMER_SIZE.width) / 2),
    y: Math.round(workArea.y + workArea.height - TIMER_SIZE.height - 24),
    ...TIMER_SIZE,
  });
  focusTimerWin.loadFile(path.join(__dirname, 'focus-timer.html'), { query });

  for (const overlay of [focusGlow, focusTimerWin]) {
    overlay.once('ready-to-show', () => {
      if (!overlay.isDestroyed()) overlay.showInactive();
      // Put the pet back on top, so the bee is never lost behind its own glow.
      win?.setAlwaysOnTop(true, IS_WIN ? 'screen-saver' : 'floating');
    });
  }
}

/** Fades the overlays out before taking their windows away, unless they must go this instant. */
function closeFocusGlow(immediate = false) {
  const overlays = [focusGlow, focusTimerWin].filter((o) => o && !o.isDestroyed());
  focusGlow = null;
  focusTimerWin = null;
  for (const overlay of overlays) {
    if (immediate) {
      overlay.destroy();
      continue;
    }
    overlay.webContents.executeJavaScript('window.focusGlow?.end()').catch(() => {});
    setTimeout(() => !overlay.isDestroyed() && overlay.destroy(), GLOW_FADE_MS);
  }
}

function startFocus(minutes) {
  showPet();
  focusEndsAt = Date.now() + minutes * 60_000;
  openFocusGlow(focusEndsAt, minutes * 60_000);
  command('focus', { active: true });
  clearInterval(focusTimer);
  // Keeps the tray tooltip counting down and ends the block on time.
  // Checked often enough that the glow leaves when the clock says it should, not up to ten
  // seconds later; the tooltip is only rewritten when the minute it shows actually changes.
  focusTimer = setInterval(() => {
    if (!focusActive()) return finishFocus(true);
    const left = focusMinutesLeft();
    if (left !== lastTooltipMinutes) {
      lastTooltipMinutes = left;
      updateTrayTooltip();
    }
  }, 1000);
  updateTrayTooltip();
  buildTray();
}

/** `completed` is false when you stop the block yourself, which simply ends it. */
function finishFocus(completed) {
  if (!focusEndsAt) return;
  focusEndsAt = 0;
  clearInterval(focusTimer);
  focusTimer = null;
  closeFocusGlow();
  command('focus', { active: false });
  if (completed) {
    applySettings({ focusDay: today(), focusDone: focusDoneToday() + 1 });
    command('trigger', { name: 'dance' });
  } else {
    buildTray();
  }
  updateTrayTooltip();
}

/** Which brain is answering, shown in the tray; re-checked when things change. */
async function refreshProvider() {
  const { label } = await describeProvider(settings.ollamaModel);
  const models = hasApiKey() ? [] : await ollamaModels();
  const names = models.map((m) => m.name);
  if (label === providerLabel && String(names) === String(localModels)) return;
  providerLabel = label;
  localModels = names;
  buildTray();
}

function updateTrayTooltip() {
  if (!tray) return;
  tray.setToolTip(focusActive() ? `Minecraft Mob — focus, ${focusMinutesLeft()} min left` : 'Minecraft Mob');
}

/** Ctrl/Cmd+Shift+P brings the pet out (or puts it away) wherever you are. */
function registerShortcut(candidates, handler) {
  for (const accelerator of candidates) {
    try {
      if (globalShortcut.register(accelerator, handler)) return accelerator;
    } catch {
      // Another app owns it; try the next one.
    }
  }
  return null;
}

function registerShortcuts() {
  registeredShortcut = registerShortcut(SHOW_SHORTCUTS, () => (petVisible ? hidePet() : showPet()));
  askShortcut = registerShortcut(ASK_SHORTCUTS, askAboutClipboardNow);
  console.log(registeredShortcut ? `Press ${registeredShortcut} to show or hide the pet.` : 'No show/hide shortcut was free; use the tray icon.');
  console.log(askShortcut ? `Copy some text and press ${askShortcut} to ask the pet about it.` : 'No clipboard shortcut was free; use the tray menu.');
}

// --- Clipboard sidekick -------------------------------------------------------------------

/** Shows the pet, puts it in a thinking pose, and has it answer in its speech bubble. */
async function askAboutClipboardNow() {
  if (asking) return;
  asking = true;
  showPet();
  send('bubble', { state: 'thinking' });
  command('trigger', { name: 'curious' });
  try {
    const { text, emote } = await askAboutClipboard(settings.clipboardAction, settings.ollamaModel);
    send('bubble', { state: 'said', text });
    command('trigger', { name: emote });
  } catch (error) {
    const message =
      error.name === 'TimeoutError' || /abort|timeout/i.test(error.message)
        ? 'That took too long. A local model is slowest on its first answer — try again and it should be quick.'
        : error.message;
    send('bubble', { state: 'failed', text: message });
    command('trigger', { name: 'sad' });
  } finally {
    asking = false;
  }
}

function openKeySetup() {
  if (setupWin) {
    setupWin.focus();
    return;
  }
  setupWin = new BrowserWindow({
    width: 460,
    height: 320,
    resizable: false,
    minimizable: false,
    maximizable: false,
    title: 'Minecraft Mob — Claude API key',
    autoHideMenuBar: true,
    webPreferences: {
      // The pet reports where it is from its animation frames; Chromium would otherwise throttle
      // those to a crawl whenever the window is covered, and the pet would stop responding.
      preload: path.join(__dirname, 'setup-preload.cjs'), contextIsolation: true, sandbox: true },
  });
  setupWin.loadFile(path.join(__dirname, 'setup.html'));
  setupWin.on('closed', () => (setupWin = null));
}

/** The pet comes out on its own after an idle spell and only goes away when you hide it. */
function showPet() {
  if (!win || petVisible) return;
  petVisible = true;
  win.showInactive();
  buildTray();
}

function hidePet() {
  if (!win || !petVisible) return;
  petVisible = false;
  setClickThrough(true);
  win.hide();
  buildTray();
}

/** Click-through while the cursor is away from the pet, solid while it is on it. */
function setClickThrough(on) {
  clickThrough = on;
  // `forward` lets the page keep seeing mouse moves through a click-through window on macOS.
  // On Windows that forwarding never reaches the page, so there the main process tracks the
  // cursor itself (see trackCursor) and tells the page where it is.
  if (IS_WIN) win?.setIgnoreMouseEvents(on);
  else win?.setIgnoreMouseEvents(on, { forward: true });
}

const CURSOR_POLL_MS = 8;
/**
 * Grace around the pet: the window starts taking clicks a little before the cursor reaches the
 * pet and keeps taking them a little after it leaves, so a click thrown the moment you arrive is
 * not lost. Kept narrow, because inside it a click meant for the window behind is swallowed.
 */
/*
  These two must match GRAB_PAD_PX and CLICK_PAD_PX in src/interaction/PointerDirector.js. The
  window being solid where the page does not count the cursor as on the pet makes a band that
  swallows clicks whole: the pet ignores them and they never reach what is behind the window.
*/
const GRAB_MARGIN_PX = 20;
const RELEASE_MARGIN_PX = 44;
/** If the page stops reporting for this long, assume it is wedged and let every click through. */
const RECT_STALE_MS = 2000;

let lastCursor = '';
let petRect = null;
let petRectAt = 0;
let pageWantsEveryClick = false;
let clickThrough = true;

function withinPet(x, y, margin) {
  return (
    x >= petRect.x1 - margin && x <= petRect.x2 + margin &&
    y >= petRect.y1 - margin && y <= petRect.y2 + margin
  );
}

/** Is the cursor on the pet, judged here rather than by asking the page? */
function cursorOnPet(local) {
  if (!local || !petRect) return false;
  if (Date.now() - petRectAt > RECT_STALE_MS) return false;
  return withinPet(local.x, local.y, clickThrough ? GRAB_MARGIN_PX : RELEASE_MARGIN_PX);
}

/**
 * Windows only: the main process both feeds the page the cursor position and decides, from the
 * pet's last reported box, whether the window should take clicks.
 *
 * Asking the page instead costs a round trip through its animation frame — measured at 12ms
 * typically and 33ms at worst on this machine — and during that gap the pet looks grabbable
 * while every click falls through to whatever is behind it. Deciding here closes the gap, and
 * means a page that stalls can neither swallow the desktop's clicks nor refuse its own.
 */
function trackCursor() {
  if (!win || win.isDestroyed() || !win.isVisible()) return;
  const { x, y } = screen.getCursorScreenPoint();
  const b = win.getBounds();
  const inside = x >= b.x && x < b.x + b.width && y >= b.y && y < b.y + b.height;
  const point = inside ? { x: x - b.x, y: y - b.y } : null;

  const stale = Date.now() - petRectAt > RECT_STALE_MS;
  const solid = !stale && (pageWantsEveryClick || cursorOnPet(point));
  if (solid === clickThrough) setClickThrough(!solid);

  const key = point ? `${point.x},${point.y}` : '';
  if (key === lastCursor) return;
  lastCursor = key;
  send('cursor', point);
}

/** Run at login. On Windows an unpackaged run has to point the shortcut back at this project. */
function setOpenAtLogin(openAtLogin) {
  const options = { openAtLogin };
  if (IS_WIN) {
    options.path = process.execPath;
    options.args = app.isPackaged ? [] : [path.resolve(__dirname, '..')];
  }
  app.setLoginItemSettings(options);
}

function applySettings(patch) {
  const prevSize = settings.petSize;
  Object.assign(settings, patch);
  saveSettings(settings);
  if (settings.petSize !== prevSize) win?.setBounds(stripBounds());
  if ('openAtLogin' in patch) setOpenAtLogin(settings.openAtLogin);
  if ('ollamaModel' in patch) refreshProvider();
  if (patch.idleAppearMin === 0) showPet();
  send('settings', settings);
  buildTray();
}

/** A colour .ico on Windows (the tray is dark or light there, so a black template is invisible). */
function trayImage() {
  if (!IS_MAC) {
    for (const name of ['tray.ico', 'tray.png']) {
      const file = path.join(ASSETS, name);
      if (fs.existsSync(file)) {
        const image = nativeImage.createFromPath(file);
        if (!image.isEmpty()) return image;
      }
    }
  }
  const template = nativeImage.createFromPath(path.join(ASSETS, 'trayTemplate.png'));
  template.setTemplateImage(true);
  return template;
}

function buildTray() {
  if (!tray) {
    tray = new Tray(trayImage());
    tray.setToolTip('Minecraft Mob');
    // Windows shows a tray menu on right-click only; make left-click open it too.
    if (!IS_MAC) tray.on('click', () => tray.popUpContextMenu());
  }
  const asleep = ASLEEP.has(beeState);
  const radio = (label, key, value) => ({ label, type: 'radio', checked: settings[key] === value, click: () => applySettings({ [key]: value }) });

  tray.setContextMenu(Menu.buildFromTemplate([
    {
      label: petVisible ? 'Hide pet' : 'Show pet',
      accelerator: registeredShortcut ?? undefined,
      registerAccelerator: false,
      click: () => (petVisible ? hidePet() : showPet()),
    },
    { type: 'separator' },
    { label: asleep ? 'Wake up' : 'Go to sleep', enabled: petVisible, click: () => command('trigger', { name: asleep ? 'wake' : 'sleepy' }) },
    { label: 'Dance', click: () => command('trigger', { name: 'dance' }), enabled: petVisible && !asleep },
    { label: 'Wave', click: () => command('trigger', { name: 'wave' }), enabled: petVisible && !asleep },
    { type: 'separator' },
    focusActive()
      ? { label: `Focus — ${focusMinutesLeft()} min left, stop`, click: () => finishFocus(false) }
      : {
          label: 'Start a focus session',
          submenu: FOCUS_LENGTHS.map((min) => ({ label: `${min} minutes`, click: () => startFocus(min) })),
        },
    { label: `Focus blocks today: ${focusDoneToday()}`, enabled: false },
    { type: 'separator' },
    {
      label: 'Ask about what I copied',
      accelerator: askShortcut ?? undefined,
      registerAccelerator: false,
      click: askAboutClipboardNow,
    },
    {
      label: 'What it does with it',
      submenu: Object.entries(CLIPBOARD_ACTIONS).map(([key, label]) => radio(label, 'clipboardAction', key)),
    },
    { label: `Brain: ${providerLabel}`, enabled: false },
    ...(localModels.length > 1
      ? [{
          label: 'Local model',
          submenu: localModels.map((name) => radio(name, 'ollamaModel', name)),
        }]
      : []),
    { label: hasApiKey() ? 'Change Claude API key…' : 'Add a Claude API key…', click: openKeySetup },
    { type: 'separator' },
    { label: 'Wanders around', type: 'checkbox', checked: settings.autoWalk, click: (i) => applySettings({ autoWalk: i.checked }) },
    {
      label: 'Mob',
      submenu: Object.entries(MOBS).map(([key, label]) => radio(label, 'mob', key)),
    },
    {
      label: 'Size',
      submenu: Object.entries(SIZES).map(([name, px]) => radio(name[0].toUpperCase() + name.slice(1), 'petSize', px)),
    },
    {
      label: 'Come out when idle',
      submenu: Object.entries(IDLE_APPEAR).map(([label, min]) =>
        radio(min === 0 ? 'Never (always on screen)' : `After ${label}`, 'idleAppearMin', min)),
    },
    {
      label: 'Sleep when idle',
      submenu: [radio('Never', 'idleSleepMin', 0), radio('After 2 min', 'idleSleepMin', 2), radio('After 5 min', 'idleSleepMin', 5), radio('After 15 min', 'idleSleepMin', 15)],
    },
    { label: 'Open at login', type: 'checkbox', checked: settings.openAtLogin, click: (i) => applySettings({ openAtLogin: i.checked }) },
    { type: 'separator' },
    { label: 'Quit Minecraft Mob', click: () => app.quit() },
  ]));
}

/** Seconds the mouse has sat perfectly still, sampled once per poll. */
function mouseIdleSeconds() {
  const p = screen.getCursorScreenPoint();
  if (!lastCursorPoint || p.x !== lastCursorPoint.x || p.y !== lastCursorPoint.y) {
    lastCursorPoint = p;
    lastCursorMoveAt = Date.now();
  }
  return (Date.now() - lastCursorMoveAt) / 1000;
}

/**
 * Seconds since the last sign of life from the user.
 *
 * Normally that is the system idle clock, which counts keyboard as well as mouse. But plenty
 * of machines run something that pokes that clock several times a second — macro tools, RGB
 * and wallpaper apps, some gaming drivers — and then it reads zero for ever and the pet would
 * never come out. When we see that happen, fall back to the mouse sitting still.
 */
function idleSeconds() {
  const system = powerMonitor.getSystemIdleTime();
  const mouse = mouseIdleSeconds();
  maxSystemIdleSeen = Math.max(maxSystemIdleSeen, system);
  if (systemIdleUsable && mouse > 30 && maxSystemIdleSeen < 3) {
    systemIdleUsable = false;
    console.log('System idle time is stuck at zero on this machine; using mouse stillness instead.');
  }
  return systemIdleUsable ? system : Math.max(system, mouse);
}

function pollIdle() {
  const idle = idleSeconds();

  const appearAfter = settings.idleAppearMin * 60;
  if (appearAfter > 0) {
    // Comes out once the computer has been quiet for long enough, and stays out when you come
    // back: hiding it again is a deliberate choice from its menu or the tray.
    if (!petVisible && idle >= appearAfter) showPet();
    // Sleeping while it is only out during idle time would mean it is always asleep.
    return;
  }
  if (!petVisible) showPet();

  const limit = settings.idleSleepMin * 60;
  if (limit > 0 && !idleSleeping && idle >= limit) {
    idleSleeping = true;
    if (!ASLEEP.has(beeState)) command('trigger', { name: 'sleepy' });
  } else if (idleSleeping && idle < IDLE_POLL_MS / 1000) {
    idleSleeping = false;
    if (ASLEEP.has(beeState)) command('trigger', { name: 'wake', surprised: true });
  }
}

ipcMain.handle('settings:get', () => settings);
ipcMain.handle('shortcut:show', () => registeredShortcut);
ipcMain.handle('focus:state', () => ({ active: focusActive(), minutesLeft: focusActive() ? focusMinutesLeft() : 0, doneToday: focusDoneToday(), lengths: FOCUS_LENGTHS }));
ipcMain.on('focus:start', (_e, minutes) => startFocus(minutes));
ipcMain.on('focus:stop', () => finishFocus(false));
ipcMain.on('ai:ask', () => askAboutClipboardNow());
ipcMain.on('clipboard:write', (_e, text) => clipboard.writeText(String(text ?? '')));
ipcMain.on('ai:save-key', (_e, key) => {
  try {
    saveApiKey(key);
  } catch (error) {
    console.log(error.message);
  }
  setupWin?.close();
  refreshProvider();
});
ipcMain.on('ai:cancel-setup', () => setupWin?.close());
ipcMain.on('settings:set', (_e, patch) => applySettings(patch));
// macOS forwards mouse moves through a click-through window, so the page can decide there.
// On Windows trackCursor decides instead, from the box the page reports below.
ipcMain.on('pointer:over', (_e, over) => {
  if (!IS_WIN) setClickThrough(!over);
});
ipcMain.on('pet:rect', (_e, rect) => {
  petRect = rect;
  petRectAt = Date.now();
});
ipcMain.on('pointer:capture', (_e, on) => {
  pageWantsEveryClick = on;
});
ipcMain.on('window:expand', (_e, on) => {
  if (!RESIZES_WITH_STATE || on === expanded) return;
  expanded = on;
  win?.setBounds(stripBounds());
});
ipcMain.on('pet:hide', () => hidePet());
ipcMain.on('state', (_e, name) => {
  if (ASLEEP.has(name) !== ASLEEP.has(beeState)) {
    beeState = name;
    buildTray();
  } else beeState = name;
});

app.whenReady().then(() => {
  if (quitting) return;
  app.dock?.hide();
  createWindow();
  // Re-assert it on every start, rather than only when the checkbox is clicked. The registration
  // holds an absolute path, so moving the pet to another folder would otherwise leave Windows
  // launching the folder it used to live in, and the setting would still read as on.
  setOpenAtLogin(settings.openAtLogin);
  registerShortcuts();
  buildTray();
  setInterval(pollIdle, IDLE_POLL_MS);
  if (IS_WIN) setInterval(trackCursor, CURSOR_POLL_MS);
  refreshProvider();
  screen.on('display-metrics-changed', () => win?.setBounds(stripBounds()));
  screen.on('display-added', () => win?.setBounds(stripBounds()));
  screen.on('display-removed', () => win?.setBounds(stripBounds()));
});

// The pet has no windows of its own to go back to, so closing it quits on every platform.
app.on('window-all-closed', () => app.quit());
app.on('before-quit', () => {
  quitting = true;
  closeFocusGlow(true);
  globalShortcut.unregisterAll();
  tray?.destroy();
  tray = null;
});
// Launching a second copy is how you ask for the pet back.
app.on('second-instance', () => showPet());



