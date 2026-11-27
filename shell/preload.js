// Tells the widget page it runs in the transparent Electron shell (draw with alpha, add a shadow).
const { contextBridge } = require("electron");

contextBridge.exposeInMainWorld("paneShell", { transparent: true });
