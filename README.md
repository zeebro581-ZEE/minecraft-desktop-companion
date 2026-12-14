# Minecraft Desktop Companion 🐝

A little piece of Minecraft on your Windows desktop — cute, interactive, and actually useful.

Originally based on [minecraft_pet_v2](https://github.com/gprem09/minecraft_pet_v2) by **gprem09**, a macOS desktop pet project, this version has been ported to Windows and enhanced with AI-powered features, productivity tools, customization, and keyboard shortcuts.

## ✨ Features

- 🪟 **Windows Support** — Ported from macOS to Windows.
- 🐝 **Two Minecraft Mobs** — Choose between an Axolotl and a Bee.
- 🧠 **AI-Powered Summarization** — Let your pet summarize copied text.
- 💭 **Thinking Animation** — Watch your pet think while processing your text.
- 🎨 **Customization** — Personalize your desktop companion.
- 🐾 **Autonomous Movement** — Watch your pet freely roam around your screen.
- ❤️ **Interactive Reactions** — Enjoy playful animations and behaviours.
- 🎯 **Focus Mode** — Minimize distractions while working or studying.
- 👻 **Summon & Despawn** — Show or hide your pet instantly.

## 📦 Getting Started

Requires [Node.js](https://nodejs.org) 18 or newer.

```bash
npm install
npm start
```

If `npm install` mentions install scripts that were not run, Electron's binary was skipped —
allow it and try again:

```bash
npm install-scripts approve electron esbuild
```

`npm run dev` starts the Vite dev server with hot reload, and `npm run icons` regenerates the
tray icons.

## 🧠 How AI Summarization Works

1. Select and copy any text using `Ctrl + C`.
2. Press `Ctrl + Shift + Space`.
3. Your desktop pet enters its thinking animation.
4. The pet generates and displays a summary of your copied text.

Perfect for studying, researching, reading long articles, or quickly understanding complicated information without switching applications.

It does more than summarize: left on **Whatever fits**, the pet explains code, translates
anything that is not in English, drafts a reply to a message, or answers a question. Pin it to
one job with **What it does with it** in the tray menu.

### Giving your pet a brain

The AI features need a model. Pick either:

- **Local model (free, private)** — install [Ollama](https://ollama.com) and pull a model. The
  pet finds it on `127.0.0.1:11434` by itself and nothing leaves your computer.

  ```powershell
  winget install --id Ollama.Ollama -e
  ollama pull llama3.2:3b
  ```

  With more than one model installed, **Local model** appears in the tray to choose between
  them. Size matters: `llama3.2:3b` answers well, while `llama3.2:1b` is quicker but ignores
  instructions and sometimes answers with nothing at all.

- **Claude API key** — tray → *Add a Claude API key…*. Faster and far more capable. The key is
  encrypted with your Windows account and never leaves the main process, so the pet's page —
  which is sandboxed — can never read it. `ANTHROPIC_API_KEY` works too.

Either way, only what you copied is ever sent, and only when you press the shortcut. The pet
never reads your screen and nothing runs in the background.

## ⌨️ Keyboard Shortcuts

| Shortcut | Action |
|---|---|
| `Ctrl + Shift + P` | Summon or despawn your pet |
| `Ctrl + Shift + Space` | Summarize copied text |

If another app already owns one of these, the pet falls back to `Ctrl + Alt + …` and prints
which shortcut it took on startup.

## 🎛️ Using Your Pet

**Right-click the pet** for its settings panel — mob, size, whether it wanders, how long it
waits before appearing, whether it sleeps when idle, and whether it starts with the computer.
Each row shows its current value, and clicking steps to the next one.

Hover the pet to pick it up, drag and flick it to throw it, and click it a few times to pet it.

**Appearing on its own.** By default the pet stays out of sight and comes out after 5 minutes
with no keyboard or mouse, then stays out until you hide it from its menu or the tray. Set
**Comes out when idle → Never** to keep it on screen permanently.

**Focus Mode.** Start a 25- or 50-minute block from the pet's panel or the tray. It settles
down beside you, stops wandering and emoting, and celebrates when the block is finished. The
tray counts how many you have completed today. Stopping early costs nothing.

## 🚀 What's New?

Unlike the original macOS project, which primarily focused on desktop animations, this enhanced Windows version combines the charm of Minecraft mobs with practical AI-powered productivity features.

More than just a desktop pet — a tiny companion that helps you work smarter.

### Under the hood

The 3D pet itself is unchanged; the Windows work is all in the Electron shell:

- **Hit testing.** macOS forwards mouse moves through a click-through window; Windows does not,
  so the pet could not be hovered, picked up or petted at all. The main process now tracks the
  cursor and reports it to the page.
- **Window size.** Resizing a transparent window mid-drag flickers under DWM, so on Windows the
  window simply covers the whole work area.
- **Tray icon.** A macOS template icon is invisible in the Windows notification area, so the
  project generates a colour `tray.ico` as well. Left-clicking the tray icon opens the menu.
- **Idle detection.** The pet uses the Windows idle clock, which counts keyboard as well as
  mouse. Some machines run software that pokes that clock constantly — macro tools, RGB and
  wallpaper utilities — leaving it stuck at zero for ever. When that is detected, the pet falls
  back to the mouse sitting still.

## 👨‍💻 Developer

Windows port, AI integration, feature development, and enhancements by **Zeeshan Ahamad**.

## 🤝 Credits

- **gprem09** — Original macOS desktop pet project.
- **Mojang Studios** — Minecraft and its character designs.

[Original GitHub Repository](https://github.com/gprem09/minecraft_pet_v2)

This is an unofficial fan-made project and is not affiliated with Mojang or Microsoft.

## 📄 License

MIT, as the original is — see [LICENSE](LICENSE). Copyright on the original work stays with its
authors.

## ⭐ Support

If you enjoy this project, consider giving it a star!
