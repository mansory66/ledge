<p align="center">
  <b>English</b> &nbsp;·&nbsp; <a href="README.ru.md">Русский</a> &nbsp;·&nbsp; <a href="README.zh-CN.md">简体中文</a>
</p>

<h1 align="center">Ledge</h1>

<p align="center">
  <b>iPhone &amp; iPad Mirroring and Full Control for Windows — living as a 3D widget on the edge of your desktop.</b><br>
  A wireless <i>scrcpy for iPhone</i> and Microsoft Phone Link alternative: click with the mouse, type with the PC keyboard, hear device audio on Windows, spin it in 3D, tuck it away.
</p>

<p align="center">
  <img src="https://img.shields.io/badge/platform-Windows%2010%2F11-555555" alt="Windows 10/11">
  <img src="https://img.shields.io/badge/iOS%20%2F%20iPadOS-27%2B-555555" alt="iOS / iPadOS 27+">
  <a href="https://github.com/mansory66/ledge/releases/latest"><img src="https://img.shields.io/github/v/release/mansory66/ledge?color=2457e6&label=download" alt="Latest release"></a>
  <a href="https://github.com/mansory66/ledge/stargazers"><img src="https://img.shields.io/github/stars/mansory66/ledge?style=flat&color=e3b341" alt="GitHub Stars"></a>
  <img src="https://img.shields.io/badge/license-GPL--3.0-555555" alt="GPL-3.0">
</p>

<p align="center">
  <img src="docs/ledge.gif" width="420" alt="Ledge: live 3D iPhone mirroring and control widget on a Windows 11 desktop">
</p>

<p align="center">
  <a href="https://github.com/mansory66/ledge/releases/latest/download/Ledge-Setup.exe"><b>Download Ledge-Setup.exe for Windows</b></a>
  &nbsp;·&nbsp; one installer, guided first-run setup, then wireless over Wi‑Fi (no Mac, no jailbreak, no app on the phone)
</p>

> **Ledge is a fork of [Pane](https://github.com/teyboxv1/pane-iphone-mirror-windows) by
> [teyboxv1](https://github.com/teyboxv1).** Pane does the hard part: the live iPhone HEVC picture,
> touch, keyboard and hardware buttons over USB or Wi‑Fi via `pymobiledevice3`, with no jailbreak,
> no Mac and nothing installed on the phone. Ledge builds a 3D desktop widget, Windows AAC‑ELD audio
> decoding, GPU frame downsampling and a one-click setup wizard on top of it. If you like Ledge,
> please ⭐ star [Pane](https://github.com/teyboxv1/pane-iphone-mirror-windows) too.

---

## What Ledge adds

- **A real 3D iPhone or iPad on your desktop.** No window frame, no borders: a transparent,
  always-on-top device subtly lit by your desktop wallpaper with the live screen on its display.
  Clicks around the silhouette pass straight through to the desktop; drag it anywhere, spin it in 3D,
  and watch it rotate automatically when you turn the real device.
- **Slides out when your iPhone is near.** Ledge watches for your paired iPhone or iPad over local
  Wi‑Fi: when it appears on the network, the widget slides out from the screen edge; when it leaves,
  it hides automatically.
- **Tuck it away to free the camera.** Push the phone into the screen edge so only a thin sliver
  stays visible; click the sliver and it slides back out. While tucked, the video tunnel stops so
  your iPhone's camera and microphone stay free for calls and the screen can lock normally.
- **Native device sound on Windows (no AirPlay setup).** Decodes the tunnel's `AAC-ELD` 48 kHz
  stereo audio stream directly on Windows via FFmpeg/PyAV in sync with the picture. Mute or unmute
  from the right-click menu.
- **High-FPS GPU rendering & Wi‑Fi burst pacing.** Decoded `VideoFrame` textures go straight to the
  GPU with a custom multi-tap shader pass (avoiding Chromium's slow 2D canvas downscale on 5 MP iPad
  streams) and a low-latency pacing queue that smooths out bursty Wi‑Fi packets.
- **Working physical buttons, mouse & keyboard.** Click, drag and scroll on the display, type with
  your PC keyboard (`Ctrl+C/V/X/A/Z` map to iOS `Cmd` shortcuts), and press volume, mute and lock
  right on the 3D frame.
- **Guided first-run setup.** `Ledge-Setup.exe` installs missing Apple USB drivers, adds the local
  mDNS firewall rule, and opens a visual checklist that verifies USB Trust, Developer Mode and Wi‑Fi
  pairing step by step.

---

## How Ledge compares

| Feature | **Ledge** | Base [Pane](https://github.com/teyboxv1/pane-iphone-mirror-windows) | Microsoft Phone Link | AirPlay + BLE HID apps | WebDriverAgent (WDA) tools |
| --- | :---: | :---: | :---: | :---: | :---: |
| Live iPhone & iPad screen on Windows | **Yes (HEVC)** | Yes (HEVC) | No | Yes (AirPlay) | Yes (MJPEG / WDA) |
| Full mouse & PC keyboard control | **Yes (native HID)** | Yes (native HID) | No (calls/SMS only) | Needs BLE peripheral + AssistiveTouch dot | High latency via XCUITest |
| No app or 7-day `.ipa` sideload on iPhone | **Yes** | Yes | Needs Link to Windows | Yes | Needs WDA sideload & re-signing |
| Device audio on Windows (no AirPlay) | **Yes (AAC-ELD)** | Optional Shairport4w | Bluetooth HFP | Via AirPlay receiver | No |
| Frameless 3D edge widget & auto-hide | **Yes** | Classic 2D window | App window | App window | App window |
| Wireless over Wi‑Fi after USB pairing | **Yes** | Yes | Bluetooth only | Wi‑Fi + Bluetooth | Usually USB / tunnel |
| Minimum iOS / iPadOS version | **27+** | 27+ | 16+ | 14+ | 15+ |

---

## Controls

| On the Windows PC | On the iPhone / iPad |
| --- | --- |
| Left click / drag on screen | Tap / swipe / long-press |
| Mouse wheel | Scroll |
| Right click | Context menu (mute audio, tuck, switch device, settings) |
| PC keyboard | Types into the focused iOS text field |
| `Ctrl+C` / `V` / `X` / `A` / `Z` | Copy / Paste / Cut / Select All / Undo (`Cmd` shortcuts) |
| Click 3D side buttons | Lock, Volume Up / Down, Mute switch |
| Drag frame to screen edge | Tuck away (pauses stream & frees iPhone camera/mic) |

---

## Download & Install

Grab **`Ledge-Setup.exe`** from [**Releases**](https://github.com/mansory66/ledge/releases/latest) and run it.

1. The installer sets up Ledge, configures the local UDP 5353 firewall rule for Bonjour Wi‑Fi discovery, and installs Apple's USB driver if missing.
2. On first launch, **Ledge Setup** walks you through connecting your iPhone or iPad: plug in the USB cable once, tap **Trust This Computer**, turn on **Developer Mode** (*Settings → Privacy & Security → Developer Mode*), and pair for Wi‑Fi.
3. Unplug the cable — from then on Ledge connects over your local Wi‑Fi network.

> **Note:** Windows SmartScreen may warn about an unsigned executable. Click **More info → Run anyway**, or run directly from source below.

---

## Requirements

- **Windows 10 or Windows 11** (64-bit)
- **iPhone or iPad on iOS / iPadOS 27 or newer** with **Developer Mode** enabled *(on iOS 26 and older the device connects, but Apple's display service sends no video frames)*
- Internet connection on first pairing (to fetch Apple's developer disk image metadata)
- Python 3.11+ and Node.js 20+ if running from source

---

## Run from source

```powershell
git clone https://github.com/mansory66/ledge.git
cd ledge
py -3 -m venv .venv
.venv\Scripts\pip install -r requirements.txt
cd shell; npm install; cd ..
widget-setup\setup-widget.ps1
```

`setup-widget.ps1` launches the widget, registers optional autostart and places a shortcut on the desktop (`widget-setup\remove-widget.ps1` cleanly removes them). See the [Pane troubleshooting guide](docs/PANE-README.md) for details on USB drivers, VPNs/AP isolation and pairing.

To build `Ledge.exe` and `Ledge-Setup.exe` yourself (requires PyInstaller and Inno Setup 6):

```powershell
powershell -ExecutionPolicy Bypass -File packaging\build-ledge.ps1
```

---

## Privacy

Like Pane, Ledge uses **no cloud, no account and no telemetry**. Video, audio and input travel directly between your iPhone/iPad and `127.0.0.1` on your PC over Apple's encrypted `CoreDeviceProxy` / `RemotePairing` tunnel. Pairing records are managed locally in your user profile by `pymobiledevice3`.

---

## Contributing

Contributions, bug reports and new 3D device profiles are very welcome — especially around multi-monitor edge transitions, Windows ↔ iOS clipboard helpers, and optional flat 2D docking. Check [CONTRIBUTING.md](CONTRIBUTING.md) to get started.

---

## Credits

- **[Pane](https://github.com/teyboxv1/pane-iphone-mirror-windows)** by [teyboxv1](https://github.com/teyboxv1): core iPhone tunneling, HEVC streaming and HID control (`pymobiledevice3`). GPL‑3.0.
- **[pymobiledevice3](https://github.com/doronz88/pymobiledevice3)** by doronz88: pure-Python iOS protocol & tunnel implementation.
- 3D model: *"Apple iPhone 13 Pro Max"* by DatSketch, CC BY 4.0 (see `handset/web/vendor/models/CREDITS.txt`).
- Studio lighting: *"Studio Small 09"*, Poly Haven (CC0); rendering powered by `three.js` (MIT).

Ledge is an independent open-source project and is not affiliated with or endorsed by Apple Inc. or Microsoft Corporation. iPhone, iPad, iOS, iPadOS and AirPlay are trademarks of Apple Inc.

## License

Licensed under the [GNU General Public License v3.0](LICENSE), same as Pane.
