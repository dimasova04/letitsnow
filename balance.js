/* Let it Snow — resort economy.
   Works in the browser (global Resort) and in Node (module.exports).
   No DOM. One open day is 10 minutes. Progress to the next resort is
   counted in days, not in the till. The counter stays shut until the
   slope is at least 99% groomed. Later resorts have a longer slope. */
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  root.Resort = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  const MULT_STEP = 0.85;
  const DAY_MINUTES = 10;
  const DAY_OPEN = DAY_MINUTES * 60;
  const LAST_ARRIVAL = 45;
  const SHIFT_PLANS = [
    { id: "trail", title: "Трассовый прокат", target: 3, reward: 420 },
    { id: "club", title: "Клубный заезд", target: 7, reward: 550, waves: [60, 225, 390] },
    { id: "returns", title: "Возвраты без очереди", target: 5, reward: 320 },
  ];
  const DAY_GOAL0 = 3;
  const DAY_GOAL_GROW = 2;
  const PASS_HOLD = 24;
  const RENTAL_HOLD = 36;
  const RENTAL_RUNS = 2;
  const LESSON = 20;
  const HELP_WINDOW = 10;
  const PAIR_CAP = 6;

  const RESORTS = [
    { id: "gorka", name: "Горка", fuji: false, steep: 0.18, slope: 84, blurb: "Маленькая горка за окошком." },
    { id: "fuji", name: "Фудзи", fuji: true, steep: 0.42, slope: 150, blurb: "Японский курорт, в окне Фудзи." },
    { id: "sochi", name: "Сочи", fuji: false, steep: 0.56, slope: 230, blurb: "Море за хребтом, склон длиннее." },
    { id: "alps", name: "Альпы", fuji: false, steep: 0.72, slope: 320, blurb: "Высокие трассы и крутой снег." },
    { id: "khibiny", name: "Хибины", fuji: false, steep: 0.82, slope: 420, blurb: "Север, длинный путь ратрака." },
    { id: "aspen", name: "Аспен", fuji: false, steep: 0.92, slope: 540, blurb: "Дальняя точка сети." },
  ];

  const GEAR_LIST = [
    { id: "ski1", cat: "ski", name: "Учебные лыжи", rent: 58, hold: RENTAL_HOLD, cost0: 90, growth: 1.42 },
    { id: "ski2", cat: "ski", name: "Трассовые лыжи", rent: 128, hold: RENTAL_HOLD, cost0: 520, growth: 1.4 },
    { id: "ski3", cat: "ski", name: "Спортивные лыжи", rent: 250, hold: RENTAL_HOLD, cost0: 2100, growth: 1.38 },
    { id: "board1", cat: "board", name: "Учебный сноуборд", rent: 74, hold: RENTAL_HOLD, cost0: 340, growth: 1.4 },
    { id: "board2", cat: "board", name: "Трассовый сноуборд", rent: 168, hold: RENTAL_HOLD, cost0: 1100, growth: 1.38 },
    { id: "board3", cat: "board", name: "Спортивный сноуборд", rent: 320, hold: RENTAL_HOLD, cost0: 4200, growth: 1.36 },
  ];
  const GEAR = {};
  GEAR_LIST.forEach(function (g) { GEAR[g.id] = g; });
  // Steeper gear stays in the shop until these mornings. Boards follow skis.
  const GEAR_OPEN_DAY = { ski1: 1, board1: 1, ski2: 2, board2: 2, ski3: 5, board3: 5 };

  function gearOpenDay(id) {
    return GEAR_OPEN_DAY[id] || 1;
  }
  function gearUnlocked(state, id) {
    return (state.day || 1) >= gearOpenDay(id);
  }
  function dayPart(state) {
    if (!state) return "morning";
    if (state.phase === "shut") return "night";
    if (state.phase !== "open" || !state.dayClock) return "morning";
    const left = state.dayLeft > 0 ? state.dayLeft : 0;
    const t = 1 - left / shiftLength(state);
    if (t < 0.25) return "morning";
    if (t < 0.5) return "day";
    if (state.scheduledShift ? left > LAST_ARRIVAL : t < 0.75) return "evening";
    return "night";
  }
  function shiftLength(state) {
    return state.dayDuration > 0 ? state.dayDuration : DAY_OPEN;
  }

  function canCloseShift(state) {
    return state.phase === "open" && (state.scheduledShift ? state.dayLeft <= 0 : dayPart(state) === "night");
  }

  function shiftPlan(state) {
    if (!state.playSchedule || state.day < 2) return null;
    return SHIFT_PLANS[(state.day - 2) % SHIFT_PLANS.length];
  }

  function shiftProgress(state) {
    if (!state.shiftProgress || state.shiftProgress.day !== state.day || state.shiftProgress.resort !== state.resort) {
      state.shiftProgress = { day: state.day, resort: state.resort, count: 0, wave: 0, pending: 0, paid: false };
    }
    return state.shiftProgress;
  }

  function recordShiftWork(state, key, events) {
    const plan = shiftPlan(state);
    if (!plan || plan.id !== key || state.phase !== "open") return;
    const progress = shiftProgress(state);
    if (progress.paid) return;
    progress.count += 1;
    if (progress.count < plan.target) return;
    progress.paid = true;
    const bonus = pay(state, plan.reward, events);
    events.push({ type: "shift-bonus", text: plan.title + " · премия +" + bonus + " ★", amount: bonus });
  }

  function recordShiftSale(state, guest, events) {
    if (guest.club) recordShiftWork(state, "club", events);
    if (guest.gear === "ski2" || guest.gear === "board2") recordShiftWork(state, "trail", events);
  }
  function gearLockedText(id) {
    const g = GEAR[id];
    const verb = g && g.cat === "ski" ? "откроются" : "откроется";
    return (g ? g.name : "Эта пара") + " " + verb + " с " + gearOpenDay(id) + "-го дня";
  }

  const LIFTS = [
    { name: "Шайба", cap: 1, cost: 0, speed: 1.2 },
    { name: "Бугель", cap: 9, cost: 5600, speed: 1.8 },
    { name: "Кресло", cap: 16, cost: 21000, speed: 2.6 },
    { name: "Гондола", cap: 28, cost: 84000, speed: 3.4 },
    { name: "Скоростной", cap: 42, cost: 320000, speed: 4.8 },
  ];
  // Star price of the next resort. Index is the resort you leave.
  const MOVE_COST = [24000, 96000, 280000, 720000, 1500000];
  // First time the slope hits 99%. 100 of this turns on the one starting lift.
  const GROOM_REWARD = 1000;
  const LIFT_REPAIR = 100;
  const AUTOSTART_COST = 1800;
  const TUTORIAL_NEED = 5;
  const LATER_TEXT = "Мы уже работаем над этим, будет в полной версии LET IT SNOW";
  function gearLater(id) {
    return id === "ski3" || id === "board3";
  }
  function laterNote() {
    return { type: "nope", text: LATER_TEXT };
  }

  const SHOPS = [
    { name: "Окошко", bonus: 1 },
    { name: "Стойка", bonus: 1.07 },
    { name: "Прокат", bonus: 1.14 },
    { name: "Дом у склона", bonus: 1.2 },
  ];
  const SHOP_COST = [0, 520, 2400, 9800];

  // Five machines. Speed overlaps the next tier; width never does.
  // speedMax[i] > speedBase[i + 1], widthMax[i] < widthBase[i + 1].
  const MACHINE = [
    { id: "machine0", name: "Старый снегоход", speedBase: 4.2, speedMax: 7.5, widthBase: 0.6, widthMax: 1.2 },
    { id: "machine1", name: "Снегоход с волокушей", speedBase: 6.5, speedMax: 10.5, widthBase: 1.4, widthMax: 1.8 },
    { id: "machine2", name: "Компактный ратрак", speedBase: 9.0, speedMax: 13.5, widthBase: 1.9, widthMax: 2.3 },
    { id: "machine3", name: "Современный ратрак", speedBase: 11.5, speedMax: 16.5, widthBase: 2.4, widthMax: 2.9 },
    { id: "machine4", name: "Профи-ратрак", speedBase: 14.0, speedMax: 20.0, widthBase: 3.0, widthMax: 3.6 },
  ];
  const MACHINE_UPS = 4;
  // Продольные координаты рабочих кромок в GLB: отвал впереди, волокуша сзади.
  const WORK_EDGE_OFFSETS = [1.96, -1.60, 1.95, 2.25, 2.55];
  const MACHINE_NEXT = [0, 2400, 9000, 32000, 120000];
  // Resort run is this wide. Morning area is slope length × SLOPE_WIDTH.
  const SLOPE_WIDTH = 30;
  const WIDE_SLOPE_LANES = 5;
  const SLOPE_EXPANSION_COST = 2400;
  // Closed palette from Kimi. New colors only through SYNC.md.
  const PAIR_COLORS = [0x2f6fad, 0xc4374a, 0xf4f0e6, 0x1f4d6e, 0xe23e57, 0x234e8a, 0xf2b134, 0x3d8b5f];
  const COLOR_NAMES = ["синий", "красный", "белый", "тёмно-синий", "алый", "васильковый", "жёлтый", "зелёный"];

  const STAFF_CAP = { sellers: 3, trainers: 4, rescuers: 3, groomers: 3 };
  const ACHIEVEMENTS = [
    { id: "earn1", group: "earn", need: 8000, name: "Первая касса", text: "Заработать 8 000 ★" },
    { id: "earn2", group: "earn", need: 80000, name: "Хороший сезон", text: "Заработать 80 000 ★" },
    { id: "earn3", group: "earn", need: 400000, name: "Снежный магнат", text: "Заработать 400 000 ★" },
    { id: "ski1", group: "skis", need: 4, name: "Лыжный кубок", text: "Купить 4 пары лыж" },
    { id: "ski2", group: "skis", need: 16, name: "Лыжный кубок трассы", text: "Купить 16 пар лыж" },
    { id: "ski3", group: "skis", need: 40, name: "Лыжный кубок проката", text: "Купить 40 пар лыж" },
    { id: "board1", group: "boards", need: 4, name: "Кубок сноуборда", text: "Купить 4 сноуборда" },
    { id: "board2", group: "boards", need: 16, name: "Кубок сноуборда трассы", text: "Купить 16 сноубордов" },
    { id: "board3", group: "boards", need: 40, name: "Кубок сноуборда проката", text: "Купить 40 сноубордов" },
    { id: "save1", group: "rescues", need: 1, name: "Первая помощь", text: "Спасти 1 человека" },
    { id: "save2", group: "rescues", need: 12, name: "Патруль", text: "Спасти 12 человек" },
    { id: "save3", group: "rescues", need: 40, name: "Служба склона", text: "Спасти 40 человек" },
  ];

  function goalFor(index) {
    return Math.round(DAY_GOAL0 * Math.pow(DAY_GOAL_GROW, index));
  }
  function colorName(hex) {
    const i = PAIR_COLORS.indexOf(hex);
    return i < 0 ? "другой" : COLOR_NAMES[i];
  }
  function machineIndex(state) {
    const i = state.machine | 0;
    if (i < 0) return 0;
    if (i >= MACHINE.length) return MACHINE.length - 1;
    return i;
  }
  function machineTune(state) {
    const t = state.machineUp | 0;
    if (t < 0) return 0;
    if (t > MACHINE_UPS) return MACHINE_UPS;
    return t;
  }
  function machineStats(state) {
    const m = MACHINE[machineIndex(state)];
    const k = MACHINE_UPS ? machineTune(state) / MACHINE_UPS : 0;
    return {
      level: machineIndex(state),
      speed: m.speedBase + (m.speedMax - m.speedBase) * k,
      width: m.widthBase + (m.widthMax - m.widthBase) * k,
      workOffset: WORK_EDGE_OFFSETS[machineIndex(state)],
    };
  }
  function networkMult(index) {
    return 1 + index * MULT_STEP;
  }
  function repBonus(rep) {
    return 1 + Math.min(0.1, (rep || 0) * 0.003);
  }
  function payoutMult(state) {
    return networkMult(state.resort) * repBonus(state.rep);
  }
  function shopBonus(state) {
    return SHOPS[state.shop] ? SHOPS[state.shop].bonus : 1;
  }
  function costScale(state) {
    return Math.pow(1.72, state.resort || 0);
  }
  function dailyWage(state) {
    return Math.round(110 * (1 + state.resort * 0.35) * costScale(state));
  }
  function hireCost(state, job) {
    const n = state.staff[job] || 0;
    if (job === "groomers") return 0;
    if (job === "sellers") return Math.round(860 * Math.pow(1.95, n) * costScale(state));
    if (job === "trainers") return Math.round(460 * Math.pow(1.7, n) * costScale(state));
    if (job === "rescuers") return Math.round(1700 * Math.pow(1.82, n) * costScale(state));
    return 0;
  }
  function boxItems(box) {
    if (!box) return [];
    if (Array.isArray(box.items) && box.items.length) return box.items;
    if (box.id) return [box];
    return [];
  }
  function gearOwned(state, id) {
    let n = state.pairs[id] || 0;
    (state.boxes || []).forEach(function (b) {
      boxItems(b).forEach(function (p) { if (p.id === id) n += 1; });
    });
    return n;
  }
  function pairCostAt(state, id, owned) {
    const g = GEAR[id];
    if (!g) return 0;
    // The first morning's 1000 ★ has to buy five starter skis, five starter
    // boards, and still leave the 100 ★ lift repair.
    if (state.intro && !state.intro.done && owned < TUTORIAL_NEED) {
      if (id === "ski1") return 40;
      if (id === "board1") return 50;
    }
    if (state.playSchedule && state.resort === 0 && state.day >= 2 && !owned && (id === "ski2" || id === "board2")) return 240;
    return Math.round(g.cost0 * Math.pow(g.growth, owned) * costScale(state));
  }
  function pairCost(state, id) {
    return pairCostAt(state, id, gearOwned(state, id));
  }
  function nextShopCost(state) {
    if (state.shop >= SHOPS.length - 1) return 0;
    return Math.round(SHOP_COST[state.shop + 1] * costScale(state));
  }
  function nextLiftCost(state) {
    if (state.lift >= LIFTS.length - 1) return 0;
    return Math.round(LIFTS[state.lift + 1].cost * costScale(state));
  }
  function machineCost(state) {
    const next = machineIndex(state) + 1;
    if (next >= MACHINE.length) return 0;
    return Math.round(MACHINE_NEXT[next] * costScale(state));
  }
  function tuneCost(state) {
    if (machineTune(state) >= MACHINE_UPS) return 0;
    return Math.round(420 * Math.pow(1.55, machineTune(state)) * Math.pow(1.8, machineIndex(state)) * costScale(state));
  }
  const CARRIER_BASE = 2;
  const CARRIER_MAX = 12;
  function carrierCount(state) {
    const n = state.carriers == null ? CARRIER_BASE : state.carriers;
    return Math.max(1, Math.min(CARRIER_MAX, n));
  }
  function carrierCost(state) {
    if ((state.lift || 0) > 0) return 0;
    const n = carrierCount(state);
    if (n >= CARRIER_MAX) return 0;
    return Math.round(320 * Math.pow(1.42, n - CARRIER_BASE) * costScale(state));
  }
  function buyCarrier(state) {
    const events = [];
    ensureModel(state);
    if ((state.lift || 0) > 0) {
      events.push({ type: "nope", text: "Шайбы только у стартового подъёмника" });
      return events;
    }
    const cost = carrierCost(state);
    if (!cost) {
      events.push({ type: "nope", text: "На линии уже 12 шайб" });
      return events;
    }
    if (state.cash < cost) {
      events.push({ type: "nope", text: "На шайбу пока не хватает" });
      return events;
    }
    state.cash -= cost;
    state.carriers = carrierCount(state) + 1;
    events.push(upgradeEvent("На линии " + state.carriers + " шайб. Мест столько же, когда подъёмник запущен."));
    return events;
  }
  function liftCap(state) {
    if (!state.liftRepaired || !state.liftRunning) return 0;
    if ((state.lift || 0) === 0) return carrierCount(state);
    return LIFTS[state.lift].cap;
  }
  function rackCount(state, cat) {
    let n = 0;
    (state.rack || []).forEach(function (p) {
      const g = GEAR[p.id];
      if (g && g.cat === cat) n += 1;
    });
    return n;
  }
  // Пять ячеек стойки слева направо: золотой, зелёный, красный, синий, розовый.
  // Одинаковая модель занимает одну ячейку, число в ней — сколько пар уже стоит.
  const RACK_SLOT = { ski1: 0, board1: 0, ski2: 1, board2: 1, ski3: 2, board3: 2 };
  const RACK_COLOR = [0xf2b134, 0x3d8b5f, 0xc4374a, 0x2f6fad, 0xe23e57];
  function gearColor(id) {
    const slot = RACK_SLOT[id];
    return RACK_COLOR[slot == null ? 0 : slot];
  }
  function rackSlots(state, cat) {
    const slots = [0, 0, 0, 0, 0];
    (state.rack || []).forEach(function (p) {
      if (p.out) return;
      const g = GEAR[p.id];
      if (!g || g.cat !== cat) return;
      const i = RACK_SLOT[p.id];
      if (i == null) return;
      slots[i] += 1;
    });
    return slots;
  }
  function awardCups(state) {
    let ski = 0;
    let board = 0;
    ACHIEVEMENTS.forEach(function (a) {
      if (!state.ach[a.id]) return;
      if (a.group === "skis") ski += 1;
      if (a.group === "boards") board += 1;
    });
    return { ski: ski, board: board };
  }
  function slopeMeters(state) {
    return RESORTS[state.resort].slope;
  }
  function slopeArea(state) {
    return slopeMeters(state) * SLOPE_WIDTH * slopeLaneCount(state);
  }
  function slopeLaneCount(state) {
    return state.slopeExpansionDay > 0 && state.day >= state.slopeExpansionDay ? WIDE_SLOPE_LANES : 1;
  }
  // Cleared square meters per second. Zero when nobody is working the slope.
  function groomSpeed(state, o) {
    o = o || {};
    const g = o.groomers != null ? o.groomers : (state.groomersWorking || 0);
    const drive = !!o.drive;
    if (!drive && g <= 0) return 0;
    const stats = machineStats(state);
    // One hired groomer should clear a morning slope in a couple of minutes,
    // not sit on the payroll while the percent barely moves.
    return stats.speed * stats.width * ((drive ? 1 : 0) + g * 6);
  }
  function groomDuration(state, o) {
    const speed = groomSpeed(state, o || { drive: true, groomers: state.staff.groomers || 0 });
    if (speed <= 0) return Infinity;
    return slopeArea(state) / speed;
  }
  function groomPct(state) {
    const slope = slopeMeters(state);
    if (!(slope > 0)) return 100;
    const left = Math.max(0, state.metersLeft || 0);
    return Math.max(0, Math.min(100, (1 - left / slope) * 100));
  }
  // The meter rounds, so 98.5 already reads as 99. That reading is the payout.
  function slopeReady(state) {
    return Math.round(groomPct(state)) >= 99;
  }

  function weights(resort) {
    const r = Math.min(4, resort || 0);
    const w = {
      ski1: Math.max(0.12, 0.28 - r * 0.02),
      ski2: 0.1 + r * 0.012,
      ski3: 0.055 + r * 0.01,
      board1: 0.12,
      board2: 0.07 + r * 0.008,
      board3: 0.04 + r * 0.008,
      pass: 0.24,
      trainer: 0.095,
    };
    let sum = 0;
    Object.keys(w).forEach(function (k) { sum += w[k]; });
    Object.keys(w).forEach(function (k) { w[k] /= sum; });
    return w;
  }

  function arrivalInterval(state, liftOverride) {
    const lift = liftOverride == null ? state.lift : liftOverride;
    let stock = 0;
    Object.keys(state.pairs).forEach(function (id) { stock += state.pairs[id] || 0; });
    const attract = 1
      + lift * 0.42
      + Math.min(1.6, Math.max(0, stock - 1) * 0.08)
      + state.shop * 0.08
      + Math.min(0.3, (state.rep || 0) * 0.006);
    const gap = Math.max(6, 9 / attract);
    if ((state.resort || 0) === 0 && (state.day || 1) <= 1) return Math.max(gap, 24);
    if ((state.resort || 0) === 0 && (state.day || 1) <= 3) return Math.max(gap, 18);
    return gap;
  }

  function priceOf(state, kind, id, liftOverride) {
    const m = payoutMult(state) * shopBonus(state);
    if (kind === "gear") return Math.max(1, Math.round(GEAR[id].rent * m));
    if (kind === "pass") {
      const lift = liftOverride == null ? state.lift : liftOverride;
      return Math.max(1, Math.round(40 * (1 + 0.28 * lift) * m));
    }
    return Math.max(1, Math.round(120 * m));
  }

  function freshState() {
    return {
      cash: 0,
      earned: 0,
      earnedHere: 0,
      rep: 0,
      resort: 0,
      day: 1,
      phase: "groom",
      metersLeft: RESORTS[0].slope,
      slopeExpansionDay: 0,
      groomCrew: 0,
      dayLeft: DAY_OPEN,
      dayDuration: DAY_OPEN,
      shop: 0,
      lift: 0,
      liftReady: false,
      liftRepaired: false,
      liftRunning: false,
      liftAutostart: false,
      groomReward: false,
      boxes: [],
      boardsBought: 0,
      machine: 0,
      machineUp: 0,
      pairs: { ski1: 1, ski2: 0, ski3: 0, board1: 0, board2: 0, board3: 0 },
      rack: [{ id: "ski1", color: 0x2f6fad, out: false }],
      out: { ski1: 0, ski2: 0, ski3: 0, board1: 0, board2: 0, board3: 0 },
      staff: { sellers: 0, trainers: 0, rescuers: 0, groomers: 0 },
      groomersWorking: 0,
      rentals: [],
      passes: [],
      lessons: [],
      queue: [],
      injuries: [],
      spawnIn: 3,
      serveCd: 0,
      rescueCd: 0,
      nextId: 1,
      time: 0,
      skisBought: 0,
      rescues: 0,
      ach: {},
      wageDue: 0,
    };
  }

  function makeRng(seed) {
    let a = (seed >>> 0) || 1;
    return function () {
      a |= 0;
      a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function peopleOnSlope(state) {
    let n = state.passes.length + state.lessons.length;
    state.rentals.forEach(function () { n += 1; });
    return n;
  }

  function injuryRate(state, people) {
    const steep = RESORTS[state.resort].steep;
    let big = 0.22 + state.lift * 0.12 + state.resort * 0.16;
    if (state.resort === 0 && state.lift === 0) big = 0.07;
    const crowd = Math.max(0, people);
    return Math.min(0.28, steep * big * crowd * 0.012);
  }

  function seatCap(state, lift) {
    const n = lift == null ? (state.lift || 0) : lift;
    if (n === 0 && (state.lift || 0) === 0) return carrierCount(state);
    return LIFTS[n].cap;
  }
  function expectedPeople(state, liftOverride) {
    const ar = 1 / arrivalInterval(state, liftOverride);
    const w = weights(state.resort);
    const lift = liftOverride == null ? state.lift : liftOverride;
    let n = 0;
    GEAR_LIST.forEach(function (g) {
      const demand = ar * (w[g.id] || 0);
      const own = state.pairs[g.id] || 0;
      n += Math.min(own, demand * g.hold);
    });
    const passDemand = ar * w.pass;
    const cap = seatCap(state, lift);
    n += Math.min(cap, passDemand * PASS_HOLD);
    const trainers = state.staff.trainers || 0;
    n += Math.min(trainers, ar * w.trainer * LESSON);
    return n;
  }

  function earnRate(state, liftOverride) {
    const ar = 1 / arrivalInterval(state, liftOverride);
    const w = weights(state.resort);
    const lift = liftOverride == null ? state.lift : liftOverride;
    let per = 0;
    let gearFlow = 0;
    GEAR_LIST.forEach(function (g) {
      const demand = ar * (w[g.id] || 0);
      const cap = (state.pairs[g.id] || 0) / g.hold;
      const served = Math.min(demand, cap);
      gearFlow += served;
      per += served * priceOf(state, "gear", g.id);
    });
    const passCap = seatCap(state, lift) / PASS_HOLD;
    // Every rented pair also buys one lift pass. Pass-only guests share the seats.
    const passFlow = Math.min(passCap, gearFlow + ar * (w.pass || 0));
    per += passFlow * priceOf(state, "pass", null, lift);
    const tCap = (state.staff.trainers || 0) / LESSON;
    per += Math.min(ar * w.trainer, tCap) * priceOf(state, "trainer");
    const people = expectedPeople(state, lift);
    const falls = injuryRate(state, people);
    const bonus = Math.round((state.staff.rescuers > 0 ? 62 : 48) * networkMult(state.resort));
    per += falls * bonus * (state.staff.rescuers > 0 ? 0.85 : 0.45);
    return per;
  }

  function checkAchievements(state, events) {
    ACHIEVEMENTS.forEach(function (a) {
      if (state.ach[a.id]) return;
      let v = 0;
      if (a.group === "earn") v = state.earned;
      else if (a.group === "skis") v = state.skisBought;
      else if (a.group === "boards") v = state.boardsBought || 0;
      else v = state.rescues;
      if (v >= a.need) {
        state.ach[a.id] = 1;
        events.push({ type: "achieve", text: "Награда: " + a.name, id: a.id });
      }
    });
  }

  function pay(state, amount, events) {
    amount = Math.round(amount);
    if (amount <= 0) return 0;
    state.cash += amount;
    state.earned += amount;
    state.earnedHere += amount;
    if (events) checkAchievements(state, events);
    return amount;
  }

  function grantRescue(state, events, manual) {
    const amount = Math.round((manual ? 96 : 64) * networkMult(state.resort));
    pay(state, amount, events);
    state.rescues += 1;
    if (manual) state.rep += 1;
    checkAchievements(state, events);
    events.push({
      type: "rescue",
      text: manual ? "Спасли у окна! +" + amount + " ★" : "Спасатели: +" + amount + " ★",
      amount: amount,
      manual: !!manual,
    });
  }

  // 20 seconds: door → lift, two downhill runs, back to the counter.
  // Nose matches the camera: (-sin yaw, -cos yaw).
  function placeRental(r) {
    const age = Math.max(0, Math.min(RENTAL_HOLD, RENTAL_HOLD - r.left));
    const u = age / RENTAL_HOLD;
    // Yellow groom lane is x 14.4..17.4. Skiing stays on its center line.
    const lane = Math.max(-1.2, Math.min(1.2, r.lane || 0));
    const along = lane * 0.35;
    const door = { x: 0.15 + lane * 0.15, z: -0.6 };
    const base = { x: 15.9 + along, z: -27 };
    const top = { x: 15.9 + along, z: -85 };
    const cuts = [0, 0.08, 0.44, 0.52, 0.86, 0.93, 1];
    const pts = [door, base, top, base, top, base, door];
    const phases = ["toLift", "up", "down", "up", "down", "back"];
    const runs = [0, 0, 1, 1, 2, 2];
    let i = 0;
    while (i < phases.length - 1 && u >= cuts[i + 1]) i += 1;
    const span = cuts[i + 1] - cuts[i] || 1;
    const t = Math.max(0, Math.min(1, (u - cuts[i]) / span));
    const a = pts[i];
    const b = pts[i + 1];
    r.x = a.x + (b.x - a.x) * t;
    r.z = a.z + (b.z - a.z) * t;
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    r.yaw = dx * dx + dz * dz < 1e-8 ? 0 : Math.atan2(-dx, -dz);
    r.phase = phases[i];
    r.run = runs[i];
  }

  // Extra climbers stand at the base until a platter is free. Their rental
  // clock does not advance while they wait, so they do not skip the ride.
  function seatLiftQueue(state, dt, moved) {
    const seats = state.liftRunning ? Math.max(1, liftCap(state)) : 1;
    const movedSet = {};
    (moved || []).forEach(function (r) { if (r && r.rid != null) movedSet[r.rid] = true; });
    const climbing = [];
    state.rentals.forEach(function (r) {
      if (r.phase === "up") climbing.push(r);
    });
    climbing.sort(function (a, b) { return (a.rid || 0) - (b.rid || 0); });
    for (let i = seats; i < climbing.length; i++) {
      const r = climbing[i];
      if (movedSet[r.rid]) r.left += dt;
      const n = i - seats;
      r.phase = "waitLift";
      r.x = 14.15;
      r.z = -22 - n * 0.8;
      r.yaw = 0;
    }
  }

  // A fall is a 10-second mark above a guest already skiing the yellow lane.
  function windowFallX(rng) {
    return 0.30 + rng() * 0.40;
  }

  function requestName(req) {
    if (req.kind === "pass") return "Пропуск на подъёмник";
    if (req.kind === "trainer") return "Тренер";
    return GEAR[req.id] ? GEAR[req.id].name : "Прокат";
  }

  function pushCustomer(state, req) {
    state.queue.push({
      id: state.nextId++,
      kind: req.kind,
      gear: req.id || null,
      color: req.color == null ? null : req.color,
      name: requestName(req),
      wait: req.club ? 50 : 24,
      club: !!req.club,
    });
  }

  function syncStock(state) {
    GEAR_LIST.forEach(function (g) {
      let own = 0;
      let out = 0;
      state.rack.forEach(function (p) {
        if (p.id !== g.id) return;
        own += 1;
        if (p.out) out += 1;
      });
      state.pairs[g.id] = own;
      state.out[g.id] = out;
    });
  }

  function ensureModel(state) {
    if (state.machine == null || state.machine < 0) state.machine = 0;
    if (state.machine > MACHINE.length - 1) state.machine = MACHINE.length - 1;
    if (state.machineUp == null) state.machineUp = 0;
    // Saves from before the repair flag already had a working lift.
    if (state.liftRepaired == null) state.liftRepaired = !!state.liftReady;
    if (state.liftRunning == null) state.liftRunning = !!state.liftReady;
    if (state.liftAutostart == null) state.liftAutostart = false;
    if (state.carriers == null) state.carriers = CARRIER_BASE;
    if (!Array.isArray(state.boxes)) state.boxes = [];
    if (state.boardsBought == null) state.boardsBought = 0;
    if (state.groomReward == null) state.groomReward = !(state.intro && !state.intro.done);
    state.liftReady = !!(state.liftRepaired && state.liftRunning);
    if (!Array.isArray(state.rack)) {
      state.rack = [];
      let c = 0;
      GEAR_LIST.forEach(function (g) {
        const n = state.pairs[g.id] || 0;
        const outN = state.out[g.id] || 0;
        for (let i = 0; i < n; i++) {
          state.rack.push({
            id: g.id,
            color: PAIR_COLORS[c % PAIR_COLORS.length],
            out: i < outN,
          });
          c += 1;
        }
      });
    }
    if (state.hands === undefined) state.hands = null;
    if (state.till === undefined) state.till = null;
    if (!Array.isArray(state.returns)) state.returns = [];
    if (!Array.isArray(state.rentals)) state.rentals = [];
    state.rentals.forEach(function (r, i) {
      if (r.color == null) r.color = PAIR_COLORS[i % PAIR_COLORS.length];
    });
    syncStock(state);
  }

  function takePair(state, id, color) {
    for (let i = 0; i < state.rack.length; i++) {
      const p = state.rack[i];
      if (p.id === id && !p.out && (color == null || p.color === color)) return p;
    }
    return null;
  }

  function releasePair(state, id, color) {
    let found = null;
    for (let i = 0; i < state.rack.length; i++) {
      const p = state.rack[i];
      if (p.id === id && p.out && (color == null || p.color === color)) { found = p; break; }
    }
    if (!found) {
      for (let i = 0; i < state.rack.length; i++) {
        if (state.rack[i].id === id && state.rack[i].out) { found = state.rack[i]; break; }
      }
    }
    if (found) found.out = false;
    syncStock(state);
  }

  const SLOT_NAME = ["золотую", "зелёную", "красную", "синюю", "розовую"];
  function cellName(id) {
    return SLOT_NAME[RACK_SLOT[id] == null ? 0 : RACK_SLOT[id]];
  }
  function passReady(state) {
    return !!(state.liftRepaired && state.liftRunning);
  }
  function orderLines(state) {
    const guest = state.queue && state.queue[0];
    if (!guest || state.phase !== "open") return [];
    if (guest.kind === "trainer") return [{ done: !!guest.leaving, text: "Тренер" }];
    if (guest.kind === "pass") return [{ done: !!guest.gotPass, text: "Скипас" }];
    const gear = GEAR[guest.gear];
    return [
      { done: !!guest.gotGear, text: gear ? gear.name : "Прокат" },
      { done: !!guest.gotPass, text: "Скипас" },
    ];
  }
  function needText(state) {
    return orderLines(state).map(function (line) {
      return (line.done ? "1" : "0") + "|" + line.text;
    }).join("\n");
  }
  function returnText(state) {
    const back = state.returns && state.returns[0];
    if (!back) return "";
    const gear = GEAR[back.id];
    return "Возврат\n" + (gear ? gear.name : "прокат");
  }
  function layTill(state, guest, events) {
    let amount = 0;
    if (guest.kind === "gear" && guest.gotGear) amount += priceOf(state, "gear", guest.gear);
    if (guest.gotPass || guest.kind === "pass") amount += priceOf(state, "pass");
    if (guest.kind === "trainer") amount += priceOf(state, "trainer");
    state.till = { amount: amount, guestId: guest.id };
    events.push(upgradeEvent("Гость положил " + amount + " ★ на стойку. Заберите деньги."));
  }
  function takeRackPair(state, cat) {
    const events = [];
    ensureModel(state);
    if (state.hands) {
      events.push({ type: "nope", text: "Руки заняты" });
      return events;
    }
    const guest = state.queue[0];
    if (!guest || guest.kind !== "gear" || guest.gotGear) {
      events.push({ type: "nope", text: "Сейчас со стойки ничего не берут" });
      return events;
    }
    const gear = GEAR[guest.gear];
    if (!gear || gear.cat !== cat) {
      events.push({ type: "nope", text: gear && gear.cat === "board" ? "Гостю нужен сноуборд — правая стойка" : "Гостю нужны лыжи — левая стойка" });
      return events;
    }
    const pair = takePair(state, guest.gear, null);
    if (!pair) {
      events.push({ type: "nope", text: "В этой ячейке пусто" });
      return events;
    }
    pair.out = true;
    syncStock(state);
    state.hands = { kind: "pair", id: pair.id, color: gearColor(pair.id), cat: gear.cat };
    events.push(upgradeEvent((gear.cat === "board" ? "Сноуборд" : "Лыжи") + " в руках. Отдайте гостю."));
    return events;
  }
  function giveToGuest(state) {
    const events = [];
    ensureModel(state);
    const guest = state.queue[0];
    if (!guest || state.phase !== "open") {
      events.push({ type: "nope", text: "У стойки никого нет" });
      return events;
    }
    if (guest.leaving) {
      events.push({ type: "nope", text: "Гость уже уходит" });
      return events;
    }
    if (state.till && state.till.guestId === guest.id) {
      events.push({ type: "nope", text: "Сначала заберите деньги со стойки" });
      return events;
    }
    if (guest.kind === "trainer") {
      const why = refuseReason(state, guest);
      if (why) {
        events.push({ type: "nope", text: why });
        return events;
      }
      layTill(state, guest, events);
      return events;
    }
    const hands = state.hands;
    if (!hands) {
      events.push({ type: "nope", text: "Возьмите со стойки то, что отмечено в заказе" });
      return events;
    }
    if (hands.kind === "pair") {
      if (guest.kind !== "gear" || guest.gotGear || hands.id !== guest.gear) {
        events.push({ type: "nope", text: "Этому гостю нужно другое" });
        return events;
      }
      guest.gotGear = true;
      state.hands = null;
      if (guest.gotPass) {
        settleGuest(state, events);
        return events;
      }
      if (!state.liftRepaired || !state.liftRunning) {
        events.push(upgradeEvent("Инвентарь выдан. Запустите подъёмник и отдайте скипас."));
        return events;
      }
      events.push(upgradeEvent("Инвентарь выдан. Теперь скипас. Если шайбы заняты, гость подождёт в очереди."));
      return events;
    }
    if (hands.kind === "pass") {
      const wantsPass = (guest.kind === "pass" || guest.kind === "gear") && !guest.gotPass;
      if (!wantsPass) {
        events.push({ type: "nope", text: "Этому гостю скипас не нужен" });
        return events;
      }
      if (!passReady(state)) {
        events.push({ type: "nope", text: "Подъёмник не запущен. Карточка осталась в руках." });
        return events;
      }
      guest.gotPass = true;
      state.hands = null;
      if (guest.kind === "gear" && !guest.gotGear) {
        events.push(upgradeEvent("Скипас выдан. Теперь инвентарь со стойки."));
        return events;
      }
      settleGuest(state, events);
      return events;
    }
    events.push({ type: "nope", text: "Это нужно положить на стойку" });
    return events;
  }
  function takePassCard(state) {
    const events = [];
    ensureModel(state);
    if (state.hands) {
      events.push({ type: "nope", text: "Руки заняты" });
      return events;
    }
    const guest = state.queue[0];
    const wants = guest && !guest.leaving && !guest.gotPass && (guest.kind === "pass" || guest.kind === "gear");
    if (!wants) {
      events.push({ type: "nope", text: "Карточка пока не нужна" });
      return events;
    }
    state.hands = { kind: "pass" };
    events.push(upgradeEvent("Скипас в руках. Отдайте гостю."));
    return events;
  }
  function settleGuest(state, events) {
    const guest = state.queue[0];
    if (!guest) return;
    let amount = 0;
    if (guest.kind === "gear" && guest.gotGear) amount += priceOf(state, "gear", guest.gear);
    if (guest.gotPass || guest.kind === "pass") amount += priceOf(state, "pass");
    if (guest.kind === "trainer") amount += priceOf(state, "trainer");
    guest.leaving = true;
    guest.leaveIn = 0.85;
    guest.pay = amount;
    state.till = null;
    events.push(upgradeEvent("Список закрыт. Гость уходит, в кассе будет +" + amount + " ★."));
  }
  function cashOutGuest(state, events) {
    const guest = state.queue[0];
    if (!guest) return;
    const amount = pay(state, guest.pay || 0, events);
    state.till = null;
    state.queue.shift();
    if (guest.kind === "gear" && guest.gotGear) {
      const gear = GEAR[guest.gear];
      const rental = {
        id: guest.gear,
        rid: state.nextId++,
        cat: gear.cat,
        left: RENTAL_HOLD,
        color: gearColor(guest.gear),
        lane: ((state.nextId % 5) - 2) * 0.55,
      };
      placeRental(rental);
      state.rentals.push(rental);
    }
    if (guest.gotPass) state.passes.push(PASS_HOLD);
    if (guest.kind === "trainer") state.lessons.push(LESSON);
    events.push({ type: "sale", text: "Гость ушёл. В кассе +" + amount + " ★", amount: amount, kind: guest.kind });
    recordShiftSale(state, guest, events);
  }
  function takeTill(state) {
    const events = [];
    ensureModel(state);
    const guest = state.queue[0];
    if (!state.till || !guest || guest.id !== state.till.guestId) {
      events.push({ type: "nope", text: "На стойке нет денег" });
      return events;
    }
    const amount = pay(state, state.till.amount, events);
    state.till = null;
    state.queue.shift();
    if (guest.kind === "gear" && guest.gotGear) {
      const gear = GEAR[guest.gear];
      const rental = {
        id: guest.gear,
        rid: state.nextId++,
        cat: gear.cat,
        left: RENTAL_HOLD,
        color: gearColor(guest.gear),
        lane: ((state.nextId % 5) - 2) * 0.55,
      };
      placeRental(rental);
      state.rentals.push(rental);
    }
    if (guest.gotPass) state.passes.push(PASS_HOLD);
    if (guest.kind === "trainer") state.lessons.push(LESSON);
    events.push({ type: "sale", text: "Забрали " + amount + " ★ со стойки", amount: amount, kind: guest.kind });
    recordShiftSale(state, guest, events);
    return events;
  }
  function takeReturn(state) {
    const events = [];
    ensureModel(state);
    if (state.hands) {
      events.push({ type: "nope", text: "Руки заняты" });
      return events;
    }
    if (!state.returns.length) {
      events.push({ type: "nope", text: "Возврата нет" });
      return events;
    }
    const back = state.returns.shift();
    const gear = GEAR[back.id];
    state.hands = { kind: "return", id: back.id, color: gearColor(back.id), cat: back.cat || (gear && gear.cat) || "ski" };
    events.push(upgradeEvent((state.hands.cat === "board" ? "Сноуборд" : "Лыжи") + " в руках. Положите в " + cellName(back.id) + " ячейку."));
    return events;
  }
  function shelveHands(state) {
    const events = [];
    ensureModel(state);
    const hands = state.hands;
    if (!hands || (hands.kind !== "return" && hands.kind !== "pair")) {
      events.push({ type: "nope", text: "В руках нет инвентаря" });
      return events;
    }
    releasePair(state, hands.id, null);
    const gear = GEAR[hands.id];
    state.hands = null;
    if (hands.kind === "return") recordShiftWork(state, "returns", events);
    events.push(upgradeEvent((gear ? gear.name : "Пара") + " в " + cellName(hands.id) + " ячейке"));
    return events;
  }

  function dayOneRequest(state, rng) {
    const free = [];
    (state.rack || []).forEach(function (p) {
      if (!p.out && (p.id === "ski1" || p.id === "board1")) free.push(p);
    });
    const intro = state.intro;
    if (intro && !intro.done && (intro.served || 0) < 2) {
      const preferred = ((intro.served || 0) + state.queue.length) % 2 ? "board1" : "ski1";
      const pair = free.find(function (p) { return p.id === preferred; }) || free[0];
      if (pair) return { kind: "gear", id: pair.id, color: pair.color };
    }
    if (!free.length) {
      return {
        kind: "gear",
        id: rng() < 0.5 ? "ski1" : "board1",
        color: PAIR_COLORS[Math.floor(rng() * PAIR_COLORS.length)],
      };
    }
    const pair = free[Math.floor(rng() * free.length)];
    const roll = rng();
    if (roll < 0.78) return { kind: "gear", id: pair.id, color: pair.color };
    if (roll < 0.92) {
      let color = PAIR_COLORS[Math.floor(rng() * PAIR_COLORS.length)];
      if (color === pair.color) color = PAIR_COLORS[(PAIR_COLORS.indexOf(pair.color) + 3) % PAIR_COLORS.length];
      return { kind: "gear", id: pair.id, color: color };
    }
    return { kind: "gear", id: rng() < 0.5 ? "ski2" : "board2", color: PAIR_COLORS[0] };
  }

  function rollRequest(state, rng) {
    if ((state.day || 1) <= 1 && (state.resort || 0) === 0) return dayOneRequest(state, rng);
    const plan = shiftPlan(state);
    if (plan && plan.id === "trail" && !shiftProgress(state).paid) {
      const trail = state.rack.find(function (p) {
        return !p.out && (p.id === "ski2" || p.id === "board2") &&
          !state.queue.some(function (g) { return g.gear === p.id && !g.gotGear; });
      });
      if (trail) return { kind: "gear", id: trail.id, color: trail.color };
    }
    if ((state.day || 1) <= 3 && (state.resort || 0) === 0) {
      const free = [];
      (state.rack || []).forEach(function (p) {
        if (!p.out && gearUnlocked(state, p.id)) free.push(p);
      });
      const roll = rng();
      if (free.length && roll < 0.74) {
        const pair = free[Math.floor(rng() * free.length)];
        return { kind: "gear", id: pair.id, color: pair.color };
      }
      if (roll < 0.92 || !(state.staff.trainers > 0)) return { kind: "pass" };
      return { kind: "trainer" };
    }
    const w = weights(state.resort);
    GEAR_LIST.forEach(function (g) {
      if (!gearUnlocked(state, g.id) || (state.playSchedule && gearLater(g.id))) w[g.id] = 0;
    });
    if (state.playSchedule && !state.staff.trainers) w.trainer = 0;
    let sum = 0;
    Object.keys(w).forEach(function (k) { sum += w[k]; });
    if (sum > 0) Object.keys(w).forEach(function (k) { w[k] /= sum; });
    let x = rng();
    const keys = Object.keys(w);
    for (let i = 0; i < keys.length; i++) {
      x -= w[keys[i]];
      if (x <= 0) {
        const k = keys[i];
      if (!w[k]) continue;
        if (k === "pass") return { kind: "pass" };
        if (k === "trainer") return { kind: "trainer" };
        return { kind: "gear", id: k, color: PAIR_COLORS[Math.floor(rng() * PAIR_COLORS.length)] };
      }
    }
    return { kind: "pass" };
  }

  function refuseReason(state, guest) {
    if (guest.kind === "gear") {
      const own = state.pairs[guest.gear] || 0;
      let out = state.out[guest.gear] || 0;
      if (guest.gotGear) out -= 1;
      const held = state.hands;
      if (held && held.kind === "pair" && held.id === guest.gear) out -= 1;
      if (out < 0) out = 0;
      if (own <= 0) return "Таких нет в прокате";
      if (out >= own) return "Все пары на склоне";
      return "";
    }
    if (guest.kind === "pass") {
      if (!state.liftRepaired) return "Подъёмник не работает";
      if (!state.liftRunning) return "Подъёмник ещё не запущен";
      return "";
    }
    if ((state.staff.trainers || 0) <= 0) return "Тренера нет";
    if (state.lessons.length >= state.staff.trainers) return "Тренер занят";
    return "";
  }
  function refuseFront(state) {
    const events = [];
    ensureModel(state);
    const guest = state.queue[0];
    if (!guest || guest.leaving || state.phase !== "open") {
      events.push({ type: "nope", text: "Отказывать некому" });
      return events;
    }
    const why = refuseReason(state, guest);
    if (!why) {
      events.push({ type: "nope", text: "Этому гостю есть что выдать" });
      return events;
    }
    if (guest.gotGear) releasePair(state, guest.gear, null);
    state.queue.shift();
    if (state.till && state.till.guestId === guest.id) state.till = null;
    events.push({ type: "refuse", text: why + ". Гость ушёл." });
    return events;
  }
  function sleepNight(state) {
    const events = [];
    ensureModel(state);
    if (state.phase !== "shut") {
      events.push({ type: "nope", text: "Сначала закройте магазин и лягте на кровать" });
      return events;
    }
    events.push(...parkCounter(state));
    startMorning(state, events, false);
    events.push(upgradeEvent("Ночь прошла. Раскатайте трассу."));
    return events;
  }

  function serveFront(state, events) {
    ensureModel(state);
    if (!state.queue.length || state.phase !== "open") return false;
    const guest = state.queue[0];
    if (guest.leaving) return false;
    if (guest.kind === "gear") {
      const want = guest.color == null ? null : guest.color;
      let pair = takePair(state, guest.gear, want);
      if (!pair && want != null) {
        const other = takePair(state, guest.gear, null);
        if (!other) {
          state.queue.shift();
          events.push({ type: "refuse", text: refuseReason(state, guest) || "Нет свободной пары", name: guest.name });
          return false;
        }
        if (!guest.analog) {
          guest.analog = other.color;
          events.push({
            type: "analog",
            text: "Есть эта крутость, цвет " + colorName(other.color) + ". Гость может отказаться.",
            color: other.color,
            id: guest.gear,
          });
          return false;
        }
        if ((guest.id % 5) === 0) {
          state.queue.shift();
          events.push({ type: "refuse", text: "Гость не взял другой цвет", name: guest.name });
          return false;
        }
        pair = other;
      }
      if (!pair) {
        state.queue.shift();
        events.push({ type: "refuse", text: refuseReason(state, guest) || "Нет свободной пары", name: guest.name });
        return false;
      }
      pair.out = true;
      syncStock(state);
      state.queue.shift();
      const g = GEAR[guest.gear];
      const rental = {
        id: guest.gear,
        rid: state.nextId++,
        cat: g.cat,
        left: RENTAL_HOLD,
        color: pair.color,
        lane: ((state.nextId % 5) - 2) * 0.55,
      };
      placeRental(rental);
      state.rentals.push(rental);
      const gearAmount = pay(state, priceOf(state, "gear", guest.gear), events);
      let passAmount = 0;
      if (state.liftRepaired && state.liftRunning) {
        state.passes.push(PASS_HOLD);
        passAmount = pay(state, priceOf(state, "pass"), events);
      }
      const amount = gearAmount + passAmount;
      const passText = passAmount ? " и карточку скипасса" : "";
      events.push({
        type: "sale",
        text: "Приняли " + amount + " ★. Выдали " + guest.name.toLowerCase() + passText,
        amount: amount,
        kind: "gear",
        color: pair.color,
      });
      recordShiftSale(state, guest, events);
      return true;
    }
    const why = refuseReason(state, guest);
    if (why) {
      state.queue.shift();
      events.push({ type: "refuse", text: why, name: guest.name });
      return false;
    }
    state.queue.shift();
    if (guest.kind === "pass") {
      state.passes.push(PASS_HOLD);
      const amount = pay(state, priceOf(state, "pass"), events);
      events.push({ type: "sale", text: "Приняли " + amount + " ★. Карточка скипасса из коробки.", amount: amount, kind: "pass" });
      recordShiftSale(state, guest, events);
      return true;
    }
    state.lessons.push(LESSON);
    const amount = pay(state, priceOf(state, "trainer"), events);
    events.push({ type: "sale", text: "Тренер +" + amount + " ★", amount: amount, kind: "trainer" });
    return true;
  }

  function startMorning(state, events, first) {
    if (!first) state.day += 1;
    state.phase = "groom";
    state.metersLeft = slopeMeters(state);
    state.groomCrew = 0;
    state.queue = [];
    state.injuries = [];
    const wage = dailyWage(state);
    let working = 0;
    let prepaid = state.groomersPrepaid || 0;
    const hired = state.staff.groomers || 0;
    for (let i = 0; i < hired; i++) {
      if (prepaid > 0) {
        prepaid -= 1;
        working += 1;
      } else if (state.cash >= wage) {
        state.cash -= wage;
        working += 1;
      }
    }
    state.groomersPrepaid = 0;
    state.groomersWorking = working;
    state.wageDue = wage;
    state.liftRunning = !!(state.liftAutostart && state.liftRepaired);
    state.liftReady = !!(state.liftRepaired && state.liftRunning);
    state.dayLeft = DAY_OPEN;
    state.dayDuration = DAY_OPEN;
    state.scheduledShift = false;
    state.dayClock = true;
    state.nightSent = false;
    if (events) {
      const liftLine = state.liftRunning
        ? " Подъёмник запустился сам."
        : " Подъёмник стоит, пока его не запустят.";
      events.push({
        type: "morning",
        text: (working
          ? "Утро. Ратракчики готовят склон (" + working + " × " + wage + " ★)."
          : "Утро. Касса закрыта, пока склон не готов.") + liftLine,
        working: working,
        wage: wage,
        slope: state.metersLeft,
      });
    }
  }

  function openCounter(state, events) {
    state.metersLeft = 0;
    state.phase = "open";
    state.dayLeft = DAY_OPEN;
    state.dayDuration = DAY_OPEN;
    state.scheduledShift = !!state.playSchedule;
    state.dayClock = true;
    state.spawnIn = 2.4;
    events.push({ type: "open", text: "Склон готов. Касса открыта." });
  }

  function queueClub(state, events) {
    const plan = shiftPlan(state);
    if (!plan || !plan.waves || !state.scheduledShift) return false;
    const progress = shiftProgress(state);
    const elapsed = shiftLength(state) - state.dayLeft;
    if (progress.wave < plan.waves.length && elapsed >= plan.waves[progress.wave]) {
      progress.wave += 1;
      progress.pending += 3;
      events.push({ type: "shift-event", text: "Клубный заезд · подошла группа " + progress.wave + " из " + plan.waves.length });
    }
    if (!progress.pending || !state.liftRunning) return false;
    while (progress.pending > 0 && state.queue.length < 4) {
      const pair = progress.pending % 3 === 0 && state.rack.find(function (p) {
        return !p.out && gearUnlocked(state, p.id) && !state.queue.some(function (g) { return g.gear === p.id && !g.gotGear; });
      });
      pushCustomer(state, pair ? { kind: "gear", id: pair.id, color: pair.color, club: true } : { kind: "pass", club: true });
      progress.pending -= 1;
    }
    return true;
  }

  // Once per save: 1000 stars when the slope first reaches 99%.
  // The 100-star repair is a separate trip outside, and it does not repeat.
  function payFirstGroom(state, events) {
    if (state.groomRewardPaid) return;
    // Older saves could mark the reward before paying it. Only recover it
    // when the lesson is still open and there is no evidence of spending it.
    if (state.groomReward && (!state.intro || state.intro.done || state.cash !== 0 ||
        state.skisBought || state.boardsBought || state.liftRepaired)) {
      state.groomRewardPaid = true;
      return;
    }
    state.groomReward = true;
    state.groomRewardPaid = true;
    state.cash += GROOM_REWARD;
    events.push(upgradeEvent("Склон готов к запуску. В кассе 1000 ★."));
  }

  function repairLift(state) {
    const events = [];
    if (state.liftRepaired) return startLift(state);
    if (state.cash < LIFT_REPAIR) {
      events.push({ type: "nope", text: "На починку нужно 100 ★" });
      return events;
    }
    state.cash -= LIFT_REPAIR;
    state.liftRepaired = true;
    state.liftRunning = true;
    state.liftReady = true;
    events.push(upgradeEvent("100 ★ — подъёмник «" + LIFTS[0].name + "» починен и запущен."));
    return events;
  }

  function startLift(state) {
    const events = [];
    if (!state.liftRepaired) {
      events.push({ type: "nope", text: "Сначала починить подъёмник" });
      return events;
    }
    if (state.liftRunning) {
      events.push({ type: "nope", text: "Подъёмник уже работает" });
      return events;
    }
    state.liftRunning = true;
    state.liftReady = true;
    events.push(upgradeEvent("Подъёмник «" + LIFTS[state.lift || 0].name + "» запущен."));
    return events;
  }

  function repairOrStart(state) {
    if (!state.liftRepaired) return repairLift(state);
    return startLift(state);
  }

  function buyAutostart(state) {
    const events = [];
    if (state.liftAutostart) {
      events.push({ type: "nope", text: "Автозапуск уже куплен" });
      return events;
    }
    if (!state.liftRepaired) {
      events.push({ type: "nope", text: "Сначала починить подъёмник" });
      return events;
    }
    if (state.cash < AUTOSTART_COST) {
      events.push({ type: "nope", text: "На автозапуск не хватает" });
      return events;
    }
    state.cash -= AUTOSTART_COST;
    state.liftAutostart = true;
    events.push(upgradeEvent("Автозапуск: по утрам подъёмник включается сам."));
    return events;
  }

  function tick(state, dt, opts) {
    opts = opts || {};
    const rng = opts.rng || Math.random;
    const events = [];
    if (!(dt > 0)) return events;
    ensureModel(state);
    state.time += dt;

    for (let i = state.injuries.length - 1; i >= 0; i--) {
      state.injuries[i].left -= dt;
      if (state.injuries[i].left <= 0) state.injuries.splice(i, 1);
    }

    const climbed = [];
    for (let i = state.rentals.length - 1; i >= 0; i--) {
      const r = state.rentals[i];
      const down = (state.injuries || []).some(function (inj) { return inj.rid != null && inj.rid === r.rid; });
      if (!down && r.phase !== "waitLift") {
        r.left -= dt;
        climbed.push(r);
      }
      placeRental(r);
      if (r.left <= 0) {
        state.rentals.splice(i, 1);
        if (opts.handReturn) {
          state.returns.push({ id: r.id, color: r.color, cat: r.cat, token: state.nextId++ });
          if (state.returns.length > 3) {
            const extra = state.returns.shift();
            releasePair(state, extra.id, extra.color);
          }
          events.push({
            type: "return",
            text: (r.cat === "board" ? "Сноуборд" : "Лыжи") + " вернулись сбоку. Заберите их.",
            id: r.id,
            color: r.color,
          });
        } else {
          releasePair(state, r.id, r.color);
          events.push({
            type: "return",
            text: r.cat === "board" ? "Сноуборд вернулся" : "Лыжи вернулись",
            id: r.id,
            color: r.color,
          });
        }
      }
    }
    seatLiftQueue(state, dt, climbed);
    for (let i = state.passes.length - 1; i >= 0; i--) {
      state.passes[i] -= dt;
      if (state.passes[i] <= 0) state.passes.splice(i, 1);
    }
    for (let i = state.lessons.length - 1; i >= 0; i--) {
      state.lessons[i] -= dt;
      if (state.lessons[i] <= 0) state.lessons.splice(i, 1);
    }

    if (state.phase === "shut") return events;

    if (state.phase === "groom") {
      const wageNow = dailyWage(state);
      while ((state.groomersWorking || 0) < (state.staff.groomers || 0)) {
        if ((state.groomersPrepaid || 0) > 0) {
          state.groomersPrepaid -= 1;
          state.groomersWorking += 1;
        } else if (state.cash >= wageNow) {
          state.cash -= wageNow;
          state.groomersWorking += 1;
          events.push(upgradeEvent("Ратракчик выехал на склон. −" + wageNow + " ★"));
        } else break;
      }
      const areaRate = groomSpeed(state, {
        drive: !!opts.drive,
        groomers: state.groomersWorking || 0,
      });
      if (slopeLaneCount(state) > 1 && typeof opts.covered === "number" && !opts.drive) {
        state.groomCrew = Math.min(1, (state.groomCrew || 0) + areaRate * dt / slopeArea(state));
      } else if (areaRate > 0) {
        state.metersLeft -= (areaRate / (SLOPE_WIDTH * slopeLaneCount(state))) * dt;
      }
      if (typeof opts.covered === "number") {
        const covered = Math.max(0, Math.min(1, opts.covered));
        const spatialLeft = slopeMeters(state) * (1 - covered);
        if (spatialLeft < state.metersLeft) state.metersLeft = spatialLeft;
      }
      if (slopeReady(state)) {
        state.metersLeft = 0;
        payFirstGroom(state, events);
        if (!opts.holdClosed) openCounter(state, events);
      }
      return events;
    }

    for (let i = state.injuries.length - 1; i >= 0; i--) {
      const inj = state.injuries[i];
      if (inj.rid != null) {
        let guest = null;
        for (let g = 0; g < state.rentals.length; g++) {
          if (state.rentals[g].rid === inj.rid) guest = state.rentals[g];
        }
        if (!guest) {
          state.injuries.splice(i, 1);
          continue;
        }
        inj.x = guest.x;
        inj.z = guest.z;
      }
    }

    if ((state.staff.rescuers || 0) > 0 && state.injuries.length) {
      state.rescueCd -= dt;
      if (state.rescueCd <= 0) {
        state.injuries.shift();
        grantRescue(state, events, false);
        state.rescueCd = 1.2 / state.staff.rescuers;
      }
    }

    const people = peopleOnSlope(state);
    if (people > 0 && state.injuries.length < 3 && rng() < injuryRate(state, people) * dt) {
      let skier = null;
      for (let s = 0; s < state.rentals.length; s++) {
        const r = state.rentals[s];
        const riding = r.phase === "up" || r.phase === "down";
        const busy = state.injuries.some(function (inj) { return inj.rid === r.rid; });
        if (riding && r.rid != null && !busy) skier = r;
      }
      if (skier) {
        state.injuries.push({
          id: state.nextId++,
          rid: skier.rid,
          left: HELP_WINDOW,
          x: skier.x,
          z: skier.z,
        });
        events.push({ type: "injury", text: "На жёлтой полосе кто-то упал. Знак держится 10 секунд." });
      }
    }

    state.dayLeft -= dt;
    const accepting = dayPart(state) !== "night";
    if (!accepting) {
      if (!state.nightSent) {
        state.nightSent = true;
        if (!state.scheduledShift) sendGuestsHome(state, events);
        events.push(upgradeEvent(state.scheduledShift ? "Последние заказы. В 21:00 можно закрыть прокат." : "Ночь. Клиентов больше нет. Закройте магазин и ложитесь спать."));
      }
    }
    if (state.dayLeft <= 0) {
      if (opts.manualClose) state.dayLeft = 0;
      else {
        startMorning(state, events, false);
        return events;
      }
    }

    state.spawnIn -= dt;
    const clubQueued = accepting && queueClub(state, events);
    if (accepting && !clubQueued && state.spawnIn <= 0) {
      if (state.queue.length < 4) pushCustomer(state, rollRequest(state, rng));
      state.spawnIn = arrivalInterval(state) * (0.78 + rng() * 0.44);
    }

    for (let i = state.queue.length - 1; i >= 0; i--) {
      if (state.queue[i].leaving) {
        state.queue[i].leaveIn -= dt;
        if (state.queue[i].leaveIn <= 0 && i === 0) cashOutGuest(state, events);
        continue;
      }
      state.queue[i].wait -= dt;
      if (state.queue[i].wait <= 0) {
        const gone = state.queue[i];
        state.queue.splice(i, 1);
        if (gone.gotGear && !(state.hands && state.hands.kind === "pair" && state.hands.id === gone.gear)) {
          releasePair(state, gone.gear, null);
        }
        if (state.till && state.till.guestId === gone.id) state.till = null;
        events.push({ type: "leave", text: "Гость ушёл" });
      }
    }

    if ((state.staff.sellers || 0) > 0 && state.queue.length) {
      state.serveCd -= dt;
      if (state.serveCd <= 0) {
        serveFront(state, events);
        state.serveCd = 0.62 / state.staff.sellers;
      }
    } else if (opts.serve && state.queue.length) {
      serveFront(state, events);
    }

    return events;
  }

  function serve(state) {
    const events = [];
    serveFront(state, events);
    return events;
  }

  function help(state, id) {
    const events = [];
    const i = state.injuries.findIndex(function (x) { return x.id === id; });
    if (i < 0 || state.phase !== "open") return events;
    state.injuries.splice(i, 1);
    grantRescue(state, events, true);
    return events;
  }

  function upgradeEvent(text) {
    return { type: "upgrade", text: text };
  }

  function buyPair(state, id) {
    const events = [];
    ensureModel(state);
    const g = GEAR[id];
    if (!g) return events;
    if (gearLater(id)) {
      events.push(laterNote());
      return events;
    }
    if (!gearUnlocked(state, id)) {
      events.push({ type: "nope", text: gearLockedText(id) });
      return events;
    }
    const own = gearOwned(state, id);
    if (own >= PAIR_CAP) {
      events.push({ type: "nope", text: "Больше пар не помещается" });
      return events;
    }
    const cost = pairCost(state, id);
    if (state.cash < cost) {
      events.push({ type: "nope", text: "Не хватает на " + g.name.toLowerCase() });
      return events;
    }
    state.cash -= cost;
    state.boxes.push({
      id: id,
      color: gearColor(id),
    });
    if (g.cat === "ski") state.skisBought += 1;
    else state.boardsBought = (state.boardsBought || 0) + 1;
    checkAchievements(state, events);
    events.push(upgradeEvent(g.name + " · коробка на столе"));
    return events;
  }

  function unpackOne(state) {
    const events = [];
    ensureModel(state);
    if (!state.boxes.length) {
      events.push({ type: "nope", text: "На столе пусто" });
      return events;
    }
    const box = state.boxes.shift();
    boxItems(box).forEach(function (p) {
      state.rack.push({ id: p.id, color: p.color, out: false });
    });
    syncStock(state);
    const g = GEAR[box.id];
    const cat = box.cat || (g && g.cat);
    events.push(upgradeEvent(cat === "board" ? "Сноуборды на стойке" : (g ? g.name : "Лыжи") + " на стойке"));
    return events;
  }

  function unpackAll(state) {
    const events = [];
    ensureModel(state);
    while (state.boxes.length) {
      unpackOne(state).forEach(function (e) { events.push(e); });
    }
    return events;
  }

  function placeOrder(state, ids) {
    const events = [];
    ensureModel(state);
    const list = (ids || []).filter(function (id) { return !!GEAR[id]; });
    if (!list.length) {
      events.push({ type: "nope", text: "Корзина пуста" });
      return events;
    }
    const seen = {};
    let total = 0;
    for (let i = 0; i < list.length; i++) {
      const id = list[i];
      if (gearLater(id)) {
        events.push(laterNote());
        return events;
      }
      if (!gearUnlocked(state, id)) {
        events.push({ type: "nope", text: gearLockedText(id) });
        return events;
      }
      const owned = gearOwned(state, id) + (seen[id] || 0);
      if (owned >= PAIR_CAP) {
        events.push({ type: "nope", text: "Больше пар не помещается" });
        return events;
      }
      total += pairCostAt(state, id, owned);
      seen[id] = (seen[id] || 0) + 1;
    }
    if (state.cash < total) {
      events.push({ type: "nope", text: "Не хватает на заказ" });
      return events;
    }
    state.cash -= total;
    state.nextBox = state.nextBox || 1;
    let skiN = 0;
    let boardN = 0;
    list.forEach(function (id) {
      const g = GEAR[id];
      const item = { id: id, color: gearColor(id) };
      state.boxes.push({
        uid: state.nextBox++,
        cat: g.cat,
        id: id,
        items: [item],
        color: item.color,
        held: false,
        dropped: false,
      });
      if (g.cat === "ski") {
        skiN += 1;
        state.skisBought += 1;
      } else {
        boardN += 1;
        state.boardsBought = (state.boardsBought || 0) + 1;
      }
    });
    checkAchievements(state, events);
    const parts = [];
    if (skiN) parts.push("лыжи × " + skiN);
    if (boardN) parts.push("сноуборды × " + boardN);
    events.push(upgradeEvent("Заказ на столе: " + parts.join(" и ") + "."));
    return events;
  }

  function placeBox(state, uid, all) {
    const events = [];
    ensureModel(state);
    const i = (state.boxes || []).findIndex(function (b) { return b.uid === uid; });
    if (i < 0) {
      events.push({ type: "nope", text: "Коробка не в руках" });
      return events;
    }
    const box = state.boxes[i];
    const items = boxItems(box);
    if (!items.length) {
      state.boxes.splice(i, 1);
      events.push({ type: "nope", text: "Коробка пустая" });
      return events;
    }
    const moved = all ? items : items.slice(0, 1);
    moved.forEach(function (item) {
      state.rack.push({ id: item.id, color: gearColor(item.id), out: false });
    });
    if (moved.length < items.length) box.items = items.slice(moved.length);
    else state.boxes.splice(i, 1);
    syncStock(state);
    const g = GEAR[moved[0].id];
    events.push(upgradeEvent((g && g.cat === "board" ? "Сноуборды" : "Лыжи") + " на стойке · +" + moved.length));
    return events;
  }

  function buyLift(state) {
    const events = [];
    if (!state.liftRepaired) {
      events.push({ type: "nope", text: "Сначала починить первый подъёмник" });
      return events;
    }
    if (state.lift >= LIFTS.length - 1) {
      events.push({ type: "nope", text: "Подъёмник уже скоростной" });
      return events;
    }
    const cost = nextLiftCost(state);
    if (state.cash < cost) {
      events.push({ type: "nope", text: "На подъёмник пока не хватает" });
      return events;
    }
    state.cash -= cost;
    state.lift += 1;
    events.push(upgradeEvent(LIFTS[state.lift].name + " открыт"));
    return events;
  }

  function buyShop(state) {
    const events = [];
    if (state.shop >= SHOPS.length - 1) {
      events.push({ type: "nope", text: "Домик уже большой" });
      return events;
    }
    const cost = nextShopCost(state);
    if (state.cash < cost) {
      events.push({ type: "nope", text: "На расширение не хватает" });
      return events;
    }
    state.cash -= cost;
    state.shop += 1;
    events.push(upgradeEvent("Теперь это " + SHOPS[state.shop].name.toLowerCase()));
    return events;
  }

  function buySlopeExpansion(state) {
    if (state.slopeExpansionDay > 0) return [{ type: "nope", text: "Расширение склона уже куплено." }];
    if (state.cash < SLOPE_EXPANSION_COST) return [{ type: "nope", text: "На расширение склона не хватает звёзд." }];
    state.cash -= SLOPE_EXPANSION_COST;
    state.slopeExpansionDay = state.day + 1;
    return [upgradeEvent("С завтрашнего утра склон будет в пять полос. Раскатайте каждую.")];
  }

  function buyMachine(state) {
    const events = [];
    ensureModel(state);
    events.push(laterNote());
    return events;
  }

  function buyTune(state) {
    const events = [];
    ensureModel(state);
    const cost = tuneCost(state);
    if (!cost) {
      events.push({ type: "nope", text: "Эта машина уже на максимуме" });
      return events;
    }
    if (state.cash < cost) {
      events.push({ type: "nope", text: "На прокачку не хватает" });
      return events;
    }
    state.cash -= cost;
    state.machineUp = machineTune(state) + 1;
    const stats = machineStats(state);
    events.push(upgradeEvent(
      "Прокачка · " + stats.speed.toFixed(1) + " м/с · ковш " + stats.width.toFixed(1) + " м"
    ));
    return events;
  }

  function hire(state, job) {
    const events = [];
    if (job === "trainers" || job === "sellers") {
      events.push(laterNote());
      return events;
    }
    if (!STAFF_CAP[job]) return events;
    if ((state.staff[job] || 0) >= STAFF_CAP[job]) {
      events.push({ type: "nope", text: "Больше людей не нужно" });
      return events;
    }
    const cost = hireCost(state, job);
    if (state.cash < cost) {
      events.push({ type: "nope", text: "На найм не хватает" });
      return events;
    }
    const wage = job === "groomers" ? dailyWage(state) : 0;
    if (job === "groomers" && state.cash < wage) {
      events.push({ type: "nope", text: "На ратракчика не хватает " + wage + " ★" });
      return events;
    }
    state.cash -= cost;
    if (wage) state.cash -= wage;
    state.staff[job] += 1;
    if (job === "groomers" && state.phase === "groom") {
      state.groomersWorking = (state.groomersWorking || 0) + 1;
    } else if (job === "groomers") {
      state.groomersPrepaid = (state.groomersPrepaid || 0) + 1;
    }
    const names = {
      sellers: "Продавец за стойкой",
      trainers: "Тренер вышел на склон",
      rescuers: "Спасатель на снегоходе",
      groomers: state.phase === "groom"
        ? "Ратракчик на склоне. −" + wage + " ★"
        : "Ратракчик выйдет завтра утром. −" + wage + " ★ уже списаны",
    };
    events.push(upgradeEvent(names[job]));
    return events;
  }

  function fire(state, job) {
    const events = [];
    if (!state.staff[job]) return events;
    state.staff[job] -= 1;
    if (job === "groomers") {
      const hired = state.staff.groomers;
      if ((state.groomersWorking || 0) > hired) state.groomersWorking = hired;
      const room = Math.max(0, hired - (state.groomersWorking || 0));
      if ((state.groomersPrepaid || 0) > room) state.groomersPrepaid = room;
    }
    events.push({ type: "upgrade", text: "Смена снята" });
    return events;
  }
  function sendGuestsHome(state, events) {
    events = events || [];
    ensureModel(state);
    const pending = (state.queue || []).slice();
    state.queue = [];
    pending.forEach(function (gone) {
      if (gone && gone.leaving) {
        state.queue = [gone];
        cashOutGuest(state, events);
      } else if (gone && gone.gotGear && gone.gear) {
        releasePair(state, gone.gear, null);
      }
    });
    if (state.till && state.till.amount) pay(state, state.till.amount, events);
    state.queue = [];
    state.till = null;
    return events;
  }
  function parkCounter(state) {
    const events = sendGuestsHome(state, []);
    if (state.hands && (state.hands.kind === "pair" || state.hands.kind === "return") && state.hands.id) {
      releasePair(state, state.hands.id, null);
    }
    (state.returns || []).forEach(function (back) {
      if (back && back.id) releasePair(state, back.id, null);
    });
    state.hands = null;
    state.returns = [];
    syncStock(state);
    return events;
  }

  function moveCost(state) {
    if (!state || state.resort >= RESORTS.length - 1) return 0;
    return MOVE_COST[state.resort] || MOVE_COST[MOVE_COST.length - 1];
  }

  function canPrestige(state) {
    return state.resort < RESORTS.length - 1 && state.day > goalFor(state.resort);
  }

  function prestige(state) {
    const events = [];
    if (!canPrestige(state)) {
      events.push({ type: "nope", text: "Рано переезжать" });
      return events;
    }
    const price = moveCost(state);
    if (state.cash < price) {
      events.push({ type: "nope", text: "Нужно " + price + " ★" });
      return events;
    }
    state.cash -= price;
    const next = state.resort + 1;
    const keep = {
      earned: state.earned,
      rep: state.rep,
      skisBought: state.skisBought,
      boardsBought: state.boardsBought,
      rescues: state.rescues,
      ach: state.ach,
      nextId: state.nextId,
      liftReady: state.liftReady,
      liftRepaired: state.liftRepaired,
      liftAutostart: state.liftAutostart,
      groomReward: state.groomReward,
    };
    const blank = freshState();
    Object.keys(blank).forEach(function (k) { state[k] = blank[k]; });
    state.earned = keep.earned;
    state.rep = keep.rep;
    state.skisBought = keep.skisBought;
    state.boardsBought = keep.boardsBought || 0;
    state.rescues = keep.rescues;
    state.ach = keep.ach;
    state.nextId = keep.nextId;
    state.liftRepaired = !!keep.liftRepaired;
    state.liftAutostart = !!keep.liftAutostart;
    state.liftRunning = !!(state.liftAutostart && state.liftRepaired);
    state.liftReady = state.liftRunning;
    state.groomReward = !!keep.groomReward;
    state.resort = next;
    state.shop = next >= 1 ? 1 : 0;
    state.day = 1;
    state.metersLeft = slopeMeters(state);
    state.phase = "groom";
    state.groomersWorking = 0;
    state.groomersPrepaid = 0;
    state.hands = null;
    state.till = null;
    state.returns = [];
    state.queue = [];
    state.carriers = CARRIER_BASE;
    events.push({
      type: "upgrade",
      text: RESORTS[next].name + " · бонус ×" + networkMult(next).toFixed(2),
    });
    events.push({
      type: "morning",
      text: "Новое утро. Склон " + slopeMeters(state) + " м, касса закрыта.",
      slope: slopeMeters(state),
    });
    return events;
  }

  function applyAction(state, action) {
    if (!action) return [];
    if (action.type === "pair") {
      const events = buyPair(state, action.id);
      unpackAll(state).forEach(function (e) { events.push(e); });
      return events;
    }
    if (action.type === "lift-start") return repairOrStart(state);
    if (action.type === "autostart") return buyAutostart(state);
    if (action.type === "lift") return buyLift(state);
    if (action.type === "carriers") return buyCarrier(state);
    if (action.type === "shop") return buyShop(state);
    if (action.type === "machine") return buyMachine(state);
    if (action.type === "tune") return buyTune(state);
    if (action.type === "hire") return hire(state, action.job);
    if (action.type === "prestige") return prestige(state);
    return [];
  }

  function suggest(state) {
    const options = [];
    function consider(pb, action, cost) {
      if (!(pb > 0) || !isFinite(pb)) return;
      options.push({ pb: pb, action: action, cost: cost });
    }
    GEAR_LIST.forEach(function (g) {
      if (gearLater(g.id) || !gearUnlocked(state, g.id)) return;
      const own = gearOwned(state, g.id);
      if (own >= PAIR_CAP) return;
      const cost = pairCost(state, g.id);
      const ar = 1 / arrivalInterval(state);
      const w = weights(state.resort)[g.id] || 0;
      const demand = ar * w;
      const before = Math.min(demand, own / g.hold);
      const after = Math.min(demand, (own + 1) / g.hold);
      const extra = (after - before) * priceOf(state, "gear", g.id);
      if (extra <= 0.02) return;
      consider(cost / extra, { type: "pair", id: g.id }, cost);
    });
    if (!state.liftRepaired) consider(0.5, { type: "lift-start" }, LIFT_REPAIR);
    else if (!state.liftRunning) consider(0.5, { type: "lift-start" }, 0);
    if (state.liftRepaired && state.lift < LIFTS.length - 1) {
      const cost = nextLiftCost(state);
      const extra = earnRate(state, state.lift + 1) - earnRate(state, state.lift);
      if (extra > 0.05) consider(cost / extra, { type: "lift" }, cost);
    }
    if (state.shop < SHOPS.length - 1) {
      const cost = nextShopCost(state);
      const savedShop = state.shop;
      state.shop += 1;
      const next = earnRate(state);
      state.shop = savedShop;
      const extra = next - earnRate(state);
      if (extra > 0.02) consider(cost / extra, { type: "shop" }, cost);
    }
    if (tuneCost(state) > 0) {
      const g0 = groomDuration(state, { drive: true, groomers: state.staff.groomers || 0 });
      const savedUp = state.machineUp || 0;
      state.machineUp = savedUp + 1;
      const g1 = groomDuration(state, { drive: true, groomers: state.staff.groomers || 0 });
      state.machineUp = savedUp;
      const day = DAY_OPEN + g0;
      const extra = earnRate(state) * Math.max(0, g0 - g1) / day;
      const cost = tuneCost(state);
      if (extra > 0.01) consider(cost / extra, { type: "tune" }, cost);
    }
    if ((state.staff.rescuers || 0) < STAFF_CAP.rescuers) {
      const cost = hireCost(state, "rescuers");
      const saved = state.staff.rescuers;
      state.staff.rescuers += 1;
      const next = earnRate(state);
      state.staff.rescuers = saved;
      const extra = next - earnRate(state);
      if (extra > 0.03) consider(cost / extra, { type: "hire", job: "rescuers" }, cost);
    }
    options.sort(function (a, b) { return a.pb - b.pb; });
    for (let i = 0; i < options.length; i++) {
      if (options[i].pb <= 1500 && options[i].cost <= state.cash) return options[i].action;
    }
    for (let j = 0; j < options.length; j++) {
      if (options[j].pb <= 2400 && options[j].cost <= state.cash && state.cash - options[j].cost >= 80) {
        return options[j].action;
      }
    }
    if ((state.staff.groomers || 0) < 1 && state.earnedHere > 6500 && state.cash >= dailyWage(state) * 4) {
      return { type: "hire", job: "groomers" };
    }
    return null;
  }

  function simulate(opt) {
    opt = opt || {};
    const rng = makeRng(opt.seed || 1);
    const state = opt.state || freshState();
    const horizon = opt.seconds == null ? 90 * 60 : opt.seconds;
    const buys = [];
    let t = 0;
    const dt = 0.25;
    let nextThink = 0.5;
    while (t < horizon) {
      if (opt.stopAtPrestige && canPrestige(state)) break;
      tick(state, dt, {
        rng: rng,
        drive: state.phase === "groom",
        serve: (state.staff.sellers || 0) === 0,
      });
      t += dt;
      if (t >= nextThink) {
        nextThink = t + 1;
        const action = suggest(state);
        if (action) {
          const before = state.cash;
          const ev = applyAction(state, action);
          if (ev.some(function (e) { return e.type === "upgrade"; })) {
            buys.push({
              t: Math.round(t),
              type: action.type,
              id: action.id || action.job || "",
              cash: Math.round(before),
            });
          }
        }
      }
    }
    return { state: state, t: t, buys: buys, done: canPrestige(state) };
  }

  function view(state) {
    ensureModel(state);
    const goal = goalFor(state.resort);
    const stats = machineStats(state);
    const nextIndex = Math.min(RESORTS.length - 1, state.resort + 1);
    const dur = groomDuration(state, {
      drive: true,
      groomers: state.groomersWorking || state.staff.groomers || 0,
    });
    const gear = GEAR_LIST.map(function (g) {
      let boxed = 0;
      (state.boxes || []).forEach(function (b) {
        boxItems(b).forEach(function (p) { if (p.id === g.id) boxed += 1; });
      });
      return {
        id: g.id,
        cat: g.cat,
        name: g.name,
        own: state.pairs[g.id] || 0,
        boxed: boxed,
        out: state.out[g.id] || 0,
        rent: priceOf(state, "gear", g.id),
        cost: pairCost(state, g.id),
        cap: PAIR_CAP,
        openDay: gearOpenDay(g.id),
        later: gearLater(g.id),
        locked: !gearLater(g.id) && !gearUnlocked(state, g.id),
      };
    });
    return {
      resort: RESORTS[state.resort],
      resortIndex: state.resort,
      nextResort: state.resort < RESORTS.length - 1 ? RESORTS[nextIndex] : null,
      goal: goal,
      earnedHere: state.earnedHere,
      mult: networkMult(state.resort),
      nextMult: networkMult(nextIndex),
      shop: SHOPS[state.shop],
      shopLevel: state.shop,
      shopCost: nextShopCost(state),
      lift: LIFTS[state.lift],
      liftLevel: state.lift,
      liftReady: !!(state.liftRepaired && state.liftRunning),
      liftRepaired: !!state.liftRepaired,
      liftRunning: !!state.liftRunning,
      liftAutostart: !!state.liftAutostart,
      autostartCost: state.liftAutostart ? 0 : AUTOSTART_COST,
      liftRepair: LIFT_REPAIR,
      liftCost: state.liftRepaired ? nextLiftCost(state) : 0,
      carriers: carrierCount(state),
      seats: (state.lift || 0) === 0 ? carrierCount(state) : LIFTS[state.lift].cap,
      carrierCost: carrierCost(state),
      carrierMax: CARRIER_MAX,
      moveCost: moveCost(state),
      boxes: (state.boxes || []).map(function (b) { return { id: b.id, color: b.color }; }),
      awards: awardCups(state),
      tutorialNeed: TUTORIAL_NEED,
      nextLift: state.lift < LIFTS.length - 1 ? LIFTS[state.lift + 1] : null,
      machine: MACHINE[stats.level],
      machineLevel: stats.level,
      machineUp: machineTune(state),
      machineUps: MACHINE_UPS,
      machineCost: machineCost(state),
      tuneCost: tuneCost(state),
      width: stats.width,
      dayMinutes: DAY_MINUTES,
      groomPct: groomPct(state),
      wage: dailyWage(state),
      gear: gear,
      passPrice: priceOf(state, "pass"),
      trainerPrice: priceOf(state, "trainer"),
      slope: slopeMeters(state),
      groomSeconds: dur,
      speed: stats.speed,
      rate: earnRate(state),
      staffCost: {
        sellers: hireCost(state, "sellers"),
        trainers: hireCost(state, "trainers"),
        rescuers: hireCost(state, "rescuers"),
        groomers: 0,
      },
      staffCap: STAFF_CAP,
      closed: state.phase !== "open",
    };
  }

  function forceCustomer(state, req) {
    if (state.phase !== "open") state.phase = "open";
    pushCustomer(state, req);
  }

  function selfTest() {
    const errors = [];
    const log = [];
    function assert(cond, msg) {
      if (!cond) errors.push(msg);
    }

    assert(LIFTS[0].name === "Шайба" && LIFTS[0].cap === 1, "starter lift is a one-seat platter");
    const lockedGear = freshState();
    lockedGear.cash = 100000;
    const blocked = buyPair(lockedGear, "ski3");
    assert(blocked.some(function (e) { return e.type === "nope"; }), "sports skis stay closed on day 1");
    assert(lockedGear.cash === 100000, "a locked order does not charge");
    lockedGear.day = 5;
    const sportsBuy = buyPair(lockedGear, "ski3");
    assert(sportsBuy.some(function (e) { return e.type === "nope" && e.text === LATER_TEXT; }), "sports skis wait for the full version");
    assert(lockedGear.cash === 100000, "a later pair does not charge");
    const kept = freshState();
    kept.phase = "open";
    kept.dayClock = true;
    kept.dayLeft = 0.2;
    kept.cash = 5000;
    kept.carriers = 7;
    kept.lift = 1;
    kept.liftRepaired = true;
    kept.liftAutostart = true;
    kept.machine = 0;
    kept.machineUp = 2;
    kept.shop = 1;
    kept.staff.groomers = 1;
    const stockBefore = kept.pairs.ski1;
    tick(kept, 1, { serve: false, rng: makeRng(9) });
    assert(kept.day === 2, "the night rolls into the next morning");
    assert(kept.carriers === 7, "bought platters stay on the line");
    assert(kept.lift === 1 && kept.liftAutostart, "the lift purchase stays");
    assert(kept.machineUp === 2 && kept.shop === 1, "tune and shop stay");
    assert(kept.pairs.ski1 === stockBefore && kept.staff.groomers === 1, "stock and staff stay hired");

    const closed = freshState();
    tick(closed, 5, { drive: false, serve: true, rng: makeRng(2) });
    assert(closed.earned === 0, "groom blocks income");
    assert(closed.phase === "groom", "still grooming");
    assert(closed.queue.length === 0, "no guests while closed");

    const open = freshState();
    open.phase = "open";
    open.dayLeft = 100;
    forceCustomer(open, { kind: "gear", id: "ski2" });
    const refused = serve(open);
    assert(refused.some(function (e) { return e.type === "refuse"; }), "refuse missing level");
    assert(open.cash === 0, "refuse pays nothing");
    forceCustomer(open, { kind: "gear", id: "ski1" });
    const sold = serve(open);
    assert(sold.some(function (e) { return e.type === "sale"; }), "sell owned skis");
    assert(open.out.ski1 === 1, "pair is out");
    forceCustomer(open, { kind: "gear", id: "ski1" });
    const busy = serve(open);
    assert(busy.some(function (e) { return e.type === "refuse"; }), "refuse when all out");
    assert(open.rentals[0] && PAIR_COLORS.indexOf(open.rentals[0].color) >= 0, "issued pair carries a palette color");
    tick(open, RENTAL_HOLD + 12, { serve: false, rng: makeRng(3) });
    assert(open.out.ski1 === 0, "return frees the pair");
    GEAR_LIST.forEach(function (g) {
      assert(g.hold === RENTAL_HOLD, g.id + " rental uses the shared clock");
    });
    const trip = freshState();
    trip.phase = "open";
    trip.dayLeft = 80;
    trip.liftReady = true;
    forceCustomer(trip, { kind: "gear", id: "ski1" });
    serve(trip);
    assert(trip.rentals[0] && trip.rentals[0].left === RENTAL_HOLD && trip.rentals[0].phase === "toLift", "a rental starts at the door");
    const doorZ = trip.rentals[0].z;
    tick(trip, 2, { serve: false, rng: makeRng(4) });
    assert(trip.rentals[0].phase === "toLift" && trip.rentals[0].z < doorZ, "the guest walks straight to the lift");
    tick(trip, 16, { serve: false, rng: makeRng(4) });
    assert(trip.rentals[0].run === 1 && trip.rentals[0].phase === "down", "the first run is downhill");
    assert(trip.rentals[0].x >= 14.4 && trip.rentals[0].x <= 17.4, "the run stays on the yellow lane");
    assert(trip.rentals[0].z <= -27 && trip.rentals[0].z >= -93, "the run is on the risen lane");
    tick(trip, 14, { serve: false, rng: makeRng(4) });
    assert(trip.rentals[0].run === RENTAL_RUNS && trip.rentals[0].phase === "down", "the second run happens before the return");
    tick(trip, 6, { serve: false, rng: makeRng(4) });
    assert(trip.rentals.length === 0 && trip.out.ski1 === 0, "skis come back after two runs");
    const fall = freshState();
    fall.phase = "open";
    fall.dayLeft = 40;
    fall.injuries.push({ id: 9, left: HELP_WINDOW, x: windowFallX(makeRng(5)) });
    assert(fall.injuries[0].x >= 0.30 && fall.injuries[0].x <= 0.70, "a fall sits in the rental window");
    const helped = help(fall, 9);
    assert(fall.injuries.length === 0 && fall.cash > 0, "clicking a fall pays a bonus");
    assert(helped.some(function (e) { return e.type === "rescue" && e.manual; }), "the window click is the rescue bonus");
    assert(HELP_WINDOW === 10, "a fall mark lasts 10 seconds");
    const waited = freshState();
    waited.phase = "open";
    waited.dayLeft = 40;
    waited.spawnIn = 99;
    waited.rentals = [{ id: "ski1", rid: 7, left: 12, color: PAIR_COLORS[0], lane: 0, phase: "down", x: 15.9, z: -80 }];
    waited.injuries = [{ id: 4, rid: 7, left: HELP_WINDOW, x: 15.9, z: -80 }];
    const heldLeft = waited.rentals[0].left;
    tick(waited, 9, { serve: false, rng: function () { return 0.999; } });
    assert(waited.injuries.length === 1 && waited.cash === 0, "the mark stays up through the first 9 seconds");
    assert(waited.rentals[0].left === heldLeft, "a fallen guest waits on the yellow lane");
    tick(waited, 1.2, { serve: false, rng: function () { return 0.999; } });
    assert(waited.injuries.length === 0 && waited.cash === 0, "after 10 seconds the mark is gone and pays nothing");
    assert(waited.rentals.length === 1 && waited.rentals[0].left < heldLeft, "the guest gets up and skis on");

    const analog = freshState();
    analog.phase = "open";
    analog.dayLeft = 80;
    forceCustomer(analog, { kind: "gear", id: "ski1", color: PAIR_COLORS[1] });
    const offered = serve(analog);
    assert(offered.some(function (e) { return e.type === "analog"; }), "different color offers an analog");
    assert(analog.queue.length === 1 && analog.cash === 0, "analog waits and pays nothing");
    analog.queue[0].id = 5;
    const declined = serve(analog);
    assert(declined.some(function (e) { return e.type === "refuse"; }), "guest may refuse the analog");
    assert(analog.out.ski1 === 0 && analog.cash === 0, "refused analog stays on the rack");
    const accepted = freshState();
    accepted.phase = "open";
    accepted.dayLeft = 80;
    forceCustomer(accepted, { kind: "gear", id: "ski1", color: PAIR_COLORS[3] });
    serve(accepted);
    const took = serve(accepted);
    assert(took.some(function (e) { return e.type === "sale"; }), "guest can take the other color");
    assert(accepted.rentals[0].color === PAIR_COLORS[0], "slope shows the pair that was actually issued");

    assert(DAY_OPEN === 600, "a game day is 10 minutes");
    assert(MACHINE.length === 5, "five machines");
    for (let mi = 0; mi < MACHINE.length - 1; mi++) {
      assert(MACHINE[mi].speedMax > MACHINE[mi + 1].speedBase, "speed overlaps the next machine");
      assert(MACHINE[mi].widthMax < MACHINE[mi + 1].widthBase, "width does not overlap");
    }
    const tuned = freshState();
    tuned.machineUp = MACHINE_UPS;
    const tunedStats = machineStats(tuned);
    const nextStats = machineStats({ machine: 1, machineUp: 0 });
    assert(Math.abs(tunedStats.speed - 7.5) < 1e-6 && Math.abs(tunedStats.width - 1.2) < 1e-6, "machine0 reaches the top of its table");
    assert(tunedStats.speed > nextStats.speed && tunedStats.width < nextStats.width, "a tuned old machine is faster and narrower");
    const painted = freshState();
    assert(!painted.liftReady && painted.lift === 0, "the resort starts with one lift, and it is off");
    assert(liftCap(painted) === 0, "a stopped lift has no seats");
    tick(painted, 0.05, { covered: 0.995, drive: false });
    assert(painted.phase === "open", "99% opens the counter");
    assert(painted.groomReward && !painted.liftRepaired && painted.cash === GROOM_REWARD, "the first 99% pays 1000 and leaves the lift off");
    const fixed = repairOrStart(painted);
    assert(painted.cash === GROOM_REWARD - LIFT_REPAIR && painted.liftRepaired && painted.liftRunning, "100 stars outside repair and start the first lift");
    assert(fixed.some(function (e) { return e.type === "upgrade"; }), "the repair is announced");
    assert(painted.lift === 0, "repair starts the first lift and does not open the next one");
    const afterReward = painted.cash;
    painted.phase = "groom";
    painted.metersLeft = slopeMeters(painted);
    tick(painted, 0.05, { covered: 1, drive: false });
    assert(painted.cash === afterReward, "the groom reward is only the first time");
    const heldClosed = freshState();
    tick(heldClosed, 0.05, { covered: 0.995, holdClosed: true });
    assert(heldClosed.phase === "groom" && heldClosed.cash === GROOM_REWARD && !heldClosed.liftRunning, "intro pays the stars and does not start the lift");
    assert(groomPct(heldClosed) === 100, "99 finishes the meter at 100");
    assert(heldClosed.metersLeft === 0, "a finished slope has nothing left");
    const shown = freshState();
    shown.intro = { done: false, groomed: false };
    shown.groomReward = true;
    tick(shown, 0.05, { covered: 0.986, holdClosed: true });
    assert(shown.cash === GROOM_REWARD, "a meter that already reads 99 pays the first morning");
    tick(shown, 0.05, { covered: 0.986, holdClosed: true });
    assert(shown.cash === GROOM_REWARD, "the same morning does not pay twice");
    shown.intro.groomed = true;
    shown.cash = 0;
    tick(shown, 0.05, { covered: 1, holdClosed: true });
    assert(shown.cash === 0, "spending a recovered reward does not grant it again");
    const emptyTill = freshState();
    emptyTill.intro = { done: false, groomed: true };
    emptyTill.groomReward = true;
    tick(emptyTill, 0.05, { covered: 1, holdClosed: true });
    assert(emptyTill.cash === GROOM_REWARD, "legacy saves with a missed reward are repaired once");
    const shortOf = freshState();
    tick(shortOf, 0.05, { covered: 0.984, holdClosed: true });
    assert(shortOf.cash === 0, "98 on the meter is not the reward yet");
    const stopped = freshState();
    stopped.phase = "open";
    stopped.dayLeft = 0.05;
    stopped.liftRepaired = true;
    stopped.liftRunning = true;
    tick(stopped, 0.2, { serve: false, rng: makeRng(8) });
    assert(stopped.phase === "groom" && !stopped.liftRunning, "a new morning stops the lift");
    const autoLift = freshState();
    autoLift.phase = "open";
    autoLift.dayLeft = 0.05;
    autoLift.liftRepaired = true;
    autoLift.liftAutostart = true;
    autoLift.liftRunning = true;
    tick(autoLift, 0.2, { serve: false, rng: makeRng(8) });
    assert(autoLift.liftRunning, "autostart leaves the lift running");
    const boxed = freshState();
    boxed.cash = 90;
    boxed.rack = [];
    boxed.pairs.ski1 = 0;
    buyPair(boxed, "ski1");
    assert(boxed.boxes.length === 1 && boxed.rack.length === 0, "an order arrives as a box");
    unpackOne(boxed);
    assert(boxed.boxes.length === 0 && rackCount(boxed, "ski") === 1, "unpacking puts the pair on the rack");
    const carted = freshState();
    carted.intro = { done: false };
    carted.cash = 1000;
    carted.rack = [];
    carted.pairs.ski1 = 0;
    placeOrder(carted, ["ski1", "ski1", "board1"]);
    assert(carted.boxes.length === 3, "each pair arrives in its own box");
    assert(carted.boxes[0].items.length === 1 && carted.boxes[0].items[0].color === carted.boxes[1].items[0].color, "identical skis share one color and one box each");
    placeBox(carted, carted.boxes[0].uid);
    assert(rackCount(carted, "ski") === 1 && carted.boxes.length === 2, "one press puts a single pair on the rack");
    placeBox(carted, carted.boxes[0].uid);
    assert(rackSlots(carted, "ski")[0] === 2 && rackSlots(carted, "ski")[1] === 0, "five of one model fill one rack cell");
    const lesson = freshState();
    lesson.intro = { done: false };
    lesson.cash = GROOM_REWARD;
    lesson.rack = [];
    lesson.pairs.ski1 = 0;
    for (let n = 0; n < TUTORIAL_NEED; n++) {
      buyPair(lesson, "ski1");
      buyPair(lesson, "board1");
    }
    assert(lesson.boxes.length === TUTORIAL_NEED * 2, "the first morning orders five skis and five boards");
    while (lesson.boxes.length) unpackOne(lesson);
    assert(rackCount(lesson, "ski") === 5 && rackCount(lesson, "board") === 5, "both racks fill from those boxes");
    assert(lesson.cash >= LIFT_REPAIR, "the till still covers the lift after the starter order");
    const starter = freshState();
    starter.cash = 1000;
    starter.intro = { done: false, served: 0 };
    starter.phase = "open";
    starter.dayClock = true;
    starter.dayDuration = DAY_OPEN;
    starter.dayLeft = DAY_OPEN;
    starter.spawnIn = 0;
    assert(dayPart(starter) === "morning", "short shift opens at the usual time");
    tick(starter, 0.1, { rng: () => 0.99 });
    assert(starter.queue[0] && starter.queue[0].gear === "ski1", "first tutorial guest requests stocked equipment");
    starter.boxes = [{ uid: 1, items: [{ id: "board1" }, { id: "board1" }] }];
    placeBox(starter, 1, true);
    placeBox(starter, 1, true);
    assert(starter.boxes.length === 0 && rackCount(starter, "board") === 2, "one unload moves the whole box exactly once");
    starter.dayLeft = 0.01;
    tick(starter, 0.05, { manualClose: true });
    assert(starter.day === 1 && starter.dayLeft === 0, "the manual shift waits for the player at closing time");
    starter.phase = "shut";
    sleepNight(starter);
    assert(starter.day === 2 && shiftLength(starter) === DAY_OPEN, "sleep opens the next day on the regular schedule");
    const closedShop = freshState();
    closedShop.phase = "groom";
    closedShop.dayLeft = 40;
    closedShop.spawnIn = 0;
    tick(closedShop, 8, { serve: true, rng: makeRng(11) });
    assert(closedShop.queue.length === 0, "no guests before the shop opens");
    const shopDay = freshState();
    shopDay.phase = "open";
    shopDay.day = 1;
    shopDay.dayLeft = 80;
    shopDay.liftRepaired = true;
    shopDay.liftRunning = true;
    shopDay.rack = [
      { id: "ski1", color: PAIR_COLORS[0], out: false },
      { id: "board1", color: PAIR_COLORS[1], out: false },
    ];
    shopDay.pairs.ski1 = 1;
    shopDay.pairs.board1 = 1;
    ensureModel(shopDay);
    const asked = {};
    for (let n = 0; n < 16; n++) {
      shopDay.queue = [];
      shopDay.spawnIn = 0;
      tick(shopDay, 0.05, { serve: false, rng: makeRng(20 + n) });
      shopDay.queue.forEach(function (g) { asked[g.gear] = (asked[g.gear] || 0) + 1; });
    }
    assert(asked.ski1 || asked.board1, "day one rents the first skis or snowboards");
    Object.keys(asked).forEach(function (id) {
      assert(id === "ski1" || id === "board1" || id === "ski2" || id === "board2", "day one stays on starter gear");
    });
    shopDay.queue = [];
    forceCustomer(shopDay, { kind: "gear", id: "ski1", color: PAIR_COLORS[0] });
    const withPass = serve(shopDay);
    const gearPrice = priceOf(shopDay, "gear", "ski1");
    const passPrice = priceOf(shopDay, "pass");
    assert(withPass.some(function (e) { return e.type === "sale" && e.amount === gearPrice + passPrice; }), "a rental also pays the lift pass");
    assert(shopDay.passes.length === 1 && shopDay.cash === gearPrice + passPrice, "the pass is fixed income on top of the gear");
    const broken = freshState();
    broken.phase = "open";
    broken.dayLeft = 40;
    forceCustomer(broken, { kind: "pass" });
    const noPass = serve(broken);
    assert(noPass.some(function (e) { return e.type === "refuse"; }), "a stopped lift sells no pass");
    assert(broken.cash === 0 && broken.passes.length === 0, "a stopped lift pays nothing");
    const opened = buyLift(freshState());
    assert(opened.some(function (e) { return e.type === "nope"; }), "later lifts stay closed until the first one is on");
    const rich = freshState();
    rich.earnedHere = 999999;
    assert(!canPrestige(rich), "money alone does not move you");

    assert(RESORTS[RESORTS.length - 1].slope > RESORTS[0].slope * 4, "later slope is much longer");
    const slow = freshState();
    const fast = freshState();
    fast.machine = 1;
    assert(groomDuration(fast, { drive: true, groomers: 0 }) < groomDuration(slow, { drive: true, groomers: 0 }) * 0.5, "modern groomer is faster");
    const crew = freshState();
    assert(
      groomDuration(crew, { drive: false, groomers: 2 }) < groomDuration(crew, { drive: true, groomers: 0 }),
      "hired groomers finish sooner"
    );
    assert(LIFTS[1].cost > pairCost(freshState(), "ski3"), "first lift costs more than sports skis");
    assert(LIFTS[3].cost > LIFTS[1].cost * 8, "later lifts are the long spend");
    assert(networkMult(1) / networkMult(0) < goalFor(1) / goalFor(0), "goal outgrows the bonus");
    assert(injuryRate(freshState(), 3) < injuryRate(Object.assign(freshState(), { resort: 3, lift: 2 }), 16) / 10, "big steep resort falls much more");
    assert(injuryRate(freshState(), 2) < 0.01, "tiny resort stays quiet");

    const moved = freshState();
    moved.day = goalFor(0) + 1;
    moved.earnedHere = 4000;
    moved.cash = 40000;
    moved.pairs.ski1 = 5;
    moved.lift = 2;
    const pev = prestige(moved);
    assert(moved.resort === 1, "prestige reaches Fuji");
    assert(moved.cash === 0, "the new resort starts with an empty till");
    const poor = freshState();
    poor.day = goalFor(0) + 1;
    poor.cash = MOVE_COST[0] - 1;
    prestige(poor);
    assert(poor.resort === 0, "Fuji stays locked without the price");
    assert(moved.shop === 1, "second place is already a counter");
    assert(moved.pairs.ski1 === 1 && moved.lift === 0, "stock and lift reset");
    assert(Math.abs(payoutMult(moved) - networkMult(1)) < 0.02, "bonus shown after the move");
    assert(pev.some(function (e) { return e.type === "upgrade"; }), "move announces the bonus");
    assert(RESORTS[1].fuji && !RESORTS[0].fuji, "Fuji only on the Japanese resort");
    assert(moved.phase === "groom" && moved.metersLeft === RESORTS[1].slope, "new resort starts closed on a longer slope");

    const run0 = simulate({ seed: 1, stopAtPrestige: true, seconds: 140 * 60 });
    const run0b = simulate({ seed: 2, stopAtPrestige: true, seconds: 140 * 60 });
    log.push("resort0 seed1 day " + run0.state.day + " / " + goalFor(0) + " in " + (run0.t / 60).toFixed(1) + " min");
    log.push("resort0 seed2 day " + run0b.state.day + " / " + goalFor(0) + " in " + (run0b.t / 60).toFixed(1) + " min");
    log.push(run0.buys.map(function (b) { return (b.t / 60).toFixed(1) + b.type + (b.id || ""); }).join(" "));
    assert(run0.done && run0.state.day > goalFor(0), "first resort progresses by days (" + run0.state.day + ")");
    assert(run0b.done && run0b.state.day > goalFor(0), "second seed also moves by days (" + run0b.state.day + ")");

    const mid = freshState();
    mid.resort = 1;
    mid.shop = 1;
    mid.phase = "groom";
    mid.metersLeft = RESORTS[1].slope;
    const run1 = simulate({ seed: 1, state: mid, stopAtPrestige: true, seconds: 280 * 60 });
    log.push("resort1 seed1 day " + run1.state.day + " / " + goalFor(1) + " in " + (run1.t / 60).toFixed(1) + " min");
    assert(run1.done && run1.state.day > goalFor(1), "second resort progresses by more days");
    assert(run1.t > run0.t * 1.12, "the next climb takes longer (" + (run1.t / 60).toFixed(1) + " vs " + (run0.t / 60).toFixed(1) + ")");

    const early = earnRate(freshState());
    const fuji = freshState();
    fuji.resort = 1;
    fuji.shop = 1;
    assert(earnRate(fuji) > early * 1.5, "the next resort starts faster");

    return { ok: errors.length === 0, errors: errors, log: log };
  }

  const api = {
    RESORTS: RESORTS,
    GEAR: GEAR,
    GEAR_LIST: GEAR_LIST,
    GEAR_OPEN_DAY: GEAR_OPEN_DAY,
    LIFTS: LIFTS,
    GROOM_REWARD: GROOM_REWARD,
    LIFT_REPAIR: LIFT_REPAIR,
    SHOPS: SHOPS,
    MACHINE: MACHINE,
    MACHINE_NEXT: MACHINE_NEXT,
    PAIR_COLORS: PAIR_COLORS,
    SLOPE_WIDTH: SLOPE_WIDTH,
    WIDE_SLOPE_LANES: WIDE_SLOPE_LANES,
    SLOPE_EXPANSION_COST: SLOPE_EXPANSION_COST,
    buySlopeExpansion: buySlopeExpansion,
    slopeLaneCount: slopeLaneCount,
    ACHIEVEMENTS: ACHIEVEMENTS,
    DAY_MINUTES: DAY_MINUTES,
    DAY_OPEN: DAY_OPEN,
    shiftLength: shiftLength,
    canCloseShift: canCloseShift,
    shiftPlan: shiftPlan,
    shiftProgress: shiftProgress,
    pairCostAt: pairCostAt,
    RENTAL_HOLD: RENTAL_HOLD,
    RENTAL_RUNS: RENTAL_RUNS,
    TUTORIAL_NEED: TUTORIAL_NEED,
    AUTOSTART_COST: AUTOSTART_COST,
    HELP_WINDOW: HELP_WINDOW,
    freshState: freshState,
    makeRng: makeRng,
    dayPart: dayPart,
    refuseFront: refuseFront,
    refuseReason: refuseReason,
    sleepNight: sleepNight,
    tick: tick,
    serve: serve,
    needText: needText,
    returnText: returnText,
    takeRackPair: takeRackPair,
    giveToGuest: giveToGuest,
    takePassCard: takePassCard,
    takeTill: takeTill,
    sendGuestsHome: sendGuestsHome,
    parkCounter: parkCounter,
    takeReturn: takeReturn,
    shelveHands: shelveHands,
    help: help,
    buyPair: buyPair,
    placeOrder: placeOrder,
    placeBox: placeBox,
    unpackOne: unpackOne,
    repairOrStart: repairOrStart,
    buyAutostart: buyAutostart,
    rackCount: rackCount,
    rackSlots: rackSlots,
    awardCups: awardCups,
    buyLift: buyLift,
    buyCarrier: buyCarrier,
    buyShop: buyShop,
    buyMachine: buyMachine,
    buyTune: buyTune,
    hire: hire,
    fire: fire,
    canPrestige: canPrestige,
    prestige: prestige,
    suggest: suggest,
    applyAction: applyAction,
    view: view,
    goalFor: goalFor,
    networkMult: networkMult,
    groomDuration: groomDuration,
    groomSpeed: groomSpeed,
    groomPct: groomPct,
    DAY_OPEN: DAY_OPEN,
    slopeReady: slopeReady,
    machineStats: machineStats,
    ensureModel: ensureModel,
    colorName: colorName,
    gearLockedText: gearLockedText,
    gearLater: gearLater,
    LATER_TEXT: LATER_TEXT,
    injuryRate: injuryRate,
    earnRate: earnRate,
    dailyWage: dailyWage,
    forceCustomer: forceCustomer,
    peopleOnSlope: peopleOnSlope,
    selfTest: selfTest,
    simulate: simulate,
  };

  return api;
});

if (typeof require !== "undefined" && require.main === module) {
  const r = module.exports.selfTest();
  console.log(r.log.join("\n"));
  if (!r.ok) {
    console.error(r.errors.join("\n"));
    process.exit(1);
  }
  console.log("self-test ok");
}
