# Minecraft Pet v2

A Minecraft mob that lives on your desktop. Runs on Windows 10/11 and macOS.

A Windows port of [gprem09/minecraft_pet_v2](https://github.com/gprem09/minecraft_pet_v2),
which was macOS only, with a few things added on top: it comes out when you go idle, has its
own settings panel, runs focus sessions, and can tell you about whatever you have copied.

```bash
npm install
npm start
```

## How it behaves

The mob stays off screen while you are using the computer. After **5 minutes with no
keyboard or mouse** it comes out along the bottom of the screen — and it stays out when you
come back. It only goes away when you tell it to: right-click it and choose **Hide pet**, or
pick **Hide pet** from the tray / menu-bar icon.

**Press Ctrl+Shift+P** (Cmd+Shift+P on macOS) to bring the mob out or put it away from
anywhere — handy when it is hidden and you want to show someone. The tray / menu-bar icon has
the same Show pet / Hide pet button. If another app already owns that shortcut, the mob falls
back to Ctrl+Alt+P then Ctrl+Shift+9 and prints which one it took on startup.

**Right-click the mob** for its settings panel: mob, size, whether it wanders, how long it
waits before coming out, whether it sleeps when idle, and whether it starts with the computer.
Each row shows its current value and clicking steps to the next one, so you can set it up
without leaving the pet. "Comes out when idle → Never" keeps it on screen all the time, which
is how the original behaved.

**Focus sessions.** Start a 25- or 50-minute block from the mob's panel or the tray and it
settles in beside you: it comes out if hidden, stops wandering about, and drops the dancing
and waving until the block is over, when it celebrates. The tray counts the blocks you have
finished today and the count resets itself overnight. Stopping early or ignoring it costs
nothing — there is no streak to break and nothing is taken away.

**Clipboard sidekick.** Copy anything, press **Ctrl+Shift+Space**, and the mob reads it out in
a speech bubble beside itself: it explains code, summarizes long text, translates anything not
in English, drafts a reply to a message, or answers a question — whichever fits. Pin it to one
job with **What it does with it** in the tray. The answer comes with a Copy button, and the mob
acts out how the answer went, so it perks up or droops as it speaks.

It needs a brain, and there are two ways to give it one:

* **A Claude API key** — tray → *Add a Claude API key…*. It is encrypted with your Windows
  account via Electron's `safeStorage` and kept out of the page entirely; every request is made
  from the main process, so the page (which is sandboxed) can never read it. `ANTHROPIC_API_KEY`
  in the environment also works. Uses `claude-haiku-5-5`, so a typical question costs a fraction
  of a cent.
* **A local model** — run [Ollama](https://ollama.com) and the mob finds it at
  `127.0.0.1:11434` by itself, using whichever model is installed. Nothing leaves the machine.
  Used automatically when no key is set.

  ```powershell
  winget install --id Ollama.Ollama -e
  ollama pull llama3.2:3b
  ```

  Install more than one and **Local model** appears in the tray to choose between them; with no
  choice made the smallest is used, since a sidekick that answers quickly beats one that answers
  cleverly. The first answer after a cold start is slow because the model has to be read off
  disk, and it is then kept in memory for ten minutes so follow-ups are quick.

  Size matters more than it looks. Measured on a laptop with no usable GPU, asking about a line
  of JavaScript: `llama3.2:3b` took 24s cold and 7-11s warm and answered well; `llama3.2:1b`
  took 7s cold and 2s warm but ignored instructions, drafted replies when asked to translate,
  and sometimes returned nothing at all. 1b is the fast one; 3b is the one that works. Anything
  smaller than about 3b is best pinned to a single job with **What it does with it** rather than
  left on "Whatever fits".

The tray shows which brain is answering. Only what you copied is ever sent, only when you press
the keys — the mob never reads your screen and nothing runs in the background.

Hover the mob to pick it up, drag and flick it to throw it, click it a few times to pet it.

`npm run dev` runs the Vite dev server with hot reload. `npm run icons` regenerates the
tray icons.

## Windows notes

* **Node 18 or newer.** Run the commands from PowerShell, Command Prompt or Git Bash.
* If `npm install` prints `packages have install scripts not yet covered by allowScripts`,
  Electron's binary was not downloaded. Allow it and re-run:

  ```bash
  npm install-scripts approve electron esbuild
  ```

* The window is click-through except where the mob is, so it never gets in the way of
  what is underneath it. It stays above normal windows but not above exclusive-fullscreen
  games.
* "Open at login" registers the current project folder; if you move the folder, toggle the
  setting off and on again.
* **Idle detection.** The mob uses Windows' own idle clock, which counts keyboard as well as
  mouse. Some machines run software that pokes that clock constantly — macro tools, RGB and
  wallpaper utilities, some gaming drivers — and then Windows reports "0 seconds idle" for
  ever and the mob would never come out. If that is detected, it falls back to the mouse
  sitting still (`idleSeconds` in `electron/main.js`). The same software is usually why a PC
  never sleeps or shows its screensaver.

## What differs from the macOS build

The renderer (three.js) is identical; the differences are all in the Electron shell:

* **Hit testing.** On macOS a click-through window still forwards mouse moves to the page.
  On Windows that forwarding never arrives, so the main process polls the cursor and sends
  its position to the page (`electron/main.js` → `trackCursor`, `src/interaction/PointerDirector.js`).
  Without this the mob could not be hovered, picked up or petted.
* **Window size.** macOS keeps a short strip along the bottom and grows it while the mob is
  carried. Windows composites transparent windows through DWM and resizing one mid-drag
  flickers, so there the window simply covers the whole work area.
* **Tray icon.** macOS uses a black template image; Windows and Linux get a colour bee
  (`assets/tray.ico`, `assets/tray.png`) because a template icon is invisible in the Windows
  notification area. Left-clicking the tray icon opens the menu too, not just right-clicking.
* **Always on top.** `screen-saver` level on Windows, `floating` on macOS.
* `npx` is `npx.cmd` on Windows and needs a shell, and stopping the dev server takes
  `taskkill /T` (`scripts/launch.mjs`).

## License

MIT, as the original is. See [LICENSE](LICENSE); the copyright on the original work stays with
its authors.
