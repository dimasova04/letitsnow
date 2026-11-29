/* Let it Snow — first-person 3D shop and slope. */
(function () {
  "use strict";

  function clamp01(value) {
    return Math.max(0, Math.min(1, value));
  }
  function sleepNight(sleepT) {
    if (typeof sleepT !== "number") return 0;
    const t = clamp01(sleepT);
    return t === 0 || t === 1 ? 0 : Math.sin(Math.PI * t);
  }
  function snowfallIntensity(timeSeconds) {
    const phase = ((timeSeconds % 96) + 96) % 96;
    if (phase >= 28) return 0;
    if (phase < 4) return phase / 4;
    if (phase > 24) return (28 - phase) / 4;
    return 1;
  }
  function riderBodyYaw(id) {
    return /^board/.test(id || "") ? Math.PI / 2 : 0;
  }
  function shaibaLoopPose(distance) {
    const straight = 58;
    const radius = 0.6;
    const arc = Math.PI * radius;
    const perimeter = straight * 2 + arc * 2;
    let d = ((distance % perimeter) + perimeter) % perimeter;
    if (d > perimeter - 1e-9) d = 0;
    if (d < straight) return { x: 17.4, z: -12 - d };
    d -= straight;
    if (d < arc) {
      const a = d / radius;
      return { x: 18 - radius * Math.cos(a), z: -70 - radius * Math.sin(a) };
    }
    d -= arc;
    if (Math.abs(d - straight) < 1e-9) d = straight;
    if (d < straight) return { x: 18.6, z: -70 + d };
    d -= straight;
    const a = d / radius;
    return { x: 18 + radius * Math.cos(a), z: -12 + radius * Math.sin(a) };
  }
  function shaibaCableOffset(z) {
    const stops = [{ z: -12, h: 4.5 }, { z: -32, h: 6.3 }, { z: -52, h: 6.3 }, { z: -70, h: 6.3 }];
    if (z >= stops[0].z) return stops[0].h;
    if (z <= stops[stops.length - 1].z) return stops[stops.length - 1].h;
    for (let i = 0; i < stops.length - 1; i++) {
      const a = stops[i];
      const b = stops[i + 1];
      if (z <= a.z && z >= b.z) {
        const t = (a.z - z) / (a.z - b.z);
        return a.h + (b.h - a.h) * t;
      }
    }
    return stops[stops.length - 1].h;
  }
  function serpentineX(baseX, z, seed, width) {
    const amplitude = Math.max(0, (typeof width === "number" ? width : 2.2) / 2 - 0.35);
    return baseX + Math.sin(z * 0.22 + (seed || 0)) * amplitude;
  }
  function liftGuestX(baseX, z) {
    const entry = clamp01((-z - 52) / 2);
    return baseX + (17.4 - baseX) * entry;
  }
  function liftTowVisible(phase, z) {
    return phase === "up" && z <= -52 && z >= -110;
  }
  function stockCounts(values) {
    if (!Array.isArray(values) || values.length < 5) return null;
    return values.slice(0, 5).map(function (value) {
      const n = Number(value);
      return Number.isFinite(n) ? Math.max(0, Math.floor(n)) : 0;
    });
  }

  function create(canvas) {
    const THREE = window.THREE;
    if (!THREE || !canvas) return null;

    const renderer = new THREE.WebGLRenderer({ canvas: canvas, antialias: true, alpha: false });
    renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.28;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x8ecaf0);
    scene.fog = new THREE.Fog(0xc5e4f6, 22, 78);

    const camera = new THREE.PerspectiveCamera(52, 16 / 9, 0.08, 120);
    const clock = { t: 0, name: "" };
    // Следящая камера поездки (opts.drive) и плавность ковша (drive.bladeDown).
    const chasePos = new THREE.Vector3();
    let chaseInit = false;
    let bladeT = 0;
    // Шкала раскатки #groom-meter: механика шлёт opts.groomPct, графика
    // только рисует шкалу (SYNC.md, «Поездка на ратраке»).
    const gmEl = typeof document !== "undefined" ? document.getElementById("groom-meter") : null;
    const gmFill = typeof document !== "undefined" ? document.getElementById("groom-fill") : null;
    const gmPct = typeof document !== "undefined" ? document.getElementById("groom-pct") : null;

    const wood = woodTexture("#c49a6c", "#6a3e24", "#e7c39a");
    const woodDark = woodTexture("#7a4a2c", "#3e2416", "#c48a55");
    const snow = snowTexture();

    function mat(color, extra) {
      const o = extra || {};
      return new THREE.MeshStandardMaterial(Object.assign({
        color: color,
        roughness: 0.78,
        metalness: 0.02,
      }, o));
    }

    const floorMat = mat(0xffffff, { map: wood, roughness: 0.62 });
    const wallMat = mat(0xffffff, { map: woodDark, roughness: 0.7 });
    const counterMat = mat(0xffffff, { map: wood, roughness: 0.5 });
    const snowMat = mat(0xffffff, { map: snow, roughness: 0.92 });
    // Склон — отдельным материалом: до открытия проката серый (снег не
    // подготовлен), белеет в фазе open (SYNC.md, «Поездка на ратраке»).
    const slopeMat = mat(0xffffff, { map: snow, roughness: 0.97 });
    const slopeGrey = new THREE.Color(0x8e99a6);
    const slopeWhite = new THREE.Color(0xffffff);
    const pineMat = mat(0x1f4d34, { roughness: 0.9 });
    const rockMat = mat(0xd7e4ee, { roughness: 0.85 });

    const sun = new THREE.DirectionalLight(0xfff6e4, 3.2);
    sun.position.set(-8, 14, -6);
    sun.castShadow = true;
    sun.shadow.mapSize.set(1024, 1024);
    sun.shadow.camera.near = 1;
    sun.shadow.camera.far = 40;
    sun.shadow.camera.left = -12;
    sun.shadow.camera.right = 12;
    sun.shadow.camera.top = 12;
    sun.shadow.camera.bottom = -12;
    scene.add(sun);
    const hemi = new THREE.HemisphereLight(0xd7eeff, 0xc4a574, 1.15);
    scene.add(hemi);

    const lampA = new THREE.PointLight(0xffb15a, 46, 9, 2);
    lampA.position.set(-1.4, 2.55, 3.2);
    scene.add(lampA);
    const lampB = new THREE.PointLight(0xffc98a, 36, 8, 2);
    lampB.position.set(1.8, 2.5, 2.2);
    scene.add(lampB);

    // Day cycle: mechanics sends opts.dayT (0..1 of the open day, see
    // SYNC.md); groom phase is dawn. Sun, lamps, sky and fog follow it.
    const skyDay = 0x8ecaf0, skyLow = 0xf6b37a;
    const fogDay = 0xc5e4f6, fogLow = 0xf0c39a;
    const sunNoon = 0xfff6e4, sunWarm = 0xffb37a;
    const colA = new THREE.Color(), colB = new THREE.Color();
    const nightSky = new THREE.Group();
    const starPositions = new Float32Array(180 * 3);
    for (let i = 0; i < 180; i++) {
      const a = i * 2.399963;
      const r = 90 + (i % 17) * 7;
      starPositions[i * 3] = Math.cos(a) * r;
      starPositions[i * 3 + 1] = 45 + (i % 29) * 4.2;
      starPositions[i * 3 + 2] = -210 - Math.sin(a) * 55;
    }
    const starGeo = new THREE.BufferGeometry();
    starGeo.setAttribute("position", new THREE.BufferAttribute(starPositions, 3));
    const starMat = new THREE.PointsMaterial({
      color: 0xdbe9ff, size: 0.72, transparent: true, opacity: 0,
      depthWrite: false, fog: false,
    });
    nightSky.add(new THREE.Points(starGeo, starMat));
    const moonMat = new THREE.MeshBasicMaterial({
      color: 0xdde9ff, transparent: true, opacity: 0, fog: false,
    });
    const moon = new THREE.Mesh(new THREE.SphereGeometry(3.2, 24, 16), moonMat);
    moon.position.set(-60, 85, -180);
    nightSky.add(moon);
    nightSky.visible = false;
    scene.add(nightSky);

    function applyDay(opts) {
      const t = opts.phase === "groom"
        ? 0
        : (typeof opts.dayT === "number" ? Math.max(0, Math.min(1, opts.dayT)) : 0.3);
      const night = sleepNight(opts.sleepT);
      const up = Math.sin(Math.PI * (0.06 + 0.88 * t)); // sun height 0..1..0
      const a = 0.28 + (Math.PI - 0.56) * t;
      sun.position.set(Math.cos(a) * 22, 1.5 + up * 14, -9);
      sun.intensity = (0.9 + 2.4 * up) * (1 - night) + 0.08 * night;
      sun.color.copy(colA.set(sunNoon).lerp(colB.set(sunWarm), 1 - up)).lerp(colB.set(0x9ebcff), night);
      hemi.intensity = (0.5 + 0.75 * up) * (1 - night) + 0.18 * night;
      const glow = t < 0.7 ? 0 : (t - 0.7) / 0.3; // lamps fade in near dusk
      lampA.intensity = 46 * (0.2 + glow) * (1 - night) + 46 * night;
      lampB.intensity = 36 * (0.2 + glow) * (1 - night) + 36 * night;
      scene.background.copy(colA.set(skyDay).lerp(colB.set(skyLow), 1 - up)).lerp(colB.set(0x071426), night);
      scene.fog.color.copy(colA.set(fogDay).lerp(colB.set(fogLow), 1 - up)).lerp(colB.set(0x14253b), night);
      nightSky.visible = night > 0.01;
      starMat.opacity = night;
      moonMat.opacity = night;
    }

    const fallbackGround = new THREE.Group();
    const fallbackShop = new THREE.Group();
    const fallbackPeaks = new THREE.Group();
    const fallbackPines = new THREE.Group();
    const fallbackRacks = new THREE.Group();
    const fallbackPorch = new THREE.Group();
    const fallbackTable = new THREE.Group();
    scene.add(fallbackGround, fallbackShop, fallbackPeaks, fallbackPines, fallbackRacks, fallbackPorch, fallbackTable);
    let meshParent = fallbackGround;

    // Yard snow only. The hill itself is terrain.glb; this pad stops at the
    // terrain's near edge (world z ≈ −14) so it cannot lie over the slope.
    const slopePad = addBox(0, -0.02, 4, 56, 0.08, 36, slopeMat, false);
    meshParent = fallbackShop;
    addBox(0, 0.02, 3.1, 7.2, 0.06, 6.2, floorMat, true);

    // Walls with a big front window facing the slope.
    addBox(0, 2.85, 3.1, 7.4, 0.16, 6.4, wallMat, true);
    addBox(-3.55, 1.5, 3.1, 0.18, 3, 6.2, wallMat, true);
    addBox(3.55, 1.5, 3.1, 0.18, 3, 6.2, wallMat, true);
    addBox(0, 1.5, 6.15, 7.2, 3, 0.18, wallMat, true);
    // Подоконник с проёмом двери по центру (x -0.78..0.78). Остальная стена та же.
    addBox(-2.19, 0.42, 0.05, 2.82, 0.84, 0.16, wallMat, true);
    addBox(2.19, 0.42, 0.05, 2.82, 0.84, 0.16, wallMat, true);
    addBox(0, 2.72, 0.05, 7.2, 0.56, 0.16, wallMat, true);
    addBox(-2.85, 1.65, 0.05, 1.15, 1.7, 0.16, wallMat, true);
    addBox(2.85, 1.65, 0.05, 1.15, 1.7, 0.16, wallMat, true);
    mullion(0, 1.65, 0.08, 0.06, 1.62, 0.08);
    mullion(-1.1, 1.65, 0.08, 0.05, 1.62, 0.08);
    mullion(1.1, 1.65, 0.08, 0.05, 1.62, 0.08);
    mullion(-1.49, 1.65, 0.08, 1.42, 0.06, 0.08);
    mullion(1.49, 1.65, 0.08, 1.42, 0.06, 0.08);
    meshParent = fallbackPorch;
    // Крыльцо перед этой дверью: настил и коробка проёма, без нового света.
    // Те же размеры несёт shop.glb (узлы porch_*), дубли не показываем.
    addBox(0, 0.08, -0.85, 2.5, 0.12, 1.7, counterMat, true);
    addBox(-0.86, 1.15, -0.12, 0.14, 2.3, 0.16, wallMat, true);
    addBox(0.86, 1.15, -0.12, 0.14, 2.3, 0.16, wallMat, true);
    addBox(0, 2.22, -0.12, 1.86, 0.14, 0.16, wallMat, true);
    meshParent = scene;

    meshParent = fallbackShop;
    for (let i = -3; i <= 3; i++) {
      addBox(i * 1.05, 2.78, 3.1, 0.12, 0.16, 6.2, mat(0x5c3824), false);
    }

    // Counter, close to the camera. Her shop.glb brings its own counter.
    const counter = addBox(0, 0.92, 4.35, 4.6, 0.1, 0.85, counterMat, true);
    addBox(0, 0.48, 4.55, 4.5, 0.8, 0.12, wallMat, true);
    counter.name = "counter";

    const sign = signMesh("Прокат");
    sign.position.set(0, 1.12, 3.95);
    fallbackShop.add(sign);

    bulb(-1.4, 2.45, 3.2);
    bulb(1.8, 2.4, 2.2);
    meshParent = scene;

    // Declared before skiRack/boardStand. Those run during setup and call
    // makeSki/makeBoard, which are hoisted, but this const is not.
    const SKI_SKINS = {
      ski1: { length: 1.2, width: 0.09, stripe: true, edges: false, rough: 0.42 },
      ski2: { length: 1.38, width: 0.075, stripe: true, edges: true, rough: 0.32 },
      ski3: { length: 1.52, width: 0.062, stripe: false, edges: true, rough: 0.22 },
      board1: { length: 0.95, width: 0.24, stripe: false, edges: false, rough: 0.45, board: true },
      board2: { length: 1.05, width: 0.26, stripe: true, edges: false, rough: 0.35, board: true },
      board3: { length: 1.12, width: 0.27, stripe: false, edges: true, rough: 0.25, board: true },
    };

    meshParent = fallbackRacks;
    skiRack(-3.15, 1.15, 2.4);
    boardStand(3.15, 4.55);
    helmetShelves(3.2, 2.15);
    benchPerson(-2.15, 2.55);
    rackPerson(-2.55, 1.55);
    meshParent = scene;

    // Стол для коробок с заказами (SYNC.md «Обучение»): у общей лыжной
    // стойки. Координаты — из контракта; механика шлёт те же x/z в opts.boxes.
    // Полноценный стол — order_table.glb; это процедурный фолбэк (дубль).
    const TABLE_POS = { x: -1.55, z: 2.35 };
    meshParent = fallbackTable;
    addBox(TABLE_POS.x, 0.36, TABLE_POS.z, 0.9, 0.72, 0.5, mat(0x4a2c1c), true);
    addBox(TABLE_POS.x, 0.75, TABLE_POS.z, 1.0, 0.06, 0.6, counterMat, true);
    meshParent = scene;

    // Процедурный компьютер и полки — фолбэк, пока нет rest_room.glb.
    const fallbackComputer = new THREE.Group();
    scene.add(fallbackComputer);
    meshParent = fallbackComputer;
    // Компьютер вместо планшета (SYNC.md «Обучение»): столик у задней стены
    // в той точке, где механика ловит E/Tab. Заказы и найм — только здесь.
    (function computerDesk() {
      const x = -2.15, z = 5.85;
      addBox(x, 0.36, z, 0.8, 0.72, 0.44, wallMat, true);
      addBox(x, 0.75, z, 0.9, 0.06, 0.5, counterMat, true);
      const stand = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.14, 0.06), mat(0x22262c));
      stand.position.set(x, 0.85, z - 0.05);
      fallbackComputer.add(stand);
      const screen = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.32, 0.03), mat(0x10161d, { roughness: 0.35 }));
      screen.position.set(x, 1.08, z - 0.07);
      screen.rotation.x = -0.1;
      fallbackComputer.add(screen);
      const glow = new THREE.Mesh(
        new THREE.BoxGeometry(0.46, 0.26, 0.006),
        mat(0x9fd6ff, { emissive: 0x9fd6ff, emissiveIntensity: 0.85, roughness: 0.4 })
      );
      glow.position.set(x, 1.08, z - 0.052);
      glow.rotation.x = -0.1;
      fallbackComputer.add(glow);
      addBox(x, 0.79, z - 0.24, 0.36, 0.02, 0.15, mat(0x22262c), false);
    })();

    // Полки наград (SYNC.md «Обучение»): кубки двух видов из opts.awards
    // { ski, board } — до отдельной комнаты отдыха висят над компьютером.
    const AWARD_POS = { x: -2.15, z: 5.9 };
    addBox(AWARD_POS.x, 1.55, AWARD_POS.z, 1.1, 0.05, 0.26, mat(0x5c3a2c), true);
    addBox(AWARD_POS.x, 2.05, AWARD_POS.z, 1.1, 0.05, 0.26, mat(0x5c3a2c), true);
    meshParent = scene;
    const awardSki = [], awardBoard = [];
    function makeCup(board) {
      const g = new THREE.Group();
      const gold = mat(0xd9a441, { roughness: 0.28, metalness: 0.85 });
      const base = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.03, 0.1), gold);
      base.position.y = 0.015;
      const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.022, 0.07, 10), gold);
      stem.position.y = 0.065;
      const bowl = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.03, 0.1, 12), gold);
      bowl.position.y = 0.15;
      const mark = new THREE.Mesh(
        new THREE.BoxGeometry(board ? 0.05 : 0.014, board ? 0.05 : 0.15, 0.006),
        mat(board ? 0x22262c : 0xf4f0e6, { roughness: 0.4 })
      );
      mark.position.set(0, board ? 0.1 : 0.17, 0.05);
      g.add(base, stem, bowl, mark);
      g.traverse(function (o) { o.castShadow = true; });
      g.visible = false;
      scene.add(g);
      return g;
    }
    for (let i = 0; i < 3; i++) {
      const c = makeCup(false);
      c.position.set(AWARD_POS.x - 0.34 + i * 0.34, 1.575, AWARD_POS.z);
      awardSki.push(c);
      const b = makeCup(true);
      b.position.set(AWARD_POS.x - 0.34 + i * 0.34, 2.075, AWARD_POS.z);
      awardBoard.push(b);
    }

    // Табло стоек: реальные числа присылает механика (SYNC.md:
    // «Уточнение стойки лыж» — opts.rackStock, «Сноуборды» — opts.boardRackStock).
    const rackPanel = makeStockPanel("В НАЛИЧИИ: 6 ПАР");
    rackPanel.position.set(-3.15, 2.25, 2.4);
    rackPanel.rotation.y = Math.PI / 2; // текстом в зал (+x)
    scene.add(rackPanel);
    const boardPanel = makeStockPanel("СНОУБОРДОВ: 3");
    boardPanel.position.set(3.15, 1.8, 4.55);
    scene.add(boardPanel);

    const guest = makePerson(0xc4473a, false);
    guest.position.set(0.35, 0, 3.15);
    guest.rotation.y = Math.PI;
    guest.userData.kind = "guest";
    guest.visible = false;
    scene.add(guest);

    // Exterior fallback until Kimi's GLBs arrive. Her terrain replaces the cones.
    meshParent = fallbackPeaks;
    mountain(-10, -42, 16, 9);
    mountain(2, -48, 22, 12);
    mountain(16, -40, 14, 8);
    meshParent = fallbackPines;
    fallbackPines.visible = false;
    meshParent = scene;

    const lift = new THREE.Group();
    lift.userData.kind = "lift";
    tower(lift, 1.6, -7);
    tower(lift, 1.6, -26);
    const cable = new THREE.Mesh(
      new THREE.BoxGeometry(0.04, 0.04, 20),
      mat(0x2a3138, { metalness: 0.4, roughness: 0.4 })
    );
    cable.position.set(1.6, 2.15, -16);
    lift.add(cable);
    // Стартовый подъёмник — одноместная шайба (SYNC.md): диск на шесте,
    // гость стоит на снегу. Кресла — только у более позднего уровня.
    const liftPlatters = [];
    for (let i = 0; i < 6; i++) liftPlatters.push(platter(lift, 1.6, -8 - i * 3.1));
    scene.add(lift);
    lift.visible = false;

    // Машины: 5 уровней прогрессии (SYNC.md). GLB-модели из
    // assets/machines/machine_0..4.glb (нос на -Z, pivot на земле) грузятся
    // асинхронно. Пока модель не приехала или loader недоступен — процедурный
    // фолбэк. Старое булево opts.machine продолжает работать без machineLevel.
    const machineAnchor = new THREE.Group();
    machineAnchor.position.set(-5.4, 0, -1.1);
    machineAnchor.rotation.y = -Math.PI / 2;
    scene.add(machineAnchor);
    // Rider sits on the snowmobile seat (anchor -X is the nose). Hidden until seated.
    const driver = new THREE.Group();
    driver.visible = false;
    driver.position.set(0.22, 0.06, 0);
    driver.rotation.y = -Math.PI / 2;
    machineAnchor.add(driver);
    function sitOnSeat(fig) {
      fig.traverse(function (o) {
        if (!o.name) return;
        const side = o.name.indexOf(".001") >= 0 ? 1 : -1;
        if (o.name === "leg" || o.name === "leg.001") {
          o.rotation.set(-Math.PI / 2, 0, 0);
          o.position.set(side * 0.106, 0.7, 0.36);
        } else if (o.name === "boot" || o.name === "boot.001") {
          o.rotation.set(-0.3, 0, 0);
          o.position.set(side * 0.106, 0.64, 0.7);
        } else if (o.name === "arm" || o.name === "arm.001") {
          o.rotation.set(1.05, 0, side * -0.2);
          o.position.set(side * 0.26, 0.98, 0.2);
        } else if (o.name === "glove" || o.name === "glove.001") {
          o.position.set(side * 0.2, 0.86, 0.46);
        }
      });
    }

    const sled = snowmobile();
    machineAnchor.add(sled);

    // Современный ратрак: replaces the old sled after the machine upgrade.
    const groomer = groomerMachine();
    groomer.visible = false;
    machineAnchor.add(groomer);
    const fbBlade = groomer.userData.blade; // ковш процедурного фолбэка

    // Свежая «кордуанная» полоса раскатки на склоне: ширина — из opts.groomWidth
    // (метры), иначе по уровню машины (SYNC.md).
    const GROOM_WIDTH_BY_LEVEL = [1.4, 1.8, 2.2, 2.8, 3.4];
    const corduroy = corduroyStrip();
    corduroy.visible = false;
    scene.add(corduroy);

    const machineModels = [null, null, null, null, null];
    // Pivot-группы рабочего органа (ковш ратраков / волокуша снегохода).
    const machineBlades = [null, null, null, null, null];
    let machineActiveLevel = -2; // -2: старый режим (поле machine), иначе 0..4

    // Гараж на 5 мест у подножия слева (SYNC.md, «Гараж и покупка техники»):
    // показывает технику игрока по opts.garageBays. Активная машина
    // (machineLevel) вне поездки паркуется на своём месте и клоном не дублируется.
    const GARAGE_X = -12.2, GARAGE_Z = -3.0, BAY_STEP = 3.0;
    const garageRoot = new THREE.Group();
    const garageShell = new THREE.Group();
    garageRoot.add(garageShell);
    scene.add(garageRoot);
    const baySlots = [];
    const bayModels = [];
    const bayLevels = [-1, -1, -1, -1, -1];
    for (let gi = 0; gi < 5; gi++) {
      const slot = new THREE.Group();
      slot.position.set(GARAGE_X, 0, GARAGE_Z + (gi - 2) * BAY_STEP);
      slot.rotation.y = Math.PI; // носом к фасаду гаража (+x)
      garageRoot.add(slot);
      baySlots.push(slot);
      bayModels.push(null);
    }
    buildGarageShell();

    // "machine0".."machine4" → 0..4; неразборчивое значение — свободное место.
    function parseMachineLevel(id) {
      const m = /(\d+)\s*$/.exec(String(id));
      if (!m) return -1;
      const lv = parseInt(m[1], 10);
      return lv >= 0 && lv <= 4 ? lv : -1;
    }

    // Машина-экземпляр на месте гаража: GLB-клон того же уровня, пока GLB
    // не приехал — процедурный фолбэк. Клики: kind "garageMachine" (посадка
    // пока не вешается — взаимодействие с гаражом ждёт поля от механики).
    function showBayMachine(i, level) {
      if (bayModels[i]) { baySlots[i].remove(bayModels[i]); bayModels[i] = null; }
      if (level < 0) return;
      let m;
      const glb = machineModels[level];
      if (glb) {
        m = glb.clone(true);
        m.visible = true;
      } else {
        m = level === 0 ? snowmobile() : groomerMachine();
      }
      m.traverse(function (o) {
        if (o.isMesh) {
          o.castShadow = true;
          o.userData.kind = "garageMachine";
          o.userData.id = "machine" + level;
        }
      });
      baySlots[i].add(m);
      bayModels[i] = m;
    }

    // Корпус гаража: пол, задняя и боковые стенки, крыша со снегом, открытый
    // фасад с вывеской «ГАРАЖ» и терминалом покупки техники.
    function buildGarageShell() {
      const concrete = mat(0x9aa4ad, { roughness: 0.92 });
      const metal = mat(0x59636e, { roughness: 0.55, metalness: 0.3 });
      const roofMat = mat(0x39434d, { roughness: 0.65 });
      const x0 = GARAGE_X, z0 = GARAGE_Z;
      const W = 15.6; // вдоль z: 5 мест × 3 м
      const D = 4.6;  // глубина в x
      const H = 3.6;
      function part(geo, material, px, py, pz) {
        const mesh = new THREE.Mesh(geo, material);
        mesh.position.set(px, py, pz);
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        garageShell.add(mesh);
        return mesh;
      }
      part(new THREE.BoxGeometry(D + 1.4, 0.16, W + 1.6), concrete, x0, 0.08, z0);
      part(new THREE.BoxGeometry(0.25, H, W), metal, x0 - D / 2, H / 2, z0);
      part(new THREE.BoxGeometry(D, H, 0.25), metal, x0, H / 2, z0 - W / 2);
      part(new THREE.BoxGeometry(D, H, 0.25), metal, x0, H / 2, z0 + W / 2);
      part(new THREE.BoxGeometry(D + 0.9, 0.25, W + 0.9), roofMat, x0, H + 0.12, z0);
      part(new THREE.BoxGeometry(D + 1.0, 0.14, W + 1.0), snowMat, x0, H + 0.3, z0);
      // Фасад (+x): колонны по краям проёма и header.
      part(new THREE.BoxGeometry(0.3, H, 0.45), metal, x0 + D / 2, H / 2, z0 - W / 2);
      part(new THREE.BoxGeometry(0.3, H, 0.45), metal, x0 + D / 2, H / 2, z0 + W / 2);
      part(new THREE.BoxGeometry(0.35, 0.7, W), metal, x0 + D / 2, H - 0.35, z0);
      // Вывеска «ГАРАЖ» над проёмом.
      const signG = new THREE.Mesh(
        new THREE.BoxGeometry(0.1, 0.85, 3.4),
        new THREE.MeshStandardMaterial({ map: textTex("ГАРАЖ"), roughness: 0.6 })
      );
      signG.material.map.colorSpace = THREE.SRGBColorSpace;
      signG.position.set(x0 + D / 2 + 0.28, H - 0.32, z0);
      signG.rotation.y = Math.PI / 2; // широкая сторона вдоль z, текст наружу (+x)
      garageShell.add(signG);
      // Терминал покупки техники у фасада.
      part(new THREE.BoxGeometry(0.5, 1.5, 0.6), mat(0x2f3a44, { roughness: 0.4, metalness: 0.4 }),
        x0 + D / 2 + 0.7, 0.75, z0 + W / 2 + 0.9);
      const termScreen = new THREE.Mesh(
        new THREE.BoxGeometry(0.06, 0.5, 0.42),
        new THREE.MeshStandardMaterial({ color: 0x9fd4ee, emissive: 0x3d8b5f, emissiveIntensity: 0.8, roughness: 0.3 })
      );
      termScreen.position.set(x0 + D / 2 + 0.98, 1.05, z0 + W / 2 + 0.9);
      termScreen.userData.kind = "garageTerminal";
      garageShell.add(termScreen);
      const gl = new THREE.PointLight(0xffc98a, 12, 7, 2);
      gl.position.set(x0 + D / 2 + 0.6, 2.6, z0);
      garageShell.add(gl);
    }

    // Выровненные полосы за ратраком (opts.strips, SYNC.md): полный снимок
    // каждый кадр, пул белых плоскостей поверх серого склона.
    const stripsRoot = new THREE.Group();
    scene.add(stripsRoot);
    const stripPool = [];
    const stripGeo = new THREE.PlaneGeometry(1, 1);
    stripGeo.rotateX(-Math.PI / 2);
    const stripMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: false,
      opacity: 1,
      depthTest: true,
      depthWrite: true,
      fog: false,
      side: THREE.DoubleSide,
    });
    for (let lv = 0; lv < 5; lv++) {
      (function (level) {
        if (!THREE.GLTFLoader) return; // loader не подключён — только фолбэк
        new THREE.GLTFLoader().load(
          "assets/machines/machine_" + level + ".glb",
          function (gltf) {
            const m = gltf.scene;
            // Экспорт кладёт нос на +Z. −π/2 ставит его на −X якоря, как у процедурного снегохода.
            m.rotation.y = -Math.PI / 2;
            m.visible = false;
            m.traverse(function (o) {
              if (o.isMesh) {
                o.castShadow = true;
                o.userData.kind = "machine";
              }
            });
            machineModels[level] = m;
            machineBlades[level] = makeWorkPivot(m, level === 1 ? "drag" : "blade");
            machineAnchor.add(m);
            // Машина уже стоит на месте гаража процедурным фолбэком — собрать заново с GLB.
            for (let bi = 0; bi < 5; bi++) {
              if (bayLevels[bi] === level && bayModels[bi]) showBayMachine(bi, level);
            }
          },
          undefined,
          function () { machineModels[level] = null; }
        );
      })(lv);
    }

    const shopHit = addBox(0, 1.6, -0.2, 7.6, 3.2, 0.2, mat(0x6b4032), false);
    shopHit.userData.kind = "shop";
    shopHit.material.transparent = true;
    shopHit.material.opacity = 0;
    shopHit.material.depthWrite = false;

    const injuredRoot = new THREE.Group();
    scene.add(injuredRoot);

    // Slope riders mirror opts.rentals: one figure per issued pair, colored
    // and skinned by pair id (ski1..3 / board1..3). See SYNC.md.
    const ridersRoot = new THREE.Group();
    scene.add(ridersRoot);

    let characterTpl = null;
    let skiTpl = null;
    let boardTpl = null;
    function makeRider(id, colorHex) {
      const g = new THREE.Group();
      const body = new THREE.Group();
      const gear = new THREE.Group();
      g.add(body, gear);
      let seed = 0;
      const riderId = id || "ski1";
      for (let i = 0; i < riderId.length; i++) seed = (seed * 31 + riderId.charCodeAt(i)) >>> 0;
      const suits = [0x8e2f45, 0x197b7a, 0xc7952c, 0x2f5f9f, 0x704b94];
      const helmets = [0xf0d5a4, 0x263d59, 0xe8ecef, 0xb53646, 0x334c3c];
      const person = characterTpl ? characterTpl.clone(true) : makePerson(suits[seed % suits.length], false);
      person.traverse(function (o) {
        if (!o.isMesh || !o.material) return;
        o.material = o.material.clone();
        const materialName = o.material.name || "";
        if (materialName === "M_Suit" || /^(torso|arm)/.test(o.name || "")) {
          o.material.color.setHex(suits[seed % suits.length]);
        } else if (materialName === "M_Helmet" || /^helmet/.test(o.name || "")) {
          o.material.color.setHex(helmets[seed % helmets.length]);
        }
      });
      body.add(person);
      body.rotation.y = riderBodyYaw(id);
      body.scale.setScalar(0.94 + (seed % 12) / 100);
      const c = colorHex == null ? 0x2f6fad : colorHex;
      const board = /^board/.test(id || "");
      if (board && boardTpl) {
        const b = boardTpl.clone(true);
        b.position.set(0, 0.04, 0.05);
        gear.add(b);
      } else if (!board && skiTpl) {
        for (let s = -1; s <= 1; s += 2) {
          const ski = skiTpl.clone(true);
          ski.position.set(s * 0.09, 0.04, 0.05);
          gear.add(ski);
        }
      } else if (board) {
        const b = makeSki(id, c);
        b.rotation.x = Math.PI / 2;
        b.position.set(0, 0.045, 0.05);
        gear.add(b);
      } else {
        for (let s = -1; s <= 1; s += 2) {
          const ski = makeSki(id, c);
          ski.rotation.x = Math.PI / 2;
          ski.position.set(s * 0.09, 0.045, 0.05);
          gear.add(ski);
        }
      }
      // Диск шайбы между ног; лыжник смотрит прямо, сноубордист — боком.
      const tow = new THREE.Group();
      const towPole = new THREE.Mesh(new THREE.BoxGeometry(0.03, 1.56, 0.03), mat(0x2a3138, { metalness: 0.4 }));
      towPole.position.set(0, 1.5, 0);
      const towDisc = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, 0.035, 14), mat(0xe8b23a, { roughness: 0.5 }));
      towDisc.position.set(0, 0.72, 0);
      tow.add(towPole, towDisc);
      tow.visible = false;
      g.add(tow);
      g.userData.body = body;
      g.userData.gear = gear;
      g.userData.tow = tow;
      return g;
    }

    function syncRiders(list, rideWidth) {
      while (ridersRoot.children.length > list.length) {
        ridersRoot.remove(ridersRoot.children[ridersRoot.children.length - 1]);
      }
      for (let i = 0; i < list.length; i++) {
        const r = list[i] || {};
        const key = (r.id || "ski1") + "|" + (r.color == null ? "" : r.color);
        let fig = ridersRoot.children[i];
        if (!fig || fig.userData.key !== key) {
          if (fig) ridersRoot.remove(fig);
          fig = makeRider(r.id, r.color);
          fig.userData.key = key;
          fig.userData.seed = i * 1.7;
          ridersRoot.add(fig);
        }
        // Позу шлёт механика (SYNC.md «Прокат: 20 секунд»): x/z/yaw — место
        // на склоне, phase — toLift/up/down/back, run — номер спуска.
        const ph = r.phase || "";
        let rx = typeof r.x === "number" ? r.x : -6.5 + (i % 6) * 2.3;
        const rz = typeof r.z === "number" ? r.z : -9 - Math.floor(i / 6) * 2.4;
        const ry = typeof r.yaw === "number" ? r.yaw : 0;
        // Подъём прямой; на спуске графика добавляет небольшую змейку внутри полосы.
        const riding = ph === "up" || ph === "down";
        if (riding) rx = Math.max(14.4, Math.min(17.4, rx));
        if (ph === "up") rx = liftGuestX(rx, rz);
        if (ph === "down") rx = serpentineX(rx, rz, fig.userData.seed, rideWidth);
        if (riding) rx = Math.max(14.4, Math.min(17.4, rx));
        fig.position.set(rx, snowY(rx, rz), rz);
        fig.rotation.y = ry;
        if (fig.userData.body) fig.userData.body.rotation.y = riderBodyYaw(r.id);
        if (fig.userData.tow) fig.userData.tow.visible = liftTowVisible(ph, rz);
        // Фаза down: лёгкий наклон вниз по склону.
        fig.rotation.x = ph === "down" ? 0.12 : 0;
        fig.rotation.z = Math.sin(clock.t * 2.2 + fig.userData.seed) * (riding ? 0.012 : 0.035);
      }
    }

    const flakes = snowPoints();
    scene.add(flakes);

    // Drifting clouds and ambient skiers on the slope.
    const clouds = cloudBank();
    scene.add(clouds);
    const skiers = [];
    for (let i = 0; i < 3; i++) {
      const sk = slopeSkier([0x2f6fad, 0xc4374a, 0x3d6b4f][i]);
      sk.userData.p = i / 3;
      sk.userData.speed = 0.055 + i * 0.012;
      sk.userData.lane = 15.3 + i * 0.6; // жёлтая полоса, x 15.3…16.5
      skiers.push(sk);
      scene.add(sk);
    }

    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    const look = new THREE.Vector3();
    const cams = {
      counter: { p: [0.05, 1.58, 5.15], t: [0.05, 1.42, -2] },
      groomer: { p: [-6.3, 1.72, 0.4], t: [0.4, 1.3, -8] },
      lift: { p: [0.2, 1.7, -4.2], t: [1.6, 2.4, -20] },
      driveUp: { p: [-5.15, 1.85, -1.35], t: [1.2, 2.1, -18] },
      driveDown: { p: [-5.15, 1.85, -1.35], t: [0.2, 1.5, 4] },
    };

    // Коробки с заказами: полный снимок opts.boxes [{ id, color, x, z }]
    // (SYNC.md «Обучение»). Картонная коробка с цветной лентой пары, до 12 шт
    // на столе в два яруса; x/z в списке одинаковые (якорь стола), раскладку
    // по столу графика делает сама.
    const orderBoxes = [];
    let orderBoxTpl = null; // delivery_box.glb; лента красится в цвет пары.
    function makeOrderBox() {
      const g = new THREE.Group();
      if (orderBoxTpl) {
        const m = orderBoxTpl.clone(true);
        m.scale.setScalar(0.5); // коробка 0.58×0.42 → ячейка 0.29 и ярус 0.21
        g.add(m);
        g.userData.tapes = [];
        m.traverse(function (o) {
          if (o.isMesh && o.material && /boxtape/i.test(o.material.name)) {
            o.material = o.material.clone(); // цвет ленты свой у каждой копии
            g.userData.tapes.push(o);
          }
        });
      } else {
        const cardboard = mat(0xb98a56, { roughness: 0.85 });
        const body = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.2, 0.22), cardboard);
        body.position.y = 0.1;
        body.castShadow = true;
        g.add(body);
        const tapeH = new THREE.Mesh(new THREE.BoxGeometry(0.31, 0.05, 0.23), mat(0xf4f0e6, { roughness: 0.6 }));
        tapeH.position.y = 0.1;
        g.add(tapeH);
        const tapeV = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.205, 0.23), mat(0xf4f0e6, { roughness: 0.6 }));
        tapeV.position.y = 0.1;
        g.add(tapeV);
        g.userData.tapeH = tapeH;
        g.userData.tapeV = tapeV;
      }
      g.visible = false;
      scene.add(g);
      return g;
    }
    let handBox = null;
    function tintBox(b, col) {
      if (!b) return;
      if (b.userData.tapes) b.userData.tapes.forEach(function (t) { t.material.color.setHex(col); });
      else if (b.userData.tapeH) {
        b.userData.tapeH.material.color.setHex(col);
        b.userData.tapeV.material.color.setHex(col);
      }
    }
    function syncBoxes(list) {
      const src = Array.isArray(list) ? list : [];
      const world = [];
      let held = null;
      for (let i = 0; i < src.length; i++) {
        if (src[i] && src[i].held) held = src[i];
        else world.push(src[i]);
      }
      const n = Math.min(world.length, 12);
      while (orderBoxes.length < n) orderBoxes.push(makeOrderBox());
      for (let i = 0; i < orderBoxes.length; i++) {
        const b = orderBoxes[i];
        if (i >= n) { b.visible = false; continue; }
        const it = world[i] || {};
        b.visible = true;
        tintBox(b, typeof it.color === "number" ? it.color : 0xf4f0e6);
        if (b.parent !== scene) scene.add(b);
        if (it.dropped) {
          b.position.set(typeof it.x === "number" ? it.x : TABLE_POS.x, 0.02, typeof it.z === "number" ? it.z : TABLE_POS.z);
          b.rotation.set(0, 0.2, 0);
        } else {
          const slot = it.slot | 0;
          b.position.set(TABLE_POS.x - 0.22 + (slot % 2) * 0.44, 0.84, TABLE_POS.z);
          b.rotation.set(0, slot ? 0.08 : -0.08, 0);
        }
      }
      if (!handBox) handBox = makeOrderBox();
      if (held) {
        handBox.visible = true;
        tintBox(handBox, typeof held.color === "number" ? held.color : 0xf4f0e6);
        if (handBox.parent !== camera) camera.add(handBox);
        handBox.position.set(0.22, -0.38, -0.58);
        handBox.rotation.set(0.15, 0.5, 0.08);
      } else {
        handBox.visible = false;
      }
    }

    // Кубки на полках: counts из opts.awards { ski, board }. Достижений в
    // каждой группе по 3 — больше трёх не показываем.
    function syncAwards(a) {
      const ski = a && typeof a.ski === "number" ? Math.max(0, Math.min(3, Math.round(a.ski))) : 0;
      const board = a && typeof a.board === "number" ? Math.max(0, Math.min(3, Math.round(a.board))) : 0;
      for (let i = 0; i < 3; i++) {
        awardSki[i].visible = i < ski;
        awardBoard[i].visible = i < board;
      }
    }

    // Kimi's exported resort. Placement only: materials and meshes stay hers.
    // The slope the snowmobile drives is terrain.glb. No second snow sheet.
    let terrainModel = null;
    const groundRay = new THREE.Raycaster();
    const groundDown = new THREE.Vector3(0, -1, 0);
    function onTerrain(x, z, fallback) {
      if (!terrainModel) return fallback;
      groundRay.set(new THREE.Vector3(x, 40, z), groundDown);
      const hits = groundRay.intersectObject(terrainModel, true);
      if (!hits.length) return fallback;
      let y = hits[0].point.y;
      for (let i = 1; i < hits.length; i++) if (hits[i].point.y > y) y = hits[i].point.y;
      return y;
    }
    const shaibaDisks = [];
    const shaibaWheels = [];
    let shaibaLineModel = null;
    let chairLineModel = null;
    let groomFullModel = null;
    let groomStripModel = null;
    let glowModel = null;
    let slopeReady = false;
    function prepModel(root) {
      root.traverse(function (o) {
        if (o.isMesh) {
          o.castShadow = true;
          o.receiveShadow = true;
        }
      });
      return root;
    }
    function loadResort(file, done) {
      if (!THREE.GLTFLoader) return;
      new THREE.GLTFLoader().load(
        "assets/resort/" + file,
        function (gltf) { done(prepModel(gltf.scene)); },
        undefined,
        function () { done(null); }
      );
    }
    const hillShift = new THREE.Vector3(0, -0.35, -40);
    loadResort("terrain.glb", function (model) {
      if (!model) return;
      model.position.copy(hillShift);
      terrainModel = model;
      scene.add(model);
      // Same prepared hill, set beside the run. The piste copy stays.
      // Left spans x −56…−28, right spans x 32…60: outside the yard,
      // the snowmobile and the yellow lane (x 14.4…17.4).
      const leftHill = model.clone(true);
      leftHill.position.set(-42, hillShift.y, hillShift.z);
      scene.add(leftHill);
      const rightHill = model.clone(true);
      rightHill.position.set(46, hillShift.y, hillShift.z);
      scene.add(rightHill);
      fallbackPeaks.visible = false;
      camera.far = 360;
      camera.updateProjectionMatrix();
      scene.fog.near = 55;
      scene.fog.far = 240;
    });
    const pineTpls = [null, null, null];
    let pinesPlaced = false;
    function forestSpots() {
      const spots = [];
      function add(x, z, kind) {
        const onRidge = Math.abs(x) > 20;
        spots.push({
          x: x,
          z: z,
          y: snowY(onRidge ? 0 : x, z),
          kind: kind,
          yaw: Math.abs((x * 12.3 + z) % 6.28),
        });
      }
      for (let i = 0; i < 10; i++) add(-42, -50 - i * 8, i % 3);
      for (let i = 0; i < 10; i++) add(46, -50 - i * 8, (i + 1) % 3);
      [[-36, -12], [-34, -24], [-38, -32], [34, -12], [38, -24], [36, -32]].forEach(function (p, i) {
        add(p[0], p[1], i % 3);
      });
      [[-8, -127], [-2, -127], [4, -127], [10, -127]].forEach(function (p, i) {
        add(p[0], p[1], i % 3);
      });
      return spots;
    }
    function tryPines() {
      if (pinesPlaced || !pineTpls[0] || !pineTpls[1] || !pineTpls[2]) return;
      pinesPlaced = true;
      const root = new THREE.Group();
      scene.add(root);
      forestSpots().forEach(function (s) {
        const tree = pineTpls[s.kind].clone(true);
        tree.position.set(s.x, s.y, s.z);
        tree.rotation.y = s.yaw;
        root.add(tree);
      });
    }
    for (let pi = 0; pi < 3; pi++) {
      (function (kind) {
        loadResort("pine_" + kind + ".glb", function (model) {
          if (!model) return;
          pineTpls[kind] = model;
          tryPines();
        });
      })(pi);
    }
    loadResort("mountain_range.glb", function (model) {
      if (!model) return;
      model.position.copy(hillShift);
      scene.add(model);
      fallbackPeaks.visible = false;
      camera.far = 640;
      camera.updateProjectionMatrix();
      scene.fog.far = 460;
    });
    loadResort("slope_groomed_full.glb", function (model) {
      if (!model) return;
      // A second snow ribbon, about 5 cm above the piste. It stays off:
      // the slope the player drives is terrain.glb, and the white groom
      // is opts.strips. Her file is not rewritten.
      model.position.copy(hillShift);
      model.visible = false;
      scene.add(model);
      groomFullModel = model;
    });
    loadResort("groom_strip.glb", function (model) {
      if (!model) return;
      model.position.copy(hillShift);
      model.position.y += 0.06;
      model.visible = false;
      scene.add(model);
      groomStripModel = model;
    });
    loadResort("completion_glow.glb", function (model) {
      if (!model) return;
      model.position.copy(hillShift);
      model.visible = false;
      scene.add(model);
      glowModel = model;
    });
    const lineChairs = [];
    const CABLE_YZ = [
      { z: -4, y: 5.7 }, { z: -13.5, y: 6.7 }, { z: -23, y: 8.11 },
      { z: -32.5, y: 9.46 }, { z: -42, y: 11.7 }, { z: -51.5, y: 14.18 },
      { z: -61, y: 16.06 }, { z: -70.5, y: 18.05 }, { z: -80, y: 19.57 },
    ];
    function cableY(z) {
      const a0 = CABLE_YZ[0];
      const a1 = CABLE_YZ[CABLE_YZ.length - 1];
      if (z >= a0.z) return a0.y;
      if (z <= a1.z) return a1.y;
      for (let i = 0; i < CABLE_YZ.length - 1; i++) {
        const a = CABLE_YZ[i];
        const b = CABLE_YZ[i + 1];
        if (z <= a.z && z >= b.z) {
          const t = (a.z - z) / (a.z - b.z);
          return a.y + (b.y - a.y) * t;
        }
      }
      return a1.y;
    }
    let liftTravel = 0;
    let shaibaTravel = 0;
    const SHAIBA_MAX_CARRIERS = 12;
    function syncShaibaCarrierCount(count) {
      if (!shaibaLineModel || !shaibaDisks.length) return;
      const n = Math.max(1, Math.min(SHAIBA_MAX_CARRIERS, Math.round(count)));
      while (shaibaDisks.length < n) {
        const copy = shaibaDisks[0].clone(true);
        copy.name = "shaiba_carrier_pool_" + shaibaDisks.length;
        shaibaDisks[0].parent.add(copy);
        shaibaDisks.push(copy);
      }
      for (let i = 0; i < shaibaDisks.length; i++) shaibaDisks[i].visible = i < n;
    }
    loadResort("lift_shaiba_line.glb", function (model) {
      if (!model) return;
      model.position.copy(hillShift);
      model.traverse(function (o) {
        if (o.name && o.name.indexOf("shaiba_carrier_") === 0) {
          o.userData.startZ = o.position.z;
          shaibaDisks.push(o);
        } else if (o.name && o.name.indexOf("shaiba_sheave") === 0) {
          shaibaWheels.push(o);
        }
      });
      shaibaLineModel = model;
      scene.add(model);
    });
    loadResort("lift_line.glb", function (model) {
      if (!model) return;
      model.position.copy(hillShift);
      model.traverse(function (o) {
        if (!o.name || o.name.indexOf("chair_") !== 0) return;
        lineChairs.push({
          obj: o,
          x: o.position.x,
          y: o.position.y,
          z: o.position.z,
          yOff: o.position.y - cableY(o.position.z),
        });
      });
      model.visible = false;
      chairLineModel = model;
      scene.add(model);
    });
    let hallDoors = null;
    let hallDoorT = 0;
    function cutDoorGlass(mesh) {
      const geo = mesh.geometry;
      const pos = geo && geo.attributes && geo.attributes.position;
      if (!pos) return;
      const index = geo.index ? geo.index.array : null;
      const next = [];
      function tri(ia, ib, ic) {
        const mx = (pos.getX(ia) + pos.getX(ib) + pos.getX(ic)) / 3;
        if (mx > -0.86 && mx < 0.86) return;
        next.push(ia, ib, ic);
      }
      if (index) {
        for (let i = 0; i < index.length; i += 3) tri(index[i], index[i + 1], index[i + 2]);
      } else {
        for (let i = 0; i < pos.count; i += 3) tri(i, i + 1, i + 2);
      }
      geo.setIndex(next);
      geo.computeVertexNormals();
    }
    function mountHallDoors(model) {
      const assetLeft = model.getObjectByName("hall_door_left");
      const assetRight = model.getObjectByName("hall_door_right");
      if (assetLeft && assetRight) {
        hallDoors = { left: assetLeft, right: assetRight };
        return;
      }
      // Совместимость со старым shop.glb: процедурные створки остаются фолбэком.
      const wood = new THREE.MeshStandardMaterial({ color: 0x6a4226, roughness: 0.72 });
      function leaf(hingeX, dir) {
        const g = new THREE.Group();
        g.position.set(hingeX, 0, -3.1);
        const slab = new THREE.Mesh(new THREE.BoxGeometry(0.74, 2.05, 0.055), wood);
        slab.position.set(dir * 0.37, 1.02, 0);
        slab.castShadow = true;
        g.add(slab);
        return g;
      }
      const left = leaf(-0.78, 1);
      const right = leaf(0.78, -1);
      model.add(left, right);
      hallDoors = { left: left, right: right };
    }
    function swingHallDoors(open) {
      if (!hallDoors) return;
      const target = open ? 1 : 0;
      hallDoorT += (target - hallDoorT) * 0.14;
      hallDoors.left.rotation.y = hallDoorT * 1.55;
      hallDoors.right.rotation.y = hallDoorT * -1.55;
    }
    loadResort("shop.glb", function (model) {
      if (!model) return;
      // Front of her shop is local z ≈ -3. Shift puts that wall on the slope.
      model.position.set(0, 0, 3);
      model.traverse(function (o) {
        if (!o.isMesh || !o.name) return;
        if (o.name === "window" || o.name === "sill") cutDoorGlass(o);
        if (o.name.indexOf("mullion") === 0 && Math.abs(o.position.x) < 0.4) o.visible = false;
      });
      scene.add(model);
      fallbackShop.visible = false;
      mountHallDoors(model);
    });
    loadResort("garage.glb", function (model) {
      if (!model) return;
      model.position.set(GARAGE_X, 0, GARAGE_Z);
      model.rotation.y = Math.PI / 2;
      model.traverse(function (o) {
        const n = o.name || "";
        if (/^purchase_(screen|terminal|sign)/.test(n)) o.userData.kind = "garageTerminal";
      });
      scene.add(model);
      garageShell.visible = false;
    });
    let skiRackModel = null;
    let boardRackModel = null;
    function gearSlot(obj) {
      let o = obj;
      while (o) {
        const n = o.name || "";
        if (n.indexOf("gold") >= 0) return 0;
        if (n.indexOf("green") >= 0) return 1;
        if (n.indexOf("red") >= 0) return 2;
        if (n.indexOf("blue") >= 0) return 3;
        if (n.indexOf("pink") >= 0) return 4;
        o = o.parent;
      }
      return -1;
    }
    function showRackGear(model, count) {
      if (!model) return;
      const n = Math.max(0, count | 0);
      model.traverse(function (o) {
        const slot = gearSlot(o);
        if (slot < 0) return;
        o.visible = slot < n;
      });
    }
    function labelPlane(text, w, h, fill, ink) {
      const c = document.createElement("canvas");
      c.width = 512;
      c.height = Math.max(64, Math.round(512 * (h / w)));
      const g = c.getContext("2d");
      g.fillStyle = fill || "#f4e4c8";
      g.fillRect(0, 0, c.width, c.height);
      g.strokeStyle = "#6b4032";
      g.lineWidth = 14;
      g.strokeRect(10, 10, c.width - 20, c.height - 20);
      g.fillStyle = ink || "#3a2414";
      g.font = "700 " + Math.floor(c.height * 0.48) + "px Georgia, 'Times New Roman', serif";
      g.textAlign = "center";
      g.textBaseline = "middle";
      g.fillText(text, c.width / 2, c.height / 2);
      const tex = new THREE.CanvasTexture(c);
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.anisotropy = 4;
      return new THREE.Mesh(
        new THREE.PlaneGeometry(w, h),
        new THREE.MeshBasicMaterial({ map: tex, side: THREE.FrontSide })
      );
    }
    let closedLabel = "";
    const closedSign = labelPlane("Закрыто", 0.72, 0.28, "#8a2e2e", "#fff6ea");
    closedSign.position.set(0, 1.28, 2.12);
    closedSign.userData.kind = "closedSign";
    scene.add(closedSign);
    closedLabel = "Закрыто";
    function paintClosed(open) {
      const t = open ? "Открыто" : "Закрыто";
      if (closedLabel === t) return;
      const next = labelPlane(t, 0.72, 0.28, open ? "#2f6a3a" : "#8a2e2e", "#fff6ea");
      closedSign.material.map = next.material.map;
      closedSign.material.needsUpdate = true;
      next.geometry.dispose();
      closedLabel = t;
    }
    function makeStockCounter() {
      const c = document.createElement("canvas");
      c.width = 256;
      c.height = 128;
      const tex = new THREE.CanvasTexture(c);
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.anisotropy = 4;
      const mesh = new THREE.Mesh(
        new THREE.PlaneGeometry(0.32, 0.18),
        new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false })
      );
      let current = "";
      mesh.userData.setText = function (value) {
        const text = String(value);
        if (text === current) return;
        current = text;
        const g = c.getContext("2d");
        g.clearRect(0, 0, c.width, c.height);
        g.fillStyle = "#fff4d6";
        g.font = "700 84px Arial, sans-serif";
        g.textAlign = "center";
        g.textBaseline = "middle";
        g.fillText(text, 128, 68);
        tex.needsUpdate = true;
      };
      mesh.userData.setText("—");
      mesh.renderOrder = 2;
      return mesh;
    }
    function mountRackSigns(model, title) {
      let bakedFront = false;
      model.traverse(function (o) {
        if (o.userData && o.userData.labels_front) bakedFront = true;
        const n = o.name || "";
        if (/stock_[1-5]$/.test(n) || (!bakedFront && /stock_title$/.test(n))) o.visible = false;
      });
      // В старом GLB нет лицевого заголовка; в новом используется надпись модели.
      if (!bakedFront) {
        const head = labelPlane(title, 1.7, 0.2);
        head.position.set(0, 2.02, 0.075);
        model.add(head);
      }
      model.userData.stockLabels = [];
      for (let i = 0; i < 5; i++) {
        const cell = makeStockCounter();
        cell.position.set(-0.8 + i * 0.4, 1.76, 0.081);
        model.add(cell);
        model.userData.stockLabels.push(cell);
      }
    }
    function updateRackStock(model, values) {
      if (!model || !model.userData.stockLabels) return null;
      const counts = stockCounts(values);
      model.userData.hasStockCounts = !!counts;
      model.userData.stockLabels.forEach(function (cell, i) {
        cell.userData.setText(counts ? counts[i] : String(i + 1));
      });
      return counts;
    }
    loadResort("rack_five_colors.glb", function (model) {
      if (!model) return;
      model.position.set(-2.55, 0, 2.4);
      model.rotation.y = Math.PI / 2;
      scene.add(model);
      skiRackModel = model;
      showRackGear(model, 0);
      fallbackRacks.visible = false;
      mountRackSigns(model, "Лыжи");
      rackPanel.visible = false;
    });
    loadResort("snowboard_rack.glb", function (model) {
      if (!model) return;
      model.position.set(2.55, 0, 4.55);
      model.rotation.y = -Math.PI / 2;
      scene.add(model);
      boardRackModel = model;
      showRackGear(model, 0);
      mountRackSigns(model, "Сноуборды");
      boardPanel.visible = false;
    });
    loadResort("order_table.glb", function (model) {
      if (!model) return;
      const wood = new THREE.MeshStandardMaterial({
        color: 0x6b3a22,
        roughness: 0.72,
        metalness: 0,
        side: THREE.DoubleSide,
        transparent: false,
        opacity: 1,
        depthWrite: true,
        depthTest: true,
      });
      model.traverse(function (o) {
        if (!o.isMesh) return;
        const src = Array.isArray(o.material) ? o.material[0] : o.material;
        const color = src && src.color ? src.color.clone() : wood.color.clone();
        o.material = wood.clone();
        o.material.color.copy(color);
        o.castShadow = true;
        o.receiveShadow = true;
        // The exported top faces the wrong way, so from above the hall
        // it reads as a hole. A solid lid replaces that one face.
        if ((o.name || "").indexOf("order_table_top") === 0) o.visible = false;
      });
      const slab = new THREE.Mesh(
        new THREE.BoxGeometry(1.14, 0.18, 0.76),
        wood.clone()
      );
      slab.material.color.set(0x8b5a32);
      slab.position.y = 0.8;
      slab.castShadow = true;
      slab.receiveShadow = true;
      model.add(slab);
      model.position.set(TABLE_POS.x, 0, TABLE_POS.z);
      scene.add(model);
      fallbackTable.visible = false;
    });
    loadResort("delivery_box.glb", function (model) {
      if (!model) return; // фолбэк: процедурные коробки с лентой
      orderBoxTpl = model;
      while (orderBoxes.length) scene.remove(orderBoxes.pop());
    });
    // Нижний бугель не ставим: рабочий подъёмник — lift_line на горе.
    loadResort("rest_room.glb", function (model) {
      if (!model) return;
      model.position.set(7.2, 0, 2.5);
      model.traverse(function (o) {
        const n = o.name || "";
        if (/monitor|computer_/.test(n)) o.userData.kind = "computer";
      });
      scene.add(model);
      fallbackComputer.visible = false;
    });
    loadResort("character.glb", function (model) {
      if (!model) return;
      const box = new THREE.Box3().setFromObject(model);
      const h = box.max.y - Math.min(0, box.min.y);
      if (h > 0.05) model.scale.setScalar(1.75 / h);
      characterTpl = model;
      while (guest.children.length) guest.remove(guest.children[0]);
      const fig = model.clone(true);
      guest.add(fig);
      const seated = model.clone(true);
      sitOnSeat(seated);
      driver.add(seated);
      while (ridersRoot.children.length) ridersRoot.remove(ridersRoot.children[0]);
      skiers.forEach(function (sk) {
        if (sk.children[0]) sk.remove(sk.children[0]);
        const body = characterTpl.clone(true);
        body.rotation.x = 0.12;
        sk.add(body);
      });
    });
    loadResort("ski.glb", function (model) {
      if (!model) return;
      skiTpl = model;
      while (ridersRoot.children.length) ridersRoot.remove(ridersRoot.children[0]);
    });
    loadResort("snowboard.glb", function (model) {
      if (!model) return;
      boardTpl = model;
      while (ridersRoot.children.length) ridersRoot.remove(ridersRoot.children[0]);
    });
    // Сосны у крыльца не ставим: они перекрывали выход на гору.

    // Shop shell in world space (shop.glb at (0,0,3)): walls x=±4, front z=0, back z=6.
    // Rest room footprint sits to the right. A player outside must not swing the camera in.
    const SHOP_BOX = { x0: -4.05, x1: 4.05, z0: 0.06, z1: 6.02 };
    const REST_BOX = { x0: 4.42, x1: 9.98, z0: 0.22, z1: 4.72 };
    function inBox(x, z, b) {
      return x > b.x0 && x < b.x1 && z > b.z0 && z < b.z1;
    }

    function frame(opts) {
      clock.t += 0.016;
      const mode = opts.mode || "counter";
      // Поездка на ратраке: opts.drive задаёт позу машины, камера — от
      // третьего лица и следит за ней (SYNC.md).
      const drive = (opts.drive && typeof opts.drive.x === "number" && typeof opts.drive.z === "number") ? opts.drive : null;
      if (drive) {
        // yaw = 0 — нос на -Z, нос смотрит на (-sin yaw, 0, -cos yaw)
        // (та же конвенция, что у FPS-камеры).
        const yaw = typeof drive.yaw === "number" ? drive.yaw : 0;
        const gy = typeof drive.y === "number" ? drive.y : 0;
        const orbit = yaw + (typeof drive.orbit === "number" ? drive.orbit : 0);
        const camPitch = typeof drive.camPitch === "number" ? drive.camPitch : 0;
        look.set(drive.x + Math.sin(orbit) * 11, gy + 5.6, drive.z + Math.cos(orbit) * 11);
        if (!chaseInit) { chasePos.copy(look); chaseInit = true; }
        else chasePos.lerp(look, 1 - Math.exp(-0.016 * 7));
        camera.position.copy(chasePos);
        const aim = 11;
        camera.lookAt(
          drive.x - Math.sin(orbit) * aim * 0.15,
          gy + 1.61 + Math.sin(camPitch) * aim,
          drive.z - Math.cos(orbit) * aim * 0.15
        );
      } else if (opts.camera && typeof opts.camera.x === "number") {
        chaseInit = false;
        const yaw = opts.camera.yaw || 0;
        const pitch = Math.max(-1.15, Math.min(1.15, opts.camera.pitch || 0));
        const px = opts.camera.x;
        const py = opts.camera.y || 1.61;
        const pz = opts.camera.z;
        camera.position.set(px, py, pz);
        const reach = 8;
        const cp = Math.cos(pitch);
        camera.lookAt(
          px - Math.sin(yaw) * reach * cp,
          py + Math.sin(pitch) * reach,
          pz - Math.cos(yaw) * reach * cp
        );
      } else {
        chaseInit = false;
        const key = mode === "drive" ? (opts.driveDir < 0 ? "driveDown" : "driveUp") : mode;
        const cam = cams[key] || cams.counter;
        camera.position.set(cam.p[0], cam.p[1], cam.p[2]);
        look.set(cam.t[0], cam.t[1], cam.t[2]);
        camera.lookAt(look);
      }
      applyDay(opts);
      // Шкала подготовки склона: значение из opts.groomPct (0..100).
      if (gmEl) {
        if (typeof opts.groomPct === "number") {
          const p = Math.max(0, Math.min(100, opts.groomPct));
          gmEl.hidden = false;
          if (gmFill) gmFill.style.width = p.toFixed(1) + "%";
          if (gmPct) gmPct.textContent = p >= 99 ? "склон готов" : Math.round(p) + "%";
          gmEl.classList.toggle("done", p >= 99);
        } else {
          gmEl.hidden = true;
        }
      }
      syncRiders(opts.rentals || [], opts.rideWidth);
      syncStrips(Array.isArray(opts.strips) ? opts.strips : []);
      syncGuide(opts.phase === "groom" ? opts.guide : null);
      guest.visible = opts.phase === "open" && opts.queue > 0;
      const label = (opts.name || "Прокат").trim() || "Прокат";
      if (label !== clock.name) {
        clock.name = label;
        sign.material.map = textTex(label);
        sign.material.map.colorSpace = THREE.SRGBColorSpace;
        sign.material.needsUpdate = true;
      }
      // Машина: новое поле opts.machineLevel (0..4). Старое булево opts.machine
      // — фолбэк, пока механика machineLevel не шлёт (см. SYNC.md).
      const hasLevel = typeof opts.machineLevel === "number" &&
        opts.machineLevel >= 0 && opts.machineLevel <= 4;
      machineActiveLevel = hasLevel ? Math.round(opts.machineLevel) : -2;
      sled.visible = !hasLevel && !opts.machine;
      groomer.visible = !hasLevel && !!opts.machine;
      if (hasLevel && !machineModels[machineActiveLevel]) {
        // Модель ещё не загрузилась: процедурный фолбэк соответствующего вида.
        if (machineActiveLevel === 0) sled.visible = true;
        else groomer.visible = true;
      }
      for (let mi = 0; mi < 5; mi++) {
        const mm = machineModels[mi];
        if (mm) mm.visible = hasLevel && mi === machineActiveLevel;
      }
      // Гараж: opts.garageBays — полный снимок 5 мест (null — свободно,
      // "machine0".."machine4" — техника игрока). Активная машина вне поездки
      // паркуется на своём месте, клоном не дублируется (SYNC.md, «Гараж»).
      let activeBay = -1;
      if (Array.isArray(opts.garageBays) && hasLevel && !drive) {
        for (let gi = 0; gi < Math.min(5, opts.garageBays.length); gi++) {
          if (parseMachineLevel(opts.garageBays[gi]) === machineActiveLevel) { activeBay = gi; break; }
        }
      }
      if (Array.isArray(opts.garageBays)) {
        for (let gi = 0; gi < 5; gi++) {
          const lv = gi < opts.garageBays.length ? parseMachineLevel(opts.garageBays[gi]) : -1;
          const showLv = gi === activeBay ? -1 : lv;
          if (bayLevels[gi] !== showLv) { bayLevels[gi] = showLv; showBayMachine(gi, showLv); }
        }
      } else if (bayLevels.some(function (v) { return v !== -1; })) {
        for (let gi = 0; gi < 5; gi++) { bayLevels[gi] = -1; showBayMachine(gi, -1); }
      }
      // Поза машины: в режиме поездки — на склоне по drive; иначе активная —
      // на своём месте в гараже (пока механика не шлёт garageBays — у магазина).
      if (drive) {
        const yaw = typeof drive.yaw === "number" ? drive.yaw : 0;
        const gy = onTerrain(drive.x, drive.z, typeof drive.y === "number" ? drive.y : 0);
        machineAnchor.position.set(drive.x, gy, drive.z);
        machineAnchor.rotation.y = yaw - Math.PI / 2; // нос на (-sin yaw, 0, -cos yaw)
        driver.visible = true;
      } else if (activeBay >= 0) {
        machineAnchor.position.set(GARAGE_X, 0, baySlots[activeBay].position.z);
        machineAnchor.rotation.y = Math.PI; // носом к фасаду гаража
      } else if (opts.machineAt && typeof opts.machineAt.x === "number") {
        const yaw = typeof opts.machineAt.yaw === "number" ? opts.machineAt.yaw : 0;
        const gy = onTerrain(opts.machineAt.x, opts.machineAt.z, typeof opts.machineAt.y === "number" ? opts.machineAt.y : 0);
        machineAnchor.position.set(opts.machineAt.x, gy, opts.machineAt.z);
        machineAnchor.rotation.y = yaw - Math.PI / 2;
      } else {
        machineAnchor.position.set(-5.4, 0, -1.1);
        machineAnchor.rotation.y = -Math.PI / 2;
      }
      if (!drive) driver.visible = false;
      swingHallDoors(!!opts.doorsOpen);
      showRackGear(skiRackModel, opts.rackStock);
      showRackGear(boardRackModel, opts.boardRackStock);
      const rackCounts = updateRackStock(skiRackModel, opts.rackStockByType);
      const boardCounts = updateRackStock(boardRackModel, opts.boardRackStockByType);
      // Рабочий орган: drive.bladeDown плавно опускает ковш ратрака / волокушу.
      const bladeTarget = drive && drive.bladeDown ? 1 : 0;
      bladeT += (bladeTarget - bladeT) * 0.1;
      for (let bi = 0; bi < 5; bi++) {
        const pv = machineBlades[bi];
        if (pv) pv.rotation.x = (bi === 1 ? 0.34 : -0.4) * bladeT;
      }
      if (fbBlade) {
        fbBlade.rotation.z = -0.35 - 0.2 * bladeT;
        fbBlade.position.y = 0.4 - 0.1 * bladeT;
      }
      // Плоская кордурой-плоскость лежала на дворе. Белые полосы — только opts.strips на горе.
      corduroy.visible = false;
      rackPanel.visible = false;
      boardPanel.visible = false;
      paintClosed(opts.phase === "open");
      syncBoxes(Array.isArray(opts.boxes) ? opts.boxes : []);
      syncAwards(opts.awards);
      syncInjured(opts.injuries || []);
      const snowAmount = snowfallIntensity(clock.t);
      const cameraIsOutside = !inBox(camera.position.x, camera.position.z, SHOP_BOX) &&
        !inBox(camera.position.x, camera.position.z, REST_BOX);
      flakes.visible = snowAmount > 0.01 && cameraIsOutside;
      flakes.material.opacity = 0.85 * snowAmount;
      if (flakes.visible) {
        flakes.position.set(camera.position.x, Math.max(0, camera.position.y - 3), camera.position.z);
        const pos = flakes.geometry.attributes.position;
        for (let i = 0; i < pos.count; i++) {
          let y = pos.getY(i) - 0.035;
          if (y < 0.2) y = 6;
          pos.setY(i, y);
        }
        pos.needsUpdate = true;
      }
      // Clouds drift slowly across the ridge.
      clouds.children.forEach(function (c, i) {
        c.position.x += 0.006 + i * 0.002;
        if (c.position.x > 34) c.position.x = -34;
      });
      // Ambient skiers ride down while the counter is open.
      skiers.forEach(function (sk, i) {
        const few = (opts.day || 1) <= 1;
        sk.visible = opts.phase === "open" && (!few || i === 0);
        if (!sk.visible) return;
        sk.userData.p += sk.userData.speed * 0.016;
        if (sk.userData.p >= 1) sk.userData.p = 0;
        const p = sk.userData.p;
        const sx = sk.userData.lane + Math.sin(p * 9 + sk.userData.lane) * 0.25;
        const sz = -110 + p * 58; // жёлтая полоса: z −110 … −52
        sk.position.set(sx, snowY(sx, sz), sz);
        sk.rotation.y = Math.cos(p * 9 + sk.userData.lane) * 0.55;
      });
      // На старте — шайба. Кресла появляются с opts.lift >= 2;
      // без поля уровня безопасный вид — шайба, как в SYNC.md.
      const liftOn = opts.liftRunning === true;
      const liftLevel = typeof opts.lift === "number" ? Math.max(0, Math.min(4, Math.round(opts.lift))) : 0;
      if (shaibaLineModel) shaibaLineModel.visible = liftLevel === 0;
      if (chairLineModel) chairLineModel.visible = liftLevel >= 2;
      if (liftOn && liftLevel >= 2) liftTravel += 6 * 0.016;
      else if (!liftOn) liftTravel = 0;
      const span = 76;
      for (let ci = 0; ci < lineChairs.length; ci++) {
        const c = lineChairs[ci];
        if (!liftOn) {
          c.obj.position.set(c.x, c.y, c.z);
          continue;
        }
        let z = c.z - liftTravel;
        while (z < -80) z += span;
        c.obj.position.set(c.x, cableY(z) + c.yOff, z);
      }
      for (let li = 0; li < liftPlatters.length; li++) {
        const pl = liftPlatters[li];
        if (liftOn) {
          pl.position.z -= 1.1 * 0.016;
          if (pl.position.z < -26.2) pl.position.z = -7.8;
        }
      }
      if (liftLevel === 0) {
        const carrierCount = typeof opts.liftCarriers === "number" ? opts.liftCarriers : 2;
        syncShaibaCarrierCount(carrierCount);
        if (liftOn) shaibaTravel += 1.1 * 0.016;
        const loopLength = 116 + Math.PI * 1.2;
        for (let di = 0; di < shaibaDisks.length; di++) {
          const disk = shaibaDisks[di];
          const pose = shaibaLoopPose(shaibaTravel + di * loopLength / Math.max(1, Math.min(SHAIBA_MAX_CARRIERS, Math.round(carrierCount))));
          disk.position.x = pose.x;
          disk.position.z = pose.z;
          disk.position.y = snowY(pose.x, pose.z + hillShift.z) - hillShift.y;
          const stick = disk.children.find(function (o) { return o.name.indexOf("shaiba_disk_stick") === 0; });
          if (stick && stick.geometry) {
            if (!stick.userData.baseLength) {
              stick.geometry.computeBoundingBox();
              stick.userData.baseLength = stick.geometry.boundingBox.max.y - stick.geometry.boundingBox.min.y;
            }
            const stickLength = shaibaCableOffset(pose.z);
            stick.position.y = stickLength / 2;
            stick.scale.y = stickLength / stick.userData.baseLength;
          }
        }
        if (liftOn) for (let wi = 0; wi < shaibaWheels.length; wi++) shaibaWheels[wi].rotation.y += 0.06;
      }
      if (typeof opts.groomPct === "number" && opts.groomPct >= 99) slopeReady = true;
      if (groomFullModel) groomFullModel.visible = false;
      if (groomStripModel) groomStripModel.visible = false;
      if (glowModel) glowModel.visible = slopeReady && !opts.drive;
      renderer.render(scene, camera);
    }

    function kindOf(object) {
      let o = object;
      while (o) {
        if (o.userData && o.userData.kind) return { kind: o.userData.kind, id: o.userData.id };
        o = o.parent;
      }
      return null;
    }
    function pickAt(center, clientX, clientY) {
      if (center) pointer.set(0, 0);
      else {
        const rect = canvas.getBoundingClientRect();
        pointer.x = ((clientX - rect.left) / rect.width) * 2 - 1;
        pointer.y = -((clientY - rect.top) / rect.height) * 2 + 1;
      }
      raycaster.setFromCamera(pointer, camera);
      if (center) {
        const hits = raycaster.intersectObjects(scene.children, true);
        return hits.length ? kindOf(hits[0].object) : null;
      }
      const roots = [injuredRoot, scene];
      for (let r = 0; r < roots.length; r++) {
        const hits = raycaster.intersectObjects(roots[r].children, true);
        for (let i = 0; i < hits.length; i++) {
          const found = kindOf(hits[i].object);
          if (found) return found;
        }
      }
      return null;
    }
    function pick(clientX, clientY) { return pickAt(false, clientX, clientY); }
    function gaze() { return pickAt(true); }

    function resize(cssW, cssH) {
      renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
      renderer.setSize(cssW, cssH, false);
      camera.aspect = cssW / Math.max(1, cssH);
      camera.updateProjectionMatrix();
    }

    function addBox(x, y, z, w, h, d, material, shadow) {
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);
      mesh.position.set(x, y, z);
      mesh.castShadow = !!shadow;
      mesh.receiveShadow = true;
      meshParent.add(mesh);
      return mesh;
    }

    function mullion(x, y, z, w, h, d) {
      addBox(x, y, z, w, h, d, mat(0x4a2c1c), false);
    }

    function bulb(x, y, z) {
      const mesh = new THREE.Mesh(
        new THREE.SphereGeometry(0.08, 16, 12),
        new THREE.MeshStandardMaterial({ color: 0xffe0a8, emissive: 0xffb15a, emissiveIntensity: 2, roughness: 0.4 })
      );
      mesh.position.set(x, y, z);
      meshParent.add(mesh);
      addBox(x, y + 0.12, z, 0.02, 0.18, 0.02, mat(0x2a211c), false);
    }

    // One ski mesh family, three skins by tier. Color is a material
    // parameter so mechanics can recolor any issued pair (see SYNC.md).
    function makeSki(skinId, colorHex) {
      const skin = SKI_SKINS[skinId] || SKI_SKINS.ski1;
      const g = new THREE.Group();
      const L = skin.length;
      const W = skin.width;
      const top = mat(colorHex, { roughness: skin.rough });
      // Plank stands upright in the rack; length runs along Y.
      const plank = new THREE.Mesh(new THREE.BoxGeometry(W, L, 0.016), top);
      plank.castShadow = true;
      g.add(plank);
      // Upturned tip (skis only; snowboard stays blunt).
      if (!skin.board) {
        const tip = new THREE.Mesh(new THREE.BoxGeometry(W, 0.09, 0.014), top);
        tip.position.set(0, L / 2 + 0.035, 0.03);
        tip.rotation.x = -0.5;
        tip.castShadow = true;
        g.add(tip);
      }
      // Binding block.
      const binding = new THREE.Mesh(
        new THREE.BoxGeometry(W * 0.7, 0.14, 0.03),
        mat(0x22262c, { roughness: 0.5, metalness: 0.25 })
      );
      binding.position.set(0, skin.board ? 0 : -L * 0.08, 0.02);
      g.add(binding);
      if (skin.stripe) {
        const stripe = new THREE.Mesh(
          new THREE.BoxGeometry(W * 0.28, L * 0.94, 0.004),
          mat(0xf4f0e6, { roughness: 0.3 })
        );
        stripe.position.z = 0.01;
        g.add(stripe);
      }
      if (skin.edges) {
        [-1, 1].forEach(function (s) {
          const edge = new THREE.Mesh(
            new THREE.BoxGeometry(0.005, L * 0.98, 0.018),
            mat(0xb8c2cc, { roughness: 0.25, metalness: 0.8 })
          );
          edge.position.x = s * (W / 2);
          g.add(edge);
        });
      }
      return g;
    }

    function skiRack(x, y, z) {
      addBox(x, 0.15, z, 0.5, 0.08, 1.4, mat(0x4a2c1c), true);
      addBox(x, 1.15, z, 0.08, 1.7, 0.08, mat(0x3a241c), true);
    }

    function helmetShelves(x, z) {
      const colors = [0xf7f4ee, 0xc4374a, 0x1d3557, 0xe07a2f, 0x22262c, 0xf2f2f2];
      for (let row = 0; row < 3; row++) {
        addBox(x, 0.85 + row * 0.48, z, 0.42, 0.05, 1.5, mat(0x5c3a2c), true);
        for (let i = 0; i < 2; i++) {
          const helm = new THREE.Mesh(
            new THREE.SphereGeometry(0.13, 18, 14),
            mat(colors[row * 2 + i], { roughness: 0.35 })
          );
          helm.scale.y = 0.82;
          helm.position.set(x - 0.02, 1.02 + row * 0.48, z - 0.28 + i * 0.5);
          helm.castShadow = true;
          meshParent.add(helm);
        }
      }
    }

    function benchPerson(x, z) {
      addBox(x, 0.42, z, 1.1, 0.08, 0.42, mat(0x6b4032), true);
      addBox(x - 0.42, 0.22, z, 0.08, 0.4, 0.36, mat(0x3a241c), false);
      addBox(x + 0.42, 0.22, z, 0.08, 0.4, 0.36, mat(0x3a241c), false);
      const person = makePerson(0x2f5f93, true);
      person.position.set(x, 0, z - 0.02);
      meshParent.add(person);
      const boot = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.1, 0.28), mat(0x2a211c));
      boot.position.set(x + 0.28, 0.08, z + 0.2);
      meshParent.add(boot);
    }

    function rackPerson(x, z) {
      const person = makePerson(0x3d6b4f, false);
      person.position.set(x, 0, z);
      person.rotation.y = -0.8;
      meshParent.add(person);
      const held = new THREE.Mesh(new THREE.BoxGeometry(0.06, 1.2, 0.08), mat(0x2f6fad, { roughness: 0.35 }));
      held.position.set(x + 0.22, 1.15, z + 0.05);
      held.rotation.z = 0.15;
      meshParent.add(held);
    }

    function makePerson(color, sitting) {
      const g = new THREE.Group();
      const cloth = mat(color, { roughness: 0.8 });
      const skin = mat(0xf0c2a8, { roughness: 0.55 });
      const pants = mat(0x2c333c, { roughness: 0.85 });
      const head = new THREE.Mesh(new THREE.SphereGeometry(0.13, 18, 14), skin);
      const torso = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.48, 0.2), cloth);
      const legL = new THREE.Mesh(new THREE.BoxGeometry(0.12, sitting ? 0.28 : 0.72, 0.12), pants);
      const legR = legL.clone();
      if (sitting) {
        head.position.set(0, 1.18, 0);
        torso.position.set(0, 0.86, 0);
        legL.position.set(-0.1, 0.58, 0.16);
        legR.position.set(0.1, 0.58, 0.16);
        legL.rotation.x = 1.2;
        legR.rotation.x = 1.15;
      } else {
        head.position.set(0, 1.62, 0);
        torso.position.set(0, 1.22, 0);
        legL.position.set(-0.1, 0.46, 0);
        legR.position.set(0.1, 0.46, 0);
      }
      g.add(head, torso, legL, legR);
      g.traverse(function (o) { o.castShadow = true; });
      return g;
    }

    function mountain(x, z, r, h) {
      const mesh = new THREE.Mesh(new THREE.ConeGeometry(r, h, 7), rockMat);
      mesh.position.set(x, h * 0.35, z);
      mesh.receiveShadow = true;
      meshParent.add(mesh);
      // Snow cap.
      const cap = new THREE.Mesh(new THREE.ConeGeometry(r * 0.42, h * 0.42, 7), snowMat);
      cap.position.set(x, h * 0.35 + h * 0.3, z);
      meshParent.add(cap);
    }

    function pine(x, z, s) {
      const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.08 * s, 0.1 * s, 0.5 * s, 6), mat(0x4a3424));
      trunk.position.set(x, 0.25 * s, z);
      const top = new THREE.Mesh(new THREE.ConeGeometry(0.55 * s, 1.6 * s, 7), pineMat);
      top.position.set(x, 1.05 * s, z);
      top.castShadow = true;
      meshParent.add(trunk, top);
    }

    function tower(group, x, z) {
      const pole = new THREE.Mesh(new THREE.BoxGeometry(0.16, 2.6, 0.16), mat(0x4d5968, { metalness: 0.35, roughness: 0.45 }));
      pole.position.set(x, 1.3, z);
      pole.userData.kind = "lift";
      group.add(pole);
      const arm = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.08, 0.08), mat(0x2a3138, { metalness: 0.4 }));
      arm.position.set(x, 2.15, z);
      group.add(arm);
    }

    // Одноместная шайба: шест от каната (y≈2.15) вниз к диску на высоте бедра.
    function platter(group, x, z) {
      const g = new THREE.Group();
      g.position.set(x, 0, z);
      const hanger = new THREE.Mesh(new THREE.BoxGeometry(0.035, 1.2, 0.035), mat(0x2a3138, { metalness: 0.4 }));
      hanger.position.set(-0.25, 1.55, 0);
      const disc = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.17, 0.035, 14), mat(0xe8b23a, { roughness: 0.5 }));
      disc.position.set(-0.25, 0.95, 0);
      hanger.userData.kind = "lift";
      g.add(hanger, disc);
      group.add(g);
      return g;
    }

    function snowmobile() {
      const g = new THREE.Group();
      g.userData.kind = "machine";
      const orange = mat(0xd4652a, { roughness: 0.45 });
      const darkOrange = mat(0x8a3a16, { roughness: 0.5 });
      const dark = mat(0x22262c, { roughness: 0.5, metalness: 0.3 });
      // Hull and hood.
      const body = new THREE.Mesh(new THREE.BoxGeometry(1.7, 0.38, 0.62), orange);
      body.position.y = 0.48;
      body.userData.body = true;
      body.castShadow = true;
      const hood = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.28, 0.55), darkOrange);
      hood.position.set(-0.35, 0.72, 0);
      hood.castShadow = true;
      // Seat with back.
      const seat = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.12, 0.42), dark);
      seat.position.set(0.35, 0.72, 0);
      const seatBack = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.22, 0.42), dark);
      seatBack.position.set(0.68, 0.82, 0);
      // Handlebar.
      const barPost = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.34, 0.05), dark);
      barPost.position.set(-0.28, 0.98, 0);
      barPost.rotation.z = 0.25;
      const bar = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.05, 0.52), dark);
      bar.position.set(-0.33, 1.14, 0);
      // Windshield.
      const shield = new THREE.Mesh(
        new THREE.BoxGeometry(0.03, 0.26, 0.44),
        new THREE.MeshStandardMaterial({ color: 0xbfe0f2, roughness: 0.1, metalness: 0.1, transparent: true, opacity: 0.55 })
      );
      shield.position.set(-0.52, 0.92, 0);
      shield.rotation.z = 0.35;
      // Headlight.
      const light = new THREE.Mesh(
        new THREE.BoxGeometry(0.08, 0.1, 0.2),
        new THREE.MeshStandardMaterial({ color: 0xffe0a8, emissive: 0xffc36a, emissiveIntensity: 1.2, roughness: 0.3 })
      );
      light.position.set(-0.72, 0.66, 0);
      // Rear track.
      const track = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.22, 0.4), dark);
      track.position.set(0.3, 0.16, 0);
      track.castShadow = true;
      // Front skis with upturned tips.
      const skiL = new THREE.Mesh(new THREE.BoxGeometry(1.3, 0.04, 0.1), dark);
      skiL.position.set(-0.55, 0.1, 0.3);
      const tipL = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.035, 0.1), dark);
      tipL.position.set(-1.2, 0.16, 0.3);
      tipL.rotation.z = 0.45;
      const skiR = skiL.clone();
      skiR.position.z = -0.3;
      const tipR = tipL.clone();
      tipR.position.z = -0.3;
      g.add(body, hood, seat, seatBack, barPost, bar, shield, light, track, skiL, tipL, skiR, tipR);
      g.traverse(function (o) {
        if (o.isMesh) o.userData.kind = "machine";
      });
      return g;
    }

    // Современный ратрак: wide cab, tracks, front blade.
    function groomerMachine() {
      const g = new THREE.Group();
      g.userData.kind = "machine";
      const paint = mat(0xd5e4ef, { roughness: 0.35, metalness: 0.15 });
      const dark = mat(0x2a3138, { roughness: 0.5, metalness: 0.3 });
      const glass = new THREE.MeshStandardMaterial({ color: 0x9fd4ee, roughness: 0.08, metalness: 0.2 });
      // Chassis.
      const base = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.5, 1.4), paint);
      base.position.y = 0.55;
      base.castShadow = true;
      // Cab with windows.
      const cab = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.8, 1.2), paint);
      cab.position.set(0.45, 1.2, 0);
      cab.castShadow = true;
      const winF = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.5, 1.0), glass);
      winF.position.set(-0.16, 1.25, 0);
      const winS = new THREE.Mesh(new THREE.BoxGeometry(0.8, 0.5, 0.06), glass);
      winS.position.set(0.45, 1.25, 0.58);
      const winS2 = winS.clone();
      winS2.position.z = -0.58;
      // Roof beacon.
      const beacon = new THREE.Mesh(
        new THREE.CylinderGeometry(0.06, 0.08, 0.14, 10),
        new THREE.MeshStandardMaterial({ color: 0xffb15a, emissive: 0xff9a2a, emissiveIntensity: 1.6, roughness: 0.3 })
      );
      beacon.position.set(0.45, 1.68, 0);
      // Tracks.
      [-1, 1].forEach(function (s) {
        const track = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.4, 0.42), dark);
        track.position.set(0, 0.28, s * 0.52);
        track.castShadow = true;
        g.add(track);
      });
      // Front blade.
      const blade = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.55, 1.9), mat(0xc4374a, { roughness: 0.4, metalness: 0.3 }));
      blade.position.set(-1.45, 0.4, 0);
      blade.rotation.z = -0.35;
      blade.castShadow = true;
      g.userData.blade = blade;
      g.add(base, cab, winF, winS, winS2, beacon, blade);
      g.traverse(function (o) {
        if (o.isMesh) o.userData.kind = "machine";
      });
      return g;
    }

    // Рабочий орган машины (ковш ратраков 2–4 / волокуша снегохода 1):
    // все части, чьи имена начинаются с префикса, собираются в pivot-группу,
    // чтобы опускать/поднимать орган целиком через drive.bladeDown.
    function makeWorkPivot(model, prefix) {
      const base = prefix === "drag" ? "drag" : "blade";
      const parts = [];
      model.traverse(function (o) {
        if (!o.name) return;
        const clean = o.name.replace(/\.\d+$/, "");
        if (clean === base || clean.indexOf(base + "_") === 0) parts.push(o);
      });
      if (!parts.length) return null;
      model.updateMatrixWorld(true);
      const bb = new THREE.Box3();
      parts.forEach(function (p) { bb.expandByObject(p); });
      const c = bb.getCenter(new THREE.Vector3());
      const pivot = new THREE.Group();
      model.add(pivot);
      pivot.position.copy(model.worldToLocal(c.clone()));
      parts.forEach(function (p) { pivot.attach(p); });
      return pivot;
    }

    function snowY(x, z) {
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

    function layStrip(mesh, s) {
      const w = Math.max(0.05, s.w || 1);
      const l = Math.max(0.05, s.l || 1);
      const segX = Math.max(1, Math.min(4, Math.ceil(w / 1.1)));
      const segZ = Math.max(1, Math.min(40, Math.ceil(l / 1.6)));
      const sx = typeof s.x === "number" ? s.x : 0;
      const sz = typeof s.z === "number" ? s.z : 0;
      const same = mesh.userData.owned && mesh.userData.segX === segX && mesh.userData.segZ === segZ &&
        Math.abs(mesh.userData.w - w) < 0.02 && Math.abs(mesh.userData.l - l) < 0.02;
      if (!same) {
        const next = new THREE.PlaneGeometry(w, l, segX, segZ);
        next.rotateX(-Math.PI / 2);
        if (mesh.userData.owned) mesh.geometry.dispose();
        mesh.geometry = next;
        mesh.userData.owned = true;
        mesh.userData.segX = segX;
        mesh.userData.segZ = segZ;
        mesh.userData.w = w;
        mesh.userData.l = l;
        const src = next.attributes.position;
        const base = new Float32Array(src.count * 2);
        for (let i = 0; i < src.count; i++) {
          base[i * 2] = src.getX(i);
          base[i * 2 + 1] = src.getZ(i);
        }
        mesh.userData.base = base;
      }
      const pos = mesh.geometry.attributes.position;
      const base = mesh.userData.base;
      for (let i = 0; i < pos.count; i++) {
        const lx = base[i * 2];
        const lz = base[i * 2 + 1];
        pos.setXYZ(i, lx, snowY(sx + lx, sz + lz) + 0.16, lz);
      }
      pos.needsUpdate = true;
      mesh.geometry.computeVertexNormals();
      mesh.position.set(sx, 0, sz);
      mesh.rotation.set(0, 0, 0);
      mesh.scale.set(1, 1, 1);
    }
    function syncStrips(list) {
      const n = Math.min(list.length, 160);
      while (stripPool.length < n) {
        const m = new THREE.Mesh(stripGeo, stripMat);
        m.renderOrder = 3;
        stripsRoot.add(m);
        stripPool.push(m);
      }
      for (let i = 0; i < stripPool.length; i++) {
        const m = stripPool[i];
        if (i < n) {
          m.visible = true;
          layStrip(m, list[i] || {});
        } else {
          m.visible = false;
        }
      }
    }
    let guideMesh = null;
    let guideKey = "";
    function syncGuide(g) {
      if (!g || typeof g.x0 !== "number") {
        if (guideMesh) guideMesh.visible = false;
        return;
      }
      const key = g.x0 + "," + g.x1 + "," + g.z0 + "," + g.z1;
      if (key !== guideKey) {
        guideKey = key;
        if (guideMesh) {
          scene.remove(guideMesh);
          guideMesh.geometry.dispose();
        }
        const cx = (g.x0 + g.x1) / 2;
        let zDown = g.z0;
        for (let z = g.z0; z <= g.z1; z += 0.4) {
          if (snowY(cx, z) >= 0.45) zDown = z;
        }
        // Пунктир: отдельные штрихи вдоль полосы (дизайн-документ от
        // 2026-11-29). Вершины сразу в мировых координатах, штрих выше
        // серого покрова (+0.05) и белых полос (+0.08) — без мерцания.
        const DASH = 2.2, GAP = 1.6, COLS = 4, ROWS = 3, LIFT = 0.10;
        const verts = [], idx = [];
        function addDash(x0, x1, z0, z1) {
          const base = verts.length / 3;
          for (let j = 0; j <= ROWS; j++) {
            const z = z0 + (z1 - z0) * (j / ROWS);
            for (let i = 0; i <= COLS; i++) {
              const x = x0 + (x1 - x0) * (i / COLS);
              verts.push(x, snowY(x, z) + LIFT, z);
            }
          }
          for (let j = 0; j < ROWS; j++) {
            for (let i = 0; i < COLS; i++) {
              const a = base + j * (COLS + 1) + i, b = a + 1;
              const c = a + COLS + 1, d = c + 1;
              idx.push(a, c, b, b, c, d);
            }
          }
        }
        for (let z = g.z0; z + DASH <= zDown + 0.001; z += DASH + GAP) {
          addDash(g.x0, g.x1, z, Math.min(z + DASH, zDown));
        }
        const geo = new THREE.BufferGeometry();
        geo.setAttribute("position", new THREE.Float32BufferAttribute(verts, 3));
        geo.setIndex(idx);
        geo.computeVertexNormals();
        guideMesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({
          color: 0xf2c14e, transparent: true, opacity: 0.82,
          depthTest: true, depthWrite: false, side: THREE.DoubleSide,
        }));
        guideMesh.renderOrder = 2;
        scene.add(guideMesh);
      }
      guideMesh.visible = true;
    }

    // Свежая раскатанная полоса (кордуруй) на склоне: плоскость 1×27 м,
    // ширина задаётся через scale.x в момент кадра (см. frame и SYNC.md).
    function corduroyStrip() {
      const c = document.createElement("canvas");
      c.width = 64;
      c.height = 64;
      const g = c.getContext("2d");
      g.fillStyle = "#f2f7fc";
      g.fillRect(0, 0, 64, 64);
      g.fillStyle = "#d9e8f4";
      for (let i = 0; i < 64; i += 8) g.fillRect(0, i, 64, 3);
      const tex = new THREE.CanvasTexture(c);
      tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
      tex.repeat.set(1, 90);
      tex.anisotropy = 4;
      tex.colorSpace = THREE.SRGBColorSpace;
      const geo = new THREE.PlaneGeometry(1, 27);
      geo.rotateX(-Math.PI / 2);
      const mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({
        map: tex,
        roughness: 0.95,
        transparent: true,
        opacity: 0.9,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -1,
      }));
      mesh.position.set(0, 0.035, -20.5);
      mesh.receiveShadow = true;
      return mesh;
    }

    function snowPoints() {
      const n = 280;
      const arr = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) {
        arr[i * 3] = (Math.random() - 0.5) * 16;
        arr[i * 3 + 1] = Math.random() * 6;
        arr[i * 3 + 2] = (Math.random() - 0.5) * 18;
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute("position", new THREE.BufferAttribute(arr, 3));
      const pts = new THREE.Points(
        geo,
        new THREE.PointsMaterial({ color: 0xffffff, size: 0.045, transparent: true, opacity: 0.85, depthWrite: false })
      );
      return pts;
    }

    function cloudBank() {
      const g = new THREE.Group();
      const cloudMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1, transparent: true, opacity: 0.85 });
      const spots = [
        [-14, 9.5, -34, 3.2],
        [4, 10.5, -42, 4.1],
        [18, 8.8, -30, 2.6],
        [-4, 11, -48, 4.8],
      ];
      spots.forEach(function (s) {
        const puff = new THREE.Group();
        for (let i = 0; i < 3; i++) {
          const b = new THREE.Mesh(new THREE.SphereGeometry(s[3] * (0.55 + i * 0.2), 12, 8), cloudMat);
          b.scale.y = 0.38;
          b.position.set(i * s[3] * 0.55 - s[3] * 0.5, (i % 2) * 0.3, 0);
          puff.add(b);
        }
        puff.position.set(s[0], s[1], s[2]);
        g.add(puff);
      });
      return g;
    }

    // A guest riding the slope: person + a colored pair on the feet.
    function slopeSkier(colorHex) {
      const g = new THREE.Group();
      const person = makePerson(colorHex, false);
      person.rotation.x = 0.12;
      g.add(person);
      [-1, 1].forEach(function (s) {
        const plank = new THREE.Mesh(
          new THREE.BoxGeometry(0.07, 0.02, 1.15),
          mat(colorHex, { roughness: 0.32 })
        );
        plank.position.set(s * 0.1, 0.04, 0.12);
        plank.castShadow = true;
        g.add(plank);
      });
      return g;
    }

    // Snowboard: one wide deck, both ends upturned, two bindings.
    function makeBoard(skinId, colorHex) {
      const skin = SKI_SKINS["ski" + String(skinId).slice(-1)] || SKI_SKINS.ski1;
      const g = new THREE.Group();
      const L = skin.length * 0.92;
      const W = skin.width * 2.6;
      const deck = new THREE.Mesh(
        new THREE.BoxGeometry(W, L, 0.018),
        mat(colorHex, { roughness: skin.rough + 0.1 })
      );
      deck.castShadow = true;
      g.add(deck);
      [-1, 1].forEach(function (s) {
        const tip = new THREE.Mesh(new THREE.BoxGeometry(W, 0.08, 0.016), deck.material);
        tip.position.set(0, s * (L / 2 + 0.03), 0.028);
        tip.rotation.x = s * 0.5;
        g.add(tip);
      });
      [-0.22, 0.22].forEach(function (off) {
        const binding = new THREE.Mesh(
          new THREE.BoxGeometry(W * 0.8, 0.12, 0.035),
          mat(0x22262c, { roughness: 0.5 })
        );
        binding.position.set(0, off * L, 0.025);
        binding.rotation.z = 0.5;
        g.add(binding);
      });
      return g;
    }

    function boardStand(x, z) {
      addBox(x, 0.1, z, 0.6, 0.06, 0.24, mat(0x4a2c1c), true);
    }

    const fallMarkMap = (function () {
      const c = document.createElement("canvas");
      c.width = 128;
      c.height = 160;
      const g = c.getContext("2d");
      g.clearRect(0, 0, 128, 160);
      g.fillStyle = "#e23e3e";
      g.beginPath();
      g.moveTo(64, 8);
      g.lineTo(118, 148);
      g.lineTo(10, 148);
      g.closePath();
      g.fill();
      g.fillStyle = "#fff6ea";
      g.font = "700 92px Georgia, serif";
      g.textAlign = "center";
      g.textBaseline = "middle";
      g.fillText("!", 64, 96);
      const tex = new THREE.CanvasTexture(c);
      tex.colorSpace = THREE.SRGBColorSpace;
      return tex;
    })();

    const injuredCache = new Map();
    function makeInjured(id) {
      const g = new THREE.Group();
      const person = characterTpl ? characterTpl.clone(true) : makePerson(0xb53646, false);
      person.rotation.z = -Math.PI / 2;
      person.position.y = 0.22;
      g.add(person);
      const ring = new THREE.Mesh(
        new THREE.TorusGeometry(0.62, 0.045, 8, 32),
        new THREE.MeshBasicMaterial({ color: 0xffd34e, transparent: true, opacity: 0.75, depthWrite: false })
      );
      ring.rotation.x = Math.PI / 2;
      ring.position.y = 0.06;
      g.add(ring);
      const mark = new THREE.Mesh(
        new THREE.PlaneGeometry(0.62, 0.78),
        new THREE.MeshBasicMaterial({ map: fallMarkMap, transparent: true, depthTest: false, side: THREE.DoubleSide })
      );
      mark.position.y = 2.15;
      mark.renderOrder = 5;
      g.add(mark);
      g.traverse(function (o) {
        o.userData.kind = "injured";
        o.userData.id = id;
      });
      g.userData.ring = ring;
      g.userData.mark = mark;
      return g;
    }
    function syncInjured(list) {
      const seen = new Set();
      list.forEach(function (inj) {
        if (typeof inj.x !== "number" || typeof inj.z !== "number") return;
        if (Math.abs(inj.x) < 8) return;
        const key = String(inj.id);
        seen.add(key);
        let fig = injuredCache.get(key);
        if (!fig) {
          fig = makeInjured(inj.id);
          injuredCache.set(key, fig);
          injuredRoot.add(fig);
        }
        fig.position.set(inj.x, snowY(inj.x, inj.z), inj.z);
        fig.userData.mark.lookAt(camera.position);
        const pulse = 1 + 0.12 * Math.sin(clock.t * 4);
        fig.userData.ring.scale.setScalar(pulse);
        fig.userData.ring.material.opacity = 0.58 + 0.24 * Math.sin(clock.t * 4 + 0.7);
      });
      injuredCache.forEach(function (fig, key) {
        if (seen.has(key)) return;
        injuredRoot.remove(fig);
        injuredCache.delete(key);
      });
    }

    function signMesh(text) {
      const mesh = new THREE.Mesh(
        new THREE.BoxGeometry(1.35, 0.38, 0.05),
        new THREE.MeshStandardMaterial({ map: textTex(text), roughness: 0.55 })
      );
      mesh.material.map.colorSpace = THREE.SRGBColorSpace;
      return mesh;
    }

    function textTex(text) {
      const c = document.createElement("canvas");
      c.width = 512;
      c.height = 160;
      const g = c.getContext("2d");
      g.fillStyle = "#f4e4c8";
      g.fillRect(0, 0, 512, 160);
      g.strokeStyle = "#6b4032";
      g.lineWidth = 14;
      g.strokeRect(10, 10, 492, 140);
      g.fillStyle = "#3a2414";
      g.font = "600 72px Georgia, 'Times New Roman', serif";
      g.textAlign = "center";
      g.textBaseline = "middle";
      g.fillText(text.slice(0, 16), 256, 84);
      const t = new THREE.CanvasTexture(c);
      t.anisotropy = 4;
      return t;
    }

    // Табло стойки: тёмная панель с тёплой надписью; setText перерисовывает
    // текстуру только при смене строки (числа шлёт механика, см. SYNC.md).
    function makeStockPanel(text) {
      const c = document.createElement("canvas");
      c.width = 512;
      c.height = 128;
      const tex = new THREE.CanvasTexture(c);
      tex.anisotropy = 4;
      tex.colorSpace = THREE.SRGBColorSpace;
      const mesh = new THREE.Mesh(
        new THREE.BoxGeometry(1.7, 0.32, 0.06),
        new THREE.MeshStandardMaterial({ map: tex, roughness: 0.6 })
      );
      mesh.castShadow = true;
      mesh.userData.text = null;
      mesh.userData.setText = function (t) {
        const g = c.getContext("2d");
        g.fillStyle = "#332014";
        g.fillRect(0, 0, 512, 128);
        g.strokeStyle = "#c49a6c";
        g.lineWidth = 6;
        g.strokeRect(7, 7, 498, 114);
        g.fillStyle = "#ffd98a";
        g.font = "700 52px Georgia, 'Times New Roman', serif";
        g.textAlign = "center";
        g.textBaseline = "middle";
        g.fillText(String(t).slice(0, 20), 256, 68);
        tex.needsUpdate = true;
      };
      mesh.userData.setText(text);
      mesh.userData.text = text;
      return mesh;
    }

    // Склонение слова «пара» для табло: 1 ПАРА, 2–4 ПАРЫ, иначе ПАР.
    function pairsWord(n) {
      const m10 = n % 10, m100 = n % 100;
      if (m10 === 1 && m100 !== 11) return "ПАРА";
      if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return "ПАРЫ";
      return "ПАР";
    }

    function woodTexture(base, grain, light) {
      const c = document.createElement("canvas");
      c.width = 256;
      c.height = 256;
      const g = c.getContext("2d");
      g.fillStyle = base;
      g.fillRect(0, 0, 256, 256);
      for (let i = 0; i < 256; i += 8) {
        g.strokeStyle = i % 24 === 0 ? light : grain;
        g.globalAlpha = 0.22;
        g.beginPath();
        g.moveTo(0, i);
        g.bezierCurveTo(70, i + 4, 150, i - 3, 256, i + 2);
        g.stroke();
      }
      g.globalAlpha = 1;
      const t = new THREE.CanvasTexture(c);
      t.wrapS = t.wrapT = THREE.RepeatWrapping;
      t.repeat.set(2, 2);
      t.colorSpace = THREE.SRGBColorSpace;
      return t;
    }

    function snowTexture() {
      const c = document.createElement("canvas");
      c.width = 128;
      c.height = 128;
      const g = c.getContext("2d");
      g.fillStyle = "#f4f8fb";
      g.fillRect(0, 0, 128, 128);
      g.fillStyle = "#d5e4ef";
      for (let i = 0; i < 40; i++) g.fillRect(Math.random() * 128, Math.random() * 128, 3, 2);
      const t = new THREE.CanvasTexture(c);
      t.wrapS = t.wrapT = THREE.RepeatWrapping;
      t.repeat.set(12, 12);
      t.colorSpace = THREE.SRGBColorSpace;
      return t;
    }

    return { frame: frame, pick: pick, gaze: gaze, resize: resize };
  }

  if (typeof module !== "undefined" && module.exports) {
    module.exports = {
      sleepNight: sleepNight,
      snowfallIntensity: snowfallIntensity,
      riderBodyYaw: riderBodyYaw,
      shaibaLoopPose: shaibaLoopPose,
      shaibaCableOffset: shaibaCableOffset,
      serpentineX: serpentineX,
      liftGuestX: liftGuestX,
      liftTowVisible: liftTowVisible,
      stockCounts: stockCounts,
    };
  }
  if (typeof window !== "undefined") window.ShopWorld = { create: create };
})();
