// Two more model voices after “Correct”: a Canadian and an American woman reading the same words.
// Their clips sit one after another in women.mp3; window.__VOICES maps each spot to its two clips.
(() => {
  "use strict";
  const V = window.__VOICES || {};
  const lis = [...document.querySelectorAll("#list .notes li")];
  if (!lis.length) return;
  const LABEL = {a: "Canadian woman", b: "American woman"};
  const wu = new Audio("women.mp3");
  wu.preload = "none";
  const au = document.getElementById("au"), mu = document.getElementById("mu"), status = document.getElementById("status"), loop = document.getElementById("loop");
  let startAt = null, stopAt = null;

  function play(seg, label) {
    if (au) au.pause();
    if (mu) mu.pause();
    startAt = seg[0]; stopAt = seg[1];
    wu.currentTime = seg[0];
    const p = wu.play();
    if (p && p.catch) p.catch(() => { if (status) status.textContent = "Tap play again to allow audio."; });
    if (status) status.textContent = "Playing: " + label;
  }
  function tick() {
    if (stopAt !== null && !wu.paused && wu.currentTime >= stopAt) {
      if (loop && loop.checked) wu.currentTime = startAt; else { wu.pause(); stopAt = null; }
    }
    requestAnimationFrame(tick);
  }
  requestAnimationFrame(tick);
  // The page's own players and this one never sound together.
  [au, mu].forEach(el => { if (el) el.addEventListener("play", () => { wu.pause(); stopAt = null; }); });
  // Follow the speed buttons.
  const setRate = r => { wu.playbackRate = r; try { wu.preservesPitch = true; } catch (e) { /* optional */ } };
  document.querySelectorAll(".seg button").forEach(b => {
    if (b.getAttribute("aria-pressed") === "true") setRate(+b.dataset.r);
    b.addEventListener("click", () => setRate(+b.dataset.r));
  });

  lis.forEach((li, i) => {
    const clips = V[i + 1], row = li.querySelector(".ab");
    if (!clips || !row) return;
    const word = (li.querySelector("b") || {}).textContent || "";
    const after = row.querySelector(".ab2") || row.querySelector(".ab1");
    let last = after;
    for (const k of ["a", "b"]) {
      if (!clips[k]) continue;
      const btn = document.createElement("button");
      btn.type = "button"; btn.className = "ab4"; btn.textContent = "▶ " + LABEL[k];
      btn.addEventListener("click", () => play(clips[k], "#" + (i + 1) + " " + LABEL[k] + ": “" + word + "”"));
      if (last) last.after(btn); else row.append(btn);
      last = btn;
    }
  });
})();
