// Transparent window for the Pane iPhone widget. The Python host (handset/widget.py) starts this,
// then moves, shows and hides the window itself; the page draws the phone with real alpha, so the
// edges are smooth and the phone can cast a soft shadow on the desktop.
// Clicks pass through everywhere except over the phone: the host cuts the window's hit area to it.
const path = require("path");
const { app, BrowserWindow, nativeTheme } = require("electron");

const arg = (name, fallback) => {
  const hit = process.argv.find((a) => a.startsWith(`--${name}=`));
  return hit ? hit.slice(name.length + 3) : fallback;
};
const url = arg("url", "http://127.0.0.1:8765/widget.html");
const bounds = {
  x: Number(arg("x", 100)),
  y: Number(arg("y", 100)),
  width: Number(arg("w", 1000)),
  height: Number(arg("h", 1000)),
};

app.commandLine.appendSwitch("disable-renderer-backgrounding");
app.commandLine.appendSwitch("disable-background-timer-throttling");
app.commandLine.appendSwitch("force_high_performance_gpu");

// --mode=setup: the first-run setup window, a plain app window beside the widget (its own
// profile, so each mode has one instance of its own)
const mode = arg("mode", "widget");
if (mode === "setup") app.setPath("userData", path.join(app.getPath("appData"), "Ledge Setup"));

if (!app.requestSingleInstanceLock()) app.exit(0);

function openSetup() {
  const dark = nativeTheme.shouldUseDarkColors;
  const win = new BrowserWindow({
    width: 940,
    height: 640,
    minWidth: 820,
    minHeight: 580,
    title: "Ledge Setup",
    icon: path.join(__dirname, "ledge.ico"),
    backgroundColor: dark ? "#101318" : "#f5f6f8",
    titleBarStyle: "hidden",
    titleBarOverlay: { color: dark ? "#101318" : "#f5f6f8", symbolColor: dark ? "#eceff4" : "#14171f", height: 40 },
    maximizable: false,
    fullscreenable: false,
    show: false,
    autoHideMenuBar: true,
    webPreferences: { spellcheck: false },
  });
  win.on("page-title-updated", (e) => e.preventDefault()); // the host finds the window by this title
  win.loadURL(url);
  win.once("ready-to-show", () => win.show());
  app.on("second-instance", () => {
    if (win.isMinimized()) win.restore();
    win.focus();
  });
  nativeTheme.on("updated", () => {
    const d = nativeTheme.shouldUseDarkColors;
    win.setTitleBarOverlay({ color: d ? "#101318" : "#f5f6f8", symbolColor: d ? "#eceff4" : "#14171f" });
  });
}

app.whenReady().then(() => {
  if (mode === "setup") return openSetup();
  const win = new BrowserWindow({
    ...bounds,
    title: "Pane Widget",
    transparent: true,
    backgroundColor: "#00000000",
    frame: false,
    resizable: true, // lets the host size the window to the exact pixel
    maximizable: false,
    minimizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    alwaysOnTop: true,
    hasShadow: false,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      autoplayPolicy: "no-user-gesture-required", // the device's sound plays without a click first
      backgroundThrottling: false,
      spellcheck: false,
    },
  });
  win.setAlwaysOnTop(true, "floating");
  // Clicks around the phone fall through thanks to the window region the host sets (it shapes
  // hit-testing only; DirectComposition still draws the whole window, shadow included).
  // setIgnoreMouseEvents is not used: its layered style makes a transparent window invisible.
  win.on("page-title-updated", (e) => e.preventDefault()); // the host finds the window by this title
  // page errors and warnings go to %LOCALAPPDATA%\Pane\shell.log
  const logFile = path.join(process.env.LOCALAPPDATA || app.getPath("userData"), "Pane", "shell.log");
  win.webContents.on("console-message", (details) => {
    const level = details.level || "";
    if (level === "error" || level === "warning" || level === 2 || level === 3) {
      const line = `${new Date().toISOString()} ${level} ${details.message} (${details.sourceId || ""}:${details.lineNumber || ""})\n`;
      require("fs").appendFile(logFile, line, () => {});
    }
  });
  win.webContents.on("render-process-gone", () => app.exit(1)); // the host starts a fresh one
  win.loadURL(url);
  // Shown once and never hidden from outside: a transparent window shown or hidden with plain
  // Win32 calls stays blank. When the phone is away the page simply draws nothing.
  win.once("ready-to-show", () => win.showInactive());
});

app.on("window-all-closed", () => app.quit());
