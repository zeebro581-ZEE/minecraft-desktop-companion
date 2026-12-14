import { Stage } from './core/Stage.js';
import { Loop } from './core/Loop.js';
import { ScreenSpace } from './core/ScreenSpace.js';
import { connectSettings } from './core/Settings.js';
import { MOBS, createMob, disposeMob } from './mobs/index.js';
import { Character } from './character/Character.js';
import { ACTIONS } from './character/states.js';
import { PointerDirector } from './interaction/PointerDirector.js';
import { MobMenu } from './interaction/MobMenu.js';
import { Bubble } from './interaction/Bubble.js';

const host = window.mobHost ?? null;
const { settings, save } = await connectSettings();

const stage = new Stage(document.getElementById('app'));
const screen = new ScreenSpace(stage);

let mobName = MOBS[settings.mob] ? settings.mob : 'bee';
const character = new Character({ mob: createMob(mobName), scene: stage.scene, settings });
stage.scene.add(character.mob.root);
const menu = new MobMenu({ settings, save, host });
const bubble = new Bubble({ onCopy: (text) => host?.copyText?.(text) });
const director = new PointerDirector({ character, screen, host, canvas: stage.renderer.domElement, menu, bubble });

/** Swap the pet's body in place; the character keeps its position, mood and state. */
function applyMob(name) {
  if (!MOBS[name] || name === mobName) return;
  const previous = character.mob;
  const next = createMob(name);
  stage.scene.remove(previous.root);
  disposeMob(previous);
  stage.scene.add(next.root);
  character.setMob(next);
  mobName = name;
  character.trigger('idle', {}, true);
}

function updatePlacement() {
  const scale = screen.scaleForPixels(settings.petSize);
  const [minX, maxX] = screen.movementRange(scale);
  const floorY = screen.floorY(scale);
  const screenH = Math.max(window.screen.availHeight || 0, stage.height);
  const maxLift = Math.max(0, (screenH - 24) / screen.pixelsPerUnit - character.mob.height * scale);
  character.setPlacement({ scale, floorY, minX, maxX, maxLift, halfWidth: screen.halfWidth, halfHeight: screen.halfHeight });
  stage.setFocus(character.loco.x, floorY, scale);
  stage.setShadowStrength(1 - character.lift / (1.2 * scale));

  if (bubble.isOpen) {
    const px = (character.loco.x / (2 * screen.halfWidth) + 0.5) * stage.width;
    const topWorldY = floorY + character.lift + character.mob.height * scale;
    const py = (0.5 - topWorldY / (2 * screen.halfHeight)) * stage.height;
    bubble.place(px, py);
  }
}

const loop = new Loop((dt, t) => {
  if (settings.mob !== mobName) applyMob(settings.mob);
  updatePlacement();
  director.update(dt);
  character.update(dt, t);
  stage.render();
});
loop.start();

character.fsm.listeners.add((name) => host?.reportState(name));

host?.onBubble(({ state, text }) => {
  if (state === 'thinking') bubble.thinking();
  else if (state === 'said') bubble.say(text);
  else if (state === 'failed') bubble.failed(text);
});

host?.onCommand(({ type, name, surprised, active }) => {
  if (type === 'focus') {
    character.focusMode = active;
    menu.setFocus({ active, minutesLeft: active ? menu.focus.lengths[0] : 0 });
    if (active) character.trigger('idle', {}, true);
    return;
  }
  if (type === 'trigger' && name === 'wake' && surprised) {
    character.trigger('surprised', { then: 'wake' }, true);
  } else if (type === 'trigger' && name === 'wake') {
    character.trigger('wake', {}, true);
  } else if (type === 'trigger' && ACTIONS.includes(name)) {
    character.trigger(name, { then: 'idle' }, true);
  }
});

// Browser fallback (npx vite): number keys trigger moods.
if (!host) {
  window.addEventListener('keydown', (e) => {
    if (e.target instanceof HTMLInputElement) return;
    const key = e.key.toLowerCase();
    if (/^[0-9]$/.test(key) && ACTIONS[Number(key)]) character.trigger(ACTIONS[Number(key)], { then: 'idle' }, true);
  });
}

window.mob = { stage, character, director, menu, bubble, settings, screen, loop, get pet() { return character.mob; } };
