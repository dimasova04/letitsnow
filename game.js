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

  const els = {
    line: document.getElementById("resort-line"),
    cash: document.getElementById("cash"),
    rate: document.getElementById("rate"),
    mult: document.getElementById("mult"),
    banner: document.getElementById("banner-text"),
    bannerBox: document.getElementById("banner"),
    bubble: document.getElementById("bubble"),
    floaters: document.getElementById("floaters"),
    spot: document.getElementById("spot"),
    walk: document.getElementById("walk"),
    goal: document.getElementById("goal"),
    hint: document.getElementById("hint"),
    log: document.getElementById("log"),
    tablet: document.getElementById("tablet"),
    tabs: document.getElementById("tablet-tabs"),
    body: document.getElementById("tablet-body"),
    brief: document.getElementById("brief"),
    briefMsg: document.getElementById("brief-msg"),
    briefSteps: document.getElementById("brief-steps"),
    briefActions: document.getElementById("brief-actions"),
    mark: document.getElementById("intro-mark"),
    computerPrompt: document.getElementById("computer-prompt"),
    doorPrompt: document.getElementById("door-prompt"),
    liftPrompt: document.getElementById("lift-prompt"),
  };

  let state = loadState();
  const EYE = 1.61;
  const WALK = 3.4;
  const PARK = { x: -5.4, z: -1.1, yaw: 0.4 };
  const TABLE = { x: -1.55, z: 2.35 };
  const SKI_RACK = { x: -2.55, z: 2.4 };
  const BOARD_RACK = { x: 2.55, z: 4.55 };
  const COMPUTER = { x: 5.75, z: 3.15 };
  const GEAR_BLURB = {
    ski1: "Короткие лыжи для первого утра на горке.",
    ski2: "Держат дугу на подготовленной трассе.",
    ski3: "Жёсткие, для быстрого спуска.",
    board1: "Мягкая доска, чтобы встать и поехать.",
    board2: "Для нарезанного склона и уверенной дуги.",
    board3: "Жёсткая доска для скорости.",
  };
  let cart = [];
  const LIFT_POS = { x: 18, z: -40 };
  // The hill stays wide. The yellow guide is only the snow to groom now.
  const SLOPE_RECT = { x0: -14, x1: 22, z0: -118, z1: -44 };
  const GUIDE = { x0: 14.4, x1: 17.4, z0: -118, z1: -44 };
  function spawnCam() {
    if (state.intro && !state.intro.done) {
      return { x: PARK.x + 1.35, y: EYE, z: PARK.z, yaw: Math.PI / 2, pitch: -0.04 };
    }
    return { x: 2.55, y: EYE, z: 5.05, yaw: 0, pitch: -0.04 };
  }
  let cam = spawnCam();
  let drivePose = { x: PARK.x, z: PARK.z, yaw: PARK.yaw };
  let driveOrbit = 0;
  let drivePitch = 0;
  let driving = false;
  let bladeDown = false;
  let strips = [];
  let doorsOpen = false;
  const held = {};
  let briefSig = "";
  let promptsHidden = false;
  if (state.intro && state.intro.seated && !state.intro.done) driving = true;
  let tabletOpen = false;
  let tabletTab = "shop";
  let spot = null;
  let flash = 0;
  let hudSig = "";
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
      msg: "Нажмите E, чтобы открыть письмо.",
    };
    s.intro.started = true;
    return s;
  }
  function loadState() {
    if (q.get("fresh") === "1") localStorage.removeItem(SAVE);
    let saved = null;
    try {
      const raw = JSON.parse(localStorage.getItem(SAVE) || "null");
      if (raw && raw.pairs && raw.staff && raw.phase) {
        if (!raw.intro) raw.intro = { done: true };
        if (raw.intro && raw.intro.letter == null && raw.intro.started) raw.intro.letter = true;
        saved = raw;
      }
    } catch (e) { /* fresh morning */ }
    const next = saved || setupIntro(R.freshState());
    R.ensureModel(next);
    return next;
  }
  function introOn() { return !!(state.intro && !state.intro.done); }
  function nearMachine() {
    if (driving) return false;
    const dx = cam.x - drivePose.x;
    const dz = cam.z - drivePose.z;
    return dx * dx + dz * dz < 9;
  }
  function persist() {
    localStorage.setItem(SAVE, JSON.stringify(state));
  }
  function say(text) {
    if (!text) return;
    logLines.unshift(text);
    els.log.textContent = logLines.slice(0, 3).join(" · ");
    const node = document.createElement("span");
    node.className = "floater";
    node.textContent = text;
    els.floaters.appendChild(node);
    setTimeout(function () { node.remove(); }, 1100);
  }
  function take(events) {
    (events || []).forEach(function (e) {
      if (e.type === "sale" || e.type === "return" || e.type === "rescue" || e.type === "upgrade" || e.type === "open" || e.type === "achieve" || e.type === "refuse" || e.type === "analog" || e.type === "morning" || e.type === "nope") {
        say(e.text);
      }
      if (window.SnowAudio && ((e.type === "sale" && e.kind === "gear") || e.type === "return")) {
        window.SnowAudio.hum();
      }
      if (e.type === "upgrade" || e.type === "open") flash = 0.45;
      if (e.type === "open") dismount();
      if (e.type === "morning") {
        if (driving) dismount();
        resetPass();
      }
    });
    if (tabletOpen) paintTablet();
    if (spot) paintSpot();
  }

  function atCounter() {
    return !driving && cam.z > 3.5 && cam.z < 5.9 && Math.abs(cam.x) < 3.3;
  }
  function nearPoint(p, reach) {
    if (driving) return false;
    const dx = cam.x - p.x;
    const dz = cam.z - p.z;
    return dx * dx + dz * dz < reach * reach;
  }
  function atDoor() {
    return Math.abs(cam.x) < 1.45 && cam.z > -1.7 && cam.z < 0.2;
  }
  function atTable() { return nearPoint(TABLE, 1.45); }
  function atComputer() { return nearPoint(COMPUTER, 1.35); }
  function atLift() { return nearPoint(LIFT_POS, 5); }
  function walkable(x, z) {
    // Order table footprint, including a body radius so the hall table is solid.
    if (Math.abs(x - TABLE.x) < 1.05 && Math.abs(z - TABLE.z) < 0.85) return false;
    // Shop floor, behind the slope-facing wall.
    if (z >= 0.4 && z <= 5.85 && Math.abs(x) <= 3.35) {
      const counter = z > 3.95 && z < 4.85 && Math.abs(x) < 2.25;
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
  function groundY(x, z) {
    const by = -z - 40;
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
    if (x >= SLOPE_RECT.x0 && x <= SLOPE_RECT.x1 && z >= SLOPE_RECT.z0 && z <= SLOPE_RECT.z1) return true;
    if (Math.abs(x) <= 22 && z <= -0.5 && z >= SLOPE_RECT.z1) return true;
    return false;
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
  function onGroom(x, z) {
    if (x < GUIDE.x0 || x > GUIDE.x1) return false;
    if (z < GUIDE.z0 || z > GUIDE_FOOT) return false;
    return groundY(x, z) >= GROOM_RISE;
  }
  function nearLane(x, z) {
    if (x < GUIDE.x0 - 0.8 || x > GUIDE.x1 + 0.8) return false;
    if (z < GUIDE.z0 - 0.4 || z > GUIDE_FOOT + 0.6) return false;
    return groundY(x, z) >= GROOM_RISE - 0.08;
  }
  function resetPass() {
    strips = [];
    bladeDown = false;
  }
  function dismount() {
    if (!driving) return;
    driving = false;
    bladeDown = false;
    const side = drivePose.yaw + Math.PI / 2;
    const sx = Math.cos(side);
    const sz = -Math.sin(side);
    let px = drivePose.x + sx * 1.35;
    let pz = drivePose.z + sz * 1.35;
    if (!walkable(px, pz)) {
      px = drivePose.x - sx * 1.35;
      pz = drivePose.z - sz * 1.35;
    }
    cam.x = px;
    cam.z = pz;
    cam.yaw = drivePose.yaw;
    cam.pitch = 0;
  }
  function coverFraction() {
    if (!strips.length) return 0;
    const cols = 8;
    const rows = 48;
    const dx = (GUIDE.x1 - GUIDE.x0) / cols;
    const dz = (GUIDE.z1 - GUIDE.z0) / rows;
    const cells = new Uint8Array(cols * rows);
    const live = new Uint8Array(cols * rows);
    let total = 0;
    let n = 0;
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const x = GUIDE.x0 + (c + 0.5) * dx;
        const z = GUIDE.z0 + (r + 0.5) * dz;
        if (!onGroom(x, z)) continue;
        live[r * cols + c] = 1;
        total += 1;
      }
    }
    if (!total) return 0;
    for (let s = 0; s < strips.length; s++) {
      const strip = strips[s];
      const c0 = Math.max(0, Math.floor((strip.x - strip.w / 2 - GUIDE.x0) / dx));
      const c1 = Math.min(cols - 1, Math.floor((strip.x + strip.w / 2 - GUIDE.x0) / dx));
      const r0 = Math.max(0, Math.floor((strip.z - strip.l / 2 - GUIDE.z0) / dz));
      const r1 = Math.min(rows - 1, Math.floor((strip.z + strip.l / 2 - GUIDE.z0) / dz));
      for (let r = r0; r <= r1; r++) {
        for (let c = c0; c <= c1; c++) {
          const i = r * cols + c;
          if (!live[i] || cells[i]) continue;
          cells[i] = 1;
          n += 1;
        }
      }
    }
    return n / total;
  }
  function stampStrip(zFrom, zTo) {
    if (!nearLane(drivePose.x, drivePose.z) && !nearLane(drivePose.x, zFrom)) return;
    let a = Math.min(zFrom, zTo);
    let b = Math.max(zFrom, zTo);
    a = Math.max(a, GUIDE.z0);
    b = Math.min(b, GUIDE_FOOT);
    if (b - a < 0.05) return;
    const piece = {
      x: (GUIDE.x0 + GUIDE.x1) / 2,
      z: (a + b) / 2,
      w: GUIDE.x1 - GUIDE.x0,
      l: b - a,
    };
    const last = strips[strips.length - 1];
    if (last && Math.abs(last.x - piece.x) < 0.2) {
      const lz0 = last.z - last.l / 2;
      const lz1 = last.z + last.l / 2;
      if (b >= lz0 - 0.6 && a <= lz1 + 0.6) {
        const nz0 = Math.min(lz0, a);
        const nz1 = Math.max(lz1, b);
        last.z = (nz0 + nz1) / 2;
        last.l = nz1 - nz0;
        last.w = piece.w;
        last.x = piece.x;
        return;
      }
    }
    strips.push(piece);
    if (strips.length > 160) strips.splice(0, strips.length - 160);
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
    } else if (name === "order") events = R.placeOrder(state, cart.slice());
    else if (name === "place") events = R.placeBox(state, arg);
    else if (name === "pair") events = R.buyPair(state, arg);
    else if (name === "lift") events = R.buyLift(state);
    else if (name === "shop") events = R.buyShop(state);
    else if (name === "machine") events = R.buyMachine(state);
    else if (name === "tune") events = R.buyTune(state);
    else if (name === "hire") events = R.hire(state, arg);
    else if (name === "fire") events = R.fire(state, arg);
    else if (name === "prestige") events = R.prestige(state);
    else if (name === "serve") events = R.serve(state);
    else if (name === "drive" || name === "sit") {
      const wasDriving = driving;
      if (driving) dismount();
      else mountMachine();
      if (driving !== wasDriving) say(driving ? "Сели за машину" : "Слезли с машины");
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
    take(events);
    maybeFinishIntro();
    persist();
    if (tabletOpen && (name === "order" || name === "hire" || name === "fire" || name === "lift" || name === "autostart" || name === "prestige" || name === "shop")) paintTablet();
  }

  function introAllows(name) {
    const step = introStep();
    if (step === "letter") return false;
    if (name === "sit" || name === "drive" || name === "blade" || name === "gas" || name === "serve") return true;
    if (name === "open-shop") return step === "shop";
    if (name === "tune" || name === "machine" || name === "uncart") return true;
    if (name === "pair" || name === "cart" || name === "order" || name === "place" || name === "unpack" || name === "hire" || name === "fire" || name === "autostart") {
      return step === "buy" || step === "box" || step === "unpack" || step === "shop";
    }
    if (name === "lift-start") return step === "lift" || step === "buy" || step === "box" || step === "unpack" || step === "shop";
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

  function openShop() {
    const i = state.intro;
    if (!i || i.done) return;
    if (!i.groomed) {
      say("Сначала прокатайте склон");
      return;
    }
    state.phase = "open";
    state.metersLeft = 0;
    state.dayLeft = R.DAY_OPEN;
    state.spawnIn = 2.2;
    i.shop = true;
    dismount();
    flash = 0.45;
    i.msg = "Прокат открыт. Гость берёт пару со стойки и платит ещё за пропуск. E — выдать.";
    say("Прокат открыт");
  }

  function introStep() {
    const i = state.intro;
    const need = R.TUTORIAL_NEED;
    if (!i.letter) return "letter";
    if (!driving && !nearMachine()) return "walk";
    if (!i.groomed) {
      if (!driving) return "sit";
      if (!bladeDown) return "blade";
      return "groom";
    }
    if (!state.liftRunning) return "lift";
    if (stockHave("ski") < need || stockHave("board") < need) return "buy";
    if ((state.boxes || []).some(function (b) { return !b.held; })) return "box";
    if ((state.boxes || []).length || R.rackCount(state, "ski") < need || R.rackCount(state, "board") < need) return "unpack";
    if (!i.shop) return "shop";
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
  function nearestBox() {
    let best = null;
    let bestD = 1.7;
    (state.boxes || []).forEach(function (b) {
      if (b.held) return;
      const x = b.dropped ? b.x : TABLE.x;
      const z = b.dropped ? b.z : TABLE.z;
      const d = Math.hypot(cam.x - x, cam.z - z);
      if (d < bestD) { best = b; bestD = d; }
    });
    return best;
  }
  function pickupBox() {
    const b = nearestBox();
    if (!b) return false;
    (state.boxes || []).forEach(function (x) { x.held = false; });
    b.held = true;
    b.dropped = false;
    say(boxCat(b) === "board" ? "Сноуборды в руках" : "Лыжи в руках");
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
  function tryPlace() {
    const b = heldBox();
    if (!b) return false;
    const cat = boxCat(b);
    const here = cat === "board" ? atBoardRack() : atSkiRack();
    const other = cat === "board" ? atSkiRack() : atBoardRack();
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
  function atSkiRack() { return nearPoint(SKI_RACK, 1.7); }
  function atBoardRack() { return nearPoint(BOARD_RACK, 1.7); }
  function slopeReady() {
    return !!(state.intro && state.intro.groomed) || R.groomPct(state) >= 99;
  }
  function pressClosedSign() {
    if (state.phase === "open") return;
    if (!slopeReady()) return;
    if (introOn() && state.intro && !state.intro.done) {
      openShop();
      return;
    }
    state.phase = "open";
    state.metersLeft = 0;
    state.dayLeft = R.DAY_OPEN;
    state.spawnIn = 2.2;
    say("Прокат открыт");
    persist();
  }
  function addToCart(id) {
    const g = R.GEAR[id];
    if (!g) return;
    const row = R.view(state).gear.filter(function (x) { return x.id === id; })[0];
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
    const hold = document.getElementById("letter-hold");
    const sheet = document.getElementById("letter");
    if (hold) hold.hidden = true;
    if (sheet) sheet.hidden = false;
    if (document.exitPointerLock) document.exitPointerLock();
  }
  function closeLetter() {
    letterOpen = false;
    if (state.intro) state.intro.letter = true;
    const sheet = document.getElementById("letter");
    if (sheet) sheet.hidden = true;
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

  function nextPrompt() {
    const step = introStep();
    const need = R.TUTORIAL_NEED;
    if (step === "letter") return "Нажмите E, чтобы открыть письмо.";
    if (step === "walk") return "Подойдите к снегоходу.";
    if (step === "sit") return "E — сесть. F — опустить ковш.";
    if (step === "blade") return "F — опустить ковш.";
    if (step === "groom") return "Раскатайте склон там, где жёлтые линии.";
    if (step === "lift") {
      return state.liftRepaired
        ? "E у башни — запустить подъёмник."
        : "E у башни — запустить подъёмник, 100 ★.";
    }
    if (step === "buy") {
      return "Купите лыжи на компьютере. Ещё сноуборды " + stockHave("board") + "/" + need + ".";
    }
    if (step === "box") return "Коробки на столе. F — взять в руки.";
    if (step === "unpack") return "E у стойки — положите лыжи или сноуборды.";
    if (step === "shop") return "E у стойки — откройте магазин.";
    return "E — выдать пару. К ней прибавляется пропуск.";
  }

  function maybeFinishIntro() {
    if (!introOn()) return;
    if (introStep() !== "done") return;
    state.intro.done = true;
    say("Утро освоено. Гости идут только в открытый прокат. Каждое новое утро подъёмник стоит, пока его не запустите.");
  }

  function startBrief() {
    if (!introOn()) return;
    state.intro.started = true;
    state.intro.msg = "E — сесть на снегоход.";
    briefSig = "";
    persist();
  }

  function paintBrief() {
    if (!els.brief) return;
    paintLetterHold();
    if (promptsHidden || !introOn()) {
      els.brief.hidden = true;
      if (els.mark) els.mark.hidden = true;
      const hold = document.getElementById("letter-hold");
      if (hold) hold.hidden = true;
      return;
    }
    if (!state.intro.started) {
      els.brief.hidden = true;
      if (els.mark) els.mark.hidden = false;
      return;
    }
    if (els.mark) els.mark.hidden = true;
    els.brief.hidden = false;
    const step = introStep();
    const prompt = nextPrompt();
    state.intro.msg = prompt;
    els.briefMsg.textContent = prompt;
    const sig = [step, driving ? 1 : 0, bladeDown ? 1 : 0, prompt, R.rackCount(state, "ski"), R.rackCount(state, "board"), (state.boxes || []).length, Math.floor(state.cash), state.liftRunning ? 1 : 0].join("|");
    if (sig === briefSig) return;
    briefSig = sig;
    const need = R.TUTORIAL_NEED;
    const items = [
      ["walk", "Подойдите к снегоходу"],
      ["sit", "Сядьте и опустите ковш"],
      ["groom", "Раскатайте склон по жёлтым линиям"],
      ["lift", "Запустите подъёмник"],
      ["buy", "Купите лыжи"],
      ["box", "Коробки приедут на стол"],
      ["unpack", "Отнесите на стойку"],
      ["shop", "Откройте магазин"],
    ];
    if (step === "letter") {
      els.briefSteps.innerHTML = "";
      return;
    }
    const order = items.map(function (it) { return it[0]; });
    const shown = step === "blade" ? "sit" : step;
    const at = order.indexOf(shown);
    els.briefSteps.innerHTML = items.map(function (it, idx) {
      const cls = idx < at ? "ok" : (idx === at ? "on" : "");
      return "<li class=\"" + cls + "\">" + esc(it[1]) + "</li>";
    }).join("");
    if (els.briefActions) els.briefActions.textContent = "H — скрыть · Enter — шаг";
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

  function paintHud() {
    const v = R.view(state);
    const guest = state.phase === "open" && atCounter() ? state.queue[0] : null;
    const sig = [
      state.phase, state.day, Math.floor(state.cash), state.earnedHere | 0,
      guest ? guest.id + (guest.analog ? "a" : "") : 0,
      driving ? 1 : 0, bladeDown ? 1 : 0, nearMachine() ? 1 : 0,
      Math.round(R.groomPct(state)), state.groomersWorking || 0, buckets.length,
      introOn() ? introStep() : "play", spot || ""
    ].join("|");
    els.cash.textContent = stars(state.cash);
    const look = world && world.gaze && !tabletOpen && !driving ? world.gaze() : null;
    const lookKind = look && look.kind ? look.kind : "";
    if (els.computerPrompt) {
      const showUse = !promptsHidden && (lookKind === "computer" || lookKind === "garageTerminal");
      els.computerPrompt.hidden = !showUse;
      if (showUse) els.computerPrompt.textContent = "Нажмите E, чтобы открыть";
    }
    if (els.doorPrompt) {
      els.doorPrompt.hidden = promptsHidden || driving || doorsOpen || !atDoor();
    }
    if (els.liftPrompt) {
      const showLift = !promptsHidden && !driving && atLift() && !state.liftRunning;
      els.liftPrompt.hidden = !showLift;
      if (showLift) {
        els.liftPrompt.textContent = state.liftRepaired
          ? "Нажмите E, чтобы запустить подъёмник. H — скрыть."
          : "Нажмите E, чтобы починить и запустить подъёмник · 100 ★. H — скрыть.";
      }
    }
    if (els.bannerBox) els.bannerBox.hidden = true;
    if (!promptsHidden && state.phase === "groom" && !introOn()) {
      els.bannerBox.hidden = false;
      const how = driving
        ? (bladeDown ? "Ковш опущен — ведите по склону." : "Опустите ковш (F), без него полоса не остаётся.")
        : (state.groomersWorking ? "Ратракчики уже едут. Можно сесть самому (E)." : "Подойдите к машине и сядьте (E).");
      els.banner.textContent = "Магазин закрыт, пока жёлтая полоса не закрыта. " + how;
    } else if (els.banner) {
      els.banner.textContent = "";
    }
    paintBrief();
    if (sig === hudSig) return;
    hudSig = sig;
    els.line.textContent = v.resort.name + " · день " + state.day + (state.phase === "groom" ? " · готовим склон" : " · магазин открыт");
    const perMin = buckets.length
      ? buckets.reduce(function (a, b) { return a + b; }, 0) / buckets.length * 15
      : 0;
    els.rate.textContent = stars(perMin) + "/мин";
    els.mult.textContent = "×" + v.mult.toFixed(2);
    const next = v.nextResort;
    const readyMove = state.day > v.goal;
    const daysLeft = readyMove ? 0 : Math.max(0, v.goal - state.day + 1);
    els.goal.textContent = introOn()
      ? ""
      : (next
        ? (readyMove
          ? "Можно переезжать в «" + next.name + "». Бонус ×" + v.mult.toFixed(2) + " → ×" + v.nextMult.toFixed(2) + "."
          : "До «" + next.name + "»: ещё " + daysLabel(daysLeft) + ". Сейчас день " + state.day + " из " + v.goal + ". Бонус ×" + v.mult.toFixed(2) + ".")
        : "Это последняя точка сети. Бонус ×" + v.mult.toFixed(2) + ".");
    if (guest && !promptsHidden) {
      els.bubble.hidden = false;
      let ask = "E — ответить.";
      let button = "Ответить";
      if (guest.kind === "gear") {
        ask = guest.analog
          ? esc(R.colorName(guest.analog)) + ". E — другой цвет. Пропуск к оплате."
          : (guest.color != null ? esc(R.colorName(guest.color)) + ". " : "") + "E — выдать. Пропуск к оплате.";
        button = guest.analog ? "Другой цвет" : "Выдать";
      } else if (guest.kind === "pass") {
        ask = "E — продать пропуск.";
        button = "Пропуск";
      }
      els.bubble.innerHTML = "<strong>" + esc(guest.name) + "</strong> " + ask + "<button type=\"button\" id=\"serve-btn\">" + button + "</button>";
    } else {
      els.bubble.hidden = true;
      els.bubble.innerHTML = "";
    }
    paintWalk();
    paintSpot();
  }

  function row(title, detail, button) {
    return '<div class="row"><div><b>' + esc(title) + "</b><small>" + detail + "</small></div>" + (button || "") + "</div>";
  }
  function btn(actName, arg, label, disabled) {
    return '<button type="button" data-act="' + actName + '" data-arg="' + esc(arg || "") + '"' + (disabled ? " disabled" : "") + ">" + esc(label) + "</button>";
  }

  function paintTablet() {
    const names = [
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
    if (tabletTab === "shop") {
      html = '<div class="gear-grid">' + v.gear.map(function (g) {
        const inCart = cart.filter(function (id) { return id === g.id; }).length;
        const full = (g.own + (g.boxed || 0) + inCart) >= g.cap;
        return '<article class="gear-card">' +
          '<div class="gear-pic ' + (g.cat === "board" ? "board" : "ski") + '" aria-hidden="true"></div>' +
          '<div><b>' + esc(g.name) + '</b><small>' + esc(GEAR_BLURB[g.id] || "") +
          ' На стойке ' + (g.own - g.out) + ', в коробке ' + (g.boxed || 0) + '. Прокат ' + stars(g.rent) + '.</small>' +
          btn("cart", g.id, full ? "Хватит" : "В корзину · " + stars(g.cost), full) +
          '</div></article>';
      }).join("") + "</div>";
      const lines = {};
      cart.forEach(function (id) { lines[id] = (lines[id] || 0) + 1; });
      let total = 0;
      const cartRows = Object.keys(lines).map(function (id) {
        const g = R.GEAR[id];
        const row = v.gear.filter(function (x) { return x.id === id; })[0];
        let cost = 0;
        const base = row ? row.own + (row.boxed || 0) : 0;
        for (let i = 0; i < lines[id]; i++) {
          const owned = base + i;
          let one = row ? row.cost : 0;
          if (state.intro && !state.intro.done && owned < R.TUTORIAL_NEED) {
            if (id === "ski1") one = 40;
            else if (id === "board1") one = 50;
          }
          cost += one;
        }
        total += cost;
        return '<div class="cart-line"><span>' + esc(g ? g.name : id) + ' × ' + lines[id] + '</span><span>' + stars(cost) +
          ' <button type="button" data-act="uncart" data-arg="' + esc(id) + '">убрать</button></span></div>';
      }).join("");
      html += '<section class="cart-box"><h3>Корзина</h3>' +
        (cartRows || "<p>Пока пусто. Лыжи и сноуборды кладутся сюда по одной паре.</p>") +
        '<p class="cart-total">Итого ' + stars(total) + '</p>' +
        btn("order", "", "Заказать", !cart.length || state.cash < total) +
        "</section>";
      html += row("Пропуск на подъёмник", "билет " + stars(v.passPrice) + " · мест " + state.passes.length + "/" + v.lift.cap, "");
      html += row(v.shop.name, "Окошко растёт вместе с курортом", v.shopCost ? btn("shop", "", "Расширить · " + stars(v.shopCost), state.cash < v.shopCost) : "");
    } else if (tabletTab === "map") {
      const lift = v.lift;
      const nextLift = v.nextLift;
      html = '<div class="resort-map" aria-label="Карта курорта">' +
        '<div class="map-slope"><i class="map-lift"></i><b>' + esc(lift.name) + "</b></div>" +
        '<div class="map-shop">Магазин</div></div>';
      html += row(
        "Подъёмник на карте",
        "тип " + lift.name + " · скорость " + (lift.speed || 0).toFixed(1) + " м/с · мест " + lift.cap,
        ""
      );
      if (nextLift) {
        html += row(
          "Следующий подъёмник",
          "тип " + nextLift.name + " · скорость " + (nextLift.speed || 0).toFixed(1) + " м/с · мест " + nextLift.cap,
          v.liftRepaired && v.liftCost ? btn("lift", "", "Открыть · " + stars(v.liftCost), state.cash < v.liftCost) : "Сначала почините его на горе."
        );
      }
      html += row(
        "Автозапуск",
        v.liftAutostart ? "По утрам подъёмник включается сам." : "Иначе каждое утро он стоит, пока не выйдете к нему.",
        v.liftAutostart ? "" : btn("autostart", "", "Купить · " + stars(v.autostartCost), !v.liftRepaired || state.cash < v.autostartCost)
      );
    } else if (tabletTab === "staff") {
      const jobs = [
        ["sellers", "Продавцы", "Сами выдают прокат, пропуска и тренеров", state.staff.sellers, v.staffCost.sellers, v.staffCap.sellers],
        ["trainers", "Тренеры", "Гость платит, если тренер свободен. Урок " + stars(v.trainerPrice), state.staff.trainers, v.staffCost.trainers, v.staffCap.trainers],
        ["rescuers", "Спасатели", "Патруль на снегоходе и автопремия", state.staff.rescuers, v.staffCost.rescuers, v.staffCap.rescuers],
        ["groomers", "Ратракчики", v.wage + " ★ каждое утро. Сами готовят склон", state.staff.groomers, 0, v.staffCap.groomers],
      ];
      html = jobs.map(function (j) {
        const hireLabel = j[0] === "groomers" ? "Нанять · " + v.wage + " ★/день" : "Нанять · " + stars(j[4]);
        const buttons = btn("hire", j[0], hireLabel, j[3] >= j[5] || state.cash < j[4]) +
          (j[3] ? btn("fire", j[0], "Снять", false) : "");
        return row(j[1] + " · " + j[3], j[2], buttons);
      }).join("");
    } else if (tabletTab === "awards") {
      const earned = R.ACHIEVEMENTS.filter(function (a) { return !!state.ach[a.id]; });
      html = earned.length
        ? "<ul class=\"ach\">" + earned.map(function (a) {
          return '<li class="on">★ ' + esc(a.text) + "</li>";
        }).join("") + "</ul>"
        : "<p>Пока пусто. Кубки появятся здесь, когда касса их засчитает.</p>";
    } else {
      const ready = R.canPrestige(state);
      const price = v.moveCost || 0;
      html = v.nextResort
        ? row(
          "Открыть новый курорт",
          "Цена " + stars(price) + ". День " + state.day + " из " + v.goal + ". Бонус ×" + v.mult.toFixed(2) + " → ×" + v.nextMult.toFixed(2) + ". Сцена Фудзи ещё не строится: покупка только переносит кассу.",
          btn("prestige", "", "Купить · " + stars(price), !ready || state.cash < price)
        )
        : "<p>Сеть курортов пройдена. Новой горы за эту цену нет.</p>";
    }
    els.body.innerHTML = html;
  }

  function paintSpot() {
    const v = R.view(state);
    if (spot === "tech" && !driving) {
      const nextMachine = v.machineLevel < R.MACHINE.length - 1 ? R.MACHINE[v.machineLevel + 1] : null;
      els.spot.hidden = false;
      els.spot.innerHTML =
        "<h2>Техника</h2>" +
        "<p>" + esc(v.machine.name) + " · " + v.speed.toFixed(1) + " м/с · ковш " + v.width.toFixed(1) + " м.</p>" +
        (v.tuneCost ? '<button type="button" class="primary" data-act="tune"' + (state.cash < v.tuneCost ? " disabled" : "") + ">Прокачать ковш · " + stars(v.tuneCost) + "</button>" : "<p>Ковш уже на максимуме.</p>") +
        (v.machineCost && nextMachine ? '<button type="button" data-act="machine"' + (state.cash < v.machineCost ? " disabled" : "") + ">" + esc(nextMachine.name) + " · " + stars(v.machineCost) + "</button>" : "") +
        '<button type="button" data-act="close-spot">Отойти</button>';
      return;
    }
    if (driving || nearMachine()) {
      const nextMachine = v.machineLevel < R.MACHINE.length - 1 ? R.MACHINE[v.machineLevel + 1] : null;
      els.spot.hidden = false;
      els.spot.innerHTML =
        "<h2>" + esc(v.machine.name) + "</h2>" +
        "<p>" + v.speed.toFixed(1) + " м/с · ковш " + v.width.toFixed(1) + " м. Закройте жёлтую полосу.</p>" +
        (driving
          ? '<button type="button" class="primary" data-act="blade">' + (bladeDown ? "Поднять ковш" : "Опустить ковш") + '</button><button type="button" data-act="drive">Слезть</button>'
          : '<button type="button" class="primary" data-act="sit">Сесть</button>') +
        (v.tuneCost ? '<button type="button" data-act="tune"' + (state.cash < v.tuneCost ? " disabled" : "") + ">Прокачать · " + stars(v.tuneCost) + "</button>" : "") +
        (v.machineCost && nextMachine ? '<button type="button" data-act="machine"' + (state.cash < v.machineCost ? " disabled" : "") + ">" + esc(nextMachine.name) + " · " + stars(v.machineCost) + "</button>" : "");
    } else if (spot === "lift") {
      els.spot.hidden = false;
      els.spot.innerHTML =
        "<h2>" + esc(v.lift.name) + "</h2>" +
        (v.liftRunning
          ? "<p>Подъёмник работает. Мест " + v.lift.cap + ". Пропуск стоит " + stars(v.passPrice) + ". Новое утро остановит его, если нет автозапуска.</p>" +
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

  function openTablet(on) {
    tabletOpen = on;
    els.tablet.hidden = !on;
    if (on && document.exitPointerLock) document.exitPointerLock();
    if (on) paintTablet();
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
      };
    });
    const opts = {
      phase: state.phase,
      queue: state.queue.length,
      injuries: state.injuries,
      name: (state.baseName || "Прокат").trim() || "Прокат",
      camera: { x: cam.x, y: groundY(cam.x, cam.z) + EYE, z: cam.z, yaw: cam.yaw, pitch: cam.pitch },
      rentals: rentals,
      boxes: boxes,
      awards: R.awardCups(state),
      liftRunning: !!state.liftRunning,
      liftRepaired: !!state.liftRepaired,
      dayT: state.phase === "open" && R.DAY_OPEN > 0 ? Math.max(0, Math.min(1, 1 - state.dayLeft / R.DAY_OPEN)) : 0,
      day: state.day || 1,
      machineLevel: stats.level,
      groomWidth: stats.width,
      strips: strips,
      machineAt: {
        x: drivePose.x,
        z: drivePose.z,
        yaw: drivePose.yaw,
        y: groundY(drivePose.x, drivePose.z),
      },
      rackStock: R.rackCount(state, "ski"),
      boardRackStock: R.rackCount(state, "board"),
      guide: state.phase === "groom" ? GUIDE : null,
      doorsOpen: doorsOpen,
      lift: state.lift || 0,
    };
    if (state.phase === "groom") opts.groomPct = R.groomPct(state);
    if (driving) {
      opts.drive = {
        x: drivePose.x,
        z: drivePose.z,
        yaw: drivePose.yaw,
        orbit: driveOrbit,
        camPitch: drivePitch,
        y: groundY(drivePose.x, drivePose.z),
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
    const sensEl = document.getElementById("set-sens");
    const musicEl = document.getElementById("set-music");
    const sfxEl = document.getElementById("set-sfx");
    if (sensEl) sensEl.value = String(sens);
    if (musicEl) musicEl.value = String(music);
    if (sfxEl) sfxEl.value = String(sfx);
  }

  function saveSettings() {
    const sensEl = document.getElementById("set-sens");
    const musicEl = document.getElementById("set-music");
    const sfxEl = document.getElementById("set-sfx");
    const sens = sensEl ? Number(sensEl.value) : 100;
    const music = musicEl ? Number(musicEl.value) : 60;
    const sfx = sfxEl ? Number(sfxEl.value) : 60;
    lookSens = 0.0022 * (sens / 100);
    if (window.SnowAudio) {
      window.SnowAudio.setMusic(music / 100);
      window.SnowAudio.setSfx(sfx / 100);
    }
    localStorage.setItem(SETTINGS_KEY, JSON.stringify({ sens: sens, music: music, sfx: sfx }));
  }

  function beginPlay() {
    if (playing) return;
    playing = true;
    const launch = document.getElementById("launch");
    if (launch) launch.hidden = true;
    lastTick = performance.now();
    if (window.SnowAudio) {
      window.SnowAudio.syncDay(state.day || 1);
      window.SnowAudio.start();
    }
  }

  function step(now) {
    if (!playing) {
      lastTick = now;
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
      if (driving) {
        const stats = R.machineStats(state);
        let throttle = 0;
        if (forwardHeld()) throttle += 1;
        if (backHeld()) throttle -= 0.55;
        if (leftHeld()) drivePose.yaw += dt * 1.35;
        if (rightHeld()) drivePose.yaw -= dt * 1.35;
        const fx = -Math.sin(drivePose.yaw);
        const fz = -Math.cos(drivePose.yaw);
        const stepM = stats.speed * throttle * dt;
        const nx = drivePose.x + fx * stepM;
        const nz = drivePose.z + fz * stepM;
        const ox = drivePose.x;
        const oz = drivePose.z;
        if (inDrive(nx, nz)) { drivePose.x = nx; drivePose.z = nz; }
        else if (inDrive(nx, drivePose.z)) drivePose.x = nx;
        else if (inDrive(drivePose.x, nz)) drivePose.z = nz;
        const moved = Math.hypot(drivePose.x - ox, drivePose.z - oz);
        if (bladeDown && moved > 0.02 && (nearLane(ox, oz) || nearLane(drivePose.x, drivePose.z))) stampStrip(oz, drivePose.z);
      } else {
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
          const dist = WALK * dt;
          const nx = cam.x + (fx * fwd + rx * strafe) / len * dist;
          const nz = cam.z + (fz * fwd + rz * strafe) / len * dist;
          if (walkable(nx, nz)) { cam.x = nx; cam.z = nz; }
          else if (walkable(nx, cam.z)) cam.x = nx;
          else if (walkable(cam.x, nz)) cam.z = nz;
        }
      }
      if (introOn() && !state.intro.left && cam.z < 0.35) {
        state.intro.left = true;
        state.intro.msg = "Вы вышли из магазина. Подойдите к машине и сядьте.";
      }
      const covered = strips.length ? coverFraction() : undefined;
      const events = R.tick(state, dt, {
        drive: auto && state.phase === "groom" && !introOn(),
        serve: auto && !(state.staff.sellers > 0),
        covered: covered,
        holdClosed: introOn() && !(state.intro && state.intro.shop),
      });
      if (introOn() && !state.intro.shop && state.phase === "open") state.phase = "groom";
      take(events);
      if (introOn() && !state.intro.groomed && R.groomPct(state) >= 99) {
        state.intro.groomed = true;
        state.metersLeft = 0;
        state.intro.msg = "Склон готов. В кассе 1000 ★.";
        say("Склон готов");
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

  function canvasPos(e) {
    const rect = canvas.getBoundingClientRect();
    return {
      x: (e.clientX - rect.left) / rect.width * W,
      y: (e.clientY - rect.top) / rect.height * H,
    };
  }

  function inside(box, p) {
    return !!box && p.x >= box.x && p.x <= box.x + box.w && p.y >= box.y && p.y <= box.y + box.h;
  }

  canvas.addEventListener("click", function (e) {
    if (!playing || tabletOpen || !world) return;
    if (document.pointerLockElement !== canvas && canvas.requestPointerLock) canvas.requestPointerLock();
    const picked = world.pick(e.clientX, e.clientY);
    if (!picked) return;
    if (picked.kind === "injured") {
      const insideShop = !driving && cam.z >= 0.4 && cam.z <= 5.85 && Math.abs(cam.x) <= 3.35;
      if (!insideShop) {
        say("Знак виден из окна магазина");
        return;
      }
      take(R.help(state, picked.id));
      persist();
      return;
    }
    if (picked.kind === "guest" && state.phase === "open") {
      take(R.serve(state));
      persist();
      return;
    }
    if (picked.kind === "machine") { act("sit"); return; }
    if (picked.kind === "computer") { openTablet(true); return; }
    if (picked.kind === "garageTerminal") {
      spot = "tech";
      hudSig = "";
      paintSpot();
      if (document.exitPointerLock) document.exitPointerLock();
      return;
    }
    if (picked.kind === "closedSign") { pressClosedSign(); return; }
    if (picked.kind === "lift") { spot = "lift"; hudSig = ""; paintSpot(); }
  });

  document.addEventListener("mousemove", function (e) {
    if (document.pointerLockElement !== canvas) return;
    if (!playing) return;
    const sens = lookSens;
    if (driving) {
      driveOrbit -= e.movementX * sens;
      drivePitch = Math.max(-1.05, Math.min(1.05, drivePitch - e.movementY * sens));
    } else {
      cam.yaw -= e.movementX * sens;
      cam.pitch = Math.max(-1.15, Math.min(1.15, cam.pitch - e.movementY * sens));
    }
  });

  document.body.addEventListener("click", function (e) {
    const t = e.target;
    if (t.id === "launch-start") { beginPlay(); return; }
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
    if (t.id === "intro-go") { startBrief(); return; }
    if (t.id === "prompt-hide" || t.id === "brief-hide" || t.id === "banner-hide" || t.id === "bubble-hide") {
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
    if (t.id === "serve-btn") { take(R.serve(state)); persist(); return; }
    if (t.id === "tab-btn") {
      if (!atComputer()) { say("Компьютер в комнате отдыха"); return; }
      openTablet(!tabletOpen);
      return;
    }
    if (t.id === "tablet-close") { openTablet(false); return; }
    const tabBtnHit = t.closest ? t.closest("[data-tab]") : null;
    if (tabBtnHit && tabBtnHit.dataset.tab) {
      tabletTab = tabBtnHit.dataset.tab;
      paintTablet();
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
        localStorage.removeItem(SAVE);
        state = setupIntro(R.freshState());
        R.ensureModel(state);
        driving = false;
        bladeDown = false;
        strips = [];
        doorsOpen = false;
        cart = [];
        const born = spawnCam();
        cam.x = born.x;
        cam.z = born.z;
        cam.yaw = born.yaw;
        cam.pitch = born.pitch;
        drivePose.x = PARK.x;
        drivePose.z = PARK.z;
        drivePose.yaw = PARK.yaw;
        briefSig = "";
        hudSig = "";
        buckets.length = 0;
        persist();
      }
    }
  });

  function moveCode(code) {
    return code === "KeyW" || code === "KeyA" || code === "KeyS" || code === "KeyD" ||
      code === "ArrowUp" || code === "ArrowDown" || code === "ArrowLeft" || code === "ArrowRight";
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
    else if (step === "shop" && atCounter()) pressClosedSign();
  }

  window.addEventListener("keydown", function (e) {
    if (!playing) return;
    const key = (e.key || "").toLowerCase();
    const code = e.code || "";
    if (key === "tab") {
      e.preventDefault();
      if (!atComputer()) { say("Компьютер в комнате отдыха"); return; }
      openTablet(!tabletOpen);
      return;
    }
    if (key === "escape") { openTablet(false); spot = null; hudSig = ""; paintSpot(); return; }
    if (moveCode(code)) {
      held[code] = true;
      e.preventDefault();
    }
    if (e.repeat) return;
    if (code === "KeyH") { togglePrompts(); return; }
    if (code === "Enter" || code === "NumpadEnter") { e.preventDefault(); continueStep(); return; }
    if (code === "Space" || key === " ") {
      e.preventDefault();
      if (atCounter() && state.queue[0]) act("serve");
      else continueStep();
      return;
    }
    if (code === "KeyF" || code === "KeyB" || key === "f" || key === "b") {
      if (driving) act("blade");
      else if (heldBox()) dropBox();
      else if (nearestBox()) pickupBox();
      else if (nearMachine()) act("blade");
      return;
    }
    if (code === "KeyG" || key === "g") act("drive");
    if (code === "KeyE" || key === "e") {
      if (introOn() && state.intro && !state.intro.letter) {
        if (letterOpen) closeLetter();
        else openLetter();
        return;
      }
      const look = !driving && world && world.gaze ? world.gaze() : null;
      const kind = look && look.kind;
      if (!driving && atDoor() && !doorsOpen) {
        doorsOpen = true;
        say("Двери открыты");
        return;
      }
      if (!driving && kind === "computer") {
        openTablet(true);
        say("Компьютер открыт");
        return;
      }
      if (!driving && kind === "garageTerminal") {
        spot = "tech";
        hudSig = "";
        paintSpot();
        if (document.exitPointerLock) document.exitPointerLock();
        return;
      }
      if (!driving && kind === "closedSign") { pressClosedSign(); return; }
      if (!driving && heldBox()) { tryPlace(); return; }
      if (driving || nearMachine()) act("sit");
      else if (atComputer()) {
        openTablet(true);
        say("Компьютер открыт");
      }
      else if (atCounter() && introOn() && introStep() === "shop") pressClosedSign();
      else if (atCounter() && state.queue[0]) act("serve");
      else if (atLift()) act("lift-start");
    }
  });

  window.addEventListener("keyup", function (e) {
    if (e.code) held[e.code] = false;
    if (e.key) held[e.key.toLowerCase()] = false;
  });
  window.addEventListener("blur", function () {
    Object.keys(held).forEach(function (k) { held[k] = false; });
  });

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
  ["set-sens", "set-music", "set-sfx"].forEach(function (id) {
    const el = document.getElementById(id);
    if (!el) return;
    el.addEventListener("input", function () {
      saveSettings();
      if ((id === "set-music" || id === "set-sfx") && window.SnowAudio) window.SnowAudio.start();
    });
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
