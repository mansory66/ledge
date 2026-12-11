# Contributing to Ledge

Thanks for your interest in improving **Ledge**!

Ledge is a GPL-3.0 Windows desktop widget built on top of [Pane](https://github.com/teyboxv1/pane-iphone-mirror-windows). If a fix improves the underlying iOS tunnel, Bonjour discovery, or HID handling itself, we also encourage opening an upstream PR to `teyboxv1/pane-iphone-mirror-windows`.

## High-Impact Areas (Good First Issues)

- **Multi-monitor edge docking:** Smoother edge detection and DPI transitions when dragging or tucking the widget across monitors with different scaling factors (`handset/widget.py`).
- **Flat 2D toggle:** An optional lightweight 2D borderless mode in the right-click menu for users who want zero perspective tilt while working (`handset/web/widget.js`).
- **Windows ↔ iOS clipboard helper:** Quick "Paste PC clipboard as keystrokes" or Shortcut integration for transferring text/URLs from Windows to iPhone (`handset/web/keys.js`).
- **Redistributable 3D device models:** Clean CC0 / CC-BY `.glb` meshes (under ~5 MB) for newer iPhone and iPad silhouettes (`handset/web/widget.js`).
- **Translations:** Keeping `README.md`, `README.ru.md`, and `README.zh-CN.md` in sync, or adding UI localization.

## Local Development Setup

Requirements: **Windows 10/11 (64-bit)**, **Python 3.11+**, **Node.js 20+**, and **Apple Mobile Device Support** (from the *Apple Devices* Store app or *iTunes*).

```powershell
py -3 -m venv .venv
.venv\Scripts\pip install -r requirements.txt
cd shell
npm install
cd ..
```

Run tests:

```powershell
.venv\Scripts\python -m unittest discover -s tests
```

## Architecture Overview

- `handset/server.py` — Loopback HTTP server (`127.0.0.1:8765`) serving the UI and proxying the device stream (`127.0.0.1:8766`).
- `handset/screen.py` & `handset/wifi.py` — `pymobiledevice3` USB/Wi‑Fi `RemotePairing` tunnel lifecycle and multi-adapter mDNS discovery.
- `handset/eld.py` — Windows `AAC-ELD` 48 kHz stereo decoder via PyAV/FFmpeg (`AVEldDecoder`).
- `handset/widget.py` — Win32 window controller (`ctypes`), monitor DPI geometry, silhouette hit-test regions (`SetWindowRgn`), proximity auto-slide, and tuck behavior.
- `shell/main.js` — Transparent, frameless `alwaysOnTop` Electron host window and first-run setup window (`--mode=setup`).
- `handset/web/widget.js` & `handset/web/stream.js` — `three.js` PBR renderer with wallpaper-driven studio lighting, per-material AgX tone mapping, GPU multi-tap frame downsampling, and Wi‑Fi burst frame pacing.

## Submitting Changes

1. Keep diffs focused and dependencies minimal.
2. Make sure any 3D assets or shaders you add have a GPL-3.0-compatible, redistributable license (CC0, CC-BY 4.0, MIT) and are credited in `handset/web/vendor/models/CREDITS.txt`.
3. Test both USB and Wi‑Fi modes (and verify `shell.log` in `%LOCALAPPDATA%\Pane\` has no WebGL/console errors) before opening a Pull Request.
