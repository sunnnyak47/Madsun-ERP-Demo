"use strict";
const { ipcRenderer } = require("electron");
window.addEventListener("DOMContentLoaded", () => {
  const $ = (id) => document.getElementById(id);
  ipcRenderer.on("prompt-show", (_e, { message, value }) => {
    $("message").textContent = message; $("value").value = value;
    ipcRenderer.send("prompt-ready", document.body.scrollHeight);
    $("value").focus(); $("value").select();
  });
  $("form").addEventListener("submit", (e) => { e.preventDefault(); ipcRenderer.send("prompt-answer", $("value").value); });
  $("cancel").addEventListener("click", () => ipcRenderer.send("prompt-answer", null));
  window.addEventListener("keydown", (e) => { if (e.key === "Escape") ipcRenderer.send("prompt-answer", null); });
});
