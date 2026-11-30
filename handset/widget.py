"""Pane as a desktop widget: only the iPhone itself, docked to the screen edge.

The phone slides out of the right screen edge when the iPhone turns up (Wi-Fi
or cable) and tucks back into the edge after a while without use, leaving a
thin sliver to click. While tucked or hidden the screen stream is stopped, so
the iPhone keeps its camera and microphone and can lock itself.

The window is the Chrome app window Pane already uses (it decodes the iPhone's
HEVC video), cut to the phone's outline with a window region. DirectComposition
is switched off for it, otherwise Windows ignores the region.
"""

from __future__ import annotations

import asyncio
import ctypes
import ctypes.wintypes as wt
import json
import logging
import math
import os
import queue
import re
import socket
import subprocess
import sys
import threading
import time
import urllib.request
import winreg
from pathlib import Path

from handset import server as srv
from handset.mux import MuxError, list_devices
from handset.screen import restart_screen, screen_status, start_screen, stop_screen

log = logging.getLogger("handset.widget")

HOST = srv.HOST
PORT = int(os.environ.get("PANE_PORT", srv.PORT))
PAGE = f"http://{HOST}:{PORT}/widget.html"
TITLE = "Pane Widget"
DATA_DIR = Path(os.environ.get("LOCALAPPDATA", Path.home())) / "Pane"
PLACE_FILE = DATA_DIR / "widget.json"
# Electron shell next to the pane repo: a truly transparent window (smooth edges, soft shadow).
# Without it the widget falls back to a Chrome app window cut to the phone with a window region.
# The Electron shell: next to Ledge.exe in the portable build, in the repo's shell/ when run from source.
if getattr(sys, "frozen", False):
    SHELL_DIR = Path(sys.executable).resolve().parent / "shell"
else:
    SHELL_DIR = Path(__file__).resolve().parents[1] / "shell"
ELECTRON = next(
    (p for p in (SHELL_DIR / "electron" / "electron.exe", SHELL_DIR / "node_modules" / "electron" / "dist" / "electron.exe") if p.is_file()),
    SHELL_DIR / "electron" / "electron.exe",
)
BROWSERS = (
    Path(os.environ.get("ProgramFiles", r"C:\Program Files")) / "Google/Chrome/Application/chrome.exe",
    Path(os.environ.get("ProgramFiles(x86)", r"C:\Program Files (x86)")) / "Google/Chrome/Application/chrome.exe",
    Path(os.environ.get("LOCALAPPDATA", "")) / "Google/Chrome/Application/chrome.exe",
    Path(os.environ.get("ProgramFiles(x86)", r"C:\Program Files (x86)")) / "Microsoft/Edge/Application/msedge.exe",
    Path(os.environ.get("ProgramFiles", r"C:\Program Files")) / "Microsoft/Edge/Application/msedge.exe",
)

# The devices the widget can draw. Sizes in mm; buttons as (side, start, end) along the portrait
# device: "left"/"right" as fractions of its height, "top" as fractions of its width.
DEVICES = {
    "iphone": {  # iPhone 13 Pro (Max) family
        "w": 71.5, "h": 146.7, "d": 7.65, "corner": 0.158, "camera": 3.6,
        "height_share": 0.70, "max_long": 800,
        "buttons": {
            "mute": ("left", 0.140, 0.184),
            "volume-up": ("left", 0.232, 0.300),
            "volume-down": ("left", 0.320, 0.389),
            "lock": ("right", 0.252, 0.361),
        },
    },
    "ipad": {  # iPad Pro 11-inch (2018-2021): flat sides, top button, volume on the right
        "w": 178.5, "h": 247.6, "d": 5.9, "corner": 0.100, "camera": 1.3,
        "height_share": 0.74, "max_long": 860,
        "buttons": {
            "volume-up": ("right", 0.055, 0.125),
            "volume-down": ("right", 0.140, 0.210),
            "lock": ("top", 0.720, 0.880),
        },
    },
}
# Other looks for an iPhone (the same kind, drawn by another model): what changes from "iphone".
LOOKS = {
    "iphone17": {"w": 71.5, "h": 149.6, "d": 7.95, "corner": 0.164, "camera": 2.9},
}
# iPhone 17 family product types: a real iPhone 17 is drawn as one by default
IPHONE17_TYPES = ("iPhone18,",)

DEVICE = DEVICES["iphone"]
CORNER = DEVICE["corner"]
BUTTONS = DEVICE["buttons"]
PAD_DIP = 4  # how far the side buttons stick out
PERSPECTIVE = 3.6  # CSS perspective distance, in phone heights
MARGIN_DIP = 28  # gap to the screen edge when out
SLIVER_DIP = 16  # what stays on screen when tucked
PEEK_DIP = 12

SCAN_EVERY = 4.0  # seconds between Wi-Fi looks for the iPhone
ABSENT_AFTER = 75.0  # no sighting for this long -> the iPhone is gone
POPOUT_AFTER_ABSENCE = 600.0  # an arrival after this long slides the phone out by itself
STOP_DELAY = 2.0  # tucked for this long -> the stream stops

# --- Win32 -------------------------------------------------------------------

user32 = ctypes.windll.user32
gdi32 = ctypes.windll.gdi32
dwmapi = ctypes.windll.dwmapi
shcore = ctypes.windll.shcore

HWND_TOPMOST = wt.HWND(-1)
SWP_NOSIZE, SWP_NOMOVE, SWP_NOZORDER, SWP_NOACTIVATE, SWP_FRAMECHANGED, SWP_SHOWWINDOW = 0x1, 0x2, 0x4, 0x10, 0x20, 0x40
GWL_STYLE, GWL_EXSTYLE = -16, -20
WS_CAPTION, WS_THICKFRAME, WS_SYSMENU, WS_MINIMIZEBOX, WS_MAXIMIZEBOX = 0xC00000, 0x40000, 0x80000, 0x20000, 0x10000
WS_EX_TOOLWINDOW, WS_EX_APPWINDOW = 0x80, 0x40000
SW_HIDE, SW_SHOWNOACTIVATE = 0, 4
WM_CLOSE = 0x10
RGN_OR, RGN_AND = 2, 1

user32.SetWindowPos.argtypes = [wt.HWND, wt.HWND, ctypes.c_int, ctypes.c_int, ctypes.c_int, ctypes.c_int, wt.UINT]
user32.SetWindowRgn.argtypes = [wt.HWND, wt.HANDLE, wt.BOOL]
user32.GetWindowLongPtrW.argtypes = [wt.HWND, ctypes.c_int]
user32.GetWindowLongPtrW.restype = ctypes.c_ssize_t
user32.SetWindowLongPtrW.argtypes = [wt.HWND, ctypes.c_int, ctypes.c_ssize_t]
user32.SetWindowLongPtrW.restype = ctypes.c_ssize_t
user32.GetWindowTextW.argtypes = [wt.HWND, wt.LPWSTR, ctypes.c_int]
user32.GetClassNameW.argtypes = [wt.HWND, wt.LPWSTR, ctypes.c_int]
user32.IsWindow.argtypes = [wt.HWND]
user32.IsWindowVisible.argtypes = [wt.HWND]
user32.ShowWindow.argtypes = [wt.HWND, ctypes.c_int]
user32.GetWindowRect.argtypes = [wt.HWND, ctypes.POINTER(wt.RECT)]
user32.GetClientRect.argtypes = [wt.HWND, ctypes.POINTER(wt.RECT)]
user32.ClientToScreen.argtypes = [wt.HWND, ctypes.POINTER(wt.POINT)]
user32.SendMessageW.argtypes = [wt.HWND, wt.UINT, wt.WPARAM, wt.LPARAM]
user32.PostMessageW.argtypes = [wt.HWND, wt.UINT, wt.WPARAM, wt.LPARAM]
user32.MonitorFromPoint.argtypes = [wt.POINT, wt.DWORD]
user32.MonitorFromPoint.restype = wt.HMONITOR
user32.GetMonitorInfoW.argtypes = [wt.HMONITOR, ctypes.c_void_p]
shcore.GetDpiForMonitor.argtypes = [wt.HMONITOR, ctypes.c_int, ctypes.POINTER(wt.UINT), ctypes.POINTER(wt.UINT)]
gdi32.CreateRoundRectRgn.argtypes = [ctypes.c_int] * 6
gdi32.CreateRoundRectRgn.restype = wt.HANDLE
gdi32.CreateRectRgn.argtypes = [ctypes.c_int] * 4
gdi32.CreateRectRgn.restype = wt.HANDLE
gdi32.CombineRgn.argtypes = [wt.HANDLE, wt.HANDLE, wt.HANDLE, ctypes.c_int]
gdi32.CreatePolygonRgn.argtypes = [ctypes.POINTER(wt.POINT), ctypes.c_int, ctypes.c_int]
gdi32.CreatePolygonRgn.restype = wt.HANDLE
gdi32.DeleteObject.argtypes = [wt.HANDLE]
dwmapi.DwmSetWindowAttribute.argtypes = [wt.HWND, wt.DWORD, ctypes.c_void_p, wt.DWORD]
user32.GetCursorPos.argtypes = [ctypes.POINTER(wt.POINT)]
user32.GetAsyncKeyState.argtypes = [ctypes.c_int]
user32.GetAsyncKeyState.restype = ctypes.c_short


class _MonitorInfo(ctypes.Structure):
    _fields_ = [("cbSize", wt.DWORD), ("rcMonitor", wt.RECT), ("rcWork", wt.RECT), ("dwFlags", wt.DWORD)]


class Monitor:
    def __init__(self, x: int, y: int):
        handle = user32.MonitorFromPoint(wt.POINT(int(x), int(y)), 2)  # nearest
        info = _MonitorInfo()
        info.cbSize = ctypes.sizeof(info)
        user32.GetMonitorInfoW(handle, ctypes.byref(info))
        dpi_x, dpi_y = wt.UINT(96), wt.UINT(96)
        shcore.GetDpiForMonitor(handle, 0, ctypes.byref(dpi_x), ctypes.byref(dpi_y))
        r, w = info.rcMonitor, info.rcWork
        self.rect = (r.left, r.top, r.right, r.bottom)
        self.work = (w.left, w.top, w.right, w.bottom)
        self.scale = dpi_x.value / 96

    @staticmethod
    def primary() -> "Monitor":
        return Monitor(0, 0)

    def free_edge(self, side: str) -> bool:
        """True when no other monitor continues past this edge (so a tucked phone can't show up there)."""
        left, top, right, bottom = self.rect
        x = right + 2 if side == "right" else left - 3
        return user32.MonitorFromPoint(wt.POINT(x, (top + bottom) // 2), 0) is None


def _rect(fn, hwnd) -> tuple[int, int, int, int]:
    r = wt.RECT()
    fn(hwnd, ctypes.byref(r))
    return r.left, r.top, r.right, r.bottom


def _find_windows(title: str) -> list[int]:
    found: list[int] = []

    @ctypes.WINFUNCTYPE(wt.BOOL, wt.HWND, wt.LPARAM)
    def visit(hwnd, _):
        buff = ctypes.create_unicode_buffer(256)
        user32.GetWindowTextW(hwnd, buff, 256)
        if buff.value == title:
            cls = ctypes.create_unicode_buffer(64)
            user32.GetClassNameW(hwnd, cls, 64)
            if cls.value.startswith("Chrome_WidgetWin"):
                found.append(hwnd)
        return True

    user32.EnumWindows(visit, 0)
    return found


def _ease(t: float) -> float:
    return 1 - (1 - t) ** 3


# --- the phone window ------------------------------------------------------------


class PhoneWindow:
    """Chrome app window showing widget.html, shaped like the phone."""

    def __init__(self) -> None:
        self.proc: subprocess.Popen | None = None
        self.hwnd: int | None = None
        self.metrics: dict | None = None
        self.metrics_seq = 0
        self.metrics_changed = threading.Event()
        self.chrome_top: dict[float, int] = {}  # Chrome's hidden title bar height per DPI scale
        self.origin = (0, 0)  # page (0,0) inside the window
        self.size = (0, 0)  # page size, physical px
        self.pos = (0, 0)  # page top-left on screen
        self.shown = False
        self.region_lock = threading.Lock()  # regions come from the controller and from HTTP threads
        self.electron = False  # transparent Electron window instead of a region-cut Chrome one

    # lifecycle
    def alive(self) -> bool:
        return bool(self.hwnd) and bool(user32.IsWindow(self.hwnd))

    def launch(self, x: int, y: int, w: int, h: int, scale: float) -> bool:
        """Open the page at screen position x, y (physical px), page size w x h."""
        stale = _find_windows(TITLE)  # left over from a host that did not exit cleanly
        for hwnd in stale:
            user32.PostMessageW(hwnd, WM_CLOSE, 0, 0)
        deadline = time.time() + 8
        while stale and _find_windows(TITLE) and time.time() < deadline:
            time.sleep(0.1)
        if stale:
            time.sleep(1.0)  # let that Chrome release its profile
        self.hwnd = None
        self.metrics = None
        self.metrics_changed.clear()
        self.electron = ELECTRON.is_file() and (SHELL_DIR / "main.js").is_file()
        if self.electron:
            self.proc = subprocess.Popen(
                [
                    str(ELECTRON),
                    str(SHELL_DIR / "main.js"),
                    f"--url={PAGE}",
                    f"--x={round(x / scale)}",
                    f"--y={round(y / scale)}",
                    f"--w={round(w / scale)}",
                    f"--h={round(h / scale)}",
                ],
                cwd=str(SHELL_DIR),
            )
            if not self._wait_window():
                return False
            user32.SetWindowPos(self.hwnd, HWND_TOPMOST, x, y, w, h, SWP_NOACTIVATE)
            self.shown = False  # created hidden; set_region shows it
            return True
        browser = next((b for b in BROWSERS if b.is_file()), None)
        if browser is None:
            log.error("no Chrome or Edge found")
            return False
        self.proc = subprocess.Popen(
            [
                str(browser),
                f"--app={PAGE}",
                f"--user-data-dir={DATA_DIR / 'widget-window'}",
                "--disable-direct-composition",  # otherwise the window region is ignored
                "--no-first-run",
                "--no-default-browser-check",
                "--disable-features=Translate",
                # Chrome takes these in DIPs; the host moves the window in real pixels right after
                f"--window-position={round(x / scale)},{round(y / scale)}",
                f"--window-size={round(w / scale)},{round(h / scale) + 30}",
            ]
        )
        if not self._wait_window():
            return False
        # Invisible at once, then off the taskbar. It stays "shown" for Chrome (just with an
        # empty region), so the page keeps getting resize events and renders normally.
        self.hide()
        user32.ShowWindow(self.hwnd, SW_HIDE)
        self._restyle()
        user32.ShowWindow(self.hwnd, SW_SHOWNOACTIVATE)
        # on screen (Chrome stops painting windows it thinks are hidden), but with an empty region
        user32.SetWindowPos(self.hwnd, HWND_TOPMOST, x, y, 0, 0, SWP_NOSIZE | SWP_NOACTIVATE)
        return True

    def _wait_window(self) -> bool:
        deadline = time.time() + 20
        while time.time() < deadline:
            found = _find_windows(TITLE)
            if found:
                self.hwnd = found[0]
                return True
            time.sleep(0.03)
        log.error("widget window did not appear")
        return False

    def close(self) -> None:
        if self.alive():
            user32.PostMessageW(self.hwnd, WM_CLOSE, 0, 0)
        self.hwnd = None

    def hide(self) -> None:
        with self.region_lock:
            if self.alive():
                empty = gdi32.CreateRectRgn(0, 0, 0, 0)
                if not user32.SetWindowRgn(self.hwnd, empty, True):
                    gdi32.DeleteObject(empty)
            self.shown = False

    def _restyle(self) -> None:
        style = user32.GetWindowLongPtrW(self.hwnd, GWL_STYLE)
        style &= ~(WS_CAPTION | WS_THICKFRAME | WS_SYSMENU | WS_MINIMIZEBOX | WS_MAXIMIZEBOX)
        user32.SetWindowLongPtrW(self.hwnd, GWL_STYLE, style)
        ex = user32.GetWindowLongPtrW(self.hwnd, GWL_EXSTYLE)
        user32.SetWindowLongPtrW(self.hwnd, GWL_EXSTYLE, (ex | WS_EX_TOOLWINDOW) & ~WS_EX_APPWINDOW)
        no_round, no_border = ctypes.c_int(1), ctypes.c_uint(0xFFFFFFFE)
        dwmapi.DwmSetWindowAttribute(self.hwnd, 33, ctypes.byref(no_round), 4)  # DWMWA_WINDOW_CORNER_PREFERENCE
        dwmapi.DwmSetWindowAttribute(self.hwnd, 34, ctypes.byref(no_border), 4)  # DWMWA_BORDER_COLOR

    # page metrics: the page reports innerWidth/innerHeight/devicePixelRatio on load and resize
    def on_metrics(self, payload: dict) -> None:
        try:
            m = {"iw": float(payload["iw"]), "ih": float(payload["ih"]), "dpr": float(payload["dpr"])}
        except (KeyError, TypeError, ValueError):
            return
        self.metrics = m
        self.metrics_seq += 1
        self.metrics_changed.set()

    def wait_metrics(self, timeout: float = 15.0, after: int = -1) -> bool:
        deadline = time.time() + timeout
        while time.time() < deadline:
            if self.metrics and self.metrics_seq > after:
                return True
            self.metrics_changed.wait(0.1)
            self.metrics_changed.clear()
        return bool(self.metrics)

    @property
    def dpr(self) -> float:
        return self.metrics["dpr"] if self.metrics else 1.0

    def _measure(self) -> None:
        """Where the page sits inside Chrome's window (its title bar and borders stay hidden)."""
        win = _rect(user32.GetWindowRect, self.hwnd)
        cli = _rect(user32.GetClientRect, self.hwnd)
        pt = wt.POINT(0, 0)
        user32.ClientToScreen(self.hwnd, ctypes.byref(pt))
        # The page fills the client area's width; on top of it Chrome keeps its title bar,
        # which the region hides. Its height is read when the page size matches the window.
        client_w, client_h = cli[2] - cli[0], cli[3] - cli[1]
        key = round(self.dpr, 3)
        if self.electron:
            self.chrome_top[key] = 0  # frameless: the page is the whole window
        if abs(self.metrics["iw"] * self.dpr - client_w) <= 1.5:
            top = client_h - round(self.metrics["ih"] * self.dpr)
            if 0 <= top < 200:
                self.chrome_top[key] = top
        top = self.chrome_top.get(key, round(29 * self.dpr))
        self.origin = (pt.x - win[0], pt.y - win[1] + top)
        self.frame_extra = ((win[2] - win[0]) - client_w, (win[3] - win[1]) - client_h + top)

    def fit(self, page_w: int, page_h: int) -> None:
        """Resize so the page area is exactly page_w x page_h physical px."""
        for attempt in range(3):
            self._measure()
            ww, wh = page_w + self.frame_extra[0], page_h + self.frame_extra[1]
            win = _rect(user32.GetWindowRect, self.hwnd)
            log.info(
                "fit %d: want page %dx%d, window %s client %s metrics %s -> window %dx%d",
                attempt, page_w, page_h, win, _rect(user32.GetClientRect, self.hwnd), self.metrics, ww, wh,
            )
            if (win[2] - win[0], win[3] - win[1]) == (ww, wh):
                break
            seq = self.metrics_seq
            user32.SetWindowPos(self.hwnd, HWND_TOPMOST, 0, 0, ww, wh, SWP_NOMOVE | SWP_NOACTIVATE)
            self.wait_metrics(1.5, after=seq)
        self._measure()
        self.size = (page_w, page_h)

    def _page_matches(self, page_w: int, page_h: int) -> bool:
        m = self.metrics
        return abs(m["iw"] * m["dpr"] - page_w) <= 1.5 and abs(m["ih"] * m["dpr"] - page_h) <= 1.5

    def move(self, x: int, y: int) -> None:
        self.pos = (int(x), int(y))
        user32.SetWindowPos(
            self.hwnd, HWND_TOPMOST, int(x) - self.origin[0], int(y) - self.origin[1], 0, 0, SWP_NOSIZE | SWP_NOACTIVATE
        )

    def slide(self, x1: int, y1: int, ms: int = 260) -> None:
        x0, y0 = self.pos
        start = time.perf_counter()
        while True:
            t = min(1.0, (time.perf_counter() - start) * 1000 / ms)
            k = _ease(t)
            self.move(round(x0 + (x1 - x0) * k), round(y0 + (y1 - y0) * k))
            if t >= 1.0:
                break
            time.sleep(1 / 144)

    def set_region(self, geo: dict, clip: tuple[int, int, int, int] | None = None, polys: list | None = None) -> None:
        """Cut the window to the phone: its front outline, or the silhouette polygons the page
        sends while the phone is turned. On the Electron window the cut only shapes where clicks
        land (DirectComposition draws the whole window), so the soft shadow stays visible."""
        with self.region_lock:
            if not self.alive():
                return
            self.shown = True
            rgn = polygon_region(polys, self.origin, self.dpr) if polys else phone_region(geo, self.origin, self.dpr)
            if clip is not None:
                wx, wy = self.pos[0] - self.origin[0], self.pos[1] - self.origin[1]
                box = gdi32.CreateRectRgn(clip[0] - wx, clip[1] - wy, clip[2] - wx, clip[3] - wy)
                gdi32.CombineRgn(rgn, rgn, box, RGN_AND)
                gdi32.DeleteObject(box)
            if not user32.SetWindowRgn(self.hwnd, rgn, True):
                gdi32.DeleteObject(rgn)

    def drag(self, right: bool = False) -> None:
        """Follow the mouse until the button is let go. (Chrome's frameless window ignores
        Windows' own move loop, so the host moves it.)"""
        swapped = bool(user32.GetSystemMetrics(23))  # SM_SWAPBUTTON; GetAsyncKeyState reads physical buttons
        button = 0x02 if right != swapped else 0x01
        start = wt.POINT()
        user32.GetCursorPos(ctypes.byref(start))
        x0, y0 = self.pos
        win = _rect(user32.GetWindowRect, self.hwnd)
        log.info("drag start: cursor %s,%s page %s window %s origin %s", start.x, start.y, self.pos, win, self.origin)
        deadline = time.time() + 120
        cur = wt.POINT(start.x, start.y)
        while user32.GetAsyncKeyState(button) & 0x8000 and time.time() < deadline:
            user32.GetCursorPos(ctypes.byref(cur))
            x, y = x0 + cur.x - start.x, y0 + cur.y - start.y
            if (x, y) != self.pos:
                self.move(x, y)
            time.sleep(1 / 144)
        log.info("drag end: cursor %s,%s page %s window %s", cur.x, cur.y, self.pos, _rect(user32.GetWindowRect, self.hwnd))


def geometry(landscape: bool, scale: float, work: tuple[int, int, int, int], device: str = "iphone", look: str | None = None) -> dict:
    """Phone size in CSS px (the page's units). The page is a square big enough for the phone
    turned any way; the phone itself (box) sits in its middle. The page draws, the region cuts."""
    dev = DEVICES.get(device, DEVICES["iphone"])
    if device == "iphone" and look in LOOKS:
        dev = {**dev, **LOOKS[look]}
    work_h = (work[3] - work[1]) / scale
    long = round(min(dev["max_long"], dev["height_share"] * work_h))
    short = round(long * dev["w"] / dev["h"])
    pad = PAD_DIP
    depth = long * dev["d"] / dev["h"]
    camera = long * dev["camera"] / dev["h"]
    persp = round(PERSPECTIVE * long)
    reach = 0.5 * math.sqrt((short + 2 * pad) ** 2 + long**2 + (depth + 2 * camera) ** 2)
    reach *= persp / (persp - reach)  # the near half grows under perspective
    side = math.ceil(2 * reach) + 8
    bw, bh = (long, short + 2 * pad) if landscape else (short + 2 * pad, long)
    return {
        "landscape": landscape,
        "long": long,
        "short": short,
        "pad": pad,
        "depth": round(depth, 2),
        "perspective": persp,
        "device": device if device in DEVICES else "iphone",
        "look": look if device == "iphone" and look in LOOKS else None,
        "corner": dev["corner"],
        "buttons": dev["buttons"],
        "page": (side, side),
        "box": (round((side - bw) / 2, 2), round((side - bh) / 2, 2), bw, bh),
    }


def phone_region(geo: dict, origin: tuple[int, int], dpr: float):
    """The phone seen straight from the front: rounded body plus the side buttons."""
    bx, by = geo["box"][0], geo["box"][1]
    X = lambda v: origin[0] + round((bx + v) * dpr)
    Y = lambda v: origin[1] + round((by + v) * dpr)
    s = lambda v: round(v * dpr)
    long, short, pad = geo["long"], geo["short"], geo["pad"]
    dev = DEVICES.get(geo.get("device", "iphone"), DEVICES["iphone"])
    radius = s(dev["corner"] * short) * 2
    if geo["landscape"]:
        body = (X(0), Y(pad), X(long), Y(pad + short))
    else:
        body = (X(pad), Y(0), X(pad + short), Y(long))
    # 1 px inside the drawn body, so rounding never exposes Chrome's frame
    rgn = gdi32.CreateRoundRectRgn(body[0] + 1, body[1] + 1, body[2], body[3], radius, radius)
    for side, top, bottom in dev["buttons"].values():
        if side == "top":
            continue
        a, b = top * long, bottom * long
        if not geo["landscape"]:
            y0, y1 = Y(a), Y(b)
            x0, x1 = (X(0) + 1, body[0] + s(3)) if side == "left" else (body[2] - s(3), X(2 * pad + short) - 1)
        else:  # turned a quarter to the left: the left side is now the bottom edge
            x0, x1 = X(a), X(b)
            y0, y1 = (body[3] - s(3), Y(2 * pad + short) - 1) if side == "left" else (Y(0) + 1, body[1] + s(3))
        button = gdi32.CreateRoundRectRgn(x0, y0, x1, y1, s(3), s(3))
        gdi32.CombineRgn(rgn, rgn, button, RGN_OR)
        gdi32.DeleteObject(button)
    return rgn


def polygon_region(polys: list, origin: tuple[int, int], dpr: float):
    """Union of convex polygons given in page CSS px as flat [x0, y0, x1, y1, ...] lists."""
    rgn = gdi32.CreateRectRgn(0, 0, 0, 0)
    for poly in polys:
        n = len(poly) // 2
        pts = (wt.POINT * n)(
            *(wt.POINT(origin[0] + round(poly[2 * i] * dpr), origin[1] + round(poly[2 * i + 1] * dpr)) for i in range(n))
        )
        part = gdi32.CreatePolygonRgn(pts, n, 2)  # WINDING
        gdi32.CombineRgn(rgn, rgn, part, RGN_OR)
        gdi32.DeleteObject(part)
    return rgn


def _clean_polys(raw) -> list | None:
    if not isinstance(raw, list):
        return None
    out = []
    for poly in raw[:24]:
        if isinstance(poly, list) and 6 <= len(poly) <= 600 and len(poly) % 2 == 0:
            if all(isinstance(v, (int, float)) and math.isfinite(v) for v in poly):
                out.append(poly)
    return out or None


# --- is the iPhone around? -------------------------------------------------------


class Presence(threading.Thread):
    """Looks for the Wi-Fi-paired iPhone's RemotePairing broadcast (nothing is sent to it) and the cable."""

    def __init__(self, busy) -> None:
        super().__init__(name="pane-presence", daemon=True)
        self.busy = busy
        self.last_seen = 0.0
        self.usb = False
        self.first_round = threading.Event()

    def present(self) -> bool:
        return self.usb or time.time() - self.last_seen < ABSENT_AFTER

    def run(self) -> None:
        asyncio.run(self._loop())

    async def _loop(self) -> None:
        from handset.wifi import _patch_bonjour

        _patch_bonjour()
        while True:
            try:
                self.usb = bool(list_devices())
            except (MuxError, OSError):
                self.usb = False
            if self.busy():
                self.last_seen = time.time()  # the stream itself proves it is here
            else:
                # one look sometimes misses the broadcast; the first round gets a second try
                for _ in range(1 if self.first_round.is_set() else 2):
                    try:
                        if await self._browse():
                            self.last_seen = time.time()
                            break
                    except Exception:
                        log.debug("presence scan failed", exc_info=True)
            self.first_round.set()
            await asyncio.sleep(SCAN_EVERY)

    @staticmethod
    async def _browse() -> bool:
        from pymobiledevice3.bonjour import iter_browse_remotepairing
        from pymobiledevice3.pair_records import iter_remote_pair_records_by_identifier
        from pymobiledevice3.remote.tunnel_service import PEER_ALT_IRK_KEY, _match_remote_pair_record

        irks = {
            ident: record[PEER_ALT_IRK_KEY]
            for ident, _, record in iter_remote_pair_records_by_identifier()
            if isinstance(record, dict) and record.get(PEER_ALT_IRK_KEY)
        }
        if not irks:
            return False
        async for answer in iter_browse_remotepairing(timeout=3.0):
            if _match_remote_pair_record(answer, irks):
                return True
        return False


def reveal_developer_mode(udid: str) -> bool:
    """Show the hidden Developer Mode switch in the iPhone's Settings (iOS hides it until a
    developer tool asks). Nothing is turned on: the user still flips the switch."""

    async def reveal() -> None:
        from pymobiledevice3.lockdown import create_using_usbmux
        from pymobiledevice3.services.amfi import AmfiService

        lockdown = await create_using_usbmux(serial=udid, autopair=False)
        try:
            await AmfiService(lockdown).reveal_developer_mode_option_in_ui()
        finally:
            await lockdown.close()

    try:
        asyncio.run(reveal())
        log.info("Developer Mode switch revealed on %s", udid)
        return True
    except Exception:
        log.info("could not reveal Developer Mode yet", exc_info=True)
        return False


class Setup(threading.Thread):
    """First run, without any window to click through: works out which step the user is on
    (Apple driver, cable, Trust, Developer Mode) for the phone's screen to show, reveals the
    hidden Developer Mode switch, and pairs Wi-Fi over the cable as soon as it can."""

    STEP = 3.0

    def __init__(self) -> None:
        super().__init__(name="ledge-setup", daemon=True)
        self.stage: str | None = None  # driver | plug | trust | devmode | wifi | wifi-ready | None
        self.revealed: set[str] = set()
        self.pair_tried: set[str] = set()
        self.wifi_ready_until = 0.0
        self.next_net = 0.0
        self.seen: dict[str, dict] = {}  # udid -> {"kind", "name", "at", ...}: trusted devices on the network
        self.usb: dict | None = None  # the device on the cable: {"udid", "dev"} (dev None: not trusted yet)

    NET_EVERY = 30.0

    def _network_step(self, paired: list[str]) -> str | None:
        """Pair for Wi-Fi with devices that trust this PC (a lockdown pair record exists) and
        announce themselves on the network, without the USB service. Returns a stage or None."""
        self.next_net = time.time() + self.NET_EVERY

        async def scan() -> str | None:
            from handset.wifi import _patch_bonjour
            from pymobiledevice3.exceptions import RemotePairingCompletedError
            from pymobiledevice3.lockdown import get_mobdev2_lockdowns
            from pymobiledevice3.remote.tunnel_service import RemotePairingLockdownService
            from pymobiledevice3.services.amfi import AmfiService

            _patch_bonjour()  # query mDNS on every adapter, as Presence does
            stage = None
            async for _ip, lockdown in get_mobdev2_lockdowns(only_paired=True, timeout=6):
                try:
                    udid = lockdown.udid
                    values = lockdown.all_values or {}
                    try:
                        devmode = bool(await lockdown.get_developer_mode_status())
                    except Exception:
                        devmode = None
                    self.seen[udid] = {
                        "kind": "ipad" if "ipad" in str(values.get("DeviceClass", "")).lower() else "iphone",
                        "name": values.get("DeviceName"),
                        "type": values.get("ProductType"),
                        "version": values.get("ProductVersion"),
                        "devmode": devmode,
                        "ip": _ip,
                        "at": time.time(),
                    }
                    if udid in paired or udid in self.pair_tried:
                        continue
                    if not await lockdown.get_developer_mode_status():
                        if udid not in self.revealed:
                            try:
                                await AmfiService(lockdown).reveal_developer_mode_option_in_ui()
                                self.revealed.add(udid)
                                log.info("Developer Mode switch revealed over Wi-Fi on %s", udid)
                            except Exception:
                                log.info("could not reveal Developer Mode over Wi-Fi", exc_info=True)
                        stage = "devmode"
                        continue
                    self.pair_tried.add(udid)
                    service = await RemotePairingLockdownService.create(lockdown)
                    try:
                        await service.connect(autopair=True)
                    except RemotePairingCompletedError:
                        pass
                    finally:
                        await service.close()
                    log.info("Wi-Fi pairing over the network lockdown: %s", udid)
                    self.wifi_ready_until = time.time() + 25
                    stage = "wifi-ready"
                except Exception:
                    log.info("network pairing failed", exc_info=True)
                finally:
                    await lockdown.close()
            return stage

        try:
            return asyncio.run(scan())
        except Exception:
            log.debug("network scan failed", exc_info=True)
            return None

    def run(self) -> None:
        while True:
            try:
                self.stage = self._step()
            except Exception:
                log.debug("setup step failed", exc_info=True)
            time.sleep(self.STEP)

    def _step(self) -> str | None:
        from handset.device import developer_mode_enabled, driver_status
        from handset.wifi import pair_for_wifi, wifi_paired_udids

        try:
            usb = [d["udid"] for d in list_devices() if d.get("connection", "USB") == "USB" and d.get("udid")]
        except (MuxError, OSError):
            usb = []
        paired = wifi_paired_udids()
        if not usb:
            self.usb = None
            # Apple's USB service does not always hand a device to other programs (seen with an
            # iPad Pro on USB-C). A device this PC was trusted by is still reachable on Wi-Fi.
            net = self._network_step(paired) if time.time() >= self.next_net else None
            if net:
                return net
            if wifi_paired_udids():
                return "wifi-ready" if time.time() < self.wifi_ready_until else None
            return "plug" if driver_status().get("ready") else "driver"
        if time.time() >= self.next_net:
            self._network_step(paired)  # the others on the network: they can be switched to
        udid = usb[0]
        dev = developer_mode_enabled(udid)
        self.usb = {"udid": udid, "dev": dev}
        if dev is None:  # lockdown refused: not trusted yet, or locked
            return "trust"
        if dev is False:
            if udid not in self.revealed and reveal_developer_mode(udid):
                self.revealed.add(udid)
            return "devmode"
        if udid not in paired and udid not in self.pair_tried:
            self.pair_tried.add(udid)
            self.stage = "wifi"
            result = pair_for_wifi(udid)
            log.info("Wi-Fi pairing over the cable: %s", result)
            if result.get("ok"):
                self.wifi_ready_until = time.time() + 25
        return "wifi-ready" if time.time() < self.wifi_ready_until else None


# --- first-run helpers -------------------------------------------------------------

SETUP_TITLE = "Ledge Setup"


def _wifi_paired() -> list[str]:
    from handset.wifi import wifi_paired_udids

    return wifi_paired_udids()


def _major(version) -> int | None:
    try:
        return int(str(version).split(".")[0])
    except (TypeError, ValueError):
        return None


_MODEL_NAMES: dict[str, str] | None = None


def _model_name(product_type) -> str | None:
    """iPhone14,2 -> iPhone 13 Pro (the network adds nothing a person would say: no "Cellular")."""
    global _MODEL_NAMES
    if not product_type:
        return None
    if _MODEL_NAMES is None:
        try:
            from pymobiledevice3.irecv_devices import IRECV_DEVICES

            _MODEL_NAMES = {d.product_type: d.display_name for d in IRECV_DEVICES}
        except Exception:
            _MODEL_NAMES = {}
    name = _MODEL_NAMES.get(str(product_type), str(product_type))
    for tail in (", Cellular)", ", WiFi)", ", Wi-Fi)"):
        name = name.replace(tail, ")")
    return name.replace(" (Cellular)", "").replace(" (WiFi)", "")


_public_cache: tuple[float, list[str]] = (0.0, [])


def _public_networks() -> list[str]:
    """Networks Windows treats as Public (it blocks device discovery there), checked every 15 s."""
    global _public_cache
    if time.time() - _public_cache[0] < 15:
        return _public_cache[1]
    names: list[str] = []
    try:
        out = subprocess.run(
            ["powershell", "-NoProfile", "-Command", "Get-NetConnectionProfile | Where-Object NetworkCategory -eq 'Public' | ForEach-Object InterfaceAlias"],
            capture_output=True, text=True, timeout=6, creationflags=0x08000000,  # CREATE_NO_WINDOW
        )
        from handset.wifi import _VPN_ADAPTER as VPN_NAME_RE

        overlay = re.compile(r"radmin|hamachi|zerotier|tailscale|vethernet|virtualbox|vmware", re.I)
        names = [n.strip() for n in out.stdout.splitlines() if n.strip() and not VPN_NAME_RE.search(n) and not overlay.search(n)]
    except (OSError, subprocess.SubprocessError, ImportError):
        pass
    _public_cache = (time.time(), names)
    return names


def install_apple_driver() -> dict:
    """Apple's USB driver ships with iTunes. Install it with winget (it asks for administrator
    rights itself); without winget, open Apple's download page instead."""
    import shutil

    winget = shutil.which("winget")
    if winget:
        args = "install --id Apple.iTunes -e --silent --accept-package-agreements --accept-source-agreements"
        ok = ctypes.windll.shell32.ShellExecuteW(None, "runas", winget, args, None, 0) > 32  # hidden
        if ok:
            return {"ok": True, "how": "winget"}
    os.startfile("https://www.apple.com/itunes/download/win64")  # noqa: S606
    return {"ok": True, "how": "browser"}


# --- the widget -------------------------------------------------------------------


class Widget:
    def __init__(self) -> None:
        self.mode = "hidden"  # hidden | tucked | out
        self.peeking = False
        self.landscape = False
        self.side = "right"
        self.win = PhoneWindow()
        self.cmds: queue.Queue = queue.Queue()
        self.presence = Presence(busy=lambda: screen_status()["phase"] in {"starting", "running"})
        self.setup = Setup()
        self.present = False
        self.absent_since = 0.0
        self.tucked_at = 0.0
        self.next_try = 0.0
        self.retry = 5.0
        self.stopping = False
        self.geo: dict | None = None
        self._wallpaper: tuple[Path | None, str | None] = (None, None)
        self._wallpaper_checked = 0.0
        self.shape: list | None = None  # the phone's outline from the page (its 3D camera), page px
        self.monitor = Monitor.primary()
        self.center = self._load_center()
        self.device = self._load_device()  # "iphone" or "ipad": the page tells which from the stream
        self.last_udid = self._load_value("udid")  # the device shown last: tried first next time
        self.pick_i = 0
        self.kinds: dict = self._load_value("kinds") or {}  # udid -> "iphone" | "ipad", as shown
        self.chosen: str | None = None  # picked from the menu: wins over the cable while it answers
        self.chosen_tries = 0
        self.switch_i = 0
        self.targets: list[dict] = []  # what the menu can switch to
        self.targets_at = 0.0
        self.look_pref: str | None = self._load_value("look")  # "iphone" | "iphone17" | None (by model)
        self.setup_done = bool(self._load_value("setup_done"))  # the first-run window was finished once
        self.setup_proc: subprocess.Popen | None = None
        self._info_cache: dict[str, tuple[float, dict]] = {}

    # called from HTTP threads
    def handle(self, action: str, payload: dict) -> dict:
        if action == "state":
            return self.state()
        if action == "wallpaper-file":
            path = self.wallpaper()[0]
            if path is None:
                return None
            try:
                data = path.read_bytes()
            except OSError:
                return None
            kind = "image/png" if data[:4] == b"\x89PNG" else "image/jpeg" if data[:2] == b"\xff\xd8" else "application/octet-stream"
            return data, kind
        if action == "metrics":
            self.win.on_metrics(payload)
            self.cmds.put(("metrics", None))
            return {"ok": True}
        if action == "shape":
            # many per second while the phone turns: applied right here, not queued
            self.shape = _clean_polys(payload.get("polys"))
            if self.geo is not None and self.mode in {"out", "tucked"}:
                self.win.set_region(self.geo, None if self.mode == "out" else self.monitor.rect, self.shape)
            return {"ok": True}
        if action == "setup-state":
            return self.setup_state()
        if action == "setup-open":
            self.open_setup()
            return {"ok": True}
        if action == "setup-driver":
            return install_apple_driver()
        if action == "setup-done":
            self.setup_done = True
            self._save_center()
            self.cmds.put(("out", {}))
            return {"ok": True}
        if action == "look":
            look = str(payload.get("look") or "")
            if look in ("iphone", *LOOKS):
                self.look_pref = look
                self._save_center()
                self.cmds.put(("metrics", None))  # relayout from the controller thread
                self.cmds.put(("relook", None))
            return {"ok": True}
        if action in {"out", "tuck", "peek", "unpeek", "drag", "quit", "restart", "orientation", "device", "switch"}:
            self.cmds.put((action, payload))
            return {"ok": True}
        return {"ok": False, "error": "unknown widget action"}

    def state(self) -> dict:
        screen = screen_status()
        return {
            "mode": self.mode,
            "present": self.present,
            "geometry": self.geo,
            "wallpaper": self.wallpaper()[1],
            "screen": {k: screen.get(k) for k in ("phase", "error", "note", "transport", "iosMajor", "session")},
            "setup": self.setup.stage,
            "switch": self._switch_label(),
        }

    def wallpaper(self) -> tuple[Path | None, str | None]:
        """The desktop wallpaper file and a version that changes when it does (checked every 5 s).
        The page lights the phone with it, so the reflections belong to this desktop."""
        now = time.time()
        if now - self._wallpaper_checked > 5:
            self._wallpaper_checked = now
            path = None
            try:
                with winreg.OpenKey(winreg.HKEY_CURRENT_USER, r"Control Panel\Desktop") as key:
                    value = winreg.QueryValueEx(key, "WallPaper")[0]
                if value and Path(value).is_file():
                    path = Path(value)
            except OSError:
                pass
            if path is None:
                cached = Path(os.environ.get("APPDATA", "")) / "Microsoft" / "Windows" / "Themes" / "TranscodedWallpaper"
                path = cached if cached.is_file() else None
            version = None
            if path is not None:
                st = path.stat()
                version = f"{int(st.st_mtime)}-{st.st_size}-{abs(hash(str(path))) % 100000}"
            self._wallpaper = (path, version)
        return self._wallpaper

    # controller thread
    def run(self) -> None:
        self.presence.start()
        self.setup.start()
        if not self.setup_done and not _wifi_paired():
            self.open_setup()  # a first run: the setup window walks through it
        self.presence.first_round.wait(12)
        self.present = self.presence.present()
        if self.present:
            self.go("out")
        # else absent_since stays 0: the first sighting after start counts as an arrival and pops out
        while True:
            try:
                cmd, arg = self.cmds.get(timeout=0.5)
            except queue.Empty:
                cmd, arg = None, None
            try:
                if cmd:
                    self.on_command(cmd, arg or {})
                self.tick()
            except Exception:
                log.exception("widget step failed")

    def on_command(self, cmd: str, arg: dict) -> None:
        if cmd not in {"metrics", "peek", "unpeek"}:
            log.info("command %s %s (mode %s)", cmd, arg or "", self.mode)
        if cmd == "out":
            self.next_try = 0.0
            self.retry = 5.0
            self.go("out")
        elif cmd == "tuck":
            if self.mode == "out":
                self.go("tucked")
        elif cmd in {"peek", "unpeek"}:
            if self.mode == "tucked" and self.win.alive():
                self.peeking = cmd == "peek"
                x, y = self.parked_pos()
                self.win.slide(x, y, ms=140)
        elif cmd == "drag":
            if self.mode == "out" and self.win.alive():
                self.win.drag(right=arg.get("button") == "right")
                self.after_drag()
        elif cmd == "metrics":
            self.relayout()
        elif cmd == "switch":
            targets = self._targets()
            if targets:
                self.switch_to(targets[self.switch_i % len(targets)])
                self.switch_i += 1
        elif cmd == "device":
            device = str(arg.get("device") or "")
            udid = screen_status().get("udid")
            if self.stopping:
                pass  # the last frames of the device being left
            elif device in DEVICES and udid and self.kinds.get(udid) != device:
                self.kinds[udid] = device
                self._save_center()
            if device in DEVICES and device != self.device and not self.stopping:
                log.info("device is now %s", device)
                self.device = device
                self._save_center()
                self.relayout(force=True)
        elif cmd == "relook":
            self.relayout(force=True)
        elif cmd == "orientation":
            landscape = bool(arg.get("landscape"))
            if landscape != self.landscape:
                self.landscape = landscape
                self.relayout(force=True)
        elif cmd == "restart":
            threading.Thread(target=restart_screen, daemon=True).start()
        elif cmd == "quit":
            log.info("widget closed from its menu")
            self.win.close()
            stop_screen(wait=6)
            os._exit(0)

    def tick(self) -> None:
        now = time.time()
        # On a first run nothing is paired yet: show the phone anyway, it explains the next step.
        present = self.presence.present() or self.setup.stage in {"driver", "plug"}
        if present and not self.present:
            away = now - self.absent_since
            log.info("iPhone is here (away %.0f s)", away)
            self.go("out" if away >= POPOUT_AFTER_ABSENCE else "tucked")
        elif not present and self.present:
            log.info("iPhone is gone")
            self.absent_since = now
            self.go("hidden")
        self.present = present

        if self.mode != "hidden" and not self.win.alive():
            log.info("widget window was closed")
            self.mode = "hidden"
            self.win.shown = False

        if now >= self.targets_at:
            self.targets_at = now + 3
            self.targets = self._targets()

        phase = screen_status()["phase"]
        if self.mode == "out":
            if phase == "running":
                self.retry = 5.0
                udid = screen_status().get("udid")
                if udid and udid == self.chosen:
                    self.chosen_tries = 3
                if udid and udid != self.last_udid:
                    self.last_udid = udid
                    self._save_center()
            elif phase in {"idle", "error"} and now >= self.next_try and not self.stopping:
                self.next_try = now + self.retry
                self.retry = min(self.retry * 2, 30.0)
                start_screen(self._pick_udid(), "auto")
        elif phase in {"starting", "running"} and not self.stopping:
            if self.mode == "hidden" or now - self.tucked_at >= STOP_DELAY:
                self.stopping = True
                threading.Thread(target=self._stop, name="pane-stop", daemon=True).start()

    def _stop(self) -> None:
        try:
            stop_screen()
        finally:
            self.stopping = False

    def current_look(self) -> str | None:
        """How an iPhone is drawn: the menu's choice, else by its model (an iPhone 17 as one)."""
        if self.device != "iphone":
            return None
        if self.look_pref:
            return self.look_pref if self.look_pref in LOOKS else None
        udid = screen_status().get("udid") or self.last_udid
        kind = (self.setup.seen.get(udid) or {}).get("type") or ""
        return "iphone17" if str(kind).startswith(IPHONE17_TYPES) else None

    # the first-run setup window
    def open_setup(self) -> None:
        """Show the setup window (a second one only brings the first forward)."""
        if self.setup_proc is not None and self.setup_proc.poll() is None:
            hwnd = next(iter(_find_windows(SETUP_TITLE)), None)
            if hwnd:
                user32.ShowWindow(hwnd, 9)  # SW_RESTORE
                user32.SetForegroundWindow(hwnd)
            return
        url = f"http://{HOST}:{PORT}/setup.html"
        if ELECTRON.is_file() and (SHELL_DIR / "main.js").is_file():
            self.setup_proc = subprocess.Popen([str(ELECTRON), str(SHELL_DIR / "main.js"), "--mode=setup", f"--url={url}"], cwd=str(SHELL_DIR))
        else:
            os.startfile(url)  # noqa: S606 -- no shell: the default browser shows it

    def setup_state(self) -> dict:
        """Everything the setup window shows, read fresh (it asks about once a second)."""
        from handset.device import driver_status
        from handset.screen import MIN_IOS_MAJOR_FOR_VIDEO

        drv = driver_status()
        paired = _wifi_paired()
        usb_now = None
        try:
            usb_now = next((d["udid"] for d in list_devices() if d.get("connection", "USB") == "USB" and d.get("udid")), None)
        except (MuxError, OSError):
            pass
        known = self.setup.usb if self.setup.usb and self.setup.usb.get("udid") == usb_now else None
        device = None
        if usb_now:
            info = self._device_info(usb_now)
            dev = known.get("dev") if known else None
            device = {
                **info,
                "udid": usb_now,
                "cable": True,
                "checked": known is not None,  # the setup thread has looked at it
                "trusted": dev is not None,
                "devmode": dev is True,
            }
        else:
            # no cable: the device set up last, as the network sees it
            now = time.time()
            seen = {u: s for u, s in self.setup.seen.items() if now - s["at"] < 100}
            pick = self.last_udid if self.last_udid in seen else next(iter(seen), None)
            if pick:
                s = seen[pick]
                device = {
                    "udid": pick,
                    "cable": False,
                    "checked": True,
                    "kind": s["kind"],
                    "model": _model_name(s.get("type")),
                    "name": s.get("name"),
                    "version": s.get("version"),
                    "trusted": True,
                    "devmode": s.get("devmode") is not False,
                }
        if device:
            major = _major(device.get("version"))
            device["major"] = major
            device["supported"] = major is None or major >= MIN_IOS_MAJOR_FOR_VIDEO
            device["wifiPaired"] = device["udid"] in paired
            device["onNetwork"] = device["udid"] in self.setup.seen and time.time() - self.setup.seen[device["udid"]]["at"] < 100
        screen = screen_status()
        return {
            "driver": {"ready": bool(drv.get("ready"))},
            "minMajor": MIN_IOS_MAJOR_FOR_VIDEO,
            "device": device,
            "paired": len(paired),
            "stage": self.setup.stage,
            "screen": {k: screen.get(k) for k in ("phase", "transport", "udid", "error")},
            "publicNetwork": _public_networks(),
            "done": self.setup_done,
        }

    def _device_info(self, udid: str) -> dict:
        """Name, kind, model and system version of the device on the cable (kept a few seconds)."""
        from handset.device import read_handset

        hit = self._info_cache.get(udid)
        if hit and time.time() - hit[0] < 4:
            return hit[1]
        info: dict = {}
        try:
            values = read_handset(udid).get("info") or {}
            info = {
                "kind": "ipad" if "ipad" in str(values.get("DeviceClass", "")).lower() else "iphone",
                "model": _model_name(values.get("ProductType")),
                "name": values.get("DeviceName"),
                "version": values.get("ProductVersion"),
            }
        except (MuxError, OSError):
            pass
        self._info_cache[udid] = (time.time(), info)
        return info

    # switching between devices
    def _targets(self) -> list[dict]:
        """Devices that could be shown instead of the current one: on the cable, or seen on the
        network in the last ~100 s (the setup thread looks every 30 s)."""
        status = screen_status()
        current = status.get("udid") if status["phase"] in {"starting", "running"} else self.last_udid
        found: dict[str, dict] = {}
        try:
            for d in list_devices():
                if d.get("connection", "USB") == "USB" and d.get("udid"):
                    found[d["udid"]] = {"udid": d["udid"], "kind": self.kinds.get(d["udid"]), "name": None}
        except (MuxError, OSError):
            pass
        now = time.time()
        for udid, info in list(self.setup.seen.items()):
            if now - info["at"] < 100:
                found[udid] = {"udid": udid, "kind": info["kind"], "name": info["name"]}
        found.pop(current, None)
        return sorted(found.values(), key=lambda t: t["udid"])

    def _switch_label(self) -> dict | None:
        """What the menu's switch item names: the kind, or the device's own name when it is the
        same kind as the one shown (two iPhones)."""
        if not self.targets:
            return None
        t = self.targets[self.switch_i % len(self.targets)]
        return {"kind": t["kind"], "name": t["name"] if t["kind"] in {None, self.device} else None}

    def switch_to(self, target: dict) -> None:
        udid = target["udid"]
        log.info("switching to %s (%s)", udid, target.get("kind"))
        self.chosen, self.chosen_tries = udid, 3
        self.last_udid = udid
        if target.get("kind") in DEVICES and target["kind"] != self.device:
            self.device = target["kind"]
            self.relayout(force=True)  # the page starts over with that device's model
        self._save_center()
        self.targets_at = 0.0
        self.stopping = True

        def run() -> None:
            try:
                stop_screen(wait=6)
            finally:
                self.stopping = False
                self.retry = 5.0
                self.next_try = 0.0  # tick starts the chosen one

        threading.Thread(target=run, name="pane-switch", daemon=True).start()

    # placement
    def ensure_window(self) -> bool:
        if self.win.alive():
            return True
        cx, cy = self.center or self._default_center()
        self.monitor = Monitor(cx, cy)
        geo = geometry(self.landscape, self.monitor.scale, self.monitor.work, self.device, self.current_look())
        w, h = (round(v * self.monitor.scale) for v in geo["page"])
        if not self.win.launch(cx - w // 2, cy - h // 2, w, h, self.monitor.scale):
            return False
        if not self.win.wait_metrics(20):
            log.error("widget page did not load")
            return False
        self.geo = None
        self.relayout(force=True, place=False)
        self.win.wait_metrics(1.5, after=self.win.metrics_seq)  # let the page lay out at its size
        x, y = self.hidden_pos()
        self.win.move(x, y)
        return True

    def relayout(self, force: bool = False, place: bool = True) -> None:
        if not self.win.alive() or not self.win.metrics:
            return
        anchor = self.center or self._default_center()
        self.monitor = Monitor(*anchor)
        geo = geometry(self.landscape, self.win.dpr, self.monitor.work, self.device, self.current_look())
        if not force and self.geo == geo and self.win.size == self._page_px(geo):
            return
        self.geo = geo
        self.win.fit(*self._page_px(geo))
        if self.mode == "out":
            self.side = self._nearest_side()
        if place:
            x, y = self.out_pos() if self.mode == "out" else self.parked_pos() if self.mode == "tucked" else self.hidden_pos()
            self.win.move(x, y)
            self.apply_region()

    def _page_px(self, geo: dict) -> tuple[int, int]:
        return round(geo["page"][0] * self.win.dpr), round(geo["page"][1] * self.win.dpr)

    def apply_region(self) -> None:
        if self.geo is None:
            return
        if self.mode == "out":
            self.win.set_region(self.geo, None, self.shape)
        else:
            self.win.set_region(self.geo, self.monitor.rect, self.shape)

    def _box(self) -> tuple[int, int, int, int]:
        """The phone (front view, with its buttons) inside the page, physical px."""
        bx, by, bw, bh = self.geo["box"]
        d = self.win.dpr
        return round(bx * d), round(by * d), round(bw * d), round(bh * d)

    def _default_center(self) -> tuple[int, int]:
        mon = Monitor.primary()
        geo = geometry(self.landscape, mon.scale, mon.work, self.device, self.current_look())
        w = geo["box"][2] * mon.scale
        work = mon.work
        return (round(work[2] - MARGIN_DIP * mon.scale - w / 2), (work[1] + work[3]) // 2)

    def out_pos(self) -> tuple[int, int]:
        """Page position that puts the phone at self.center, kept inside the work area."""
        bx, by, bw, bh = self._box()
        cx, cy = self.center or self._default_center()
        work = self.monitor.work
        x = min(max(round(cx - bw / 2), work[0]), work[2] - bw)
        y = min(max(round(cy - bh / 2), work[1]), work[3] - bh)
        return x - bx, y - by

    def parked_pos(self) -> tuple[int, int]:
        bx, _, bw, _ = self._box()
        _, y = self.out_pos()
        keep = round((SLIVER_DIP + (PEEK_DIP if self.peeking else 0)) * self.win.dpr)
        rect = self.monitor.rect
        x = rect[2] - keep if self.side == "right" else rect[0] + keep - bw
        return x - bx, y

    def hidden_pos(self) -> tuple[int, int]:
        # The phone is off screen, but the page around it is not (with an empty region),
        # since Chrome stops painting a window that is fully off-screen.
        bx, _, bw, _ = self._box()
        _, y = self.out_pos()
        rect = self.monitor.rect
        x = rect[2] + 2 if self.side == "right" else rect[0] - bw - 2
        return x - bx, y

    def _nearest_side(self) -> str:
        bx, _, bw, _ = self._box()
        x, _ = self.out_pos()
        x += bx
        rect = self.monitor.rect
        right_free, left_free = self.monitor.free_edge("right"), self.monitor.free_edge("left")
        nearer_right = (rect[2] - (x + bw)) <= (x - rect[0])
        if right_free and (nearer_right or not left_free):
            return "right"
        if left_free:
            return "left"
        return "right" if nearer_right else "left"

    def go(self, mode: str) -> None:
        if mode == "hidden":
            self.peeking = False
            if self.win.alive() and self.win.shown:
                x, y = self.hidden_pos()
                self.win.slide(x, y, ms=220)
                self.win.hide()
            self.mode = "hidden"
            return
        if not self.ensure_window():
            return
        if self.mode == "hidden" or not self.win.shown:
            self.side = self._nearest_side()
            x, y = self.hidden_pos()
            self.win.move(x, y)
            self.mode = mode
            self.win.set_region(self.geo, None, self.shape)  # whole phone while it slides in
        self.mode = mode
        self.peeking = False
        if mode == "out":
            self.win.set_region(self.geo, None, self.shape)
            x, y = self.out_pos()
            self.win.slide(x, y, ms=280)
            self.next_try = 0.0
        else:  # tucked
            self.side = self._nearest_side()
            self.tucked_at = time.time()
            x, y = self.parked_pos()
            self.win.slide(x, y, ms=260)
            self.apply_region()

    def after_drag(self) -> None:
        x, y = self.win.pos
        bx, by, bw, bh = self._box()
        self.center = (x + bx + bw // 2, y + by + bh // 2)
        old = self.monitor.rect
        self.monitor = Monitor(*self.center)
        if self.monitor.rect != old:
            self.relayout(force=True)
        bx, by, bw, bh = self._box()
        ox, oy = self.out_pos()
        if (ox, oy) != self.win.pos:  # dropped partly off screen: pull it back in
            self.win.slide(ox, oy, ms=180)
        self.center = (ox + bx + bw // 2, oy + by + bh // 2)
        self.side = self._nearest_side()
        self._save_center()

    def _load_center(self) -> tuple[int, int] | None:
        try:
            data = json.loads(PLACE_FILE.read_text(encoding="utf-8"))
            return int(data["cx"]), int(data["cy"])
        except (OSError, ValueError, KeyError, TypeError):
            return None

    def _pick_udid(self) -> str | None:
        """Which device to start when several are paired: one on the cable wins (None lets
        start_screen pick it), then the one shown last, then the others in turn."""
        from handset.wifi import wifi_paired_udids

        if self.chosen and self.chosen_tries > 0:
            self.chosen_tries -= 1
            return self.chosen
        try:
            if any(d.get("connection", "USB") == "USB" for d in list_devices()):
                return None
        except (MuxError, OSError):
            pass
        paired = wifi_paired_udids()
        if len(paired) <= 1:
            return None
        order = ([self.last_udid] if self.last_udid in paired else []) + [u for u in paired if u != self.last_udid]
        udid = order[self.pick_i % len(order)]
        self.pick_i += 1
        return udid

    def _load_value(self, key: str):
        try:
            return json.loads(PLACE_FILE.read_text(encoding="utf-8")).get(key)
        except (OSError, ValueError, AttributeError):
            return None

    def _load_device(self) -> str:
        try:
            device = json.loads(PLACE_FILE.read_text(encoding="utf-8")).get("device")
        except (OSError, ValueError, AttributeError):
            device = None
        return device if device in DEVICES else "iphone"

    def _save_center(self) -> None:
        data = {
            "device": getattr(self, "device", "iphone"),
            "udid": getattr(self, "last_udid", None),
            "kinds": getattr(self, "kinds", {}),
            "setup_done": getattr(self, "setup_done", False),
            "look": getattr(self, "look_pref", None),
        }
        if self.center:
            data.update(cx=self.center[0], cy=self.center[1])
        try:
            PLACE_FILE.write_text(json.dumps(data), encoding="utf-8")
        except OSError:
            pass


# --- entry point -----------------------------------------------------------------


def _setup_logging() -> None:
    import sys

    DATA_DIR.mkdir(parents=True, exist_ok=True)
    handler = logging.FileHandler(DATA_DIR / "widget.log", encoding="utf-8")
    handler.setFormatter(logging.Formatter("%(asctime)s %(levelname)s %(name)s: %(message)s"))
    logging.basicConfig(level=logging.INFO, handlers=[handler])
    if sys.stdout is None or sys.stderr is None:
        stream = open(DATA_DIR / "widget.log", "a", encoding="utf-8", buffering=1)
        sys.stdout = sys.stdout or stream
        sys.stderr = sys.stderr or stream


def _already_running() -> bool:
    with socket.socket() as probe:
        probe.settimeout(0.5)
        return probe.connect_ex((HOST, PORT)) == 0


def main() -> None:
    _setup_logging()
    user32.SetProcessDpiAwarenessContext(ctypes.c_void_p(-4))  # per-monitor v2: real pixels everywhere
    if _already_running():
        # A second launch (shortcut) just slides the phone out.
        try:
            request = urllib.request.Request(f"http://{HOST}:{PORT}/api/widget/out", data=b"{}", method="POST")
            urllib.request.urlopen(request, timeout=3).read()
        except OSError:
            pass
        return
    widget = Widget()
    srv.WIDGET_HANDLER = widget.handle
    server = srv.SingleServer((HOST, PORT), srv.Handler)
    threading.Thread(target=server.serve_forever, name="pane-server", daemon=True).start()
    log.info("Pane widget listening on %s", PAGE)
    widget.run()


if __name__ == "__main__":
    main()
