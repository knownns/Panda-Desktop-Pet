# PANDA DESKTOP PET

A living, customizable 3D panda companion for Windows 11. The panda drops onto your desktop from the top of the screen, bounces, rolls, stands up and starts exploring — staying above Chrome, Discord, Steam, VS Code, File Explorer and every other ordinary window, while leaving the rest of your desktop fully clickable.

![Home](docs/screenshots/en-home.png)

## Features

| Area | What you get |
| --- | --- |
| **Desktop overlay** | Transparent, borderless, always-on-top window. Click-through everywhere except the panda itself (per-pixel ray-cast hit testing). Multi-monitor roaming, mixed DPI, hides automatically during full-screen games and presentations. |
| **3D character** | Real-time WebGL (three.js) panda with a 16-bone skeleton, per-region fur materials (sheen + fur bump map), eyelids, gaze-tracking eyes, mouth shapes and floating effects (hearts, stars, Z's). |
| **Animation engine** | 20 skeletal clips with cross-fading plus procedural layers (breathing, blinking, head look-at, eye tracking). |
| **Physics** | Gravity, ground and screen-edge collision, jump velocity, acceleration/deceleration, rolling rotation from travel distance, bounces, throw-on-release after dragging. |
| **Behaviour** | State machine with Calm / Normal / Playful presets. Disabled animations are never triggered automatically. |
| **Mouse interaction** | Eyes and head follow the cursor, surprise when the cursor rushes in, click reaction, double-click backflip + celebration, drag & throw, right-click menu. |
| **Customization Studio** | 8 colour regions (main fur, secondary fur, eyes, nose, paws, ears, belly, overall theme) with colour picker, HEX, RGB, palettes, live preview, 6 presets (Classic, Snow, Dark, Cream, Pastel, Custom), size, 13 accessories (collars, hats, glasses, scarves, bow, flower, bamboo). |
| **Animation Control Center** | Searchable, categorized list with enable/disable, autonomous toggle, frequency slider, in-window preview and "play on desktop" for every animation. Select All / Deselect All. |
| **Languages** | Azerbaijani (default), Turkish, Russian, English. Chosen on first launch, switchable instantly in Settings. |
| **AI companion (Ollama)** | Free local AI chat with streaming replies, permanent name & identity (first-time naming, identity guard), New Chat + history, long-term memory, commands and context-aware animations in AZ/TR/RU/EN, offline fallback. |
| **Living systems** | Simulated mood, friendship levels, Panda Journal, proactive conversation (quiet hours, Do Not Disturb, daily cap), Balanced / Autonomous / Interactive modes, music dance, hunger & bamboo, walking on window tops, cursor chase & carry. |
| **Koala friend** | Koko the koala in its own overlay: races, tag, pillow fights and hugs with the panda. |
| **Focus & fun** | Pomodoro focus timer, water / eye / stretch / custom reminders, four mini games with records. |
| **System** | Tray icon & menu, keeps running when the Control Center is closed, start with Windows, FPS limit, render quality, power-saving while resting, notifications, reset. |

## Screenshots

| Customize | Animations | Behaviour |
| --- | --- | --- |
| ![](docs/screenshots/en-customize-dark.png) | ![](docs/screenshots/en-animations.png) | ![](docs/screenshots/en-behaviour.png) |

| Onboarding (AZ) | Settings (RU) | Desktop pet |
| --- | --- | --- |
| ![](docs/screenshots/00-onboarding-az.png) | ![](docs/screenshots/ru-settings.png) | ![](docs/screenshots/pet-custom.png) |

## Install (Windows 10/11, x64)

The installer is in the [`release`](release) folder (two parts — joining instructions are there).

1. Run `PandaDesktopPet-Setup-1.2.0.exe`.
2. Choose the installer language and folder (installs per-user, no administrator rights needed).
3. Keep **Desktop shortcut** ticked and finish — the panda starts immediately.

Windows SmartScreen may warn because the executable is not code-signed: choose **More info → Run anyway**.

### Using it

* **Drag** the panda anywhere and let go — it falls and lands with physics.
* **Click** it for a happy reaction, **double-click** for a backflip and celebration, **right-click** for a quick menu.
* Close the Control Center and the panda keeps living in the **system tray** (right-click the tray icon for Show / Hide / Pause / Resume / Settings / Exit).
* Settings are stored in `%APPDATA%\PANDA DESKTOP PET\settings.json`.

### AI conversation (optional)

1. Install Ollama from https://ollama.com/download.
2. Download a model once, e.g. `ollama pull qwen2.5:3b` (good with Azerbaijani, Turkish and Russian).
3. Open **Settings → AI · Ollama**; the status turns *Ready*. Without Ollama the panda still follows commands such as “jump” or “dance”.

## Build from source

Requirements: Node.js 20+ (22 recommended), npm. Windows builds can be produced on Windows or Linux.

```bash
npm install
npm start                 # run in development
npm test                  # unit tests (Node test runner)
npm run test:e2e          # end-to-end test of the real app (Linux CI: xvfb-run -a npm run test:e2e)
npm run dist:win          # dist/PandaDesktopPet-Portable-1.2.0.exe + dist/PandaDesktopPet-Setup-1.2.0.exe
```

`dist:win` packages the app with electron-builder (icon and version info are embedded with `resedit`, so no Wine is needed) and then compiles `installer/installer.nsi` with NSIS (`makensis`). Set `MAKENSIS` to a custom `makensis` path if needed.

Environment variables (development/testing only): `PANDA_USER_DATA` (alternate settings folder), `PANDA_TEST=1` (test hooks + software WebGL), `PANDA_SOFTWARE_GL=1` (force SwiftShader WebGL on machines without a GPU).

## Architecture

```
src/
  main/           Electron main process
    main.js         windows, tray, IPC, cursor feed, topmost keeper, autostart
    store.js        validated, atomic JSON settings store
    defaults.js     default settings built from the shared catalog
    fullscreen.js   full-screen app detection (shell32 SHQueryUserNotificationState via koffi)
    i18n.js         translations for tray, menus, notifications, dialogs
  preload/        contextBridge API (context isolation + sandbox)
  shared/         catalog.json — animations, presets, palettes, accessories
  locales/        az.json, tr.json, ru.json, en.json
  renderer/
    core/         panda-model (rig + materials + accessories), clips (skeletal poses),
                  animator (cross-fades + procedural layers), physics, behaviour (state machine), stage
    pet/          transparent overlay window: input, click-through hit testing, render loop
    control/      Control Center UI (home, customize, animations, behaviour, settings, about)
installer/        NSIS installer script
scripts/          icon generation, afterPack resource editing, installer build
test/             unit tests and the end-to-end smoke test
```

Design notes:

* The overlay is a small transparent window that moves with the panda instead of a full-screen layer, so the rest of the desktop is never covered and the GPU only composites a few hundred pixels.
* While the cursor is outside the panda's silhouette the window ignores mouse events (`setIgnoreMouseEvents(true, { forward: true })`); a ray-cast against the 3D meshes switches it to interactive only when you actually point at the panda.
* The render loop is capped by the FPS limit, drops to 20–30 FPS while the panda rests, and stops completely when paused, hidden or a full-screen application is running.

## Tests

* `npm test` — 20 unit tests: localization completeness (identical keys, placeholders) in all four languages, settings validation/persistence/corruption recovery, physics (gravity, bounce, walls, acceleration, multi-monitor roaming, rolling), behaviour (weights, presets, disabled animations never chosen, autonomous toggle, reactions).
* `npm run test:e2e` — launches the real app and checks onboarding, the startup sequence, all pages, customization changing the rendered 3D materials, animation enable/disable enforcement, search, previews, presets, click/double-click, live language switching, pause/hide, and persistence. Screenshots are written to `test/e2e/out/`.

## Licence

MIT — see [LICENSE](LICENSE).
