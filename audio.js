/* Original winter bed and guest hums for Let it Snow.
   Synthesized in the browser from notes written for this game.
   No recorded track and no third-party audio. */
(function () {
  "use strict";

  const MOTIFS = [
    [0, 3, 7, 10, 7, 5],
    [0, 2, 7, 9, 7, 4],
    [0, 5, 7, 12, 7, 3],
  ];
  const ROOTS = [220, 196, 174.61];

  let ctx = null;
  let master = null;
  let musicGain = null;
  let sfxGain = null;
  let drone = null;
  let volume = 0.6;
  let day = 1;
  let timer = null;
  let step = 0;
  let running = false;

  function ensure() {
    if (ctx) return ctx;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    ctx = new AC();
    master = ctx.createGain();
    master.gain.value = volume;
    const bedFilter = ctx.createBiquadFilter();
    bedFilter.type = "lowpass";
    bedFilter.frequency.value = 880;
    musicGain = ctx.createGain();
    musicGain.gain.value = 0.2;
    musicGain.connect(bedFilter);
    bedFilter.connect(master);
    sfxGain = ctx.createGain();
    sfxGain.gain.value = 0.4;
    sfxGain.connect(master);
    master.connect(ctx.destination);
    return ctx;
  }

  function tone(freq, when, dur, type, dest, peak) {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, when);
    gain.gain.setValueAtTime(0.0001, when);
    gain.gain.exponentialRampToValueAtTime(Math.max(0.0001, peak), when + 0.09);
    gain.gain.exponentialRampToValueAtTime(0.0001, when + dur);
    osc.connect(gain);
    gain.connect(dest);
    osc.start(when);
    osc.stop(when + dur + 0.06);
  }

  function motifIndex() {
    return (Math.max(1, day) - 1) % MOTIFS.length;
  }

  function holdDrone() {
    const freq = ROOTS[motifIndex()] / 2;
    if (!drone) {
      drone = ctx.createOscillator();
      const gain = ctx.createGain();
      gain.gain.value = 0.045;
      drone.type = "sine";
      drone.frequency.value = freq;
      drone.connect(gain);
      gain.connect(musicGain);
      drone.start();
      return;
    }
    drone.frequency.setTargetAtTime(freq, ctx.currentTime, 0.35);
  }

  function playNote() {
    if (!ctx || !running) return;
    const motif = MOTIFS[motifIndex()];
    const root = ROOTS[motifIndex()];
    const semi = motif[step % motif.length];
    const now = ctx.currentTime;
    tone(root * Math.pow(2, semi / 12), now, 1.55, "triangle", musicGain, 0.18);
    tone(root / 2, now, 1.7, "sine", musicGain, 0.05);
    step += 1;
  }

  function setVolume(v) {
    volume = Math.max(0, Math.min(1, Number(v) || 0));
    if (master) master.gain.value = volume;
  }

  function syncDay(n) {
    const next = Math.max(1, n || 1);
    if (next !== day) step = 0;
    day = next;
    if (running) holdDrone();
  }

  function start() {
    if (!ensure()) return;
    if (ctx.state === "suspended") ctx.resume();
    holdDrone();
    if (running) return;
    running = true;
    playNote();
    timer = setInterval(playNote, 1900);
  }

  function hum() {
    if (volume <= 0 || !ensure()) return;
    if (ctx.state === "suspended") ctx.resume();
    const now = ctx.currentTime;
    const f = 118 + Math.random() * 36;
    tone(f, now, 0.4, "sine", sfxGain, 0.14);
    tone(f * 1.5, now, 0.32, "sine", sfxGain, 0.04);
  }

  window.SnowAudio = {
    setVolume: setVolume,
    start: start,
    syncDay: syncDay,
    hum: hum,
  };
})();
