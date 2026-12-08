/* Let it Snow — first-person resort counter. */
(function () {
  "use strict";

  const R = window.Resort;
  const canvas = document.getElementById("view");
  if (!R || !canvas) return;

  const W = 1280;
  const H = 720;
  const SAVE = "let-it-snow-v2";
  const SPOTS = [
    { id: "counter", x: 0, name: "Магазин" },
    { id: "groomer", x: 1.7, name: "Ратрак" },
    { id: "lift", x: 3.05, name: "Подъёмник" },
  ];

  let world = null;
  const q = new URLSearchParams(location.search);
  const speed = Math.max(1, Number(q.get("speed")) || 1);
  const auto = q.get("auto") === "1";
  const debug = auto || q.get("debug") === "1";

  const els = {
    line: document.getElementById("resort-line"),
    cash: document.getElementById("cash"),
    rate: document.getElementById("rate"),
    mult: document.getElementById("mult"),
    bubble: document.getElementById("bubble"),
    floaters: document.getElementById("floaters"),
    spot: document.getElementById("spot"),
    walk: document.getElementById("walk"),
    goal: document.getElementById("goal"),
    hint: document.getElementById("hint"),
    log: document.getElementById("log"),
    tablet: document.getElementById("tablet"),
    tabs: document.getElementById("tablet-tabs"),
    tabletHint: document.getElementById("tablet-hint"),
    body: document.getElementById("tablet-body"),
    brief: document.getElementById("brief"),
    briefCategory: document.getElementById("brief-category"),
    briefProgress: document.getElementById("brief-progress"),
    briefTitle: document.getElementById("brief-title"),
    briefMsg: document.getElementById("brief-msg"),
    briefNextKey: document.getElementById("brief-next-key"),
    mark: document.getElementById("intro-mark"),
    computerPrompt: document.getElementById("computer-prompt"),
    doorPrompt: document.getElementById("door-prompt"),
    liftPrompt: document.getElementById("lift-prompt"),
    shiftReport: document.getElementById("shift-report"),
  };

  let lastSaveText = null;
  let state = loadState(q.get("fresh") === "1");
  const EYE = 1.61;
  const WALK = 3.4;
  const RUN = 5.4;
  const BLADE_UP_SPEED_MULTIPLIER = 1.5;
  const PARK = { x: -5.4, z: -1.1, yaw: -0.62 };
  const GARAGE_PARK = { x: -11.65, z: -3, yaw: -Math.PI / 2 };
  const TABLE = { x: -1.55, z: 2.35 };
  const SKI_RACK = { x: -2.55, z: 2.4 };
  const BOARD_RACK = { x: 2.55, z: 4.55 };
  const COMPUTER = { x: 5.75, z: 3.15 };
  const SHOP_SIGN = { x: 2.15, z: 0 };
  const GEAR_BLURB = {
    ski1: "Короткие лыжи для первого утра на горке.",
    ski2: "Держат дугу на подготовленной трассе.",
    ski3: "Жёсткие, для быстрого спуска.",
    board1: "Мягкая доска, чтобы встать и поехать.",
    board2: "Для нарезанного склона и уверенной дуги.",
    board3: "Жёсткая доска для скорости.",
  };
  let cart = [];
  const LIFT_POS = { x: 18, z: -15 };
  // The hill stays wide. The yellow guide is only the snow to groom now.
  const SLOPE_RECT = { x0: -14, x1: 22, z0: -93, z1: -19 };
  const DRIVE_TOP = SLOPE_RECT.z0 - 2; // Запас за разметкой для задней волокуши.
  const GUIDE = { x0: 14.4, x1: 17.4, z0: -93, z1: -19 };
  function spawnCam() {
    if (state && state.intro && !state.intro.done && !state.intro.groomed) {
      return { x: -1.6, y: EYE, z: -4.4, yaw: 2.19, pitch: -0.07 };
    }
    return { x: 0.15, y: EYE, z: -1.25, yaw: Math.PI, pitch: -0.02 };
  }
  // Заставка: камера сбоку от кассы, взгляд вверх по склону на хребет.
  // Медленный дрейф, игрок на «Играть» всё равно начинает с крыльца.
  function titleCam(now) {
    const t = (now || 0) * 0.001;
    return {
      x: -14.2 + Math.sin(t * 0.07) * 0.7,
      y: 8.6 + Math.sin(t * 0.1) * 0.22,
      z: -6.2 + Math.cos(t * 0.06) * 0.45,
      yaw: -0.58 + Math.sin(t * 0.08) * 0.035,
      pitch: 0.18 + Math.sin(t * 0.05) * 0.015,
    };
  }
  let cam = spawnCam();
  let drivePose = { x: PARK.x, z: PARK.z, yaw: PARK.yaw };
  let driveOrbit = 0;
  let drivePitch = 0;
  let driving = false;
  let bladeDown = false;
  let strips = [];
  let doorsOpen = false;
  let hasSession = false;
  let saveWarning = false;
  const held = {};
  let briefSig = "";
  let introHandoffUntil = 0;
  let promptsHidden = false;
  let tabletOpen = false;
  let tabletTab = "shop";
  let recaptureFromTablet = false;
  let spot = null;
  let flash = 0;
  let hudSig = "";
  let clockSig = "";
  let lastTick = performance.now();
  let saveIn = 0;
  let chartIn = 0;
  let earnedMark = state.earned;
  const buckets = [];
  const flakes = [];
  const logLines = [];
  for (let i = 0; i < 36; i++) flakes.push({ x: (i * 47) % W, y: (i * 29) % H, v: 12 + (i % 5) * 4 });

  function stars(n) {
    return Math.round(n).toLocaleString("ru-RU") + " ★";
  }
  function esc(s) {
    return String(s).replace(/[&<>"]/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c];
    });
  }
  function setupIntro(s) {
    s.pairs.ski1 = 0;
    s.rack = [];
    s.boxes = [];
    s.cash = 0;
    s.queue = [];
    s.hands = null;
    s.till = null;
    s.returns = [];
    s.rentals = [];
    s.passes = [];
    s.lessons = [];
    s.spawnIn = 12;
    s.intro = {
      done: false,
      started: false,
      left: true,
      seated: false,
      ups: 0,
      downs: 0,
      groomed: false,
      shop: false,
      bought: false,
      letter: false,
      served: 0,
      returned: false,
      desk: false,
      msg: "Перед вами письмо от вашего дедушки. Нажмите E и прочитайте его.",
    };
    s.intro.started = true;
    return s;
  }
  function savedText() {
    try { return localStorage.getItem(SAVE); } catch (e) { return null; }
  }
  function readSave(text = savedText()) {
    try {
      const raw = JSON.parse(text || "null");
      if (raw && raw.pairs && raw.staff && ["groom", "open", "shut"].includes(raw.phase) &&
          Number.isInteger(raw.resort) && R.RESORTS[raw.resort] && Number.isInteger(raw.day) && raw.day > 0) return raw;
    } catch (e) { /* A missing or unreadable save can be recovered with a new game. */ }
    return null;
  }
  function loadState(fresh) {
    if (fresh) {
      try { localStorage.removeItem(SAVE); } catch (e) { /* Storage is unavailable. */ }
    }
    lastSaveText = savedText();
    const saved = readSave(lastSaveText);
    if (saved && !saved.intro) saved.intro = { done: true };
    if (saved && saved.intro.letter == null && saved.intro.started) saved.intro.letter = true;
    const next = saved || setupIntro(R.freshState());
    R.ensureModel(next);
    if (next.phase === "open") next.dayClock = true;
    if (next.intro && !next.intro.done && R.slopeReady(next)) {
      next.intro.groomed = true;
      next.intro.letter = true;
      next.intro.started = true;
    }
    return next;
  }
  function hasSave() {
    return hasSession || !!readSave();
  }
  function paintContinue() {
    const btn = document.getElementById("launch-continue");
    if (btn) btn.hidden = !hasSave();
  }
  function freshMorning() {
    state = setupIntro(R.freshState());
    R.ensureModel(state);
    sleepAnim = null;
    const fade = document.getElementById("sleep-fade");
    if (fade) fade.style.opacity = "0";
    clearMovement();
    cart = [];
    promptsHidden = false;
    introHandoffUntil = 0;
    restoreScene();
    buckets.length = 0;
    earnedMark = 0;
    persist(true);
  }
  function introOn() { return !!(state.intro && !state.intro.done); }
  function nearMachine() {
    if (driving) return false;
    const dx = cam.x - drivePose.x;
    const dz = cam.z - drivePose.z;
    return dx * dx + dz * dz < 9;
  }
  function persist(replace) {
    state.scene = { player: cam, machine: drivePose, groomed: strips, doorsOpen: doorsOpen, driving: driving, bladeDown: bladeDown };
    try {
      if (!replace && localStorage.getItem(SAVE) !== lastSaveText) {
        if (!saveWarning) say("Сохранение обновилось в другой вкладке. Перезагрузите страницу, чтобы продолжить с него.");
        saveWarning = true;
        return;
      }
      const next = JSON.stringify(state);
      localStorage.setItem(SAVE, next);
      lastSaveText = next;
      saveWarning = false;
    } catch (e) {
      if (!saveWarning) say("Сохранение недоступно. Прогресс хранится до закрытия страницы.");
      saveWarning = true;
    }
  }
  function restoreScene() {
    cam = spawnCam();
    Object.assign(drivePose, PARK);
    driving = false;
    bladeDown = false;
    strips = [];
    doorsOpen = false;
    const saved = state.scene;
    if (!saved) return;
    doorsOpen = saved.doorsOpen === true;
    const player = saved.player;
    if (player && [player.x, player.z, player.yaw, player.pitch].every(Number.isFinite) && walkable(player.x, player.z)) {
      cam.x = player.x;
      cam.z = player.z;
      cam.yaw = player.yaw;
      cam.pitch = Math.max(-1.15, Math.min(1.15, player.pitch));
    }
    const machine = saved.machine;
    if (machine && [machine.x, machine.z, machine.yaw].every(Number.isFinite) && inDrive(machine.x, machine.z)) {
      drivePose.x = machine.x;
      drivePose.z = machine.z;
      drivePose.yaw = machine.yaw;
      driving = saved.driving === true;
      bladeDown = driving && saved.bladeDown === true;
    }
    if (Array.isArray(saved.groomed)) {
      strips = saved.groomed.filter(function (s) {
        return s && [s.x, s.z, s.w, s.l].every(Number.isFinite) && s.w > 0 && s.w <= 4 && s.l > 0 && s.l <= GUIDE.z1 - GUIDE.z0;
      });
    }
  }
  function say(text) {
    if (!text) return;
    logLines.unshift(text);
    els.log.textContent = logLines.slice(0, 3).join(" · ");
    const node = document.createElement("span");
    node.className = "floater";
    node.textContent = text;
    els.floaters.appendChild(node);
    setTimeout(function () { node.remove(); }, Math.max(1400, Math.min(4600, text.length * 48)));
  }
  function take(events) {
    (events || []).forEach(function (e) {
      if (e.type === "sale") {
        const shift = shiftStats();
        shift.sales += 1;
        shift.revenue += e.amount || 0;
        if (state.intro && !state.intro.done) state.intro.served = (state.intro.served | 0) + 1;
      }
      if (e.type === "return") shiftStats().returns += 1;
      if (e.type === "sale" || e.type === "return" || e.type === "rescue" || e.type === "upgrade" || e.type === "open" || e.type === "achieve" || e.type === "refuse" || e.type === "analog" || e.type === "morning" || e.type === "nope" || e.type === "shift-event" || e.type === "shift-bonus") {
        say(e.text);
      }
      if (window.SnowAudio) {
        if (e.type === "sale" || e.type === "shift-bonus") window.SnowAudio.receipt();
        if (e.type === "return") window.SnowAudio.hum();
      }
      if (e.type === "upgrade" || e.type === "open") flash = 0.45;
      if (e.type === "open") dismount();
      if (e.type === "morning") {
        if (driving) dismount();
        resetPass();
        if (!insideGarage(drivePose.x, drivePose.z)) Object.assign(drivePose, PARK);
      }
    });
    if (tabletOpen && events && events.length) paintTablet();
    if (spot && events && events.length) paintSpot();
  }

  function shiftStats() {
    if (!state.shift || state.shift.day !== state.day || state.shift.resort !== state.resort) {
      state.shift = { day: state.day, resort: state.resort, sales: 0, revenue: 0, returns: 0 };
    }
    return state.shift;
  }

  function atCounter() {
    return !driving && cam.z > 2.32 && cam.z < 3.7 && Math.abs(cam.x) < 2.7;
  }
  function nearPoint(p, reach) {
    if (driving) return false;
    const dx = cam.x - p.x;
    const dz = cam.z - p.z;
    return dx * dx + dz * dz < reach * reach;
  }
  function atDoor() {
    return Math.abs(cam.x) < 1.25 && cam.z > -1.85 && cam.z < 1.15;
  }
  function atTable() { return nearPoint(TABLE, 1.45); }
  function atComputer() { return nearPoint(COMPUTER, 1.35); }
  function atLift() {
    if (driving) return false;
    if (nearPoint({ x: 18, z: -26 }, 9)) return true;
    return nearPoint(LIFT_POS, 6);
  }
  function walkable(x, z) {
    if (hitsGarage(x, z, 0.22, 0.32)) return false;
    // Order table footprint, including a body radius so the hall table is solid.
    if (Math.abs(x - TABLE.x) < 1.05 && Math.abs(z - TABLE.z) < 0.85) return false;
    // Shop floor, behind the slope-facing wall.
    if (z >= 0.4 && z <= 5.85 && Math.abs(x) <= 3.35) {
      // Стойка выдачи из shop.glb: центр z ≈ 1.8, верх на высоте глаз не доходит.
      // Старый запрет был на z 4, и камера проходила сквозь столешницу.
      const counter = z > 1.28 && z < 2.32 && Math.abs(x) < 2.5;
      if (counter) return false;
      return true;
    }
    // Rest-room opening from the shop: world (4.4, 2.5), about 1.1 m wide.
    if (x >= 3.2 && x <= 4.7 && z >= 1.9 && z <= 3.1) return true;
    // Front doorway. Closed leaves block it; open leaves leave this slot.
    if (doorsOpen && Math.abs(x) <= 0.72 && z >= -0.35 && z <= 0.55) return true;
    // Porch deck, in front of the jambs. The side walls stay closed.
    if (Math.abs(x) <= 1.2 && z >= -1.75 && z <= -0.2) return true;
    if (z > -0.2 && z < 0.4 && Math.abs(x) <= 3.75) return false;
    // Rest room beside the shop, open toward the slope.
    if (x >= 4.5 && x <= 9.9 && z >= 0.45 && z <= 4.75) return true;
    if (z <= 0.25 && z >= -125 && Math.abs(x) <= 24) return true;
    return false;
  }
  function walkBy(dx, dz) {
    const steps = Math.max(1, Math.ceil(Math.hypot(dx, dz) / 0.18));
    for (let i = 0; i < steps; i++) {
      const nx = cam.x + dx / steps;
      const nz = cam.z + dz / steps;
      if (walkable(nx, nz)) { cam.x = nx; cam.z = nz; }
      else if (walkable(nx, cam.z)) cam.x = nx;
      else if (walkable(cam.x, nz)) cam.z = nz;
    }
  }
  function groundY(x, z) {
    const by = -z - 15;
    if (by <= 0.4) return 0;
    const t = Math.max(0, Math.min(1, by / 90));
    let base = 14 * t * t * (3 - 2 * t);
    if (Math.abs(x) > 15) {
      const bank = Math.min(3, (Math.abs(x) - 15) * 0.18);
      base += bank * (0.6 + 0.4 * Math.sin(by * 0.09 + x * 0.05));
    }
    if (!(Math.abs(x) < 14 && by > 0 && by < 90)) {
      base += 0.22 * Math.sin(x * 0.6) * Math.sin(by * 0.45);
    }
    return Math.max(0, base - 0.35);
  }
  function inDrive(x, z) {
    if (hitsGarage(x, z, 0.65, 1.55)) return false;
    if (x >= SLOPE_RECT.x0 && x <= SLOPE_RECT.x1 && z >= DRIVE_TOP && z <= SLOPE_RECT.z1) return true;
    if (Math.abs(x) <= 22 && z <= -0.5 && z >= SLOPE_RECT.z1) return true;
    return false;
  }
  function insideGarage(x, z) {
    return x >= -16.08 && x <= -8.2 && Math.abs(z + 3) < 2.5;
  }
  function hitsGarage(x, z, radius, rearClearance) {
    const side = Math.abs(z + 3);
    // Терминал выступает за ворота, а свободное место для въезда — по центру.
    if (x > -7.9 - radius && x < -7.25 + radius && Math.abs(z + 4.8) < 0.43 + radius) return true;
    if (x < -16.32 - radius || x > -8.2 + radius || side > 2.93 + radius) return false;
    return x < -16.08 + rearClearance || side >= 2.32 - radius;
  }
  // White strips and the percent start only once the lift slope has risen.
  // The flat yard, the shop apron and the road stay at ground 0 and do not count.
  const GROOM_RISE = 0.45;
  // Downhill end of the yellow ribbon, same rule as the mesh: center height.
  const GUIDE_FOOT = (function () {
    const cx = (GUIDE.x0 + GUIDE.x1) / 2;
    let zDown = GUIDE.z0;
    for (let z = GUIDE.z0; z <= GUIDE.z1; z += 0.4) {
      if (groundY(cx, z) >= GROOM_RISE) zDown = z;
    }
    return zDown;
  })();
  const GROOM_LANES = Array.from({ length: R.WIDE_SLOPE_LANES }, function (_, i) {
    const width = GUIDE.x1 - GUIDE.x0;
    return { x0: GUIDE.x0 - width * i, x1: GUIDE.x1 - width * i, z0: GUIDE.z0, z1: GUIDE_FOOT };
  });
  function groomLanes() {
    return GROOM_LANES.slice(0, R.slopeLaneCount(state));
  }
  function resetPass() {
    strips = [];
    bladeDown = false;
  }
  function dismount(parkInGarage = false) {
    if (!driving) return;
    driving = false;
    bladeDown = false;
    if (parkInGarage && insideGarage(drivePose.x, drivePose.z)) {
      Object.assign(drivePose, GARAGE_PARK);
      cam.x = -10.6;
      cam.z = -1.55;
      cam.yaw = GARAGE_PARK.yaw;
      cam.pitch = 0;
      return;
    }
    const side = drivePose.yaw + Math.PI / 2;
    const sx = Math.cos(side);
    const sz = -Math.sin(side);
    let px = drivePose.x + sx * 1.35;
    let pz = drivePose.z + sz * 1.35;
    if (!walkable(px, pz)) {
      px = drivePose.x - sx * 1.35;
      pz = drivePose.z - sz * 1.35;
      if (!walkable(px, pz)) {
        px = drivePose.x;
        pz = drivePose.z;
      }
    }
    cam.x = px;
    cam.z = pz;
    cam.yaw = drivePose.yaw;
    cam.pitch = 0;
  }
  function clearedIntervals(lane, tracks) {
    const x = (lane.x0 + lane.x1) / 2;
    const intervals = [];
    for (const track of tracks) {
      if (Math.abs(x - track.x) > track.w / 2) continue;
      const start = Math.max(lane.z0, track.z - track.l / 2);
      const end = Math.min(lane.z1, track.z + track.l / 2);
      if (end > start) intervals.push([start, end]);
    }
    intervals.sort(function (a, b) { return a[0] - b[0]; });
    const merged = [];
    for (const interval of intervals) {
      const last = merged[merged.length - 1];
      if (last && interval[0] <= last[1] + 0.001) last[1] = Math.max(last[1], interval[1]);
      else merged.push(interval);
    }
    return merged;
  }

  function groomedTracks(lanes) {
    const crewFraction = lanes.length > 1
      ? state.groomCrew || 0
      : state.groomersWorking ? R.groomPct(state) / 100 : 0;
    if (!crewFraction) return strips;
    const tracks = strips.slice();
    const length = GUIDE_FOOT - GUIDE.z0;
    lanes.forEach(function (lane, i) {
      const cleared = length * Math.max(0, Math.min(1, crewFraction * lanes.length - i));
      if (cleared > 0) tracks.push({
        x: (lane.x0 + lane.x1) / 2, z: lane.z1 - cleared / 2, w: lane.x1 - lane.x0, l: cleared,
      });
    });
    return tracks;
  }

  function coverFraction(lanes, tracks) {
    let length = 0;
    for (const lane of lanes) {
      for (const [start, end] of clearedIntervals(lane, tracks)) length += end - start;
    }
    return length / (lanes.length * (GUIDE_FOOT - GUIDE.z0));
  }

  function stampStrip(xFrom, zFrom, xTo, zTo) {
    const lanes = groomLanes();
    const dx = xTo - xFrom;
    const dz = zTo - zFrom;
    const tolerance = lanes.length === 1 ? 1.1 : 0;
    for (const lane of lanes) {
      const left = lane.x0 - tolerance;
      const right = lane.x1 + tolerance;
      if (dx === 0 && (xFrom < left || xFrom >= right)) continue;
      const t0 = dx === 0 ? 0 : (left - xFrom) / dx;
      const t1 = dx === 0 ? 1 : (right - xFrom) / dx;
      const enter = Math.max(0, Math.min(t0, t1));
      const exit = Math.min(1, Math.max(t0, t1));
      if (exit <= enter) continue;
      const zEnter = zFrom + enter * dz;
      const zExit = zFrom + exit * dz;
      let start = Math.max(lane.z0, Math.min(zEnter, zExit));
      let end = Math.min(lane.z1, Math.max(zEnter, zExit));
      if (end - start < 0.001) continue;

      const x = (lane.x0 + lane.x1) / 2;
      for (let i = strips.length - 1; i >= 0; i--) {
        const track = strips[i];
        if (Math.abs(track.x - x) >= 0.2) continue;
        const from = track.z - track.l / 2;
        const to = track.z + track.l / 2;
        if (from > end + 0.001 || to < start - 0.001) continue;
        start = Math.min(start, from);
        end = Math.max(end, to);
        strips.splice(i, 1);
      }
      strips.push({ x, z: (start + end) / 2, w: lane.x1 - lane.x0, l: end - start });
    }
  }

  function act(name, arg) {
    let events = [];
    if (introOn() && !introAllows(name)) {
      say("Сначала утренние шаги");
      persist();
      return;
    }
    if (name === "cart") {
      addToCart(arg);
      return;
    } else if (name === "uncart") {
      const at = cart.indexOf(arg);
      if (at >= 0) cart.splice(at, 1);
      paintTablet();
      return;
    } else if (name === "starter-cart") {
      if (!introOn() || introStep() !== "buy") return;
      cart.push(...starterOrderItems());
      paintTablet();
      return;
    } else if (name === "order") events = R.placeOrder(state, cart.slice());
    else if (name === "place") events = R.placeBox(state, arg, true);
    else if (name === "pair") events = R.buyPair(state, arg);
    else if (name === "lift") events = R.buyLift(state);
    else if (name === "carriers") events = R.buyCarrier(state);
    else if (name === "shop") events = R.buyShop(state);
    else if (name === "slope-expansion") events = R.buySlopeExpansion(state);
    else if (name === "machine") events = R.buyMachine(state);
    else if (name === "tune") events = R.buyTune(state);
    else if (name === "hire") events = R.hire(state, arg);
    else if (name === "fire") events = R.fire(state, arg);
    else if (name === "prestige") events = R.prestige(state);
    else if (name === "serve") events = R.serve(state);
    else if (name === "drive" || name === "sit") {
      const wasDriving = driving;
      const parking = driving && insideGarage(drivePose.x, drivePose.z);
      if (driving) dismount(true);
      else mountMachine();
      if (driving !== wasDriving) {
        if (canLook() && !document.pointerLockElement) captureMouse();
        say(driving ? "Сели за машину" : parking ? "Снегоход припаркован в гараже" : "Слезли с машины");
      }
    } else if (name === "blade" || name === "gas") {
      if (!driving) mountMachine();
      if (driving) {
        bladeDown = !bladeDown;
        say(bladeDown ? "Ковш опущен" : "Ковш поднят");
      }
    }     else if (name === "open-shop") {
      openShop();
    } else if (name === "unpack") {
      if (!atTable()) { say("Подойдите к столу с коробкой"); persist(); return; }
      events = R.unpackOne(state);
    } else if (name === "lift-start") {
      if (!atLift()) { say("Выйдите к подъёмнику"); persist(); return; }
      events = R.repairOrStart(state);
    } else if (name === "autostart") events = R.buyAutostart(state);
    if (name === "order" && events.some(function (e) { return e.type === "upgrade"; })) cart = [];
    if ((name === "order" || name === "pair") && events.some(function (e) { return e.type === "upgrade"; })) packTableBoxes();
    take(events);
    maybeFinishIntro();
    persist();
    if (tabletOpen && (name === "order" || name === "hire" || name === "fire" || name === "lift" || name === "carriers" || name === "autostart" || name === "prestige" || name === "shop" || name === "tune" || name === "machine")) paintTablet();
  }

  function introAllows(name) {
    const step = introStep();
    const pastGroom = !!(state.intro && state.intro.groomed);
    if (step === "letter") return false;
    if (name === "sit" || name === "drive" || name === "blade" || name === "gas" || name === "serve") return true;
    if (name === "open-shop") return step === "shop";
    if (name === "tune" || name === "machine" || name === "uncart") return true;
    if (name === "pair" || name === "cart" || name === "starter-cart" || name === "order" || name === "place" || name === "unpack" || name === "hire" || name === "fire" || name === "autostart" || name === "shop" || name === "slope-expansion" || name === "prestige" || name === "lift" || name === "carriers") {
      return pastGroom;
    }
    if (name === "lift-start") return pastGroom;
    return false;
  }

  function mountMachine() {
    if (!nearMachine() && !driving) {
      if (introOn()) {
        state.intro.msg = cam.z > 0.4 ? "Выйдите из магазина к машине." : "Подойдите к машине слева от окна.";
      } else {
        say("Подойдите к машине");
      }
      return;
    }
    driving = true;
    bladeDown = false;
    driveOrbit = 0;
    drivePitch = 0;
    if (introOn()) {
      state.intro.seated = true;
      state.intro.left = true;
      state.intro.msg = "F — опустить ковш.";
    }
  }

  function skipToCounter() {
    if (driving) dismount();
    state.metersLeft = 0;
    if (!state.groomReward) {
      state.groomReward = true;
      state.groomRewardPaid = true;
      state.cash = (state.cash || 0) + R.GROOM_REWARD;
    }
    if (!state.liftRepaired && state.cash >= R.LIFT_REPAIR) state.cash -= R.LIFT_REPAIR;
    state.liftRepaired = true;
    state.liftRunning = true;
    state.liftReady = true;
    state.phase = "groom";
    state.spawnIn = 2.2;
    if (state.intro) {
      state.intro.groomed = true;
      state.intro.letter = true;
      state.intro.started = true;
      state.intro.seated = true;
      state.intro.shop = false;
      state.intro.msg = "На столе 5 пар лыж и 5 сноубордов. Магазин ещё закрыт — табличка на стекле.";
    }
    orderStarterSets();
    if (letterOpen) closeLetter();
    say("На столе учебные лыжи × 5 и сноуборды × 5. Магазин закрыт.");
    persist();
  }
  function countGear(id) {
    let n = 0;
    (state.rack || []).forEach(function (p) { if (p.id === id) n += 1; });
    (state.boxes || []).forEach(function (b) {
      const items = b.items && b.items.length ? b.items : (b.id ? [b] : []);
      items.forEach(function (p) { if (p.id === id) n += 1; });
    });
    return n;
  }
  function orderStarterSets() {
    const ids = [];
    ["ski1", "board1"].forEach(function (id) {
      let n = countGear(id);
      while (n < 5) { ids.push(id); n += 1; }
    });
    if (!ids.length) return;
    take(R.placeOrder(state, ids));
    packTableBoxes();
  }
  function packTableBoxes() {
    const caps = { ski1: 5, board1: 5, ski2: 5, board2: 5, ski3: 5, board3: 5 };
    const groups = {};
    const kept = [];
    (state.boxes || []).forEach(function (b) {
      if (b.held || b.dropped) { kept.push(b); return; }
      const items = b.items && b.items.length ? b.items : (b.id ? [{ id: b.id, color: b.color }] : []);
      items.forEach(function (p) {
        if (!p.id) return;
        if (!groups[p.id]) groups[p.id] = [];
        groups[p.id].push({ id: p.id, color: p.color });
      });
    });
    state.nextBox = state.nextBox || 1;
    Object.keys(groups).forEach(function (id) {
      const g = R.GEAR[id];
      const cap = caps[id] || 5;
      const items = groups[id];
      for (let i = 0; i < items.length; i += cap) {
        const slice = items.slice(i, i + cap);
        kept.push({
          uid: state.nextBox++,
          cat: g ? g.cat : "ski",
          id: id,
          items: slice,
          color: slice[0].color,
          held: false,
          dropped: false,
        });
      }
    });
    state.boxes = kept;
  }
  packTableBoxes();

  function openShop() {
    const i = state.intro;
    if (!i || i.done) return;
    if (!slopeReady()) {
      say("Сначала прокатайте склон");
      return;
    }
    i.shop = true;
    dismount();
    flash = 0.45;
    openManualShift();
  }

  function openManualShift() {
    state.phase = "open";
    state.metersLeft = 0;
    state.dayDuration = R.DAY_OPEN;
    state.dayLeft = state.dayDuration;
    state.dayClock = true;
    state.scheduledShift = !!state.playSchedule;
    state.nightSent = false;
    state.spawnIn = 2.2;
    say("Прокат открыт");
    persist();
  }

  function introStep() {
    const i = state.intro;
    const need = R.TUTORIAL_NEED;
    if (i.groomed && !i.letter) i.letter = true;
    if (!i.letter) return "letter";
    if (!i.groomed || (state.day >= 2 && state.phase === "groom" && !R.slopeReady(state))) {
      if (!driving && !nearMachine()) return "walk";
      if (!driving) return "sit";
      if (!bladeDown) return "blade";
      return "groom";
    }
    if (!state.liftRunning) return "lift";
    if (heldBox()) return "unpack";
    if (stockHave("ski") < need || stockHave("board") < need) return "buy";
    if ((state.boxes || []).length) return "box";
    if (!i.shop || state.phase === "groom") return "shop";
    if ((i.served || 0) < 2) return "serve";
    if (!i.returned) return "return";
    if (!i.desk) return "desk";
    return "done";
  }

  function stockHave(cat) {
    let n = R.rackCount(state, cat);
    (state.boxes || []).forEach(function (b) {
      const items = b.items && b.items.length ? b.items : (b.id ? [b] : []);
      items.forEach(function (p) {
        const g = R.GEAR[p.id];
        if (g && g.cat === cat) n += 1;
      });
    });
    return n;
  }
  function heldBox() {
    return (state.boxes || []).filter(function (b) { return b.held; })[0] || null;
  }
  function boxCat(b) {
    if (!b) return "";
    if (b.cat) return b.cat;
    const g = b.id && R.GEAR[b.id];
    return g ? g.cat : "ski";
  }
  function boxDistance(b) {
    const x = b.dropped ? b.x : TABLE.x;
    const z = b.dropped ? b.z : TABLE.z;
    return Math.hypot(cam.x - x, cam.z - z);
  }
  function nearestBox() {
    let best = null;
    let bestD = 3.2;
    (state.boxes || []).forEach(function (b) {
      if (b.held) return;
      const d = boxDistance(b);
      if (d < bestD) { best = b; bestD = d; }
    });
    return best;
  }
  function gazedBox(g = gazeHit()) {
    if (!g || g.kind !== "orderBox") return null;
    const b = (state.boxes || []).filter(function (x) { return x.uid === g.id && !x.held; })[0];
    if (!b || boxDistance(b) > 3.2) return null;
    return b;
  }
  function pickupBox(box) {
    const b = box || gazedBox() || nearestBox();
    if (!b) return false;
    (state.boxes || []).forEach(function (x) { x.held = false; });
    b.held = true;
    b.dropped = false;
    const n = (b.items && b.items.length) || 1;
    const name = boxCat(b) === "board" ? "Сноуборды" : "Лыжи";
    say(name + " в руках · " + n + (n === 1 ? " пара" : " пар") + ".");
    persist();
    return true;
  }
  function dropBox() {
    const b = heldBox();
    if (!b) return false;
    b.held = false;
    b.dropped = true;
    b.x = cam.x;
    b.z = cam.z;
    say("Коробка на полу");
    persist();
    return true;
  }
  function tryPlace(hit = gazeHit()) {
    const b = heldBox();
    if (!b) return false;
    const cat = boxCat(b);
    const here = cat === "board" ? atBoardRack(hit) : atSkiRack(hit);
    const other = cat === "board" ? atSkiRack(hit) : atBoardRack(hit);
    if (!here && other) {
      say(cat === "board" ? "Сноуборды — на правую стойку" : "Лыжи — на левую стойку");
      return true;
    }
    if (!here) {
      say("Подойдите к своей стойке");
      return true;
    }
    act("place", b.uid);
    return true;
  }
  function gazeHit() {
    return world && world.gaze ? world.gaze() : null;
  }
  function gazeIs(kind, reach, g = gazeHit()) {
    return !!(g && g.kind === kind && g.distance <= (reach || 3.4));
  }
  function atSkiRack(hit) { return gazeIs("skiRack", 3.4, hit) || nearPoint(SKI_RACK, 2.4); }
  function atBoardRack(hit) { return gazeIs("boardRack", 3.4, hit) || nearPoint(BOARD_RACK, 2.4); }
  const PASS_BOX = { x: 0.95, z: 2.12 };
  function atPassBox() { return gazeIs("pass", 3.4) || nearPoint(PASS_BOX, 2.4); }
  function counterHint() {
    if (driving) return "";
    const hands = state.hands;
    const guest = state.queue[0];
    const box = heldBox();
    if (box) {
      const cat = boxCat(box);
      if (cat === "board" ? atBoardRack() : atSkiRack()) return "Нажмите F, чтобы разгрузить коробку";
      if (atSkiRack() || atBoardRack()) return cat === "board" ? "Сноуборды — на правую стойку" : "Лыжи — на левую стойку";
      return "Несите коробку к стойке";
    }
    if (hands && hands.kind === "pass" && gazeIs("pass", 3.4)) {
      return "Нажмите F, чтобы вернуть в пачку";
    }
    if (hands && (hands.kind === "pair" || hands.kind === "pass") && guest && gazeIs("guest", 4)) {
      return "Нажмите F, чтобы отдать";
    }
    if (hands && (hands.kind === "return" || hands.kind === "pair") && ((hands.cat === "board" || (R.GEAR[hands.id] && R.GEAR[hands.id].cat === "board")) ? atBoardRack() : atSkiRack())) {
      return "Нажмите F, чтобы поставить в ячейку";
    }
    if (!hands && (gazeIs("orderBox", 3.4) || nearestBox())) return "Нажмите F, чтобы взять коробку";
    if (!hands && gazeIs("returner", 4) && state.returns.length) return "Нажмите F, чтобы забрать возврат";
    if (state.phase !== "open") return "";
    if (!hands && gazeIs("skiRack", 3.4) && guest && guest.kind === "gear" && !guest.gotGear && R.GEAR[guest.gear] && R.GEAR[guest.gear].cat === "ski") {
      return "Нажмите F, чтобы взять лыжи";
    }
    if (!hands && gazeIs("boardRack", 3.4) && guest && guest.kind === "gear" && !guest.gotGear && R.GEAR[guest.gear] && R.GEAR[guest.gear].cat === "board") {
      return "Нажмите F, чтобы взять сноуборд";
    }
    if (!hands && gazeIs("pass", 3.4) && guest && !guest.gotPass && (guest.kind === "pass" || guest.kind === "gear")) {
      return "Нажмите F, чтобы взять скипас";
    }
    if (state.till && atCounter() && !gazeIs("skiRack", 3.4) && !gazeIs("boardRack", 3.4) && !gazeIs("pass", 3.4)) return "Нажмите F, чтобы забрать деньги";
    if (hands && hands.kind === "pass") return "Отдайте скипас гостю или верните в пачку";
    if (hands && (hands.kind === "pair" || hands.kind === "return")) return "Отдайте гостю или положите в ячейку";
    return "";
  }
  function handsAct(hit = gazeHit()) {
    if (driving) return false;
    const hands = state.hands;
    const guest = state.queue[0];
    const box = heldBox();
    if (box && !hands) {
      if (atSkiRack(hit) || atBoardRack(hit)) return tryPlace(hit);
      if (nearPoint(TABLE, 3.2) || nearPoint(SKI_RACK, 3.6) || nearPoint(BOARD_RACK, 3.6)) {
        say("Подойдите к своей стойке");
        return true;
      }
      dropBox();
      return true;
    }
    if (hands && hands.kind === "pass" && gazeIs("pass", 3.4, hit)) {
      state.hands = null;
      say("Скипас снова в пачке");
      persist();
      return true;
    }
    if (guest && !guest.leaving && guest.kind === "trainer" && gazeIs("guest", 4, hit)) {
      take(R.giveToGuest(state));
      persist();
      return true;
    }
    if (hands && (hands.kind === "pair" || hands.kind === "pass") && guest && !guest.leaving && gazeIs("guest", 4, hit)) {
      take(R.giveToGuest(state));
      persist();
      return true;
    }
    if (hands && hands.kind === "pass") return false;
    if (hands && (hands.kind === "return" || hands.kind === "pair")) {
      const cat = hands.cat || (R.GEAR[hands.id] && R.GEAR[hands.id].cat);
      if (cat === "board" ? atBoardRack(hit) : atSkiRack(hit)) {
        if (hands.kind === "return" && state.intro) state.intro.returned = true;
        take(R.shelveHands(state));
        persist();
        return true;
      }
    }
    if (hands && (hands.kind === "pair" || hands.kind === "return")) {
      say("Отдайте гостю у стойки или положите в ячейку");
      return true;
    }
    const awayKind = hit && hit.kind;
    if (!hands && gazeIs("orderBox", 3.4, hit)) return pickupBox(gazedBox(hit));
    if (!hands && gazeIs("returner", 4, hit) && state.returns.length) {
      take(R.takeReturn(state));
      persist();
      return true;
    }
    if (state.phase !== "open") {
      if (!hands && nearestBox() && awayKind !== "closedSign" && awayKind !== "skiRack" && awayKind !== "boardRack") return pickupBox();
      return false;
    }
    // Только то, на что смотрите. Возврат рядом со стойкой больше не перехватывает F.
    if (!hands && gazeIs("skiRack", 3.4, hit)) {
      take(R.takeRackPair(state, "ski"));
      persist();
      return true;
    }
    if (!hands && gazeIs("boardRack", 3.4, hit)) {
      take(R.takeRackPair(state, "board"));
      persist();
      return true;
    }
    if (!hands && gazeIs("pass", 3.4, hit)) {
      take(R.takePassCard(state));
      persist();
      return true;
    }
    if (state.till && atCounter()) {
      take(R.takeTill(state));
      persist();
      return true;
    }
    if (nearestBox() && awayKind !== "closedSign" && awayKind !== "skiRack" && awayKind !== "boardRack" && awayKind !== "pass") {
      return pickupBox();
    }
    return false;
  }
  function paintGuestBubble() {
    const front = state.phase === "open" && atCounter() ? state.queue[0] : null;
    if (!els.bubble) return;
    if (!front || promptsHidden) {
      if (!els.bubble.hidden) {
        els.bubble.hidden = true;
        els.bubble.innerHTML = "";
      }
      return;
    }
    const rows = (R.needText(state) || "").split("\n").filter(function (line) { return /^[01]\|/.test(line); });
    const list = rows.map(function (line) {
      const done = line.charAt(0) === "1";
      return '<div class="order-row' + (done ? " ok" : "") + '"><i></i><span>' + esc(line.slice(2)) + "</span></div>";
    }).join("");
    let ask = "";
    let button = "";
    if (front.kind === "trainer") {
      ask = "F на госте — отправить к тренеру.";
      button = '<button type="button" id="serve-btn" data-step="give">Отправить</button>';
    } else if (state.hands && (state.hands.kind === "pair" || state.hands.kind === "pass")) {
      ask = "F — отдать гостю.";
      button = '<button type="button" id="serve-btn" data-step="give">Отдать</button>';
    } else if (!front.gotGear && front.kind === "gear") {
      ask = "F на стойке — взять пару.";
    } else if (!front.gotPass) {
      ask = "F на скипассе — взять карточку.";
    }
    const bubbleHtml = (front.club ? '<span class="guest-club">Клубный заезд</span>' : "") +
      "<strong>" + esc(front.name || "Гость") + "</strong>" + list + (ask ? "<p>" + ask + "</p>" : "") + button;
    els.bubble.hidden = false;
    if (els.bubble.innerHTML !== bubbleHtml) els.bubble.innerHTML = bubbleHtml;
  }
  function slopeReady() {
    if ((state.intro && state.intro.done) || (state.day || 1) >= 2) return R.slopeReady(state);
    return !!(state.intro && state.intro.groomed) || R.slopeReady(state);
  }
  function morningHint() {
    if (R.canCloseShift(state)) {
      return state.waitLastGuest && skiersOut()
        ? "Дождитесь, пока последний гость закончит кататься."
        : "У таблички на стекле возле двери нажмите F, чтобы закрыть прокат.";
    }
    if (state.phase === "groom" && !R.slopeReady(state)) {
      if (driving && !bladeDown) return "Нажмите F, чтобы опустить ковш.";
      if (driving) return "Езжайте по жёлтой полосе. W — газ, A и D — поворот.";
      if (state.groomersWorking) return "Ратракчик готовит склон. Тем временем можно заняться закупками.";
      if (R.shiftPlan(state) && state.cash >= R.dailyWage(state)) return "Наймите ратракчика на компьютере в комнате отдыха или выезжайте сами.";
      return "Подойдите к снегоходу у гаража и нажмите E.";
    }
    if (!state.liftRunning) return driving ? "Нажмите E, чтобы выйти из снегохода."
      : "У синей таблички СТАРТ нажмите F, чтобы запустить подъёмник.";
    if (state.phase === "groom") return "Посмотрите на табличку на стекле возле двери и нажмите F, чтобы открыть прокат.";
    return "";
  }

  function shiftTask(plan) {
    const progress = R.shiftProgress(state);
    if (progress.paid) return "Премия +" + stars(plan.reward) + " уже в кассе.";
    const count = progress.count + " из " + plan.target;
    if (plan.id === "trail") {
      const stocked = state.rack.some(function (pair) { return pair.id === "ski2" || pair.id === "board2"; });
      if (!stocked) {
        const box = state.boxes.find(function (b) { return b.id === "ski2" || b.id === "board2"; });
        if (box) return box.held ? "Разгрузите трассовое снаряжение у " + (boxCat(box) === "board" ? "правой" : "левой") + " стойки."
          : "Трассовое снаряжение прибыло. Заберите коробку со стола заказов.";
        return "Закажите трассовые лыжи или сноуборд на компьютере. Цель смены — " + plan.target + " выдачи.";
      }
      return "Выдайте трассовое снаряжение гостям · " + count + ".";
    }
    if (plan.id === "club") {
      const next = plan.waves[progress.wave];
      const remaining = next == null ? 0 : Math.max(0, next - (R.shiftLength(state) - state.dayLeft));
      const minutes = Math.ceil(remaining / 60);
      return "Скипасы участникам · " + count + ". " + (state.queue.some(function (g) { return g.club; })
        ? "Группа у кассы."
        : progress.pending ? "Группа подходит к прокату."
        : next == null ? "Все группы уже подошли." : "Следующая группа через " + (minutes > 1 ? "≈ " + minutes + " мин." : "меньше минуты."));
    }
    return "Поставьте возвращённое снаряжение на стойки · " + count + ".";
  }
  const BED = { x: 9.05, z: 3.25 };
  let sleepAnim = null;
  function atBed() { return gazeIs("bed", 3.2) || nearPoint(BED, 1.8); }
  function startBedSleep() {
    if (sleepAnim || els.shiftReport.open) return;
    if (state.phase !== "shut") {
      say(R.canCloseShift(state) ? "Сначала закройте магазин" : "Спать ещё рано");
      return;
    }
    const shift = shiftStats();
    document.getElementById("shift-title").textContent = state.resort === 0 && state.day === 3 ? "Три смены на «Горке» завершены" : "Итоги дня " + state.day;
    document.getElementById("shift-sales").textContent = shift.sales;
    document.getElementById("shift-revenue").textContent = stars(shift.revenue);
    document.getElementById("shift-returns").textContent = shift.returns;
    document.getElementById("shift-cash").textContent = stars(state.cash);
    const v = R.view(state);
    const nextDay = R.shiftPlan({ playSchedule: state.playSchedule, day: state.day + 1 });
    const recommendation = nextDay && nextDay.id === "trail" ? "Завтра откроется трассовое снаряжение. Начните смену у компьютера."
      : nextDay && nextDay.id === "club" ? "Завтра клубный заезд. Дополнительная шайба даст ещё одно место на подъёмнике."
      : nextDay && nextDay.id === "returns" ? "Завтра задача смены — разобрать возвраты и освободить стойки."
      : !state.staff.groomers && state.cash >= v.wage ? "С утра можно нанять ратракчика за " + stars(v.wage) + "."
      : !state.liftAutostart ? "Автозапуск подъёмника стоит " + stars(v.autostartCost) + ". Его можно купить на компьютере."
      : "На компьютере можно проверить запас снаряжения и вложиться в расширение проката.";
    const plan = R.shiftPlan(state);
    const progress = plan && R.shiftProgress(state);
    const result = plan ? plan.title + " · " + progress.count + " из " + plan.target +
      (progress.paid ? ". Премия +" + stars(plan.reward) + ". " : ". ") : "";
    document.getElementById("shift-tip").textContent = result + recommendation;
    els.shiftReport.showModal();
    clearMovement();
    releaseLook();
  }
  function sleepAfterReport() {
    els.shiftReport.close();
    sleepAnim = { t: 0, lie: 0, woke: false };
  }
  function updateSleep(dt) {
    if (!sleepAnim) return;
    sleepAnim.t += dt;
    const t = sleepAnim.t;
    const fade = document.getElementById("sleep-fade");
    let lie = 1;
    let black = 0;
    if (t < 0.45) {
      lie = t / 0.45;
    } else if (t < 1.45) {
      lie = 1;
      black = (t - 0.45) / 1;
    } else if (t < 2.2) {
      if (!sleepAnim.woke) {
        sleepAnim.woke = true;
        take(R.sleepNight(state));
        cam.x = 8.15;
        cam.z = 3.2;
        cam.yaw = -Math.PI / 2;
        cam.pitch = -0.04;
        persist();
      }
      const u = (t - 1.45) / 0.75;
      lie = 1 - u;
      black = 1 - u;
    } else {
      sleepAnim = null;
      if (fade) fade.style.opacity = "0";
      const plan = R.shiftPlan(state);
      if (plan) say("План смены · " + plan.title);
      return;
    }
    sleepAnim.lie = lie;
    if (fade) fade.style.opacity = String(Math.max(0, Math.min(1, black)));
  }
  function skiersOut() {
    return (state.rentals || []).some(function (r) { return r && r.left > 0; });
  }
  function shutShop() {
    state.phase = "shut";
    state.waitLastGuest = false;
    say("Магазин закрыт. Кровать в комнате отдыха.");
    persist();
  }
  function pressClosedSign() {
    if (state.phase === "open") {
      if (R.canCloseShift(state)) {
        take(R.sendGuestsHome(state));
        if (skiersOut()) {
          state.waitLastGuest = true;
          say("Дождитесь последнего гостя");
          persist();
          return;
        }
        shutShop();
      }
      return;
    }
    if (state.phase === "shut") return;
    if (!slopeReady()) {
      say("Сначала раскатайте жёлтую полосу");
      return;
    }
    if (introOn() && state.intro && !state.intro.done) {
      openShop();
      return;
    }
    openManualShift();
  }
  function addToCart(id) {
    const g = R.GEAR[id];
    if (!g) return;
    if (R.gearLater(id)) {
      say(R.LATER_TEXT);
      return;
    }
    const row = R.view(state).gear.filter(function (x) { return x.id === id; })[0];
    if (row && row.locked) {
      say(R.gearLockedText(id));
      return;
    }
    const inCart = cart.filter(function (x) { return x === id; }).length;
    if (!row || row.own + (row.boxed || 0) + inCart >= row.cap) {
      say("Больше не помещается");
      return;
    }
    cart.push(id);
    paintTablet();
  }

  let letterOpen = false;
  function openLetter() {
    letterOpen = true;
    clearMovement();
    const hold = document.getElementById("letter-hold");
    const sheet = document.getElementById("letter");
    if (hold) hold.hidden = true;
    if (sheet) sheet.hidden = false;
    // Письмо закрывается с клавиатуры, поэтому захват мыши можно сохранить.
  }
  function closeLetter(restoreMouse = false) {
    letterOpen = false;
    if (state.intro) state.intro.letter = true;
    const sheet = document.getElementById("letter");
    if (sheet) sheet.hidden = true;
    if (restoreMouse && canLook() && !document.pointerLockElement) captureMouse();
    briefSig = "";
    persist();
    paintBrief();
  }
  function paintLetterHold() {
    const hold = document.getElementById("letter-hold");
    const sheet = document.getElementById("letter");
    const show = introOn() && state.intro && !state.intro.letter && !letterOpen && !promptsHidden;
    if (hold) hold.hidden = !show;
    if (sheet && !letterOpen) sheet.hidden = true;
  }

  function returnPrompt() {
    const hands = state.hands;
    if (hands && hands.kind === "return") {
      return ["Поставьте возврат на стойку", hands.cat === "board"
        ? "Подойдите к правой стойке и нажмите F."
        : "Подойдите к левой стойке и нажмите F."];
    }
    if (state.returns && state.returns.length) {
      return ["Заберите возврат", "Посмотрите на гостя у левой части стойки и нажмите F."];
    }
    return ["Дождитесь возврата", "Гость принесёт снаряжение к левой части стойки."];
  }

  function servePrompt() {
    const guest = state.queue[0];
    const hands = state.hands;
    if (hands && hands.kind === "return") return returnPrompt();
    if (state.till) return ["Заберите оплату", "Посмотрите на деньги на стойке выдачи и нажмите F."];
    if (hands && hands.kind === "pass") {
      if (guest && !guest.leaving && !guest.gotPass && guest.kind !== "trainer") return ["Отдайте скипас", "Посмотрите на гостя и нажмите F."];
      return ["Верните скипас в пачку", "Посмотрите на синюю пачку и нажмите F."];
    }
    if (hands && hands.kind === "pair") {
      if (guest && !guest.leaving && guest.kind === "gear" && !guest.gotGear && guest.gear === hands.id) {
        return ["Отдайте снаряжение", "Посмотрите на гостя и нажмите F."];
      }
      return ["Верните снаряжение на стойку", hands.cat === "board"
        ? "Подойдите к правой стойке и нажмите F."
        : "Подойдите к левой стойке и нажмите F."];
    }
    if (!guest) return ["Дождитесь гостя", "Следующий заказ появится у стойки выдачи."];
    if (guest.leaving) return ["Заказ готов", "Оплата поступит в кассу, когда гость уйдёт."];
    const reason = R.refuseReason(state, guest);
    if (reason) return ["Откажите гостю", reason + " У стойки нажмите E."];
    if (guest.kind === "trainer") return ["Примите заказ на тренера", "Посмотрите на гостя и нажмите F."];
    if (guest.kind === "gear" && !guest.gotGear) {
      const gear = R.GEAR[guest.gear];
      return gear && gear.cat === "board"
        ? ["Возьмите сноуборд", "Посмотрите на правую стойку и нажмите F."]
        : ["Возьмите лыжи", "Посмотрите на левую стойку и нажмите F."];
    }
    return ["Возьмите скипас", "Посмотрите на синюю пачку на стойке выдачи и нажмите F."];
  }

  function nextPrompt(step) {
    if (step === "letter") return letterOpen
      ? ["Прочитайте письмо", "Нажмите E, чтобы сложить его."]
      : ["Откройте письмо", "Нажмите E, чтобы прочитать письмо от дедушки."];
    if (step === "walk") {
      if (cam.z >= 0.4 && !doorsOpen) return ["Откройте двери", "Подойдите к входу в прокат и нажмите E."];
      return ["Подойдите к снегоходу", "Он припаркован у гаража. Для движения используйте W A S D."];
    }
    if (step === "sit") return ["Сядьте за руль", "Рядом со снегоходом нажмите E."];
    if (step === "blade") return ["Опустите ковш", "Нажмите F за рулём."];
    if (step === "groom") return ["Подготовьте склон", "Езжайте по жёлтой полосе. W — газ, A и D — поворот."];
    if (step === "lift") {
      if (driving) return ["Выйдите из снегохода", "Нажмите E, чтобы спешиться."];
      return state.liftRepaired
        ? ["Запустите подъёмник", "У синей таблички СТАРТ нажмите F."]
        : ["Почините подъёмник", "У синей таблички СТАРТ нажмите F. Ремонт стоит " + stars(R.LIFT_REPAIR) + "."];
    }
    if (step === "buy") {
      if (tabletOpen && tabletTab !== "garage") {
        if (tabletTab !== "shop") return ["Соберите первый заказ", "Откройте вкладку «Магазин лыж». Это первый заказ для проката."];
        return starterOrderItems().length
          ? ["Соберите первый заказ", "Добавьте учебные лыжи и сноуборды в корзину."]
          : ["Оформите заказ", "Нажмите «Заказать» в окне компьютера."];
      }
      if (!doorsOpen && atDoor()) return ["Откройте двери проката", "Нажмите E у входа."];
      return ["Откройте компьютер", "Зайдите в комнату отдыха справа от зала и нажмите F, глядя на компьютер."];
    }
    if (step === "box") return tabletOpen && tabletTab !== "garage"
      ? ["Возьмите коробку", "Закройте компьютер. Заказ ждёт на столе в зале."]
      : ["Возьмите коробку", "Посмотрите на коробку с заказом и нажмите F."];
    if (step === "unpack") {
      const box = heldBox();
      const rack = boxCat(box) === "board" ? "правой" : "левой";
      const left = box.items ? box.items.length : 1;
      return ["Загрузите стойку", "У " + rack + " стойки нажмите F, чтобы разгрузить коробку (" + left + ")."];
    }
    if (step === "shop") return ["Откройте прокат", "Посмотрите на табличку на стекле возле двери и нажмите F."];
    if (step === "serve") return servePrompt();
    if (step === "return") return returnPrompt();
    if (step === "desk") return ["Вернитесь к компьютеру", "В комнате отдыха нажмите F, глядя на компьютер."];
    return ["Обучение пройдено", "Следующие задачи появятся здесь."];
  }

  function maybeFinishIntro() {
    if (!introOn()) return;
    if (introStep() !== "done") return;
    state.intro.done = true;
    introHandoffUntil = performance.now() + 6000;
  }

  function startBrief() {
    if (!introOn()) return;
    state.intro.started = true;
    state.intro.msg = "E — сесть на снегоход.";
    briefSig = "";
    persist();
  }

  const briefSteps = [
    "letter", "walk", "sit", "blade", "groom", "lift", "buy",
    "box", "shop", "serve", "return", "desk",
  ];
  const briefEnterSteps = new Set(["letter", "sit", "blade", "box", "unpack", "lift"]);

  function setBriefText(title, prompt) {
    els.briefTitle.textContent = title;
    els.briefMsg.innerHTML = esc(prompt).replace(/\b([EFWASD])\b/g, "<kbd>$1</kbd>");
  }

  function paintBrief() {
    if (!els.brief) return;
    paintLetterHold();
    if (promptsHidden) {
      els.brief.hidden = true;
      els.brief.classList.remove("coach");
      if (els.mark) els.mark.hidden = true;
      const hold = document.getElementById("letter-hold");
      if (hold) hold.hidden = true;
      return;
    }
    const closing = R.canCloseShift(state);
    if (!introOn() || state.phase === "shut" || closing) {
      els.brief.classList.remove("coach");
      if (els.mark) els.mark.hidden = true;
      const plan = R.shiftPlan(state);
      const task = state.phase === "shut" ? "В комнате отдыха посмотрите на кровать и нажмите F." :
        morningHint() || (plan && state.phase === "open" ? shiftTask(plan) : "");
      const handoff = !task && performance.now() < introHandoffUntil;
      els.brief.hidden = !task && !handoff;
      if (els.brief.hidden) return;
      const taskSig = "task|" + state.day + "|" + (task || "handoff");
      if (briefSig === taskSig) return;
      briefSig = taskSig;
      els.briefCategory.textContent = plan ? "Смена " + state.day : "Курорт";
      els.briefProgress.hidden = true;
      els.briefNextKey.hidden = true;
      const title = state.phase === "shut" ? "Завершите день"
        : closing ? "Закрытие проката" : plan ? plan.title : task ? "Текущая задача" : "Обучение пройдено";
      setBriefText(title, task || "Следующие задачи появятся здесь.");
      return;
    }
    if (!state.intro.started) {
      els.brief.hidden = true;
      if (els.mark) els.mark.hidden = false;
      return;
    }
    if (els.mark) els.mark.hidden = true;
    const step = introStep();
    els.brief.hidden = false;
    els.brief.classList.add("coach");
    const [title, prompt] = nextPrompt(step);
    state.intro.msg = prompt;
    const sig = step + "|" + title + "|" + prompt + "|" + tabletOpen;
    if (sig === briefSig) return;
    briefSig = sig;
    const at = briefSteps.indexOf(step === "unpack" ? "box" : step);
    els.briefCategory.textContent = "Обучение";
    els.briefProgress.hidden = at < 0;
    els.briefProgress.textContent = at < 0 ? "" : (at + 1) + " из " + briefSteps.length;
    els.briefNextKey.hidden = tabletOpen || !briefEnterSteps.has(step) || (step === "lift" && driving);
    setBriefText(title, prompt);
  }

  function paintWalk() {
    els.walk.innerHTML = "";
  }
  function daysLabel(n) {
    const n10 = n % 10;
    const n100 = n % 100;
    if (n10 === 1 && n100 !== 11) return n + " день";
    if (n10 >= 2 && n10 <= 4 && (n100 < 12 || n100 > 14)) return n + " дня";
    return n + " дней";
  }

  // 8:00 — склон ещё не открыт. С 9:00 до 21:00 стрелки идут по открытой кассе.
  function workHours() {
    if (!state || state.phase === "shut") return 21;
    if (state.phase !== "open" || !state.dayClock) return 8;
    const open = R.shiftLength(state);
    const left = state.dayLeft > 0 ? state.dayLeft : 0;
    const t = Math.max(0, Math.min(1, 1 - left / open));
    return 9 + 12 * t;
  }
  function paintDayClock() {
    const face = document.getElementById("day-clock-face");
    const nameEl = document.getElementById("day-clock-name");
    if (!face || !nameEl) return;
    const hours = workHours();
    const part = R.dayPart(state);
    const names = { morning: "утро", day: "день", evening: "вечер", night: "ночь" };
    const hh = Math.floor(hours) % 24;
    const mm = Math.min(59, Math.floor((hours - Math.floor(hours)) * 60));
    const sig = hh + "|" + mm + "|" + part;
    if (clockSig === sig) return;
    clockSig = sig;
    nameEl.textContent = (hh < 10 ? "0" : "") + hh + ":" + (mm < 10 ? "0" : "") + mm + " · " + (names[part] || "утро");
    const g = face.getContext("2d");
    const w = face.width;
    const h = face.height;
    const cx = w / 2;
    const cy = h / 2;
    const radius = 56;
    g.clearRect(0, 0, w, h);
    g.beginPath();
    g.arc(cx, cy, radius, 0, Math.PI * 2);
    g.fillStyle = "#f6f0e4";
    g.fill();
    g.lineWidth = 7;
    g.strokeStyle = "#3a2a22";
    g.stroke();
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.font = "700 15px Segoe UI, sans-serif";
    g.fillStyle = "#2a211c";
    for (let i = 0; i < 60; i++) {
      const a = (i / 60) * Math.PI * 2 - Math.PI / 2;
      const major = i % 5 === 0;
      g.strokeStyle = major ? "#2a211c" : "#a08b78";
      g.lineWidth = major ? 2.6 : 1;
      g.beginPath();
      g.moveTo(cx + Math.cos(a) * (radius - (major ? 14 : 7)), cy + Math.sin(a) * (radius - (major ? 14 : 7)));
      g.lineTo(cx + Math.cos(a) * (radius - 4), cy + Math.sin(a) * (radius - 4));
      g.stroke();
    }
    for (let n = 1; n <= 12; n++) {
      const a = (n / 12) * Math.PI * 2 - Math.PI / 2;
      g.fillText(String(n), cx + Math.cos(a) * (radius - 26), cy + Math.sin(a) * (radius - 26));
    }
    function hand(angle, len, width, color) {
      g.strokeStyle = color;
      g.lineWidth = width;
      g.lineCap = "round";
      g.beginPath();
      g.moveTo(cx - Math.cos(angle) * 8, cy - Math.sin(angle) * 8);
      g.lineTo(cx + Math.cos(angle) * len, cy + Math.sin(angle) * len);
      g.stroke();
    }
    const hourAngle = ((hours % 12) / 12) * Math.PI * 2 - Math.PI / 2;
    const minAngle = ((hours - Math.floor(hours)) * 60 / 60) * Math.PI * 2 - Math.PI / 2;
    hand(hourAngle, radius * 0.46, 5, "#2a211c");
    hand(minAngle, radius * 0.7, 3, "#5c3a28");
    g.beginPath();
    g.arc(cx, cy, 4.5, 0, Math.PI * 2);
    g.fillStyle = "#e23e8c";
    g.fill();
  }
  function paintHud() {
    const v = R.view(state);
    const part = R.dayPart(state);
    const partName = { morning: "утро", day: "день", evening: "вечер", night: "ночь" };
    const shopWord = state.phase === "open" ? "прокат открыт"
      : state.phase === "shut" || R.slopeReady(state) ? "прокат закрыт" : "готовим склон";
    const resortLine = v.resort.name + " · день " + state.day + " · " + partName[part] + " · " + shopWord;
    const guest = state.phase === "open" && atCounter() ? state.queue[0] : null;
    const sig = [
      state.phase, state.day, part, Math.floor(state.cash), state.earnedHere | 0,
      guest ? guest.id + (guest.analog ? "a" : "") : 0,
      driving ? 1 : 0, bladeDown ? 1 : 0, nearMachine() ? 1 : 0,
      Math.round(R.groomPct(state)), state.groomersWorking || 0, buckets.length,
      introOn() ? introStep() : "play", spot || ""
    ].join("|");
    els.cash.textContent = stars(state.cash);
    paintDayClock();
    const parkingHint = driving && insideGarage(drivePose.x, drivePose.z) && !promptsHidden && !settingsOpen;
    if (introOn()) {
      if (els.computerPrompt) {
        els.computerPrompt.hidden = !parkingHint;
        if (parkingHint) els.computerPrompt.textContent = "Нажмите E, чтобы припарковаться";
      }
      if (els.doorPrompt) els.doorPrompt.hidden = true;
      if (els.liftPrompt) els.liftPrompt.hidden = true;
      paintBrief();
      paintGuestBubble(guest);
      if (sig === hudSig) return;
      hudSig = sig;
      els.line.textContent = resortLine;
      els.goal.textContent = "";
      paintWalk();
      paintSpot();
      return;
    }
    const look = !promptsHidden && !tabletOpen && !driving ? gazeHit() : null;
    const lookKind = look ? look.kind : "";
    if (els.computerPrompt) {
      const night = R.canCloseShift(state);
      const shut = state.phase === "shut";
      const guestNow = state.queue && state.queue[0];
      const canRefuse = !!(guestNow && state.phase === "open" && R.refuseReason(state, guestNow));
      const serveHint = !promptsHidden ? counterHint() : "";
      const openLook = !serveHint && !night && !shut && (
        (lookKind === "closedSign" && state.phase !== "open") ||
        (lookKind === "computer" && atComputer() && !state.hands && !heldBox()) ||
        (lookKind === "garageTerminal" && !state.hands && !heldBox())
      );
      let hint = "";
      if (!promptsHidden && lookKind === "injured") {
        hint = "Нажмите F, чтобы помочь лыжнику";
      } else if (serveHint) {
        hint = serveHint;
      } else if (!promptsHidden && canRefuse && atCounter()) {
        hint = "Нажмите E, чтобы отказать";
      }
      const showUse = parkingHint || (!promptsHidden && (openLook || !!hint));
      els.computerPrompt.hidden = !showUse;
      if (showUse) els.computerPrompt.textContent = parkingHint ? "Нажмите E, чтобы припарковаться" : openLook ? "Нажмите F, чтобы открыть" : hint;
    }
    if (els.doorPrompt) {
      els.doorPrompt.hidden = promptsHidden || driving || doorsOpen || !atDoor();
    }
    if (els.liftPrompt) {
      const showLift = !promptsHidden && !driving && lookKind === "lift" && !state.liftRunning;
      els.liftPrompt.hidden = !showLift;
      if (showLift) {
        els.liftPrompt.textContent = state.liftRepaired
          ? "Нажмите F, чтобы запустить"
          : "Нажмите F, чтобы починить подъёмник · 100 ★";
      }
    }
    paintBrief();
    paintGuestBubble(guest);
    if (sig === hudSig) return;
    hudSig = sig;
    els.line.textContent = resortLine;
    const perMin = buckets.length
      ? buckets.reduce(function (a, b) { return a + b; }, 0) / buckets.length * 15
      : 0;
    els.rate.textContent = stars(perMin) + "/мин";
    els.mult.textContent = "×" + v.mult.toFixed(2);
    const next = v.nextResort;
    const daysLeft = Math.max(0, v.goal - state.day + 1);
    const moveShort = Math.max(0, v.moveCost - state.cash);
    els.goal.textContent = introOn() || !next ? "" : "Следующий курорт · " + next.name + " · " +
      (daysLeft
        ? "ещё " + daysLabel(daysLeft)
        : moveShort ? "осталось накопить " + stars(moveShort) : "доступен на компьютере");
    paintWalk();
    paintSpot();
  }

  function tuneGain(level, ups) {
    const now = R.machineStats({ machine: level, machineUp: ups });
    const next = R.machineStats({ machine: level, machineUp: ups + 1 });
    const speed = Math.round((next.speed - now.speed) * 10) / 10;
    const width = Math.round((next.width - now.width) * 100) / 100;
    return "+" + speed.toFixed(1) + " м/с · ковш +" + width + " м";
  }
  function resortMapArt(liftName) {
    function dash(x1, y1, x2, y2, color) {
      return '<line x1="' + x1 + '" y1="' + y1 + '" x2="' + x2 + '" y2="' + y2 + '" stroke="' + color + '" stroke-width="4" stroke-linecap="round" stroke-dasharray="10 8"/>';
    }
    return '<div class="resort-map"><svg class="map-view" viewBox="0 0 640 280" role="img" aria-label="Вид на курорт">' +
      '<defs><linearGradient id="mapSky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#f6c9a4"/><stop offset="1" stop-color="#8eb4d8"/></linearGradient></defs>' +
      '<rect width="640" height="280" fill="url(#mapSky)"/>' +
      '<circle cx="470" cy="54" r="22" fill="#fff3d2"/>' +
      '<polygon points="40,150 120,70 190,130 250,48 340,120 430,62 560,150" fill="#7f9bb8"/>' +
      '<polygon points="250,48 220,90 250,82 275,98 300,78" fill="#f7f4ee"/>' +
      '<polygon points="430,62 390,110 430,100 470,118 500,96" fill="#f7f4ee"/>' +
      '<polygon points="30,168 210,118 430,168 610,210 610,280 30,280" fill="#e7f1f8"/>' +
      '<polygon points="80,250 150,168 250,250" fill="#d5e4f0"/>' +
      dash(250, 250, 168, 150, "#f2c14e") +
      dash(210, 255, 200, 145, "#7eb6e8") +
      dash(300, 258, 230, 140, "#e23e8c") +
      '<line x1="360" y1="250" x2="300" y2="130" stroke="#2a3138" stroke-width="2" stroke-dasharray="2 7"/>' +
      '<circle cx="360" cy="250" r="5" fill="#c4374a"/><circle cx="330" cy="190" r="4" fill="#c4374a"/><circle cx="300" cy="130" r="4" fill="#c4374a"/>' +
      '<polygon points="70,248 70,214 150,200 168,214 150,228 78,248" fill="#c4895a"/>' +
      '<polygon points="64,214 118,196 156,208 108,226" fill="#f7f4ee"/>' +
      '<text x="78" y="236" fill="#fff6ea" font-size="11" font-family="Segoe UI, sans-serif">прокат</text>' +
      '<text x="24" y="28" fill="#2a211c" font-size="16" font-weight="700" font-family="Segoe UI, sans-serif">Схема склона · ' + esc(liftName) + "</text>" +
      '<text x="24" y="48" fill="#3a2a22" font-size="12" font-family="Segoe UI, sans-serif">Пунктир — трассы. Жёлтая готовится ковшом.</text>' +
      "</svg></div>";
  }
  function row(title, detail, button) {
    return '<div class="row"><div><b>' + esc(title) + "</b><small>" + detail + "</small></div>" + (button || "") + "</div>";
  }
  function btn(actName, arg, label, disabled) {
    return '<button type="button" data-act="' + actName + '" data-arg="' + esc(arg || "") + '"' + (disabled ? " disabled" : "") + ">" + esc(label) + "</button>";
  }

  function starterOrderItems() {
    const items = [];
    for (const [id, cat] of [["ski1", "ski"], ["board1", "board"]]) {
      const inCart = cart.filter(function (item) { return item === id; }).length;
      const missing = R.TUTORIAL_NEED - stockHave(cat) - inCart;
      for (let i = 0; i < missing; i++) items.push(id);
    }
    return items;
  }

  function paintTablet() {
    const plan = R.shiftPlan(state);
    const names = tabletTab === "garage"
      ? [["garage", "Техника"]]
      : [
        ...(plan ? [["shift", "План смены"]] : []),
        ["shop", "Магазин лыж"],
        ["map", "Карта курорта"],
        ["staff", "Найм персонала"],
        ["awards", "Достижения"],
        ["fuji", "Открыть новый курорт"],
      ];
    els.tabs.innerHTML = names.map(function (n) {
      return '<button type="button" data-tab="' + n[0] + '" aria-pressed="' + (tabletTab === n[0]) + '">' + n[1] + "</button>";
    }).join("");
    const v = R.view(state);
    let html = "";
    let orderTotal = 0;
    if (tabletTab === "garage") {
      html = '<div class="gear-grid">' + R.MACHINE.map(function (m, i) {
        const owned = v.machineLevel === i;
        const stats = R.machineStats({ machine: i, machineUp: owned ? state.machineUp : 0 });
        const detail = "Скорость " + m.speedBase.toFixed(1) + "–" + m.speedMax.toFixed(1) + " м/с. Ковш " +
          m.widthBase.toFixed(1) + "–" + m.widthMax.toFixed(1) + " м." +
          (owned ? " Сейчас " + stats.speed.toFixed(1) + " м/с и ковш " + stats.width.toFixed(1) + " м." : " Будет в полной версии.");
        const button = owned
          ? (v.tuneCost
            ? '<div class="tune-row">' + btn("tune", "", "Прокачать · " + stars(v.tuneCost), state.cash < v.tuneCost) +
              '<span class="tune-gain">' + esc(tuneGain(i, state.machineUp | 0)) + "</span></div>"
            : "<p>Ковш уже на максимуме.</p>")
          : btn("machine", "", "Скоро", false);
        return '<article class="gear-card"><div class="gear-pic m' + i + '" aria-hidden="true"></div><div><b>' +
          esc(m.name) + "</b><small>" + esc(detail) + "</small>" + button + "</div></article>";
      }).join("") + "</div>";
    } else if (tabletTab === "shift" && plan) {
      const progress = R.shiftProgress(state);
      const tasks = {
        trail: "Выдайте трассовое снаряжение трём гостям. Трассовые модели приносят больше за каждый прокат.",
        club: "Обслужите участников трёх групп. Они приходят около 10:12, 13:30 и 16:48.",
        returns: "Принимайте возвраты и ставьте снаряжение на нужные стойки, чтобы снова выдавать его гостям.",
      };
      html = '<section class="tablet-lesson"><h3>' + esc(plan.title) + '</h3><p>' + esc(tasks[plan.id]) +
        '</p><p>' + progress.count + ' из ' + plan.target + ' · ' + (progress.paid ? 'Премия получена' : 'Премия ' + stars(plan.reward)) + '</p></section>';
      if (plan.id === "trail") {
        html += row("Трассовое снаряжение",
          "По первой паре трассовых лыж и сноуборду на «Горке» можно заказать за 240 ★ каждый.",
          '<button type="button" data-tab="shop">Перейти к заказу</button>');
      }
      if (plan.id === "club") {
        html += row("Места на подъёмнике", "Сейчас " + v.seats + ". Дополнительная шайба позволяет везти ещё одного гостя одновременно.",
          v.carrierCost ? btn("carriers", "", "Добавить шайбу · " + stars(v.carrierCost), state.cash < v.carrierCost) : "");
      }
      html += row("Подготовка склона", state.staff.groomers
        ? "Ратракчиков в команде: " + state.staff.groomers + ". На подготовку уходят только минуты до открытия."
        : "Ратракчик готовит склон, пока вы занимаетесь заказами. Оплата " + stars(v.wage) + " за утро.",
        state.staff.groomers ? "" : btn("hire", "groomers", "Нанять · " + stars(v.wage), state.cash < v.wage));
      html += row("Автозапуск подъёмника", v.liftAutostart ? "Подъёмник запускается каждое утро." : "Экономит поездку к нижней станции каждое утро.",
        v.liftAutostart ? "" : btn("autostart", "", "Подключить · " + stars(v.autostartCost), !v.liftRepaired || state.cash < v.autostartCost));
    } else if (tabletTab === "shop") {
      html += '<div class="gear-grid">' + v.gear.map(function (g) {
        const inCart = cart.filter(function (id) { return id === g.id; }).length;
        const full = (g.own + (g.boxed || 0) + inCart) >= g.cap;
        const locked = !!g.locked;
        const later = !!g.later;
        const cartLabel = later ? "Скоро" : (locked ? "С " + g.openDay + "-го дня" : (full ? "Хватит" : "В корзину · " + stars(g.cost)));
        return '<article class="gear-card">' +
          '<div class="gear-pic ' + (g.cat === "board" ? "board" : "ski") + '" aria-hidden="true"></div>' +
          '<div><b>' + esc(g.name) + '</b><small>' + esc(GEAR_BLURB[g.id] || "") +
          (later ? " " + esc(R.LATER_TEXT) + "." : (locked ? " " + esc(R.gearLockedText(g.id)) + "." : "")) +
          ' На стойке ' + (g.own - g.out) + ', в коробке ' + (g.boxed || 0) + '. Прокат ' + stars(g.rent) + '.</small>' +
          btn("cart", g.id, cartLabel, !later && (full || locked)) +
          '</div></article>';
      }).join("") + "</div>";
      const lines = {};
      cart.forEach(function (id) { lines[id] = (lines[id] || 0) + 1; });
      const cartRows = Object.keys(lines).map(function (id) {
        const g = R.GEAR[id];
        const row = v.gear.filter(function (x) { return x.id === id; })[0];
        let cost = 0;
        const base = row ? row.own + (row.boxed || 0) : 0;
        for (let i = 0; i < lines[id]; i++) {
          const owned = base + i;
          cost += R.pairCostAt(state, id, owned);
        }
        orderTotal += cost;
        return '<div class="cart-line"><span>' + esc(g ? g.name : id) + ' × ' + lines[id] + '</span><span>' + stars(cost) +
          ' <button type="button" data-act="uncart" data-arg="' + esc(id) + '">убрать</button></span></div>';
      }).join("");
      html += '<section class="cart-box"><h3>Корзина</h3>' +
        (cartRows || "<p>Пока пусто. Лыжи и сноуборды кладутся сюда по одной паре.</p>") +
        '<p class="cart-total">Итого ' + stars(orderTotal) + '</p>' +
        btn("order", "", "Заказать", !cart.length || state.cash < orderTotal) +
        "</section>";
      html += row("Пропуск на подъёмник", "билет " + stars(v.passPrice) + " · мест " + state.passes.length + "/" + v.seats, "");
      html += row(v.shop.name, "Окошко растёт вместе с курортом", v.shopCost ? btn("shop", "", "Расширить · " + stars(v.shopCost), state.cash < v.shopCost) : "");
    } else if (tabletTab === "map") {
      const lift = v.lift;
      const nextLift = v.nextLift;
      html = resortMapArt(lift.name);
      const expanded = R.slopeLaneCount(state) > 1;
      const scheduled = state.slopeExpansionDay > 0;
      html += row(
        "Расширение склона",
        expanded ? "15 м · пять полос по 3 м. Раскатайте каждую утром."
          : scheduled ? "15 м · пять полос откроются утром дня " + state.slopeExpansionDay + "."
          : "С 3 до 15 м. Со следующего утра раскатка займёт пять проходов.",
        scheduled ? "" : btn("slope-expansion", "", "Расширить · " + stars(R.SLOPE_EXPANSION_COST),
          (introOn() && !introAllows("slope-expansion")) || state.cash < R.SLOPE_EXPANSION_COST)
      );
      html += row(
        "Подъёмник на карте",
        "тип " + lift.name + " · скорость " + (lift.speed || 0).toFixed(1) + " м/с · мест " + v.seats,
        ""
      );
      if (nextLift) {
        html += row(
          "Следующий подъёмник",
          "тип " + nextLift.name + " · скорость " + (nextLift.speed || 0).toFixed(1) + " м/с · мест " + nextLift.cap,
          v.liftRepaired && v.liftCost ? btn("lift", "", "Открыть · " + stars(v.liftCost), state.cash < v.liftCost) : "Сначала почините его на горе."
        );
      }
      if ((state.lift || 0) === 0) {
        html += row(
          "Шайбы на линии",
          "сейчас " + v.carriers + " из " + v.carrierMax + ". Каждая шайба — ещё одно место, когда подъёмник запущен.",
          v.carrierCost ? btn("carriers", "", "Ещё шайба · " + stars(v.carrierCost), state.cash < v.carrierCost) : "На линии уже максимум."
        );
      }
      html += row(
        "Автозапуск",
        v.liftAutostart ? "По утрам подъёмник включается сам." : "Иначе каждое утро он стоит, пока не выйдете к нему.",
        v.liftAutostart ? "" : btn("autostart", "", "Купить · " + stars(v.autostartCost), !v.liftRepaired || state.cash < v.autostartCost)
      );
    } else if (tabletTab === "staff") {
      const jobs = [
        ["sellers", "Продавцы", R.LATER_TEXT, state.staff.sellers, v.staffCost.sellers, v.staffCap.sellers],
        ["trainers", "Тренеры", R.LATER_TEXT, state.staff.trainers, v.staffCost.trainers, v.staffCap.trainers],
        ["rescuers", "Спасатели", "Патруль на снегоходе и автопремия", state.staff.rescuers, v.staffCost.rescuers, v.staffCap.rescuers],
        ["groomers", "Ратракчики", v.wage + " ★ каждое утро. Сами готовят склон", state.staff.groomers, 0, v.staffCap.groomers],
      ];
      html = jobs.map(function (j) {
        const laterJob = j[0] === "sellers" || j[0] === "trainers";
        const hirePrice = j[0] === "groomers" ? v.wage : j[4];
        const hireLabel = laterJob ? "Скоро" : (j[0] === "groomers" ? "Нанять · " + v.wage + " ★/день" : "Нанять · " + stars(j[4]));
        const buttons = btn("hire", j[0], hireLabel, laterJob ? false : (j[3] >= j[5] || state.cash < hirePrice)) +
          (j[3] && !laterJob ? btn("fire", j[0], "Снять", false) : "");
        return row(j[1] + " · " + j[3], j[2], buttons);
      }).join("");
    } else if (tabletTab === "awards") {
      const earned = R.ACHIEVEMENTS.filter(function (a) { return !!state.ach[a.id]; });
      html = earned.length
        ? "<ul class=\"ach\">" + earned.map(function (a) {
          return '<li class="on">★ <b>' + esc(a.name) + '</b> · ' + esc(a.text) + "</li>";
        }).join("") + "</ul>"
        : "<p>Пока пусто. За каждое достижение награда появится в шкафу комнаты отдыха.</p>";
    } else {
      const ready = R.canPrestige(state);
      const price = v.moveCost || 0;
      html = v.nextResort
        ? row(
          "Открыть новый курорт",
          "Цена " + stars(price) + ". Бонус к доходу ×" + v.mult.toFixed(2) + " → ×" + v.nextMult.toFixed(2) + ". " +
          (ready
            ? (state.cash >= price ? "Доступен." : "Осталось накопить " + stars(price - state.cash) + ".")
            : "Нужно провести ещё " + daysLabel(v.goal - state.day + 1) + ".") + " Курорты пока используют общую карту.",
          btn("prestige", "", "Купить · " + stars(price), !ready || state.cash < price)
        )
        : "<p>Сеть курортов пройдена. Новой горы за эту цену нет.</p>";
    }
    els.body.innerHTML = html;
    const step = introOn() && tabletTab !== "garage" ? introStep() : "";
    els.tabletHint.hidden = step !== "buy" && step !== "box";
    if (step === "buy") {
      const missing = starterOrderItems();
      const skis = missing.filter(function (id) { return id === "ski1"; }).length;
      const boards = missing.length - skis;
      const count = R.TUTORIAL_NEED;
      els.tabletHint.innerHTML = '<p><b>Первый заказ</b> · Учебные лыжи ' + (count - skis) + '/' + count +
        ' · Учебные сноуборды ' + (count - boards) + '/' + count + '</p>' +
        (tabletTab !== "shop" ? '<button type="button" data-tab="shop">Перейти в магазин лыж</button>'
          : missing.length ? btn("starter-cart", "", "Добавить недостающее в корзину")
          : btn("order", "", "Заказать · " + stars(orderTotal), state.cash < orderTotal) +
            (state.cash < orderTotal ? '<p>Не хватает ' + stars(orderTotal - state.cash) + '. Уберите лишние пары из корзины.</p>' : ''));
    } else if (step === "box") {
      els.tabletHint.innerHTML = '<p><b>Заказ на столе в зале.</b> Закройте компьютер и заберите коробку клавишей F.</p>';
    } else els.tabletHint.innerHTML = "";
  }

  function paintSpot() {
    const v = R.view(state);
    if (spot === "tech" && !driving) {
      const nextMachine = v.machineLevel < R.MACHINE.length - 1 ? R.MACHINE[v.machineLevel + 1] : null;
      els.spot.hidden = false;
      els.spot.innerHTML =
        "<h2>Техника</h2>" +
        "<p>" + esc(v.machine.name) + " · " + v.speed.toFixed(1) + " м/с · ковш " + v.width.toFixed(1) + " м.</p>" +
        (v.tuneCost ? '<div class="tune-row"><button type="button" class="primary" data-act="tune"' + (state.cash < v.tuneCost ? " disabled" : "") + ">Прокачать · " + stars(v.tuneCost) + "</button><span class=\"tune-gain\">" + esc(tuneGain(v.machineLevel, state.machineUp | 0)) + "</span></div>" : "<p>Ковш уже на максимуме.</p>") +
        (v.machineCost && nextMachine ? '<button type="button" data-act="machine">' + esc(nextMachine.name) + " · скоро</button>" : "") +
        '<button type="button" data-act="close-spot">Отойти</button>';
      return;
    }
    if (driving || nearMachine()) {
      // Карточка техники висела поверх кассы. Сесть — E, ковш — F, слезть — E.
      els.spot.hidden = true;
      els.spot.innerHTML = "";
    } else if (spot === "lift") {
      els.spot.hidden = false;
      els.spot.innerHTML =
        "<h2>" + esc(v.lift.name) + "</h2>" +
        (v.liftRunning
          ? "<p>Подъёмник работает. Мест " + v.seats + ". Пропуск стоит " + stars(v.passPrice) + ". Новое утро остановит его, если нет автозапуска.</p>" +
            (v.liftCost ? '<button type="button" class="primary" data-act="lift"' + (state.cash < v.liftCost ? " disabled" : "") + ">Открыть «" + esc(v.nextLift.name) + "» · " + stars(v.liftCost) + "</button>" : "<p>Дальше открывать нечего.</p>")
          : (v.liftRepaired
            ? "<p>Подъёмник починен и сейчас стоит. Запуск бесплатный.</p>" +
              '<button type="button" class="primary" data-act="lift-start">Запустить</button>'
            : "<p>Один подъёмник. Починка 100 ★ запускает его. Каждое утро он снова стоит, пока не купите автозапуск на компьютере.</p>" +
              '<button type="button" class="primary" data-act="lift-start"' + (state.cash < 100 ? " disabled" : "") + ">Починить и запустить · 100 ★</button>")) +
        '<button type="button" data-act="close-spot">Отойти</button>';
    } else {
      els.spot.hidden = true;
      els.spot.innerHTML = "";
    }
  }

  let settingsOpen = false;
  let pauseFromUnlock = 0;
  let lookHeld = false;
  function releaseLook() {
    if (document.pointerLockElement && document.exitPointerLock) document.exitPointerLock();
  }
  function openSettings(on) {
    settingsOpen = !!on;
    const panel = document.getElementById("game-settings");
    if (panel) panel.hidden = !settingsOpen;
    if (!settingsOpen) return;
    openTablet(false);
    if (letterOpen) closeLetter();
    spot = null;
    hudSig = "";
    paintSpot();
    releaseLook();
    clearMovement();
    loadSettings();
  }

  function openTablet(on) {
    const opening = on && !tabletOpen;
    if (opening) recaptureFromTablet = false;
    if (opening && tabletTab !== "garage" && introOn() && introStep() === "buy") tabletTab = "shop";
    if (on && !tabletOpen && tabletTab !== "garage" && R.shiftPlan(state) && !introOn()) tabletTab = "shift";
    tabletOpen = !!on;
    if (!tabletOpen && tabletTab === "garage") tabletTab = "shop";
    els.tablet.hidden = !tabletOpen;
    const computerLabel = document.querySelector("#tablet .tablet-head span");
    if (computerLabel) computerLabel.textContent = tabletTab === "garage" ? "терминал техники" : "компьютер";
    if (tabletOpen) {
      clearMovement();
      if (state.intro && !state.intro.done && introStep() === "desk") state.intro.desk = true;
      releaseLook();
      paintTablet();
      if (opening) els.body.scrollTop = 0;
    }
  }
  function closeTablet() {
    openTablet(false);
    if (!canLook() || document.pointerLockElement === canvas) return;
    recaptureFromTablet = true;
    captureMouse();
  }
  function toggleTechTerminal() {
    if (tabletOpen && tabletTab === "garage") {
      closeTablet();
      return;
    }
    spot = null;
    hudSig = "";
    paintSpot();
    tabletTab = "garage";
    openTablet(true);
  }

  function px(x, y, w, h, color) {
    ctx.fillStyle = color;
    ctx.fillRect(x | 0, y | 0, w | 0, h | 0);
  }

  const GLYPH = {
    L: ["#..", "#..", "#..", "#..", "###"],
    E: ["###", "#..", "##.", "#..", "###"],
    T: ["###", ".#.", ".#.", ".#.", ".#."],
    I: ["#", "#", "#", "#", "#"],
    S: [".##", "#..", ".#.", "..#", "##."],
    N: ["#.#", "##.", "#.#", "#.#", "#.#"],
    O: [".#.", "#.#", "#.#", "#.#", ".#."],
    W: ["#.#", "#.#", "###", "#.#", "#.#"],
    " ": ["..", "..", "..", "..", ".."],
  };
  function drawSign(text, x, y, scale, color) {
    let cx = x;
    for (let i = 0; i < text.length; i++) {
      const g = GLYPH[text[i]] || GLYPH[" "];
      for (let row = 0; row < g.length; row++) {
        for (let col = 0; col < g[row].length; col++) {
          if (g[row][col] === "#") px(cx + col * scale, y + row * scale, scale, scale, color);
        }
      }
      cx += (g[0].length + 1) * scale;
    }
  }

  const hit = { guest: null, machine: null, lift: null, kiosk: null, injured: [] };

  function lampColor() {
    if (flash > 0) return "#e23e8c";
    return state.phase === "open" ? "#ffb15a" : "#8a5a30";
  }

  function drawVista(x, y, w, h, near) {
    const resort = R.RESORTS[state.resort];
    const skyH = Math.max(28, Math.round(h * (near ? 0.46 : 0.4)));
    px(x, y, w, h, "#d7e6f2");
    px(x, y, w, skyH, "#243044");
    px(x, y, w, Math.round(skyH * 0.42), "#1a2433");
    for (let i = 0; i < 7; i++) {
      px(x + 8 + (i * 41) % Math.max(8, w - 12), y + 4 + (i * 7) % Math.max(4, skyH - 8), 1, 1, "#f7fbfe");
    }
    const base = y + skyH;
    const mx = x + Math.round(w * 0.28);
    if (resort.fuji) {
      px(mx, base - 6, Math.round(w * 0.5), 8, "#d5e2ef");
      px(mx + 12, base - 20, Math.round(w * 0.34), 16, "#eef3f8");
      px(mx + 24, base - 34, Math.round(w * 0.16), 16, "#ffffff");
      px(mx + 30, base - 22, 8, 18, "#9eb0c4");
    } else if (resort.id === "sochi") {
      px(x, base - 4, w, 6, "#1d4c66");
      px(x + 8, base - 18, Math.round(w * 0.4), 16, "#31485a");
      px(x + Math.round(w * 0.42), base - 26, Math.round(w * 0.36), 22, "#3d5568");
    } else if (resort.id === "alps" || resort.id === "aspen") {
      px(x + 6, base - 18, Math.round(w * 0.28), 18, "#d5e0ea");
      px(x + Math.round(w * 0.3), base - 30, Math.round(w * 0.22), 30, "#f4f8fb");
      px(x + Math.round(w * 0.55), base - 16, Math.round(w * 0.3), 16, "#c5d4e2");
    } else {
      px(x + 12, base - 14, Math.round(w * 0.46), 14, "#9aafc2");
      px(x + Math.round(w * 0.36), base - 22, Math.round(w * 0.34), 22, "#d5e2ef");
    }
    px(x + 6, base - 16, 5, 16, "#1e3a32");
    px(x + 2, base - 10, 12, 3, "#245445");
    px(x + w - 16, base - 14, 4, 14, "#1e3a32");
    px(x, base, w, h - skyH, "#d5e4f2");
    px(x, base + Math.round((h - skyH) * 0.5), w, h, "#e7f1f8");
    for (let i = 0; i < 6; i++) px(x + 10 + i * Math.round(w / 7), base + 8 + (i % 3) * 4, 8, 1, "#b7c9da");
    const pole = x + Math.round(w * 0.58);
    px(pole, y + 6, 2, base - y - 4, "#3a4454");
    px(x + 6, base - 4, w - 12, 1, "#2c3440");
    const chairs = near ? 4 : 3;
    for (let i = 0; i < chairs; i++) px(x + 16 + i * Math.round((w - 24) / chairs), base - 2, near ? 7 : 4, near ? 5 : 3, i % 2 ? "#e23e8c" : "#ffb15a");
    const people = state.rentals.length + state.passes.length;
    const shown = Math.min(near ? 6 : 4, people);
    hit.injured = [];
    for (let i = 0; i < shown; i++) {
      const sx = x + 18 + ((i * 29 + Math.floor(state.time * (near ? 22 : 10))) % Math.max(20, w - 36));
      const sy = base + 6 + (i % 3) * (near ? 8 : 5);
      px(sx, sy, near ? 3 : 2, near ? 5 : 3, i % 2 ? "#243044" : "#e23e8c");
      px(sx - 2, sy + 2, near ? 7 : 5, 1, "#243044");
    }
    state.injuries.forEach(function (inj, idx) {
      const sx = x + 20 + Math.round(inj.x * (w - 40));
      const sy = base + 10;
      const blink = Math.floor(state.time * 4) % 2 === 0 ? "#e23e8c" : "#ffd0e6";
      px(sx, sy, near ? 10 : 7, 3, blink);
      px(sx + 6, sy - 2, 3, 3, "#2a211c");
      hit.injured.push({ id: inj.id, x: sx - 2, y: sy - 4, w: 16, h: 10 });
    });
    if (near) {
      flakes.forEach(function (f) {
        if (f.x >= x && f.x < x + w && f.y >= y && f.y < y + h) px(f.x, f.y, 1, 1, "#f7fbfe");
      });
    }
  }

  function drawGuest(x, y) {
    px(x + 8, y, 14, 12, "#2a211c");
    px(x + 10, y + 10, 10, 8, "#f0c2a8");
    px(x + 12, y + 13, 2, 2, "#2a211c");
    px(x + 16, y + 13, 2, 2, "#2a211c");
    px(x + 4, y + 18, 22, 28, "#e23e8c");
    px(x + 4, y + 18, 22, 4, "#ffb15a");
    px(x, y + 22, 5, 14, "#e23e8c");
    px(x + 25, y + 22, 5, 14, "#e23e8c");
    px(x + 6, y + 46, 6, 12, "#243044");
    px(x + 16, y + 46, 6, 12, "#243044");
    hit.guest = { x: x, y: y, w: 32, h: 60 };
  }

  function drawKiosk(x, y, w, h) {
    px(x, y + 10, w, h - 10, "#5c3a2c");
    px(x - 4, y + 8, w + 8, 6, "#3a241c");
    px(x + 4, y, w - 8, 10, "#6b4032");
    const win = state.phase === "open" ? "#ffb15a" : "#6a5038";
    px(x + 10, y + 22, w - 20, Math.max(12, h - 48), "#1a2433");
    px(x + 14, y + 26, w - 28, Math.max(8, h - 58), win);
    if (state.phase === "open") px(x + 18, y + 30, 6, 8, "#ffe0a8");
    px(x + 8, y + h - 22, 10, 18, "#3a241c");
    px(x + 6, y - 8, w - 12, 10, "#2a211c");
    drawSign("LET IT SNOW", x + 8, y - 6, 1, "#ffb15a");
    hit.kiosk = { x: x, y: y, w: w, h: h };
  }

  function drawSnowmobile(x, y, big) {
    const body = state.machine ? "#d5e4ef" : "#d4652a";
    const dark = state.machine ? "#4a6678" : "#8a3a16";
    const s = big ? 1 : 0.55;
    const bw = Math.round(150 * s);
    const bh = Math.round(36 * s);
    px(x, y, bw, bh, body);
    px(x + Math.round(8 * s), y - Math.round(16 * s), Math.round(70 * s), Math.round(16 * s), dark);
    px(x + Math.round(18 * s), y - Math.round(28 * s), Math.round(36 * s), Math.round(14 * s), "#2a3138");
    px(x + Math.round(bw - 28 * s), y + Math.round(6 * s), Math.round(18 * s), Math.round(12 * s), driving ? "#ffe0a8" : "#c9a24a");
    px(x + Math.round(10 * s), y + bh, Math.round(bw - 16 * s), Math.round(14 * s), "#1c2128");
    px(x + Math.round(16 * s), y + bh + Math.round(4 * s), Math.round(18 * s), Math.round(8 * s), "#3a4048");
    px(x + bw - Math.round(36 * s), y + bh + Math.round(4 * s), Math.round(18 * s), Math.round(8 * s), "#3a4048");
    px(x + Math.round(78 * s), y - Math.round(8 * s), Math.round(34 * s), Math.round(8 * s), "#241c18");
    if (big) {
      px(x + 118, y - 6, 8, 22, "#3a241c");
      px(x + 108, y + 8, 22, 6, "#3a241c");
      px(x + 96, y + 4, 16, 12, "#c45c4a");
      px(x + 96, y + 4, 16, 3, "#e23e8c");
    }
    hit.machine = { x: x, y: y - Math.round(30 * s), w: bw + 8, h: bh + Math.round(48 * s) };
  }

  function drawInside() {
    const wall = [58, 46, 34, 24][state.shop] || 40;
    px(0, 0, W, H, "#3a241c");
    px(0, 0, W, 16, "#2a1a14");
    px(0, 6, W, 3, "#5c3a2c");
    px(0, 0, wall, H, "#4a3024");
    px(W - wall, 0, wall, H, "#4a3024");
    px(8, 28, 6, 70, "#2f6fad");
    px(16, 28, 4, 70, "#c4374a");
    px(6, 24, 18, 4, "#2a211c");
    px(10, 40, 8, 14, "#e23e8c");
    px(W - wall + 8, 36, wall - 16, 8, "#6b4032");
    px(W - wall + 12, 24, 8, 8, "#f0c2a8");
    px(W - wall + 24, 24, 8, 8, "#ffb15a");
    px(W - wall + 10, 52, 16, 10, "#241c18");
    px(W - wall + 12, 54, 3, 3, "#e23e8c");

    const wx = wall + 8;
    const wy = 18;
    const ww = W - wall * 2 - 16;
    const wh = 58;
    px(wx - 6, wy - 6, ww + 12, wh + 12, "#6b4032");
    px(wx - 3, wy - 3, ww + 6, wh + 6, "#3a241c");
    drawVista(wx, wy, ww, wh, false);
    flakes.forEach(function (f) {
      if (f.x >= wx && f.x < wx + ww && f.y >= wy && f.y < wy + wh) px(f.x, f.y, 1, 1, "#f7fbfe");
    });
    if (state.phase === "groom") {
      for (let y = wy + 2; y < wy + wh - 2; y += 8) px(wx, y, ww, 5, "#6a5344");
    } else {
      px(wx, wy, 10, 6, "#f7fbfe");
      px(wx + ww - 12, wy + 4, 8, 4, "#f7fbfe");
    }
    px(wx + 8, wy - 14, 92, 10, "#2a211c");
    drawSign("LET IT SNOW", wx + 12, wy - 12, 1, "#ffb15a");
    drawShopFloor();

    px(0, 136, W, 80, "#5a3828");
    px(0, 136, W, 6, "#7a4e36");
    for (let i = 0; i < 8; i++) px(12, 148 + i * 7, W - 24, 1, "#4a2c1e");
    const lamp = lampColor();
    px(wall + 10, 112, 3, 28, "#3a241c");
    px(wall, 100, 28, 16, lamp);
    px(wall + 4, 104, 20, 8, "#ffe0a8");
    px(wall + 8, 136, 12, 5, "#c47a32");
    px(wall + 46, 146, 16, 10, "#c9a24a");
    px(wall + 48, 144, 4, 4, "#ffe0a8");
    px(wall + 78, 150, 22, 8, "#f4f0e6");
    px(wall + 80, 152, 18, 1, "#e23e8c");
    px(wall + 108, 142, 10, 12, "#f0c2a8");
    px(wall + 110, 138, 6, 4, "#ffffff");
    px(W - wall - 70, 148, 40, 6, "#2f6fad");
    px(W - wall - 66, 146, 32, 2, "#c4374a");
    px(18, 186, 40, 20, "#c45c4a");
    px(18, 186, 40, 5, "#e23e8c");
    px(W - 58, 188, 40, 18, "#c45c4a");
    px(W - 58, 188, 40, 4, "#e23e8c");
    hit.machine = null;
    hit.lift = null;
  }

  function drawShopFloor() {
    px(0, 84, W, 52, "#6a4a38");
    px(0, 84, W, 3, "#8a6248");
    px(24, 108, 84, 8, "#6b4032");
    px(30, 116, 6, 12, "#3a241c");
    px(96, 116, 6, 12, "#3a241c");
    px(46, 88, 12, 8, "#f0c2a8");
    px(42, 96, 22, 14, "#3d6ea8");
    px(44, 110, 8, 4, "#2a211c");
    px(64, 112, 8, 4, "#c9a24a");
    px(248, 86, 4, 40, "#2a211c");
    px(268, 86, 4, 40, "#2a211c");
    px(244, 94, 32, 3, "#2f6fad");
    px(244, 104, 32, 3, "#c4374a");
    px(244, 114, 32, 3, "#2f6fad");
    px(292, 90, 10, 34, "#e23e8c");
    px(294, 92, 6, 30, "#ffb15a");
    px(wallSafe(), 100, 16, 28, "#241c18");
    if (state.phase === "open" && state.queue.length) drawGuest(156, 68);
    else hit.guest = null;
  }

  function wallSafe() {
    return ([58, 46, 34, 24][state.shop] || 40) + 6;
  }

  function drawDrive() {
    drawVista(0, 0, W, H, true);
    if (driveDir < 0) drawKiosk(150, 48, 120, 80);
    px(48, 108, 14, 36, "#3a241c");
    px(318, 108, 14, 36, "#3a241c");
    px(36, 128, 308, 10, "#2a211c");
    px(120, 136, 144, 22, state.machine ? "#d5e4ef" : "#d4652a");
    px(132, 140, 28, 8, "#ffe0a8");
    px(8, 146, 36, 16, "#c45c4a");
    px(340, 146, 36, 16, "#c45c4a");
    hit.machine = null;
    hit.guest = null;
    hit.lift = null;
    hit.kiosk = null;
  }

  function drawBySnowmobile() {
    drawVista(0, 0, W, H, true);
    drawKiosk(250, 78, 118, 92);
    drawSnowmobile(12, 118, true);
    px(200, 196, 16, 8, "#3a241c");
    px(230, 198, 16, 8, "#3a241c");
    px(198, 190, 18, 8, "#c45c4a");
    px(228, 192, 18, 8, "#c45c4a");
    if (Math.abs(playerX - SPOTS[1].x) < 0.45) px(hit.machine.x, hit.machine.y - 3, hit.machine.w, 2, "#e23e8c");
    hit.guest = null;
    hit.lift = null;
  }

  function drawAtLift() {
    drawVista(0, 0, W, H, true);
    drawKiosk(8, 96, 86, 70);
    drawSnowmobile(96, 150, false);
    px(168, 36, 16, 130, "#4d5968");
    px(188, 36, 16, 130, "#3a4454");
    px(160, 28, 52, 12, "#2a3138");
    px(176, 18, 8, 14, "#6a5344");
    px(40, 48, 250, 2, "#2c3440");
    for (let i = 0; i < 5; i++) px(70 + i * 42, 50, 10, 8, i % 2 ? "#e23e8c" : "#ffb15a");
    px(150, 158, 70, 8, "#6b4032");
    px(176, 200, 18, 10, "#3a241c");
    px(210, 202, 18, 10, "#3a241c");
    hit.lift = { x: 150, y: 18, w: 80, h: 160 };
    if (Math.abs(playerX - SPOTS[2].x) < 0.45) px(150, 16, 80, 2, "#e23e8c");
    hit.guest = null;
  }

  function frameOpts() {
    const stats = R.machineStats(state);
    const rentals = [];
    for (let i = 0; i < state.rentals.length; i++) {
      const r = state.rentals[i];
      rentals.push({
        id: r.id,
        color: r.color,
        x: r.x,
        z: r.z,
        yaw: r.yaw,
        phase: r.phase,
        run: r.run,
      });
    }
    let tableSlot = 0;
    const boxes = (state.boxes || []).map(function (b) {
      const onTable = !b.held && !b.dropped;
      return {
        id: b.id || b.cat || "ski",
        cat: boxCat(b),
        color: b.color,
        held: !!b.held,
        dropped: !!b.dropped,
        x: b.dropped ? b.x : TABLE.x,
        z: b.dropped ? b.z : TABLE.z,
        slot: onTable ? tableSlot++ : 0,
        uid: b.uid,
      };
    });
    const lanes = groomLanes();
    const tracks = groomedTracks(lanes);
    const opts = {
      phase: state.phase,
      queue: state.queue.length,
      guestId: state.queue[0] ? state.queue[0].id : 0,
      clubGuest: !!(state.queue[0] && state.queue[0].club),
      injuries: state.injuries,
      name: (state.baseName || "Прокат").trim() || "Прокат",
      camera: { x: cam.x, y: groundY(cam.x, cam.z) + EYE, z: cam.z, yaw: cam.yaw, pitch: cam.pitch },
      rentals: rentals,
      boxes: boxes,
      awards: R.ACHIEVEMENTS.filter(function (achievement) { return state.ach[achievement.id]; }),
      liftRunning: !!state.liftRunning,
      liftRepaired: !!state.liftRepaired,
      dayT: state.phase === "shut"
        ? 1
        : (state.phase === "open" ? Math.max(0, Math.min(1, 1 - state.dayLeft / R.shiftLength(state))) : 0),
      sleepT: sleepAnim && !sleepAnim.woke ? Math.min(0.5, Math.max(0, sleepAnim.t - 0.45) * 0.5) : 0,
      lie: sleepAnim ? sleepAnim.lie : 0,
      day: state.day || 1,
      machineLevel: stats.level,
      groomWidth: stats.width,
      strips: tracks,
      machineAt: {
        x: drivePose.x,
        z: drivePose.z,
        yaw: drivePose.yaw,
        y: groundY(drivePose.x, drivePose.z),
        inGarage: insideGarage(drivePose.x, drivePose.z),
      },
      rackStock: R.rackCount(state, "ski"),
      boardRackStock: R.rackCount(state, "board"),
      rackStockByType: R.rackSlots(state, "ski"),
      boardRackStockByType: R.rackSlots(state, "board"),
      guestNeed: R.needText(state),
      returnNeed: R.returnText(state),
      returning: state.returns && state.returns[0],
      till: state.till ? state.till.amount : 0,
      hands: state.hands || null,
      guide: state.phase === "groom" && !R.slopeReady(state) ? lanes.map(function (lane) {
        return { ...lane, cleared: clearedIntervals(lane, tracks) };
      }) : null,
      doorsOpen: doorsOpen,
      sleepView: sleepAnim ? { x: 7.55, y: 1.55, z: 2.15, tx: 9.05, ty: 0.85, tz: 3.35 } : null,
      lift: state.lift || 0,
      liftCarriers: (state.lift || 0) === 0 ? (state.carriers == null ? 2 : state.carriers) : 0,
    };
    if (state.phase === "groom") opts.groomPct = R.groomPct(state);
    if (!playing) {
      opts.title = true;
      opts.camera = titleCam(performance.now());
    }
    if (driving) {
      opts.drive = {
        x: drivePose.x,
        z: drivePose.z,
        yaw: drivePose.yaw,
        orbit: driveOrbit,
        camPitch: drivePitch,
        y: groundY(drivePose.x, drivePose.z),
        inGarage: insideGarage(drivePose.x, drivePose.z),
        bladeDown: bladeDown,
      };
    }
    return opts;
  }

  function draw() {
    if (!world) return;
    world.frame(frameOpts());
  }

  let playing = auto;
  let lookSens = 0.0022;
  const SETTINGS_KEY = "let-it-snow-settings";

  function loadSettings() {
    let sens = 100;
    let music = 60;
    let sfx = 60;
    try {
      const raw = JSON.parse(localStorage.getItem(SETTINGS_KEY) || "null");
      if (raw && typeof raw.sens === "number") sens = raw.sens;
      if (raw && typeof raw.music === "number") music = raw.music;
      else if (raw && typeof raw.vol === "number") music = raw.vol;
      if (raw && typeof raw.sfx === "number") sfx = raw.sfx;
      else if (raw && typeof raw.vol === "number") sfx = raw.vol;
    } catch (e) { /* defaults */ }
    sens = Math.max(40, Math.min(220, sens));
    music = Math.max(0, Math.min(100, music));
    sfx = Math.max(0, Math.min(100, sfx));
    lookSens = 0.0022 * (sens / 100);
    if (window.SnowAudio) {
      window.SnowAudio.setMusic(music / 100);
      window.SnowAudio.setSfx(sfx / 100);
    }
    [
      ["set-sens", "game-sens", sens],
      ["set-music", "game-music", music],
      ["set-sfx", "game-sfx", sfx],
    ].forEach(function (row) {
      row.slice(0, 2).forEach(function (id) {
        const el = document.getElementById(id);
        if (el) el.value = String(row[2]);
      });
    });
  }

  function saveSettings() {
    const sensEl = document.getElementById("game-sens") || document.getElementById("set-sens");
    const musicEl = document.getElementById("game-music") || document.getElementById("set-music");
    const sfxEl = document.getElementById("game-sfx") || document.getElementById("set-sfx");
    const sens = sensEl ? Number(sensEl.value) : 100;
    const music = musicEl ? Number(musicEl.value) : 60;
    const sfx = sfxEl ? Number(sfxEl.value) : 60;
    lookSens = 0.0022 * (sens / 100);
    if (window.SnowAudio) {
      window.SnowAudio.setMusic(music / 100);
      window.SnowAudio.setSfx(sfx / 100);
    }
    try {
      localStorage.setItem(SETTINGS_KEY, JSON.stringify({ sens: sens, music: music, sfx: sfx }));
    } catch (e) { /* Settings still apply for the current session. */ }
  }

  function showMainMenu() {
    if (playing) persist();
    playing = false;
    if (els.shiftReport.open) els.shiftReport.close();
    settingsOpen = false;
    const pause = document.getElementById("game-settings");
    if (pause) pause.hidden = true;
    tabletOpen = false;
    if (els.tablet) els.tablet.hidden = true;
    letterOpen = false;
    const sheet = document.getElementById("letter");
    const hold = document.getElementById("letter-hold");
    if (sheet) sheet.hidden = true;
    if (hold) hold.hidden = true;
    spot = null;
    if (els.spot) { els.spot.hidden = true; els.spot.innerHTML = ""; }
    clearMovement();
    if (document.exitPointerLock) document.exitPointerLock();
    if (window.SnowAudio && window.SnowAudio.engine) window.SnowAudio.engine(false, 0);
    const home = document.getElementById("launch-home");
    const panel = document.getElementById("launch-settings-panel");
    if (home) home.hidden = false;
    if (panel) panel.hidden = true;
    const launch = document.getElementById("launch");
    if (launch) launch.hidden = false;
    if (window.SnowAudio) {
      window.SnowAudio.syncDay(state.day || 1);
      window.SnowAudio.menu(true);
    }
    briefSig = "";
    hudSig = "";
    paintContinue();
    paintBrief();
    paintHud();
  }

  function beginPlay() {
    if (playing) return;
    if (!hasSession && lastSaveText !== savedText()) {
      state = loadState();
      restoreScene();
      earnedMark = state.earned;
    }
    playing = true;
    hasSession = true;
    state.playSchedule = true;
    if (!state.scheduledShift) {
      take(R.parkCounter(state));
      if (!(state.spawnIn > 8)) state.spawnIn = 8;
    }
    persist();
    const launch = document.getElementById("launch");
    if (launch) launch.hidden = true;
    lastTick = performance.now();
    if (window.SnowAudio) {
      window.SnowAudio.syncDay(state.day || 1);
      window.SnowAudio.menu(false);
    }
  }

  function step(now) {
    if (!playing || settingsOpen || els.shiftReport.open) {
      lastTick = now;
      if (settingsOpen && window.SnowAudio && window.SnowAudio.engine) window.SnowAudio.engine(false, 0);
      draw();
      requestAnimationFrame(step);
      return;
    }
    if (window.SnowAudio) {
      window.SnowAudio.syncDay(state.day || 1);
      let rev = 0;
      if (driving) {
        if (forwardHeld()) rev = 1;
        else if (backHeld()) rev = 0.4;
      }
      if (window.SnowAudio.engine) window.SnowAudio.engine(driving, rev);
    }
    const dt = Math.min(0.25, (now - lastTick) / 1000) * speed;
    lastTick = now;
    if (dt > 0) {
      if (sleepAnim) updateSleep(dt);
      else if (!tabletOpen && !letterOpen && !spot && driving) {
        const stats = R.machineStats(state);
        let throttle = 0;
        if (forwardHeld()) throttle += 1;
        if (backHeld()) throttle -= 0.55;
        const oldYaw = drivePose.yaw;
        if (leftHeld()) drivePose.yaw += dt * 1.35;
        if (rightHeld()) drivePose.yaw -= dt * 1.35;
        const fx = -Math.sin(drivePose.yaw);
        const fz = -Math.cos(drivePose.yaw);
        const driveSpeed = bladeDown ? stats.speed : stats.speed * BLADE_UP_SPEED_MULTIPLIER;
        const stepM = driveSpeed * throttle * dt;
        const ox = drivePose.x;
        const oz = drivePose.z;
        const steps = Math.max(1, Math.ceil(Math.abs(stepM) / 0.22));
        for (let i = 0; i < steps; i++) {
          const nx = drivePose.x + fx * stepM / steps;
          const nz = Math.max(DRIVE_TOP, drivePose.z + fz * stepM / steps);
          if (inDrive(nx, nz)) { drivePose.x = nx; drivePose.z = nz; }
          else if (inDrive(nx, drivePose.z)) drivePose.x = nx;
          else if (inDrive(drivePose.x, nz)) drivePose.z = nz;
        }
        const moved = Math.hypot(drivePose.x - ox, drivePose.z - oz);
        if (bladeDown && moved > 0.001) {
          const offset = stats.workOffset;
          stampStrip(
            ox - Math.sin(oldYaw) * offset, oz - Math.cos(oldYaw) * offset,
            drivePose.x + fx * offset, drivePose.z + fz * offset
          );
        }
      } else if (!tabletOpen && !letterOpen && !spot) {
        let fwd = 0;
        let strafe = 0;
        if (forwardHeld()) fwd += 1;
        if (backHeld()) fwd -= 1;
        if (rightHeld()) strafe += 1;
        if (leftHeld()) strafe -= 1;
        if (fwd || strafe) {
          const len = Math.hypot(fwd, strafe) || 1;
          // Camera is rotation.set(pitch, yaw, 0), order YXZ. Look is local -Z:
          // (-sin yaw, -cos yaw). D is camera-right (cos yaw, -sin yaw).
          const fx = -Math.sin(cam.yaw);
          const fz = -Math.cos(cam.yaw);
          const rx = Math.cos(cam.yaw);
          const rz = -Math.sin(cam.yaw);
          const dist = (held.ShiftLeft || held.ShiftRight ? RUN : WALK) * dt;
          walkBy((fx * fwd + rx * strafe) / len * dist, (fz * fwd + rz * strafe) / len * dist);
        }
      }
      if (introOn() && !state.intro.left && cam.z < 0.35) {
        state.intro.left = true;
        state.intro.msg = "Вы вышли из магазина. Подойдите к машине и сядьте.";
      }
      const lanes = groomLanes();
      const covered = state.phase === "groom" && (strips.length || lanes.length > 1)
        ? coverFraction(lanes, lanes.length > 1 ? groomedTracks(lanes) : strips) : undefined;
      const events = R.tick(state, dt, {
        drive: auto && state.phase === "groom" && !introOn(),
        serve: auto && !(state.staff.sellers > 0),
        covered: covered,
        holdClosed: (introOn() && !(state.intro && state.intro.shop)) || (state.day || 1) >= 2,
        manualClose: !auto,
        handReturn: !auto,
      });
      if (introOn() && !state.intro.shop && state.phase === "open" && (state.day || 1) < 2) state.phase = "groom";
      take(events);
      if (state.waitLastGuest && R.canCloseShift(state) && !skiersOut()) {
        shutShop();
      } else if (state.phase !== "open") {
        state.waitLastGuest = false;
      }
      if (introOn() && !state.intro.groomed && R.slopeReady(state)) {
        state.intro.groomed = true;
        state.metersLeft = 0;
        state.intro.msg = "Склон готов к запуску. В кассе 1000 ★.";
      }
      if (state.phase === "open" && state.intro && state.intro.done && !state.intro.fallShown && !state.injuries.length) {
        let skier = null;
        state.rentals.forEach(function (r) {
          if ((r.phase === "up" || r.phase === "down") && r.rid != null) skier = r;
        });
        if (skier) {
          state.intro.fallShown = true;
          state.injuries.push({ id: state.nextId++, rid: skier.rid, left: R.HELP_WINDOW, x: skier.x, z: skier.z });
          say("На полосе упали. Клик по ! из окна, 10 секунд.");
        }
      }
      maybeFinishIntro();
      if (auto && state.phase === "open") {
        const suggestion = R.suggest(state);
        if (suggestion) take(R.applyAction(state, suggestion));
      }
      flakes.forEach(function (f) {
        f.y += f.v * dt;
        f.x += dt * 6;
        if (f.y > H) { f.y = 0; f.x = Math.random() * W; }
        if (f.x > W) f.x = 0;
      });
      if (flash > 0) flash -= dt;
      chartIn += dt;
      if (chartIn >= 4) {
        buckets.push(Math.max(0, state.earned - earnedMark));
        if (buckets.length > 24) buckets.shift();
        earnedMark = state.earned;
        chartIn = 0;
      }
      saveIn += dt;
      if (saveIn > 2) { persist(); saveIn = 0; }
    }
    paintHud();
    draw();
    requestAnimationFrame(step);
  }

  function fit() {
    const cssW = window.innerWidth;
    const cssH = window.innerHeight;
    canvas.style.width = cssW + "px";
    canvas.style.height = cssH + "px";
    if (world) world.resize(cssW, cssH);
  }

  let dragLook = null;
  let lockHintShown = false;

  function canLook() {
    return playing && !settingsOpen && !tabletOpen && !letterOpen && !spot && !sleepAnim && !els.shiftReport.open;
  }

  function showMouseFallback() {
    if (!canLook() || lockHintShown || document.pointerLockElement === canvas) return;
    lockHintShown = true;
    say("Чтобы повернуть камеру, зажмите правую кнопку мыши и двигайте мышью.");
  }

  function captureMouse() {
    if (!canvas.requestPointerLock) {
      showMouseFallback();
      return;
    }
    try {
      const request = canvas.requestPointerLock();
      if (request) request.catch(showMouseFallback);
    } catch {
      showMouseFallback();
    }
  }

  function turnCamera(dx, dy) {
    if (driving) {
      driveOrbit -= dx * lookSens;
      drivePitch = Math.max(-1.05, Math.min(1.05, drivePitch - dy * lookSens));
    } else {
      cam.yaw -= dx * lookSens;
      cam.pitch = Math.max(-1.15, Math.min(1.15, cam.pitch - dy * lookSens));
    }
  }

  function helpSkier(hit) {
    const insideShop = !driving && cam.z >= 0.4 && cam.z <= 5.85 && Math.abs(cam.x) <= 3.35;
    if (!insideShop) {
      say("Знак виден из окна магазина");
      return;
    }
    take(R.help(state, hit.id));
    persist();
  }

  canvas.addEventListener("click", function (e) {
    if (!canLook() || !world || e.button !== 0) return;
    const locked = document.pointerLockElement === canvas;
    if (!locked && recaptureFromTablet) { captureMouse(); return; }
    const picked = locked ? gazeHit() : world.pick(e.clientX, e.clientY);
    if (!picked) {
      if (!locked) captureMouse();
      return;
    }
    if (picked.kind === "injured") {
      helpSkier(picked);
      return;
    }
    if (["pass", "guest", "returner", "orderBox", "skiRack", "boardRack", "till"].includes(picked.kind)) {
      if (!handsAct(picked) && !locked) captureMouse();
      return;
    }
    if (picked.kind === "machine") { act("sit"); return; }
    if (picked.kind === "computer") {
      if (state.hands || heldBox()) {
        if (handsAct(picked)) return;
      }
      if (atComputer() && !state.hands && !heldBox()) openTablet(true);
      return;
    }
    if (picked.kind === "garageTerminal") {
      if (!driving) toggleTechTerminal();
      else if (!locked) captureMouse();
      return;
    }
    if (picked.kind === "bed") { startBedSleep(); return; }
    if (picked.kind === "closedSign") { pressClosedSign(); return; }
    if (picked.kind === "lift") { spot = "lift"; hudSig = ""; paintSpot(); releaseLook(); return; }
    if (!locked) captureMouse();
  });

  document.addEventListener("pointerlockchange", function () {
    const locked = document.pointerLockElement === canvas;
    canvas.classList.toggle("mouse-locked", locked);
    if (lookHeld && !locked && canLook()) {
      openSettings(true);
      pauseFromUnlock = performance.now();
    }
    lookHeld = locked;
    if (locked) {
      recaptureFromTablet = false;
      lockHintShown = false;
      if (!canLook() && !letterOpen) releaseLook();
    }
  });
  document.addEventListener("pointerlockerror", showMouseFallback);

  document.addEventListener("mousemove", function (e) {
    if (canLook() && document.pointerLockElement === canvas) turnCamera(e.movementX, e.movementY);
  });

  canvas.addEventListener("pointerdown", function (e) {
    if (e.button !== 2 || !canLook() || document.pointerLockElement === canvas) return;
    dragLook = { id: e.pointerId, x: e.clientX, y: e.clientY };
    canvas.setPointerCapture(e.pointerId);
  });
  canvas.addEventListener("pointermove", function (e) {
    if (!dragLook || dragLook.id !== e.pointerId || !canLook() || document.pointerLockElement === canvas) return;
    if (!(e.buttons & 2)) { dragLook = null; return; }
    turnCamera(e.clientX - dragLook.x, e.clientY - dragLook.y);
    dragLook.x = e.clientX;
    dragLook.y = e.clientY;
  });
  canvas.addEventListener("lostpointercapture", function () { dragLook = null; });
  canvas.addEventListener("contextmenu", function (e) {
    if (canLook()) e.preventDefault();
  });

  document.body.addEventListener("click", function (e) {
    const t = e.target;
    if (t.id === "launch-continue") { beginPlay(); return; }
    if (t.id === "launch-start") {
      if (hasSave() && !window.confirm("Начать новую игру? Текущее сохранение будет заменено.")) return;
      freshMorning();
      beginPlay();
      return;
    }
    if (t.id === "launch-settings") {
      document.getElementById("launch-home").hidden = true;
      document.getElementById("launch-settings-panel").hidden = false;
      return;
    }
    if (t.id === "launch-back") {
      document.getElementById("launch-settings-panel").hidden = true;
      document.getElementById("launch-home").hidden = false;
      return;
    }
    if (!playing) return;
    if (t.id === "shift-sleep") { sleepAfterReport(); return; }
    if (t.id === "shift-stay") { els.shiftReport.close(); return; }
    if (t.id === "intro-go") { startBrief(); return; }
    if (t.id === "prompt-hide" || t.id === "brief-hide" || t.id === "bubble-hide") {
      promptsHidden = true;
      briefSig = "";
      hudSig = "";
      paintBrief();
      paintHud();
      return;
    }
    if (t.id === "prompt-show") {
      promptsHidden = false;
      briefSig = "";
      hudSig = "";
      paintBrief();
      paintHud();
      return;
    }
    if (t.id === "serve-btn") {
      take(R.giveToGuest(state));
      persist();
      return;
    }
    if (t.id === "tab-btn") {
      if (!atComputer()) { say("Компьютер в комнате отдыха"); return; }
      openTablet(!tabletOpen);
      return;
    }
    if (t.id === "tablet-close") { closeTablet(); return; }
    if (t.id === "game-settings-close") { openSettings(false); return; }
    if (t.id === "game-exit") { showMainMenu(); return; }
    const tabBtnHit = t.closest ? t.closest("[data-tab]") : null;
    if (tabBtnHit && tabBtnHit.dataset.tab) {
      tabletTab = tabBtnHit.dataset.tab;
      paintTablet();
      els.body.scrollTop = 0;
      return;
    }
    const actBtn = t.closest ? t.closest("[data-act]") : null;
    if (actBtn && actBtn.dataset && actBtn.dataset.act) {
      if (actBtn.dataset.act === "close-spot") { spot = null; hudSig = ""; paintSpot(); return; }
      act(actBtn.dataset.act, actBtn.dataset.arg);
      return;
    }
    if (t.id === "reset") {
      if (window.confirm("Начать заново? Прогресс сотрётся.")) {
        freshMorning();
        showMainMenu();
      }
    }
  });

  function moveCode(code) {
    return code === "KeyW" || code === "KeyA" || code === "KeyS" || code === "KeyD" ||
      code === "ArrowUp" || code === "ArrowDown" || code === "ArrowLeft" || code === "ArrowRight" ||
      code === "ShiftLeft" || code === "ShiftRight";
  }
  function clearMovement() {
    Object.keys(held).forEach(function (key) { held[key] = false; });
  }
  function forwardHeld() { return !!(held.KeyW || held.ArrowUp || held.w); }
  function backHeld() { return !!(held.KeyS || held.ArrowDown || held.s); }
  function leftHeld() { return !!(held.KeyA || held.ArrowLeft || held.a); }
  function rightHeld() { return !!(held.KeyD || held.ArrowRight || held.d); }
  function togglePrompts() {
    promptsHidden = !promptsHidden;
    briefSig = "";
    hudSig = "";
    paintBrief();
    paintHud();
  }
  function continueStep() {
    if (tabletOpen) return;
    if (introOn() && !state.intro.started) { startBrief(); return; }
    if (!introOn()) return;
    const step = introStep();
    if (step === "letter") { if (letterOpen) closeLetter(); else openLetter(); return; }
    if (step === "sit" || step === "blade") { if (!driving) act("sit"); else act("blade"); }
    else if (step === "groom") act("blade");
    else if (step === "box" || step === "unpack") { if (heldBox()) tryPlace(); else pickupBox(); }
    else if (step === "lift") act("lift-start");
    else if (step === "shop" && nearPoint(SHOP_SIGN, 2.4)) pressClosedSign();
  }

  window.addEventListener("keydown", function (e) {
    if (!playing || sleepAnim || els.shiftReport.open || e.ctrlKey || e.metaKey || e.altKey) return;
    const key = (e.key || "").toLowerCase();
    const code = e.code || "";
    if (key === "escape") {
      if (performance.now() - pauseFromUnlock < 400) return;
      if (letterOpen) { e.preventDefault(); closeLetter(); return; }
      if (document.pointerLockElement) return;
      e.preventDefault();
      if (tabletOpen) { closeTablet(); return; }
      if (spot) { spot = null; hudSig = ""; paintSpot(); return; }
      openSettings(!settingsOpen);
      return;
    }
    if (settingsOpen || tabletOpen || spot) return;
    if (letterOpen) {
      if (!e.repeat && (code === "KeyE" || code === "Enter" || code === "NumpadEnter" || code === "Space")) {
        e.preventDefault();
        closeLetter(true);
      }
      return;
    }
    if (key === "tab" && atComputer() && !state.hands && !heldBox()) {
      e.preventDefault();
      openTablet(true);
      return;
    }
    if (moveCode(code)) {
      held[code] = true;
      e.preventDefault();
    }
    if (e.repeat) return;
    if (code === "KeyH") { togglePrompts(); return; }
    if (debug && (code === "KeyJ" || key === "j")) { skipToCounter(); return; }
    if (code === "Enter" || code === "NumpadEnter") { e.preventDefault(); continueStep(); return; }
    if (code === "Space" || key === " ") {
      e.preventDefault();
      if (state.hands || heldBox() || nearestBox() || atPassBox() || (atCounter() && (state.till || state.queue[0]))) handsAct();
      else continueStep();
      return;
    }
    if (code === "KeyF" || code === "KeyB" || key === "f" || key === "b") {
      const lookF = !driving && world && world.gaze ? world.gaze() : null;
      const kindF = lookF && lookF.kind;
      if (driving) { act("blade"); return; }
      if (kindF === "injured") { helpSkier(lookF); return; }
      if (kindF === "bed" || (state.phase === "shut" && nearPoint(BED, 1.8))) { startBedSleep(); return; }
      if (kindF === "closedSign") { pressClosedSign(); return; }
      if (kindF === "lift") { act("lift-start"); return; }
      const carrying = !!(state.hands && (state.hands.kind === "pair" || state.hands.kind === "return" || state.hands.kind === "pass")) || !!heldBox();
      if (kindF === "orderBox" || kindF === "skiRack" || kindF === "boardRack" || kindF === "pass" || kindF === "guest" || kindF === "returner") {
        if (handsAct()) return;
      }
      if (carrying && handsAct()) return;
      if (kindF === "computer" && atComputer() && !state.hands && !heldBox()) {
        openTablet(true);
        say("Компьютер открыт");
        return;
      }
      if (kindF === "garageTerminal") {
        toggleTechTerminal();
        return;
      }
      if (handsAct()) return;
      if (nearMachine()) act("blade");
      return;
    }
    if (code === "KeyG" || key === "g") act("drive");
    if (code === "KeyE" || key === "e") {
      if (introOn() && state.intro && !state.intro.letter) {
        openLetter();
        return;
      }
      if (!driving && atCounter() && state.queue[0] && R.refuseReason(state, state.queue[0])) {
        take(R.refuseFront(state));
        persist();
        return;
      }
      if (!driving && atDoor() && !doorsOpen) {
        doorsOpen = true;
        say("Двери открыты");
        return;
      }
      if (driving || nearMachine()) act("sit");
    }
  });

  window.addEventListener("keyup", function (e) {
    if (e.code) held[e.code] = false;
    if (e.key) held[e.key.toLowerCase()] = false;
  });
  window.addEventListener("blur", clearMovement);
  window.addEventListener("pagehide", function () { if (playing) persist(); });

  window.addEventListener("resize", fit);
  const tabBtn = document.getElementById("tab-btn");
  if (tabBtn) tabBtn.hidden = true;
  const computerLabel = document.querySelector("#tablet .tablet-head span");
  if (computerLabel) computerLabel.textContent = "компьютер";
  if (auto && introOn()) {
    state.intro.done = true;
    if (!state.rack.length) state.rack.push({ id: "ski1", color: R.PAIR_COLORS[0], out: false });
    R.ensureModel(state);
  }
  loadSettings();
  [
    ["set-sens", "game-sens"],
    ["set-music", "game-music"],
    ["set-sfx", "game-sfx"],
    ["game-sens", "set-sens"],
    ["game-music", "set-music"],
    ["game-sfx", "set-sfx"],
  ].forEach(function (pair) {
    const el = document.getElementById(pair[0]);
    if (!el) return;
    el.addEventListener("input", function () {
      const other = document.getElementById(pair[1]);
      if (other) other.value = el.value;
      saveSettings();
      if (/music|sfx/.test(pair[0]) && window.SnowAudio) window.SnowAudio.start();
    });
  });
  restoreScene();
  paintContinue();
  if (!auto && window.SnowAudio) window.SnowAudio.menu(true);
  const launchEl = document.getElementById("launch");
  if (launchEl) launchEl.addEventListener("pointerdown", function () {
    if (window.SnowAudio) window.SnowAudio.start();
  });
  if (auto) {
    const launch = document.getElementById("launch");
    if (launch) launch.hidden = true;
    if (window.SnowAudio) {
      window.SnowAudio.syncDay(state.day || 1);
      window.SnowAudio.start();
    }
  }
  world = window.ShopWorld && window.ShopWorld.create(canvas);
  fit();
  paintHud();
  requestAnimationFrame(step);

  window.SNOW = {
    get state() { return state; },
    view: function () { return R.view(state); },
    act: act,
    go: function (id) {
      if (id === "groomer") { cam.x = PARK.x + 1.2; cam.z = PARK.z; }
      else if (id === "lift") { cam.x = LIFT_POS.x; cam.z = LIFT_POS.z + 2; }
      else { cam.x = 2.55; cam.z = 5.05; }
    },
    get playerX() { return cam.x; },
    set driving(v) { if (v && !driving) mountMachine(); else if (!v && driving) dismount(); },
    get driving() { return driving; },
    get seated() { return driving; },
    holdGas: function (v) { held.w = !!v; },
    frameOpts: frameOpts,
    stepName: function () { return introOn() ? introStep() : "play"; },
    openTablet: openTablet,
  };
})();
