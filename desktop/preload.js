"use strict";
const { contextBridge, ipcRenderer } = require("electron");
contextBridge.exposeInMainWorld("madsun", {
  chooseBackup: () => ipcRenderer.invoke("choose-backup"),
  chooseFolder: () => ipcRenderer.invoke("choose-folder"),
  showBackups: () => ipcRenderer.invoke("show-backups"),
  restart: () => ipcRenderer.invoke("restart"),
});
contextBridge.executeInMainWorld({
  func: (prompt, ask) => {
    window.prompt = (message, value) => prompt(String(message ?? ""), String(value ?? ""));
    window.confirm = (message) => ask(String(message ?? ""), true);
    window.alert = (message) => { ask(String(message ?? ""), false); };
  },
  args: [(message, value) => ipcRenderer.sendSync("prompt", { message, value }), (message, confirm) => ipcRenderer.sendSync("ask", { message, confirm })],
});
