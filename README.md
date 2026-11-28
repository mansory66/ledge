<h1 align="center">Ledge</h1>

<p align="center">
  <b>Your iPhone or iPad, living on the edge of your Windows desktop.</b><br>
  Click it with the mouse, type on it with the keyboard, spin it in 3D, tuck it away.
</p>

<p align="center">
  <img src="https://img.shields.io/badge/platform-Windows%2010%2F11-555555" alt="Windows">
  <img src="https://img.shields.io/badge/iOS%20%2F%20iPadOS-27%2B-555555" alt="iOS / iPadOS 27+">
  <a href="https://github.com/mansory66/ledge/releases/latest"><img src="https://img.shields.io/github/v/release/mansory66/ledge?color=2457e6&label=download" alt="Latest release"></a>
  <img src="https://img.shields.io/badge/license-GPL--3.0-555555" alt="GPL-3.0">
</p>

<p align="center">
  <img src="docs/ledge.gif" width="320" alt="Ledge: the iPhone widget on a Windows desktop">
</p>

<p align="center">
  <a href="https://github.com/mansory66/ledge/releases/latest/download/Ledge-Setup.exe"><b>Download Ledge for Windows</b></a>
  &nbsp;·&nbsp; one installer, a short setup on first start, then it works over Wi‑Fi
</p>

> **Ledge is a fork of [Pane](https://github.com/teyboxv1/pane-iphone-mirror-windows) by
> [teyboxv1](https://github.com/teyboxv1).** Pane does the hard part: the live iPhone picture,
> touch, keyboard and buttons over USB or Wi-Fi, with no jailbreak, no Mac and nothing installed on
> the phone. Ledge adds a desktop widget on top of it. If you like Ledge, please star Pane too.

## What Ledge adds

- **A real 3D iPhone on your desktop.** No window, no frame: a transparent, always-on-top phone
  with the live screen on its display. Drag it anywhere, spin it to see the back.
- **It shows up when your iPhone is near.** When the phone appears on the network the widget slides
  out from the screen edge; when it leaves, the widget hides.
- **Tuck it away.** Push it into the screen edge and only a sliver stays; click the sliver and it
  slides back. While tucked, the screen stream stops, so the iPhone's camera is free for calls.
- **Working side buttons.** Volume, mute and the side button on the 3D model press the real buttons.
- **Its sound on the PC.** The device's audio plays through the computer, in sync with the picture
  (no AirPlay to pick). Turn the device's own volume down to hear it only on the PC; mute it from the
  right-click menu.
- **Mouse = finger, keyboard = keyboard.** Click and scroll on the screen, type with the PC keyboard
  (everything Pane already does, now on the widget).

## Download

Grab **`Ledge-Setup.exe`** from [Releases](https://github.com/mansory66/ledge/releases/latest) and run it.
It installs everything Ledge needs, including Apple's iPhone driver when it is missing, and starts
Ledge. A short setup window then walks you through connecting your iPhone or iPad: a cable once,
**Trust**, Developer Mode, and from then on Wi-Fi.

Windows SmartScreen may warn about an unsigned app: click **More info → Run anyway**.

## Requirements

- Windows 10 or 11, 64-bit
- iPhone or iPad on **iOS / iPadOS 27 or newer** (older versions connect but send no picture; this is a Pane limit)
- An internet connection the first time (Ledge prepares the device with Apple's developer image)
- Python 3.11+ and Node.js 20+ to run from source

## Run from source

```powershell
git clone https://github.com/<you>/ledge
cd ledge
py -3 -m venv .venv
.venv\Scripts\pip install -r requirements.txt
cd shell; npm install; cd ..
widget-setup\setup-widget.cmd
```

`setup-widget.cmd` starts the widget, adds it to autostart and puts a shortcut on the desktop.
`widget-setup\remove-widget.ps1` undoes all of that. The first connection needs the iPhone on USB once
to pair (tap **Trust**); after that it also works over Wi-Fi. See [the Pane guide](docs/PANE-README.md)
for pairing, Developer Mode and troubleshooting.

## Privacy

Like Pane, Ledge has no cloud, no account and no telemetry. Video and input stay on your computer.
Pairing keys are stored by pymobiledevice3 in your user profile, never in this folder.

## Credits

- **[Pane](https://github.com/teyboxv1/pane-iphone-mirror-windows)** by teyboxv1: everything about
  talking to the iPhone. GPL-3.0.
- 3D model: "Apple iPhone 13 Pro Max" by DatSketch, CC BY 4.0 (see
  `handset/web/vendor/models/CREDITS.txt`).
- Studio light: "Studio Small 09", Poly Haven, CC0. three.js, MIT.

Ledge is not affiliated with or endorsed by Apple. iPhone is a trademark of Apple Inc.

## License

GPL-3.0, same as Pane. See [LICENSE](LICENSE).
