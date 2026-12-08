"use strict";
window.omni.onProgress((text) => {
  document.getElementById("progress-text").textContent = text;
});
