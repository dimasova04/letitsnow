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
  let musicVol = 0.6;
  let sfxVol = 0.6;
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
    master.gain.value = 1;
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
    applyGains();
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
    if (padNodes) tone(root * Math.pow(2, semi / 12) * 2, now, 2.4, "sine", musicGain, 0.045);
    step += 1;
  }

  function clamp01(v) {
    return Math.max(0, Math.min(1, Number(v) || 0));
  }

  function applyGains() {
    if (master) master.gain.value = 1;
    if (musicGain) musicGain.gain.value = 0.2 * musicVol;
    if (sfxGain) sfxGain.gain.value = 0.4 * sfxVol;
  }

  function setMusic(v) {
    musicVol = clamp01(v);
    applyGains();
  }

  function setSfx(v) {
    sfxVol = clamp01(v);
    applyGains();
  }

  function setVolume(v) {
    setMusic(v);
    setSfx(v);
  }

  function syncDay(n) {
    const next = Math.max(1, n || 1);
    if (next !== day) step = 0;
    day = next;
    if (running) holdDrone();
  }

  let padNodes = null;

  function holdPad() {
    if (padNodes || !ctx) return;
    const root = ROOTS[motifIndex()] / 2;
    padNodes = [root, root * 1.5, root * 2].map(function (freq, i) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.value = freq;
      gain.gain.value = i === 0 ? 0.075 : 0.032;
      osc.connect(gain);
      gain.connect(musicGain);
      osc.start();
      return { osc: osc, gain: gain };
    });
  }

  function releasePad() {
    if (!padNodes || !ctx) {
      padNodes = null;
      return;
    }
    const now = ctx.currentTime;
    padNodes.forEach(function (n) {
      n.gain.gain.setTargetAtTime(0.0001, now, 0.25);
      try { n.osc.stop(now + 0.9); } catch (e) { /* already stopped */ }
    });
    padNodes = null;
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

  function menu(on) {
    start();
    if (on) holdPad();
    else releasePad();
  }

  let engineGain = null;
  let engineFilter = null;
  let engineOsc = null;

  function ensureEngine() {
    if (engineGain || !ctx) return;
    engineGain = ctx.createGain();
    engineGain.gain.value = 0.0001;
    engineFilter = ctx.createBiquadFilter();
    engineFilter.type = "lowpass";
    engineFilter.frequency.value = 240;
    engineFilter.Q.value = 0.7;
    engineFilter.connect(engineGain);
    engineGain.connect(sfxGain);
    const noiseData = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const samples = noiseData.getChannelData(0);
    let n = 0;
    for (let i = 0; i < samples.length; i++) {
      n = (n * 16807 + 11) % 2147483647;
      samples[i] = n / 2147483647 * 2 - 1;
    }
    const noise = ctx.createBufferSource();
    noise.buffer = noiseData;
    noise.loop = true;
    const noiseGain = ctx.createGain();
    noiseGain.gain.value = 0.22;
    const noiseFilter = ctx.createBiquadFilter();
    noiseFilter.type = "bandpass";
    noiseFilter.frequency.value = 85;
    noiseFilter.Q.value = 0.6;
    noise.connect(noiseFilter);
    noiseFilter.connect(noiseGain);
    noiseGain.connect(engineFilter);
    noise.start();
    engineOsc = [];
    [52, 53.4, 104].forEach(function (freq, i) {
      const osc = ctx.createOscillator();
      osc.type = i === 2 ? "triangle" : "sawtooth";
      osc.frequency.value = freq;
      const gain = ctx.createGain();
      gain.gain.value = i === 2 ? 0.22 : 0.11;
      osc.connect(gain);
      gain.connect(engineFilter);
      osc.start();
      engineOsc.push(osc);
    });
  }

  // Idle while someone is sitting on the snowmobile, higher with the throttle.
  // The settings slider is master.gain, so this follows it.
  function engine(on, rev) {
    if (!on) {
      if (engineGain && ctx) engineGain.gain.setTargetAtTime(0.0001, ctx.currentTime, 0.1);
      return;
    }
    if (!ensure()) return;
    if (ctx.state === "suspended") ctx.resume();
    ensureEngine();
    const t = Math.max(0, Math.min(1, Number(rev) || 0));
    const wobble = 1 + Math.sin(ctx.currentTime * (7 + t * 16)) * (0.012 + t * 0.02);
    const base = (48 + t * 42) * wobble;
    engineOsc[0].frequency.setTargetAtTime(base, ctx.currentTime, 0.05);
    engineOsc[1].frequency.setTargetAtTime(base * 1.035, ctx.currentTime, 0.05);
    engineOsc[2].frequency.setTargetAtTime(base * 2, ctx.currentTime, 0.05);
    engineFilter.frequency.setTargetAtTime(200 + t * 520, ctx.currentTime, 0.08);
    engineGain.gain.setTargetAtTime(0.16 + t * 0.3, ctx.currentTime, 0.06);
  }

  function hum() {
    if (sfxVol <= 0 || !ensure()) return;
    if (ctx.state === "suspended") ctx.resume();
    const now = ctx.currentTime;
    const f = 118 + Math.random() * 36;
    tone(f, now, 0.4, "sine", sfxGain, 0.14);
    tone(f * 1.5, now, 0.32, "sine", sfxGain, 0.04);
  }

  function receipt() {
    if (sfxVol <= 0 || !ctx || ctx.state !== "running") return;
    const now = ctx.currentTime;
    tone(523.25, now, 0.19, "triangle", sfxGain, 0.10);
    tone(783.99, now + 0.065, 0.24, "sine", sfxGain, 0.075);
  }

  window.SnowAudio = {
    setVolume: setVolume,
    setMusic: setMusic,
    setSfx: setSfx,
    start: start,
    menu: menu,
    syncDay: syncDay,
    hum: hum,
    receipt: receipt,
    engine: engine,
  };
})();
