/* Let it Snow — resort economy.
   Works in the browser (global Resort) and in Node (module.exports).
   No DOM. Grooming is real seconds: the counter stays shut until the
   slope is finished. Later resorts have a longer slope. */
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  root.Resort = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  const GOAL0 = 44000;
  const GOAL_GROW = 3.4;
  const MULT_STEP = 0.85;
  const DAY_OPEN = 165;
  const PASS_HOLD = 24;
  const LESSON = 20;
  const HELP_WINDOW = 8;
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
    { id: "ski1", cat: "ski", name: "Учебные лыжи", rent: 58, hold: 30, cost0: 90, growth: 1.42 },
    { id: "ski2", cat: "ski", name: "Трассовые лыжи", rent: 128, hold: 36, cost0: 520, growth: 1.4 },
    { id: "ski3", cat: "ski", name: "Спортивные лыжи", rent: 250, hold: 42, cost0: 2100, growth: 1.38 },
    { id: "board1", cat: "board", name: "Учебный сноуборд", rent: 74, hold: 30, cost0: 340, growth: 1.4 },
    { id: "board2", cat: "board", name: "Трассовый сноуборд", rent: 168, hold: 36, cost0: 1100, growth: 1.38 },
    { id: "board3", cat: "board", name: "Спортивный сноуборд", rent: 320, hold: 42, cost0: 4200, growth: 1.36 },
  ];
  const GEAR = {};
  GEAR_LIST.forEach(function (g) { GEAR[g.id] = g; });

  const LIFTS = [
    { name: "Верёвка", cap: 4, cost: 0 },
    { name: "Бугель", cap: 9, cost: 5600 },
    { name: "Кресло", cap: 16, cost: 21000 },
    { name: "Гондола", cap: 28, cost: 84000 },
    { name: "Скоростной", cap: 42, cost: 320000 },
  ];

  const SHOPS = [
    { name: "Окошко", bonus: 1 },
    { name: "Стойка", bonus: 1.07 },
    { name: "Прокат", bonus: 1.14 },
    { name: "Дом у склона", bonus: 1.2 },
  ];
  const SHOP_COST = [0, 520, 2400, 9800];

  const MACHINE = [
    { name: "Старый снегоход", speed: 4.2 },
    { name: "Современный ратрак", speed: 11.6 },
  ];
  const MACHINE_COST = 2400;

  const STAFF_CAP = { sellers: 3, trainers: 4, rescuers: 3, groomers: 3 };
  const ACHIEVEMENTS = [
    { id: "earn1", group: "earn", need: 8000, name: "Первая касса", text: "Заработать 8 000 ₽" },
    { id: "earn2", group: "earn", need: 80000, name: "Хороший сезон", text: "Заработать 80 000 ₽" },
    { id: "earn3", group: "earn", need: 400000, name: "Снежный магнат", text: "Заработать 400 000 ₽" },
    { id: "ski1", group: "skis", need: 4, name: "Стойка лыж", text: "Купить 4 пары лыж" },
    { id: "ski2", group: "skis", need: 16, name: "Прокат", text: "Купить 16 пар лыж" },
    { id: "ski3", group: "skis", need: 40, name: "Склад лыж", text: "Купить 40 пар лыж" },
    { id: "save1", group: "rescues", need: 1, name: "Первая помощь", text: "Спасти 1 человека" },
    { id: "save2", group: "rescues", need: 12, name: "Патруль", text: "Спасти 12 человек" },
    { id: "save3", group: "rescues", need: 40, name: "Служба склона", text: "Спасти 40 человек" },
  ];

  function goalFor(index) {
    return Math.round(GOAL0 * Math.pow(GOAL_GROW, index));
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
  function pairCost(state, id) {
    const g = GEAR[id];
    const own = state.pairs[id] || 0;
    return Math.round(g.cost0 * Math.pow(g.growth, own) * costScale(state));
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
    if (state.machine) return 0;
    return Math.round(MACHINE_COST * costScale(state));
  }
  function liftCap(state) {
    return LIFTS[state.lift].cap;
  }
  function slopeMeters(state) {
    return RESORTS[state.resort].slope;
  }
  function groomSpeed(state, o) {
    o = o || {};
    const g = o.groomers != null ? o.groomers : (state.groomersWorking || 0);
    const drive = !!o.drive;
    if (!drive && g <= 0) return 0;
    const base = MACHINE[state.machine] ? MACHINE[state.machine].speed : MACHINE[0].speed;
    return base * (1 + 0.42 * g);
  }
  function groomDuration(state, o) {
    const speed = groomSpeed(state, o || { drive: true, groomers: state.staff.groomers || 0 });
    if (speed <= 0) return Infinity;
    return slopeMeters(state) / speed;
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
    return Math.max(1.15, 4.6 / attract);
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
      dayLeft: DAY_OPEN,
      shop: 0,
      lift: 0,
      machine: 0,
      pairs: { ski1: 1, ski2: 0, ski3: 0, board1: 0, board2: 0, board3: 0 },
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
    const cap = LIFTS[lift].cap;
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
    GEAR_LIST.forEach(function (g) {
      const demand = ar * (w[g.id] || 0);
      const cap = (state.pairs[g.id] || 0) / g.hold;
      per += Math.min(demand, cap) * priceOf(state, "gear", g.id);
    });
    const passCap = LIFTS[lift].cap / PASS_HOLD;
    per += Math.min(ar * w.pass, passCap) * priceOf(state, "pass", null, lift);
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
      text: manual ? "Спасли! +" + amount + " ₽" : "Спасатели: +" + amount + " ₽",
      amount: amount,
      manual: !!manual,
    });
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
      name: requestName(req),
      wait: 24,
    });
  }

  function rollRequest(state, rng) {
    const w = weights(state.resort);
    let x = rng();
    const keys = Object.keys(w);
    for (let i = 0; i < keys.length; i++) {
      x -= w[keys[i]];
      if (x <= 0) {
        const k = keys[i];
        if (k === "pass") return { kind: "pass" };
        if (k === "trainer") return { kind: "trainer" };
        return { kind: "gear", id: k };
      }
    }
    return { kind: "pass" };
  }

  function refuseReason(state, guest) {
    if (guest.kind === "gear") {
      const own = state.pairs[guest.gear] || 0;
      const out = state.out[guest.gear] || 0;
      if (own <= 0) return "Таких нет в прокате";
      if (out >= own) return "Все пары на склоне";
      return "";
    }
    if (guest.kind === "pass") {
      if (state.passes.length >= liftCap(state)) return "Мест на подъёмнике нет";
      return "";
    }
    if ((state.staff.trainers || 0) <= 0) return "Тренера нет";
    if (state.lessons.length >= state.staff.trainers) return "Тренер занят";
    return "";
  }

  function serveFront(state, events) {
    if (!state.queue.length || state.phase !== "open") return false;
    const guest = state.queue[0];
    const why = refuseReason(state, guest);
    if (why) {
      state.queue.shift();
      events.push({ type: "refuse", text: why, name: guest.name });
      return false;
    }
    state.queue.shift();
    if (guest.kind === "gear") {
      const g = GEAR[guest.gear];
      state.out[guest.gear] = (state.out[guest.gear] || 0) + 1;
      state.rentals.push({ id: guest.gear, cat: g.cat, left: g.hold });
      const amount = pay(state, priceOf(state, "gear", guest.gear), events);
      events.push({ type: "sale", text: guest.name + " +" + amount + " ₽", amount: amount, kind: "gear" });
      return true;
    }
    if (guest.kind === "pass") {
      state.passes.push(PASS_HOLD);
      const amount = pay(state, priceOf(state, "pass"), events);
      events.push({ type: "sale", text: "Пропуск +" + amount + " ₽", amount: amount, kind: "pass" });
      return true;
    }
    state.lessons.push(LESSON);
    const amount = pay(state, priceOf(state, "trainer"), events);
    events.push({ type: "sale", text: "Тренер +" + amount + " ₽", amount: amount, kind: "trainer" });
    return true;
  }

  function startMorning(state, events, first) {
    if (!first) state.day += 1;
    state.phase = "groom";
    state.metersLeft = slopeMeters(state);
    state.queue = [];
    state.injuries = [];
    const wage = dailyWage(state);
    let working = 0;
    const hired = state.staff.groomers || 0;
    for (let i = 0; i < hired; i++) {
      if (state.cash >= wage) {
        state.cash -= wage;
        working += 1;
      }
    }
    state.groomersWorking = working;
    state.wageDue = wage;
    if (events) {
      events.push({
        type: "morning",
        text: working
          ? "Утро. Ратракчики готовят склон (" + working + " × " + wage + " ₽)."
          : "Утро. Касса закрыта, пока склон не готов.",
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
    state.spawnIn = 2.4;
    events.push({ type: "open", text: "Склон готов. Касса открыта." });
  }

  function tick(state, dt, opts) {
    opts = opts || {};
    const rng = opts.rng || Math.random;
    const events = [];
    if (!(dt > 0)) return events;
    state.time += dt;

    for (let i = state.rentals.length - 1; i >= 0; i--) {
      state.rentals[i].left -= dt;
      if (state.rentals[i].left <= 0) {
        const r = state.rentals.splice(i, 1)[0];
        state.out[r.id] = Math.max(0, (state.out[r.id] || 0) - 1);
        events.push({
          type: "return",
          text: r.cat === "board" ? "Сноуборд вернулся" : "Лыжи вернулись",
          id: r.id,
        });
      }
    }
    for (let i = state.passes.length - 1; i >= 0; i--) {
      state.passes[i] -= dt;
      if (state.passes[i] <= 0) state.passes.splice(i, 1);
    }
    for (let i = state.lessons.length - 1; i >= 0; i--) {
      state.lessons[i] -= dt;
      if (state.lessons[i] <= 0) state.lessons.splice(i, 1);
    }

    if (state.phase === "groom") {
      const working = !!opts.drive || (state.groomersWorking || 0) > 0;
      if (working) {
        state.metersLeft -= groomSpeed(state, {
          drive: !!opts.drive,
          groomers: state.groomersWorking || 0,
        }) * dt;
        if (state.metersLeft <= 0) openCounter(state, events);
      }
      return events;
    }

    for (let i = state.injuries.length - 1; i >= 0; i--) {
      state.injuries[i].left -= dt;
      if (state.injuries[i].left <= 0) state.injuries.splice(i, 1);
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
      state.injuries.push({
        id: state.nextId++,
        left: HELP_WINDOW,
        x: 0.18 + rng() * 0.64,
      });
      events.push({ type: "injury", text: "На склоне кто-то упал" });
    }

    state.dayLeft -= dt;
    if (state.dayLeft <= 0) {
      startMorning(state, events, false);
      return events;
    }

    state.spawnIn -= dt;
    if (state.spawnIn <= 0) {
      if (state.queue.length < 4) pushCustomer(state, rollRequest(state, rng));
      state.spawnIn = arrivalInterval(state) * (0.78 + rng() * 0.44);
    }

    for (let i = state.queue.length - 1; i >= 0; i--) {
      state.queue[i].wait -= dt;
      if (state.queue[i].wait <= 0) {
        state.queue.splice(i, 1);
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
    const g = GEAR[id];
    if (!g) return events;
    const own = state.pairs[id] || 0;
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
    state.pairs[id] = own + 1;
    if (g.cat === "ski") state.skisBought += 1;
    checkAchievements(state, events);
    events.push(upgradeEvent(g.name + " · пара на стойке"));
    return events;
  }

  function buyLift(state) {
    const events = [];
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
    events.push(upgradeEvent(LIFTS[state.lift].name + " работает"));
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

  function buyMachine(state) {
    const events = [];
    if (state.machine >= 1) {
      events.push({ type: "nope", text: "Ратрак уже современный" });
      return events;
    }
    const cost = machineCost(state);
    if (state.cash < cost) {
      events.push({ type: "nope", text: "На ратрак не хватает" });
      return events;
    }
    state.cash -= cost;
    state.machine = 1;
    events.push(upgradeEvent("Современный ратрак на ходу"));
    return events;
  }

  function hire(state, job) {
    const events = [];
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
    state.cash -= cost;
    state.staff[job] += 1;
    if (job === "groomers" && state.phase === "groom") {
      const wage = dailyWage(state);
      if (state.cash >= wage) {
        state.cash -= wage;
        state.groomersWorking = (state.groomersWorking || 0) + 1;
      }
    }
    const names = {
      sellers: "Продавец за стойкой",
      trainers: "Тренер вышел на склон",
      rescuers: "Спасатель на снегоходе",
      groomers: "Ратракчик выходит каждое утро · " + dailyWage(state) + " ₽/день",
    };
    events.push(upgradeEvent(names[job]));
    return events;
  }

  function fire(state, job) {
    const events = [];
    if (!state.staff[job]) return events;
    state.staff[job] -= 1;
    if (job === "groomers") {
      state.groomersWorking = Math.min(state.groomersWorking || 0, state.staff.groomers);
    }
    events.push({ type: "upgrade", text: "Смена снята" });
    return events;
  }

  function canPrestige(state) {
    return state.resort < RESORTS.length - 1 && state.earnedHere >= goalFor(state.resort);
  }

  function prestige(state) {
    const events = [];
    if (!canPrestige(state)) {
      events.push({ type: "nope", text: "Рано переезжать" });
      return events;
    }
    const next = state.resort + 1;
    const keep = {
      earned: state.earned,
      rep: state.rep,
      skisBought: state.skisBought,
      rescues: state.rescues,
      ach: state.ach,
      nextId: state.nextId,
    };
    const blank = freshState();
    Object.keys(blank).forEach(function (k) { state[k] = blank[k]; });
    state.earned = keep.earned;
    state.rep = keep.rep;
    state.skisBought = keep.skisBought;
    state.rescues = keep.rescues;
    state.ach = keep.ach;
    state.nextId = keep.nextId;
    state.resort = next;
    state.shop = next >= 1 ? 1 : 0;
    state.day = 1;
    state.metersLeft = slopeMeters(state);
    state.phase = "groom";
    state.groomersWorking = 0;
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
    if (action.type === "pair") return buyPair(state, action.id);
    if (action.type === "lift") return buyLift(state);
    if (action.type === "shop") return buyShop(state);
    if (action.type === "machine") return buyMachine(state);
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
      const own = state.pairs[g.id] || 0;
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
    if (state.lift < LIFTS.length - 1) {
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
    if (state.machine < 1) {
      const g0 = groomDuration(state, { drive: true, groomers: state.staff.groomers || 0 });
      const saved = state.machine;
      state.machine = 1;
      const g1 = groomDuration(state, { drive: true, groomers: state.staff.groomers || 0 });
      state.machine = saved;
      const day = DAY_OPEN + g0;
      const extra = earnRate(state) * Math.max(0, g0 - g1) / day;
      const cost = machineCost(state);
      if (extra > 0.01) consider(cost / extra, { type: "machine" }, cost);
    }
    if ((state.staff.trainers || 0) < STAFF_CAP.trainers) {
      const cost = hireCost(state, "trainers");
      const saved = state.staff.trainers;
      state.staff.trainers += 1;
      const next = earnRate(state);
      state.staff.trainers = saved;
      const extra = next - earnRate(state);
      if (extra > 0.02) consider(cost / extra, { type: "hire", job: "trainers" }, cost);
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
    if ((state.staff.sellers || 0) < 1 && state.earnedHere > 2400) {
      const cost = hireCost(state, "sellers");
      if (state.cash >= cost + 200) return { type: "hire", job: "sellers" };
    }
    if (state.machine < 1 && state.earnedHere > 4200 * costScale(state) && state.cash >= machineCost(state) + 250) {
      return { type: "machine" };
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
    return { state: state, t: t, buys: buys, done: canPrestige(state) || state.earnedHere >= goalFor(state.resort) };
  }

  function view(state) {
    const goal = goalFor(state.resort);
    const nextIndex = Math.min(RESORTS.length - 1, state.resort + 1);
    const dur = groomDuration(state, {
      drive: true,
      groomers: state.groomersWorking || state.staff.groomers || 0,
    });
    const gear = GEAR_LIST.map(function (g) {
      return {
        id: g.id,
        cat: g.cat,
        name: g.name,
        own: state.pairs[g.id] || 0,
        out: state.out[g.id] || 0,
        rent: priceOf(state, "gear", g.id),
        cost: pairCost(state, g.id),
        cap: PAIR_CAP,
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
      liftCost: nextLiftCost(state),
      nextLift: state.lift < LIFTS.length - 1 ? LIFTS[state.lift + 1] : null,
      machine: MACHINE[state.machine],
      machineLevel: state.machine,
      machineCost: machineCost(state),
      wage: dailyWage(state),
      gear: gear,
      passPrice: priceOf(state, "pass"),
      trainerPrice: priceOf(state, "trainer"),
      slope: slopeMeters(state),
      groomSeconds: dur,
      speed: groomSpeed(state, { drive: true, groomers: state.staff.groomers || 0 }),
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
    tick(open, 31, { serve: false, rng: makeRng(3) });
    assert(open.out.ski1 === 0, "return frees the pair");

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
    moved.earnedHere = goalFor(0);
    moved.cash = 4000;
    moved.pairs.ski1 = 5;
    moved.lift = 2;
    const pev = prestige(moved);
    assert(moved.resort === 1, "prestige reaches Fuji");
    assert(moved.shop === 1, "second place is already a counter");
    assert(moved.pairs.ski1 === 1 && moved.lift === 0, "stock and lift reset");
    assert(Math.abs(payoutMult(moved) - networkMult(1)) < 0.02, "bonus shown after the move");
    assert(pev.some(function (e) { return e.type === "upgrade"; }), "move announces the bonus");
    assert(RESORTS[1].fuji && !RESORTS[0].fuji, "Fuji only on the Japanese resort");
    assert(moved.phase === "groom" && moved.metersLeft === RESORTS[1].slope, "new resort starts closed on a longer slope");

    const run0 = simulate({ seed: 1, stopAtPrestige: true, seconds: 70 * 60 });
    const run0b = simulate({ seed: 2, stopAtPrestige: true, seconds: 70 * 60 });
    log.push("resort0 seed1 " + (run0.t / 60).toFixed(2) + " min buys " + run0.buys.length + " earned " + Math.round(run0.state.earnedHere));
    log.push("resort0 seed2 " + (run0b.t / 60).toFixed(2) + " min buys " + run0b.buys.length);
    log.push(run0.buys.map(function (b) { return (b.t / 60).toFixed(1) + b.type + (b.id || ""); }).join(" "));
    assert(run0.done, "seed 1 reaches the first move");
    assert(run0.t >= 24 * 60 && run0.t <= 38 * 60, "first move is about 30 min (" + (run0.t / 60).toFixed(1) + ")");
    assert(run0b.t >= 22 * 60 && run0b.t <= 40 * 60, "second seed stays near 30 min (" + (run0b.t / 60).toFixed(1) + ")");

    const mid = freshState();
    mid.resort = 1;
    mid.shop = 1;
    mid.phase = "groom";
    mid.metersLeft = RESORTS[1].slope;
    const run1 = simulate({ seed: 1, state: mid, stopAtPrestige: true, seconds: 120 * 60 });
    log.push("resort1 seed1 " + (run1.t / 60).toFixed(2) + " min earned " + Math.round(run1.state.earnedHere) + " / " + goalFor(1));
    assert(run1.done, "second resort can be finished");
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
    LIFTS: LIFTS,
    SHOPS: SHOPS,
    MACHINE: MACHINE,
    MACHINE_COST: MACHINE_COST,
    ACHIEVEMENTS: ACHIEVEMENTS,
    DAY_OPEN: DAY_OPEN,
    HELP_WINDOW: HELP_WINDOW,
    freshState: freshState,
    makeRng: makeRng,
    tick: tick,
    serve: serve,
    help: help,
    buyPair: buyPair,
    buyLift: buyLift,
    buyShop: buyShop,
    buyMachine: buyMachine,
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
