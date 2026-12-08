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
    const entry = clamp01((-z - 27) / 2);
    return baseX + (17.4 - baseX) * entry;
  }
  function liftTowVisible(phase, z) {
    return phase === "up" && z <= -27 && z >= -85;
  }
  function stockCounts(values) {
    if (!Array.isArray(values) || values.length < 5) return null;
    return values.slice(0, 5).map(function (value) {
      const n = Number(value);
      return Number.isFinite(n) ? Math.max(0, Math.floor(n)) : 0;
    });
  }

  function chaseDistance(ray, distance, solids, hit) {
    let clear = distance;
    for (const box of solids) {
      if (box.containsPoint(ray.origin) || !ray.intersectBox(box, hit)) continue;
      const obstruction = ray.origin.distanceTo(hit);
      if (obstruction < clear) clear = Math.max(0, obstruction - 0.28);
    }
    return clear;
  }

  function garageSurfaceHeight(floor, x, z, snow, rampLength) {
    if (z < floor.min.z || z > floor.max.z || x < floor.min.x || x > floor.max.x + rampLength) return snow;
    const along = clamp01((x - floor.max.x) / rampLength);
    return floor.max.y + (snow - floor.max.y) * along;
  }

  const alpineNoise = [
    "float alpineHash(vec2 p) {",
    "  vec3 q = fract(vec3(p.xyx) * 0.1031);",
    "  q += dot(q, q.yzx + 33.33);",
    "  return fract((q.x + q.y) * q.z);",
    "}",
    "float alpineNoise(vec2 p) {",
    "  vec2 i = floor(p);",
    "  vec2 t = fract(p);",
    "  t *= t * (3.0 - 2.0 * t);",
    "  return mix(mix(alpineHash(i), alpineHash(i + vec2(1.0, 0.0)), t.x),",
    "             mix(alpineHash(i + vec2(0.0, 1.0)), alpineHash(i + vec2(1.0)), t.x), t.y);",
    "}",
  ].join("\n");

  function create(canvas) {
    const THREE = window.THREE;
    if (!THREE || !canvas) return null;

    const renderer = new THREE.WebGLRenderer({ canvas: canvas, antialias: true, alpha: false });
    renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    // Мягкая картинка (только вид, механику не трогает). ACES с экспозицией
    // 1.28 выбеливал дерево до бежевого пластика. Кривая Khronos PBR Neutral
    // держит цвет материала как есть и сжимает только яркие блики и снег.
    // Если в сборке three нет заглушки CustomToneMapping — остаётся ACES.
    let softTone = false;
    (function softToneCurve() {
      const chunks = THREE.ShaderChunk;
      const stub = "vec3 CustomToneMapping( vec3 color ) { return color; }";
      const src = chunks && chunks.tonemapping_pars_fragment;
      if (!src) return;
      if (src.indexOf("letitsnowNeutral") >= 0) { softTone = true; return; }
      if (src.indexOf(stub) < 0) return;
      chunks.tonemapping_pars_fragment = src.replace(stub, [
        "// letitsnowNeutral",
        "vec3 CustomToneMapping( vec3 color ) {",
        "  const float startCompression = 0.76;",
        "  const float desaturation = 0.15;",
        "  color *= toneMappingExposure;",
        "  float x = min( color.r, min( color.g, color.b ) );",
        "  float offset = x < 0.08 ? x - 6.25 * x * x : 0.04;",
        "  color -= offset;",
        "  float peak = max( color.r, max( color.g, color.b ) );",
        "  if ( peak < startCompression ) return color;",
        "  float d = 1.0 - startCompression;",
        "  float newPeak = 1.0 - d * d / ( peak + d - startCompression );",
        "  color *= newPeak / peak;",
        "  float g = 1.0 - 1.0 / ( desaturation * ( peak - newPeak ) + 1.0 );",
        "  return mix( color, vec3( newPeak ), g );",
        "}",
      ].join("\n"));
      softTone = true;
    })();
    renderer.toneMapping = softTone ? THREE.CustomToneMapping : THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = softTone ? 1.0 : 0.95;
    renderer.shadowMap.enabled = true;
    // PCF с shadow.radius: край тени размывается шире, чем у PCFSoft.
    renderer.shadowMap.type = THREE.PCFShadowMap;

    // Виньетка поверх кадра (CSS, нулевая цена по производительности):
    // тёплая и слабее прежней, чтобы углы не уходили в синюю грязь.
    if (typeof document !== "undefined" && canvas.parentElement) {
      const host = canvas.parentElement;
      if (getComputedStyle(host).position === "static") host.style.position = "relative";
      const vig = document.createElement("div");
      vig.style.cssText =
        "position:absolute;inset:0;pointer-events:none;z-index:2;" +
        "background:radial-gradient(ellipse at 50% 44%, rgba(0,0,0,0) 58%, rgba(46,26,18,0.20) 100%);";
      host.appendChild(vig);
    }

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x8ecaf0);
    scene.fog = new THREE.Fog(0xc5e4f6, 22, 78);

    const camera = new THREE.PerspectiveCamera(52, 16 / 9, 0.08, 120);
    const clock = { t: 0, name: "" };
    // Следящая камера поездки (opts.drive) и плавность ковша (drive.bladeDown).
    const chasePos = new THREE.Vector3();
    const chasePivot = new THREE.Vector3();
    const chaseHit = new THREE.Vector3();
    const chaseRay = new THREE.Ray();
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
    sun.shadow.mapSize.set(2048, 2048);
    sun.shadow.camera.near = 1;
    sun.shadow.camera.far = 110;
    sun.shadow.camera.left = -40;
    sun.shadow.camera.right = 40;
    sun.shadow.camera.top = 40;
    sun.shadow.camera.bottom = -40;
    sun.shadow.bias = -0.0006;
    // normalBias выше прежнего 0.04: широкое размытие без него даёт рябь на пологом снегу.
    sun.shadow.normalBias = 0.11;
    sun.shadow.radius = 2.6; // мягкий край тени (см. PCFShadowMap выше)
    // Карта теней едет за игроком, иначе на верхнем склоне снег снова плоский.
    sun.shadow.camera.left = -24;
    sun.shadow.camera.right = 24;
    sun.shadow.camera.top = 24;
    sun.shadow.camera.bottom = -24;
    scene.add(sun);
    scene.add(sun.target);
    // Небо синее сверху, тёплый отсвет снизу: у шаров и коробок появляется
    // объём, а тень на снегу выходит голубой, не серой.
    const hemi = new THREE.HemisphereLight(0xb4cef1, 0xaaa49c, 1.15);
    scene.add(hemi);

    // Тёплые лампы зала. Днём горят вполсилы (раньше 20 %), к вечеру — в полную:
    // тёплые пятна на дереве против холодного света из окна.
    const LAMP_DAY = 0.55;
    const warmLights = []; // { light, base, day } — уровень раздаёт applyDay
    const warmHalos = []; // мягкие ореолы у лампочек (спрайты, не блум)
    function warmLight(light, base, dayLevel) {
      warmLights.push({ light: light, base: base, day: dayLevel == null ? LAMP_DAY : dayLevel });
      return light;
    }
    const lampA = warmLight(new THREE.PointLight(0xffdbad, 7, 5.2, 2), 7);
    lampA.position.set(-1.4, 2.55, 3.2);
    scene.add(lampA);
    const lampB = warmLight(new THREE.PointLight(0xffdfb8, 7, 5.2, 2), 7);
    lampB.position.set(1.8, 2.5, 2.2);
    scene.add(lampB);

    // Day cycle: mechanics sends opts.dayT (0..1 of the open day, see
    // SYNC.md); groom phase is dawn. Sun, lamps, sky and fog follow it.
    const skyDay = 0x8ecaf0, skyLow = 0x8ecaf0;
    const fogDay = 0xadc7df, fogLow = 0xc1bdc8;
    const sunNoon = 0xfff0d7, sunWarm = 0xffbc8d;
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

    // --- Градиентный небесный купол вместо плоского фона ---
    // Цвета гоняются дневным циклом через uniforms в applyDay.
    const skyUni = {
      topColor: { value: new THREE.Color(0x2e6db4) },
      horizonColor: { value: new THREE.Color(0xcfe7f7) },
      bottomColor: { value: new THREE.Color(0x9db8cc) },
      sunDir: { value: new THREE.Vector3(0, 1, 0) },
      sunColor: { value: new THREE.Color(0xfff2dd) },
      sunGlow: { value: 1.0 },
      cloudShift: { value: 0.0 },
    };
    const skyMat2 = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      uniforms: skyUni,
      vertexShader: [
        "varying vec3 vDir;",
        "void main() {",
        "  vDir = position;",
        "  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);",
        "}",
      ].join("\n"),
      fragmentShader: [
        "uniform vec3 topColor, horizonColor, bottomColor, sunColor;",
        "uniform vec3 sunDir;",
        "uniform float sunGlow, cloudShift;",
        "varying vec3 vDir;",
        alpineNoise,
        "void main() {",
        "  vec3 d = normalize(vDir);",
        "  float h = d.y;",
        "  vec3 sky = h > 0.0",
        "    ? mix(horizonColor, topColor, pow(min(h * 1.55, 1.0), 0.6))",
        "    : mix(horizonColor, bottomColor, min(-h * 3.0, 1.0));",
        "  float s = max(dot(d, normalize(sunDir)), 0.0);",
        "  vec2 cloudUV = d.xz / max(0.34, h + 0.44) * vec2(2.6, 4.7);",
        "  cloudUV.x += cloudShift;",
        "  float cloud = alpineNoise(cloudUV) * 0.58",
        "              + alpineNoise(cloudUV * 2.08 + 17.0) * 0.29",
        "              + alpineNoise(cloudUV * 4.29 - 6.0) * 0.13;",
        "  cloud = smoothstep(0.57, 0.83, cloud) * smoothstep(0.055, 0.2, h);",
        "  vec3 cloudLight = mix(horizonColor, sunColor, 0.38 + s * 0.37);",
        "  sky = mix(sky, cloudLight, cloud * sunGlow * 0.64);",
        "  sky += sunColor * (pow(s, 620.0) * 1.7 + pow(s, 12.0) * 0.23) * sunGlow;",
        "  gl_FragColor = vec4(sky, 1.0);",
        // Раньше купол выводил линейный цвет без перевода в sRGB: небо
        // выходило темнее и грязнее заданных цветов (ночная синь в полдень).
        "  gl_FragColor = linearToOutputTexel(gl_FragColor);",
        "}",
      ].join("\n"),
    });
    const skyDome = new THREE.Mesh(new THREE.SphereGeometry(100, 32, 16), skyMat2);
    skyDome.renderOrder = -1;
    scene.add(skyDome);

    // --- Окружающий свет (IBL) из того же неба: убирает «пластилиновость»
    // плоских материалов, даёт мягкие отражения и глубину теней. ---
    // Яркость отражённого неба урезана (ENV_GAIN): в полную силу оно заливало
    // зал под крышей ровным молочным светом и съедало тени на улице.
    const ENV_GAIN = 0.5;
    (function bakeEnvironment() {
      const pmrem = new THREE.PMREMGenerator(renderer);
      const envScene = new THREE.Scene();
      const envSky = skyMat2.clone();
      envSky.uniforms.topColor.value.multiplyScalar(ENV_GAIN);
      envSky.uniforms.horizonColor.value.multiplyScalar(ENV_GAIN);
      envSky.uniforms.bottomColor.value.multiplyScalar(ENV_GAIN);
      envSky.uniforms.sunGlow.value = 0;
      envScene.add(new THREE.Mesh(new THREE.SphereGeometry(60, 32, 16), envSky));
      const ground = new THREE.Mesh(
        new THREE.CircleGeometry(50, 24),
        new THREE.MeshBasicMaterial({ color: new THREE.Color(0xdfe9f2).multiplyScalar(ENV_GAIN) })
      );
      ground.rotation.x = -Math.PI / 2;
      ground.position.y = -2;
      envScene.add(ground);
      scene.environment = pmrem.fromScene(envScene, 0.06).texture;
      pmrem.dispose();
    })();

    function applyDay(opts) {
      const t = opts.title
        ? 0.16
        : opts.phase === "groom"
        ? 0
        : (typeof opts.dayT === "number" ? Math.max(0, Math.min(1, opts.dayT)) : 0.3);
      const night = sleepNight(opts.sleepT);
      const up = Math.sin(Math.PI * (0.06 + 0.88 * t)); // sun height 0..1..0
      const a = 0.28 + (Math.PI - 0.56) * t;
      const sx = Math.cos(a) * 22;
      const sy = 1.5 + up * 14;
      sun.position.set(camera.position.x + sx, camera.position.y + sy, camera.position.z - 9);
      sun.target.position.set(camera.position.x, camera.position.y - 1.2, camera.position.z);
      sun.shadow.camera.updateProjectionMatrix();
      sun.intensity = (1.55 + 1.45 * up) * (1 - night) + 0.08 * night;
      sun.color.copy(colA.set(sunNoon).lerp(colB.set(sunWarm), 1 - up)).lerp(colB.set(0x9ebcff), night);
      // Cold skylight keeps relief readable beneath the warm direct light.
      hemi.intensity = (0.83 + 0.20 * up) * (1 - night) + 0.14 * night;
      hemi.color.copy(colA.set(0xb6d5f6).lerp(colB.set(0xa6bee9), 1 - up)).lerp(colB.set(0x8fa8d8), night);
      const glow = t < 0.7 ? 0 : (t - 0.7) / 0.3; // lamps fade in near dusk
      for (let wi = 0; wi < warmLights.length; wi++) {
        const wl = warmLights[wi];
        wl.light.intensity = wl.base * ((wl.day + (1 - wl.day) * glow) * (1 - night) + night);
      }
      const haloLevel = (0.34 + 0.4 * glow) * (1 - night) + 0.74 * night;
      for (let hi = 0; hi < warmHalos.length; hi++) warmHalos[hi].material.opacity = haloLevel;
      twinkleGarland((0.84 + 0.16 * glow) * (1 - night) + night);
      scene.background.copy(colA.set(skyDay).lerp(colB.set(skyLow), 1 - up)).lerp(colB.set(0x071426), night);
      // Тёплая дымка у горизонта на рассвете/закате — сливает туман с куполом.
      scene.fog.color.copy(colA.set(fogDay).lerp(colB.set(fogLow), 1 - up)).lerp(colB.set(0x14253b), night);
      nightSky.visible = night > 0.01;
      starMat.opacity = night;
      moonMat.opacity = night;
      // Купол неба следует за камерой и повторяет состояние дня.
      skyDome.position.copy(camera.position);
      skyUni.topColor.value.copy(colA.set(0x357ab3).lerp(colB.set(0x344c79), 1 - up)).lerp(colB.set(0x050d1c), night);
      skyUni.horizonColor.value.copy(scene.fog.color);
      skyUni.bottomColor.value.copy(colA.set(0x9db8cc).lerp(colB.set(0x6b7b96), 1 - up)).lerp(colB.set(0x030910), night);
      skyUni.sunDir.value.subVectors(sun.position, sun.target.position).normalize();
      skyUni.sunColor.value.copy(sun.color);
      skyUni.sunGlow.value = (0.35 + 0.65 * up) * (1 - night);
      skyUni.cloudShift.value = (clock.t * 0.010) % 512;
    }

    const fallbackGround = new THREE.Group();
    const fallbackShop = new THREE.Group();
    const fallbackPeaks = new THREE.Group();
    const fallbackPines = new THREE.Group();
    const fallbackRacks = new THREE.Group();
    const fallbackPorch = new THREE.Group();
    const fallbackTable = new THREE.Group();
    scene.add(fallbackGround, fallbackShop, fallbackPeaks, fallbackPines, fallbackRacks, fallbackPorch, fallbackTable);
    let meshParent = fallbackShop;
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
    // Общее основание под настилом GLB и его процедурной заменой.
    const porchStone = mat(0x666a69, { roughness: 0.94 });
    addBox(0, -0.37, -0.86, 2.42, 0.80, 1.64, porchStone, true);
    addBox(0, -0.46, -1.78, 2.30, 0.60, 0.46, porchStone, true);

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

    const awardRoot = new THREE.Group();
    awardRoot.name = "Achievement display";
    const displayedAwards = new Map();
    const awardShelfHeights = [];
    function makeAward(achievement, tier) {
      const award = new THREE.Group();
      award.name = achievement.name;
      const tones = [0xcd8c5c, 0xb9cedd, 0xf2bc59];
      const metal = dmat(tones[tier], 0.29, { metalness: 0.58 });
      const dark = dmat(0x302a27, 0.70);
      const enamel = dmat({ skis: 0x265679, boards: 0x326c67, earn: 0x593d6b, rescues: 0x9b3637 }[achievement.group], 0.39);
      const ivory = dmat(0xf6e6c6, 0.42);

      prop(new THREE.BoxGeometry(0.27, 0.023, 0.19), dark, 0, 0.0115, 0, award);
      prop(new THREE.BoxGeometry(0.255, 0.057, 0.168), dark, 0, 0.051, 0, award);
      prop(new THREE.BoxGeometry(0.26, 0.009, 0.173), metal, 0, 0.081, 0, award);
      const plate = canvasTex(512, 132, function (g, w, h) {
        g.fillStyle = "#342c26";
        g.fillRect(0, 0, w, h);
        g.strokeStyle = "#d8ae6d";
        g.lineWidth = 5;
        g.strokeRect(7, 7, w - 14, h - 14);
        g.textAlign = "center";
        g.textBaseline = "middle";
        g.fillStyle = "#fff1d2";
        g.font = "700 43px Segoe UI, sans-serif";
        g.fillText(achievement.name, w / 2, h * 0.37, w - 37);
        g.fillStyle = "#d4c2a9";
        g.font = "32px Segoe UI, sans-serif";
        g.fillText(achievement.text, w / 2, h * 0.72, w - 37);
      });
      prop(new THREE.PlaneGeometry(0.244, 0.054), new THREE.MeshBasicMaterial({ map: plate }), 0, 0.051, 0.085, award).castShadow = false;

      const figure = new THREE.Group();
      figure.position.y = 0.0855;
      figure.scale.setScalar(1 + tier * 0.09);
      award.add(figure);
      if (achievement.group === "skis") {
        for (const sign of [-1, 1]) {
          const ski = new THREE.Group();
          ski.position.z = sign * 0.014;
          ski.rotation.z = sign * 0.31;
          prop(new THREE.CapsuleGeometry(0.019, 0.20, 5, 10), metal, 0, 0.125, 0, ski);
          prop(new THREE.BoxGeometry(0.015, 0.119, 0.008), enamel, 0, 0.153, 0.018, ski);
          prop(new THREE.BoxGeometry(0.035, 0.022, 0.027), dark, 0, 0.091, 0.013, ski);
          figure.add(ski);
        }
      } else if (achievement.group === "boards") {
        const board = new THREE.Group();
        board.rotation.z = -0.16;
        prop(new THREE.CapsuleGeometry(0.043, 0.15, 6, 12), metal, 0, 0.124, 0, board).scale.z = 0.25;
        prop(new THREE.CapsuleGeometry(0.036, 0.148, 6, 12), enamel, 0, 0.124, 0.009, board).scale.z = 0.17;
        for (const y of [0.087, 0.158]) {
          const binding = prop(new THREE.BoxGeometry(0.064, 0.018, 0.015), ivory, 0, y, 0.017, board);
          binding.rotation.z = 0.24;
        }
        figure.add(board);
      } else if (achievement.group === "earn") {
        prop(new THREE.CylinderGeometry(0.045, 0.063, 0.055, 20), metal, 0, 0.028, 0, figure);
        const coin = prop(new THREE.CylinderGeometry(0.087, 0.087, 0.028, 36), metal, 0, 0.13, 0, figure);
        coin.rotation.x = Math.PI / 2;
        const inset = prop(new THREE.CylinderGeometry(0.071, 0.071, 0.006, 32), enamel, 0, 0.13, 0.015, figure);
        inset.rotation.x = Math.PI / 2;
        const star = new THREE.Shape();
        for (let i = 0; i < 10; i++) {
          const angle = Math.PI / 2 + i * Math.PI / 5;
          const radius = i % 2 ? 0.025 : 0.053;
          star[i ? "lineTo" : "moveTo"](Math.cos(angle) * radius, Math.sin(angle) * radius);
        }
        star.closePath();
        prop(new THREE.ExtrudeGeometry(star, { depth: 0.007, bevelEnabled: false }), metal, 0, 0.13, 0.019, figure);
      } else {
        const shield = new THREE.Shape();
        shield.moveTo(-0.085, 0.227);
        shield.lineTo(0.085, 0.227);
        shield.lineTo(0.074, 0.10);
        shield.quadraticCurveTo(0.064, 0.048, 0, 0.01);
        shield.quadraticCurveTo(-0.064, 0.048, -0.074, 0.10);
        shield.closePath();
        prop(new THREE.ExtrudeGeometry(shield, { depth: 0.025, bevelSize: 0.006, bevelThickness: 0.006, bevelSegments: 2 }), metal, 0, 0, -0.012, figure);
        const face = prop(new THREE.ShapeGeometry(shield, 10), enamel, 0, 0.015, 0.021, figure);
        face.scale.set(0.86, 0.87, 1);
        prop(new THREE.BoxGeometry(0.103, 0.028, 0.009), ivory, 0, 0.128, 0.027, figure);
        prop(new THREE.BoxGeometry(0.028, 0.103, 0.009), ivory, 0, 0.128, 0.027, figure);
      }
      return award;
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

    function headCard() {
      const c = document.createElement("canvas");
      c.width = 640;
      c.height = 280;
      const tex = new THREE.CanvasTexture(c);
      tex.colorSpace = THREE.SRGBColorSpace;
      const mesh = new THREE.Mesh(
        new THREE.PlaneGeometry(1.45, 0.64),
        new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false })
      );
      mesh.position.y = 2.28;
      mesh.renderOrder = 3;
      mesh.visible = false;
      // Табличка над головой не ловит взгляд: иначе F отдаёт скипас, пока читают заказ.
      mesh.raycast = function () {};
      let current = "";
      mesh.userData.setLines = function (text) {
        const next = text || "";
        if (next === current) return;
        current = next;
        const g = c.getContext("2d");
        g.clearRect(0, 0, c.width, c.height);
        if (!next) return;
        const lines = next.split("\n");
        const checks = lines.every(function (line) { return /^[01]\|/.test(line); });
        g.fillStyle = "rgba(255,246,234,0.96)";
        g.strokeStyle = "#6b4032";
        g.lineWidth = 10;
        g.fillRect(8, 8, c.width - 16, c.height - 16);
        g.strokeRect(8, 8, c.width - 16, c.height - 16);
        g.textBaseline = "middle";
        if (!checks) {
          g.fillStyle = "#3a2414";
          g.textAlign = "center";
          g.font = "700 58px Arial, sans-serif";
          if (lines.length === 1) g.fillText(lines[0], c.width / 2, c.height / 2);
          else {
            g.fillText(lines[0], c.width / 2, 78);
            g.font = "600 48px Arial, sans-serif";
            g.fillText(lines[1], c.width / 2, 148);
          }
          tex.needsUpdate = true;
          return;
        }
        g.textAlign = "left";
        g.font = "700 46px Arial, sans-serif";
        const rowH = (c.height - 36) / lines.length;
        lines.forEach(function (line, i) {
          const done = line.charAt(0) === "1";
          const label = line.slice(2);
          const y = 18 + i * rowH;
          const box = 54;
          const by = y + (rowH - box) / 2;
          g.fillStyle = done ? "#2f6a3a" : "#fffdf8";
          g.fillRect(28, by, box, box);
          g.strokeStyle = done ? "#2f6a3a" : "#3a2414";
          g.lineWidth = 6;
          g.strokeRect(28, by, box, box);
          if (done) {
            g.fillStyle = "#2f6a3a";
            g.fillRect(28, by, box, box);
            g.strokeStyle = "#fff6ea";
            g.lineWidth = 7;
            g.beginPath();
            g.moveTo(40, by + 30);
            g.lineTo(50, by + 42);
            g.lineTo(70, by + 16);
            g.stroke();
          }
          g.fillStyle = "#3a2414";
          g.fillText(label, 100, y + rowH / 2);
        });
        tex.needsUpdate = true;
      };
      return mesh;
    }
    const guest = makePerson(0xc4473a, false);
    guest.position.set(0, 0, 0.25);
    guest.rotation.y = 0;
    guest.userData.kind = "guest";
    guest.visible = false;
    const guestLabel = headCard();
    guest.add(guestLabel);
    scene.add(guest);
    let guestWalk = { id: 0, t: 1 };
    const waitingGuests = new THREE.Group();
    scene.add(waitingGuests);
    let standardGuest = null;
    let clubGuest = null;
    const returner = new THREE.Group();
    returner.position.set(-2.28, 0, 0.66);
    returner.rotation.y = -0.05;
    returner.userData.kind = "returner";
    returner.visible = false;
    const returnLabel = headCard();
    returnLabel.position.y = 2.13;
    returnLabel.scale.setScalar(0.78);
    returner.add(returnLabel);
    scene.add(returner);
    const returnWalk = { token: null, t: 0 };
    let returnFigure = null;
    let animateReturner = null;
    const returnKits = new Map();
    const tillPay = new THREE.Group();
    tillPay.visible = false;
    tillPay.userData.kind = "till";
    scene.add(tillPay);
    let loosePass = null;
    let passTex = null;
    const carry = new THREE.Group();
    carry.visible = false;
    scene.add(carry);
    let carryKind = "";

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
        } else if (o.name === "arm" || o.name === "arm.001" || o.name === "glove" || o.name === "glove.001") {
          // У новой модели ось руки в ступнях, а не в плече. Крутим вокруг плеча,
          // иначе рукав улетает над капотом.
          const shoulder = new THREE.Vector3(side * 0.23, 1.4, 0.02);
          const hand = new THREE.Vector3(side * 0.28, 1.0, 0.46);
          const q = new THREE.Quaternion().setFromUnitVectors(
            new THREE.Vector3(0, -1, 0),
            hand.clone().sub(shoulder).normalize()
          );
          o.quaternion.copy(q);
          if (o.name.indexOf("glove") === 0) {
            const rest = new THREE.Vector3(side * 0.27, 0.694, 0.005);
            o.position.copy(shoulder).add(rest.sub(shoulder).applyQuaternion(q));
          } else {
            o.position.copy(shoulder).sub(shoulder.clone().applyQuaternion(q));
          }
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

    const machineModels = [null, null, null, null, null];
    // Pivot-группы рабочего органа (ковш ратраков / волокуша снегохода).
    const machineBlades = [null, null, null, null, null];
    let machineActiveLevel = -2; // -2: старый режим (поле machine), иначе 0..4

    // Гараж на 5 мест у подножия слева (SYNC.md, «Гараж и покупка техники»):
    // показывает технику игрока по opts.garageBays. Активная машина
    // (machineLevel) вне поездки паркуется на своём месте и клоном не дублируется.
    const GARAGE_X = -12.2, GARAGE_Z = -3.0, BAY_STEP = 3.0;
    const GARAGE_RAMP_LENGTH = 2.6;
    let garageFloor = null;
    let garageRamp = null;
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
      garageFloor = part(new THREE.BoxGeometry(D + 1.4, 0.16, W + 1.6), concrete, x0, 0.08, z0);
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
    const stripMat = new THREE.MeshStandardMaterial({
      color: 0xf1f6fc,
      roughness: 0.94,
      transparent: false,
      opacity: 1,
      depthTest: true,
      depthWrite: true,
      side: THREE.DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });
    shadeAlpineSurface(stripMat, "snow");
    for (let lv = 0; lv < 5; lv++) {
      (function (level) {
        if (!THREE.GLTFLoader) return; // loader не подключён — только фолбэк
        new THREE.GLTFLoader().load(
          "assets/machines/machine_" + level + ".glb?v=20261208season",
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

    const injuredRoot = new THREE.Group();
    scene.add(injuredRoot);

    // Slope riders mirror opts.rentals: one figure per issued pair, colored
    // and skinned by pair id (ski1..3 / board1..3). See SYNC.md.
    const ridersRoot = new THREE.Group();
    scene.add(ridersRoot);

    let characterTpl = null;
    let sleeper = null;
    function showSleeper(lie) {
      if (!characterTpl) return;
      if (!sleeper) {
        sleeper = characterTpl.clone(true);
        scene.add(sleeper);
      }
      const t = Math.max(0, Math.min(1, lie || 0));
      sleeper.visible = true;
      sleeper.position.set(8.35 + t * 0.7, t * 0.7, 3.15 - t * 0.8);
      sleeper.rotation.set(t * (Math.PI / 2), 0, 0);
    }
    let skiTpl = null;
    let boardTpl = null;

    function tintNamedMaterials(model, colors) {
      const shades = new Map();
      function tint(material) {
        const color = colors[material.name];
        if (typeof color !== "number") return material;
        if (!shades.has(material)) {
          const colored = material.clone();
          colored.color.setHex(color);
          shades.set(material, colored);
        }
        return shades.get(material);
      }
      model.traverse(function (o) {
        if (o.isMesh && o.material) o.material = Array.isArray(o.material) ? o.material.map(tint) : tint(o.material);
      });
    }

    function returnKit(item) {
      const id = item.id || "ski1";
      const board = item.cat === "board" || /^board/.test(id);
      const color = item.color == null ? 0xf2b134 : item.color;
      const template = board ? boardTpl : skiTpl;
      const key = id + "|" + color + "|" + Boolean(template);
      if (!returnKits.has(key)) {
        const kit = new THREE.Group();
        kit.position.set(0.35, board ? 0.94 : 0.99, 0.31);
        kit.rotation.z = board ? -0.19 : -0.24;
        for (const x of board ? [0] : [-0.047, 0.047]) {
          const piece = template ? template.clone(true) : makeSki(id, color);
          if (template) {
            piece.rotation.x = Math.PI / 2;
            tintNamedMaterials(piece, { M_Ski_Red: color, M_Board: color });
          }
          piece.position.set(x, 0, x < 0 ? 0.025 : 0);
          piece.scale.setScalar(board ? 0.88 : 0.92);
          kit.add(piece);
        }
        returnKits.set(key, kit);
      }
      return returnKits.get(key);
    }

    function setupReturnFigure(model) {
      returnFigure = model.clone(true);
      tintNamedMaterials(returnFigure, { M_Suit: 0x287a91, M_Helmet: 0xd9a961 });
      returner.add(returnFigure);
      const root = returnFigure.getObjectByName("character_root");
      if (!root) return;
      function pivot(x, y, z, names) {
        const joint = new THREE.Group();
        joint.position.set(x, y, z);
        root.add(joint);
        for (const name of names) {
          const piece = root.getObjectByName(name) || root.getObjectByName(name.replace("001", ".001"));
          if (piece) joint.attach(piece);
        }
        return joint;
      }
      const left = pivot(-0.1, 0.84, 0, ["leg", "boot"]);
      const right = pivot(0.1, 0.84, 0, ["leg001", "boot001"]);
      const freeArm = pivot(-0.22, 1.37, 0, ["arm", "glove"]);
      const grip = pivot(0.22, 1.37, 0, ["arm001", "glove001"]);
      grip.rotation.set(-0.59, 0, 0.07);
      animateReturner = function (t) {
        const swing = 0.14 * Math.sin(t * Math.PI * 4) * Math.sin(t * Math.PI);
        left.rotation.x = swing;
        right.rotation.x = -swing;
        freeArm.rotation.x = -swing * 0.6;
        returnFigure.position.y = Math.abs(swing) * 0.09;
      };
    }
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

    // Облака над хребтом. Декоративных лыжников нет: на склоне только те,
    // кому уже выдали пару. Иначе фигура появлялась сразу после J.

    const raycaster = new THREE.Raycaster();
    raycaster.far = 12;
    const rescueRay = new THREE.Raycaster();
    rescueRay.far = 130;
    let gazeDirty = true;
    let lastGaze = null;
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
        b.userData.kind = "orderBox";
        b.userData.id = it.uid;
        tintBox(b, typeof it.color === "number" ? it.color : 0xf4f0e6);
        if (b.parent !== scene) scene.add(b);
        if (it.dropped) {
          b.position.set(typeof it.x === "number" ? it.x : TABLE_POS.x, 0.02, typeof it.z === "number" ? it.z : TABLE_POS.z);
          b.rotation.set(0, 0.2, 0);
        } else {
          const slot = it.slot | 0;
          const col = slot % 3;
          const row = Math.floor(slot / 3) % 2;
          const layer = Math.floor(slot / 6);
          b.position.set(TABLE_POS.x + (col - 1) * 0.32, 0.84 + layer * 0.24, TABLE_POS.z + (row ? 0.12 : -0.12));
          b.rotation.set(0, (col - 1) * 0.05, 0);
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

    function syncAwards(achievements) {
      if (!awardRoot.parent || !Array.isArray(achievements)) return;
      const columns = { skis: -0.57, earn: -0.21, boards: 0.21, rescues: 0.57 };
      for (const [id, award] of displayedAwards) {
        award.visible = achievements.some(function (a) { return a.id === id; });
      }
      for (const achievement of achievements) {
        const tier = Number(achievement.id.slice(-1)) - 1;
        const y = awardShelfHeights[tier];
        const x = columns[achievement.group];
        if (displayedAwards.has(achievement.id) || !Number.isFinite(x) || !Number.isFinite(y)) continue;
        const award = makeAward(achievement, tier);
        award.position.set(x, y, 0);
        awardRoot.add(award);
        displayedAwards.set(achievement.id, award);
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
      if (typeof fallback === "number") {
        let best = Math.abs(y - fallback);
        for (let i = 1; i < hits.length; i++) {
          const d = Math.abs(hits[i].point.y - fallback);
          if (d < best) { y = hits[i].point.y; best = d; }
        }
        return y;
      }
      for (let i = 1; i < hits.length; i++) if (hits[i].point.y < y) y = hits[i].point.y;
      return y;
    }
    const garageFloorBounds = new THREE.Box3();
    function updateGarageRamp() {
      garageFloorBounds.setFromObject(garageFloor);
      const { min, max } = garageFloorBounds;
      if (garageRamp) garageRamp.geometry.dispose();
      const geometry = new THREE.PlaneGeometry(GARAGE_RAMP_LENGTH, max.z - min.z, 8, 12);
      geometry.rotateX(-Math.PI / 2);
      geometry.translate(max.x + GARAGE_RAMP_LENGTH / 2, 0, (min.z + max.z) / 2);
      const positions = geometry.getAttribute("position");
      for (let i = 0; i < positions.count; i++) {
        const x = positions.getX(i), z = positions.getZ(i);
        const snow = onTerrain(x, z, 0);
        positions.setY(i, garageSurfaceHeight(garageFloorBounds, x, Math.max(min.z, Math.min(max.z, z)), snow, GARAGE_RAMP_LENGTH));
      }
      geometry.computeVertexNormals();
      if (!garageRamp) {
        garageRamp = new THREE.Mesh(geometry, garageFloor.material);
        garageRamp.name = "Garage entrance ramp";
        garageRamp.receiveShadow = true;
        scene.add(garageRamp);
      } else {
        garageRamp.geometry = geometry;
        garageRamp.material = garageFloor.material;
      }
    }
    function machineSupport(pose) {
      const { x, z, yaw } = pose;
      let y = onTerrain(x, z, pose.y ?? 0);
      if (garageFloorBounds.isEmpty() || x < garageFloorBounds.min.x - 1.2 ||
          x > garageFloorBounds.max.x + GARAGE_RAMP_LENGTH + 1.2 ||
          z < garageFloorBounds.min.z - 1.2 || z > garageFloorBounds.max.z + 1.2) return { y, pitch: 0 };
      const fx = -Math.sin(yaw || 0), fz = -Math.cos(yaw || 0);
      const surface = (px, pz) => garageSurfaceHeight(garageFloorBounds, px, pz, onTerrain(px, pz, 0), GARAGE_RAMP_LENGTH);
      const front = surface(x + fx * 1.2, z + fz * 1.2);
      const rear = surface(x - fx, z - fz);
      y = Math.max(garageSurfaceHeight(garageFloorBounds, x, z, y, GARAGE_RAMP_LENGTH), (front + 1.2 * rear) / 2.2);
      return { y, pitch: Math.atan2(front - rear, 2.2) };
    }
    updateGarageRamp();
    const shaibaDisks = [];
    const shaibaWheels = [];
    let shaibaLineModel = null;
    let chairLineModel = null;
    let groomFullModel = null;
    let groomStripModel = null;
    let glowModel = null;
    let slopeReady = false;
    // Мягкий проход по готовым материалам — на лету, после загрузки. Сами
    // GLB, имена узлов и материалов не меняются: правятся цвет (теплее, без
    // серо-бежевого), шероховатость и металличность. Лыжи и шлемы были
    // «металлом» и отражали небо молочной плёнкой — теперь это крашеный пластик.
    const LOOK = {
      M_Wood: { color: 0xaf845d, roughness: 0.73 },
      M_WoodLight: { color: 0xd7ae7b, roughness: 0.62 },
      M_WoodDark: { color: 0x845d43, roughness: 0.69 },
      M_RestWall: { color: 0xcdb593, roughness: 0.92 },
      M_Roof: { roughness: 0.78, metalness: 0.08 },
      // Стекло без «металла»: лампы зала не горят в витрине белыми пятнами.
      M_ShopGlass: { roughness: 0.06, metalness: 0 },
      M_Ski_Red: { color: 0xba443a, roughness: 0.32, metalness: 0.04 },
      M_Ski_Blue: { color: 0x3679bc, roughness: 0.32, metalness: 0.04 },
      M_Ski_Gold: { color: 0xdca037, roughness: 0.31, metalness: 0.07 },
      M_Ski_Green: { color: 0x42945c, roughness: 0.32, metalness: 0.04 },
      M_Ski_Pink: { color: 0xcd679c, roughness: 0.32, metalness: 0.04 },
      M_SkiEdge: { roughness: 0.29, metalness: 0.8 },
      M_BindingHardware: { roughness: 0.38, metalness: 0.65 },
      M_BindingCushion: { roughness: 0.88, metalness: 0 },
      M_Helmet: { roughness: 0.5 },
      M_Pine: { color: 0x2d6849, roughness: 0.94 },
      M_PineSnow: { color: 0xe9f3fb, roughness: 0.90 },
      M_Bark: { color: 0x624638, roughness: 0.95 },
      // Неподготовленный снег остаётся темнее белых полос ратрака, но уже не серый.
      M_Snow_Raw: { color: 0xd7dfe7, roughness: 0.96 },
      M_Snow_Forest: { color: 0xeaf0f6, roughness: 0.93 },
      M_BedBlanket: { roughness: 0.95 },
    };
    const INDOOR_FILE = /^(shop|rest_room|rack_five_colors|snowboard_rack|order_table|delivery_box)\.glb/;
    const INDOOR_ENV = 0.45; // под крышей неба в отражениях меньше

    function shadeShopWood(material, axis, planked = false) {
      const projection = {
        x: "vec2(vTimber.x, vTimber.y + vTimber.z)",
        y: "vec2(vTimber.y, vTimber.x * 0.20 + vTimber.z)",
        z: "vec2(vTimber.z, vTimber.y + vTimber.x)",
      }[axis];
      material.customProgramCacheKey = function () { return "shop-timber-" + axis + "-" + planked; };
      material.onBeforeCompile = function (shader) {
        shader.vertexShader = "varying vec3 vTimber;\nvarying vec2 vTimberSeed;\n" + shader.vertexShader.replace(
          "#include <begin_vertex>", [
            "#include <begin_vertex>",
            "vTimber = position;",
            "vec4 timberOrigin = vec4(0.0, 0.0, 0.0, 1.0);",
            "#ifdef USE_INSTANCING",
            "  vTimber *= vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz));",
            "  timberOrigin = instanceMatrix * timberOrigin;",
            "#endif",
            "vTimberSeed = (modelMatrix * timberOrigin).xz * vec2(0.27, 0.51);",
          ].join("\n"));
        shader.fragmentShader = "varying vec3 vTimber;\nvarying vec2 vTimberSeed;\n" + alpineNoise + "\n" +
          shader.fragmentShader.replace("#include <color_fragment>", [
            "#include <color_fragment>",
            "vec2 timber = " + projection + " + vTimberSeed;",
            "vec2 knotUV = timber * vec2(1.7, 6.7);",
            "vec2 knotCell = floor(knotUV);",
            "vec2 knotCenter = vec2(0.37 + 0.23 * alpineHash(knotCell + 4.0), 0.4 + 0.19 * alpineHash(knotCell - 7.0));",
            "vec2 knotDelta = (fract(knotUV) - knotCenter) * vec2(0.86, 2.45);",
            "float knotDistance = length(knotDelta);",
            "float knot = (1.0 - smoothstep(0.018, 0.33, knotDistance)) * step(0.71, alpineHash(knotCell + 1.0));",
            "float flowing = timber.y + 0.021 * alpineNoise(timber * vec2(2.0, 8.0));",
            "flowing += knot * (knotDelta.y < 0.0 ? -0.024 : 0.024);",
            "float bands = alpineNoise(vec2(timber.x * 4.8, flowing * 84.0));",
            "float fibers = alpineNoise(vec2(timber.x * 24.0, flowing * 230.0));",
            "float detail = 1.0 - smoothstep(0.0015, 0.014, fwidth(flowing));",
            "float figure = alpineNoise(timber * vec2(2.0, 17.0));",
            "float knotRings = knot * (0.76 + 0.24 * cos(knotDistance * 75.0));",
            "float timberHeight = 0.0013 * (bands - 0.5) + detail * 0.00055 * (fibers - 0.5) - 0.001 * knotRings;",
            ...(planked ? [
              "float course = vTimber.y / 0.235;",
              "float courseLine = 1.0 - smoothstep(0.004, 0.013 + fwidth(course), min(fract(course), 1.0 - fract(course)));",
              "diffuseColor.rgb *= (0.94 + 0.10 * alpineHash(vec2(floor(course), 19.0))) * (1.0 - 0.18 * courseLine);",
              "timberHeight -= 0.0012 * courseLine;",
            ] : []),
            "diffuseColor.rgb *= 0.78 + 0.26 * figure + 0.21 * bands + detail * 0.10 * (fibers - 0.5) - 0.19 * knotRings;",
          ].join("\n"))
          .replace("#include <normal_fragment_maps>", [
            "#include <normal_fragment_maps>",
            "{",
            "  vec3 dx = dFdx(-vViewPosition);",
            "  vec3 dy = dFdy(-vViewPosition);",
            "  vec3 r1 = cross(dy, normal);",
            "  vec3 r2 = cross(normal, dx);",
            "  float det = dot(dx, r1);",
            "  if (abs(det) > 1e-8) normal = normalize(abs(det) * normal - sign(det) *",
            "    (dFdx(timberHeight) * r1 + dFdy(timberHeight) * r2));",
            "}",
          ].join("\n"));
      };
      return material;
    }

    function shopWood(color, axis, roughness, options) {
      return shadeShopWood(dmat(color, roughness, options), axis);
    }
    // Use world-space detail so a rock, a roof and the slope retain their own scale.
    function shadeAlpineSurface(m, surface) {
      m.customProgramCacheKey = function () { return "alpine-" + surface; };
      m.onBeforeCompile = function (shader) {
        shader.vertexShader = "varying vec3 vAlpineWorld;\n" + shader.vertexShader.replace(
          "#include <begin_vertex>",
          [
            "#include <begin_vertex>",
            "  vec4 alpinePosition = vec4(transformed, 1.0);",
            "#ifdef USE_INSTANCING",
            "  alpinePosition = instanceMatrix * alpinePosition;",
            "#endif",
            "  vAlpineWorld = (modelMatrix * alpinePosition).xyz;",
          ].join("\n")
        );
        shader.fragmentShader = "varying vec3 vAlpineWorld;\n" + alpineNoise + "\n" + shader.fragmentShader.replace(
          "#include <color_fragment>",
          (surface === "rock" ? [
            "#include <color_fragment>",
            "  vec3 p = vAlpineWorld;",
            "  float snowCover = smoothstep(0.39, 0.68, diffuseColor.g);",
            "  float strata = alpineNoise(vec2(p.x * 0.35 + p.z * 0.26, p.y * 1.47 + p.x * 0.21));",
            "  float mineral = alpineNoise(p.xz * 0.71 + p.y * 0.33);",
            "  float detail = mix(0.70 + 0.31 * strata + 0.14 * mineral, 0.88 + 0.15 * mineral, snowCover);",
            "  diffuseColor.rgb *= detail;",
          ] : [
            "#include <color_fragment>",
            "  vec2 p = vAlpineWorld.xz;",
            "  float drift = alpineNoise(vec2(p.x * 0.42 + p.y * 0.12, p.y * 0.19));",
            "  float ripple = alpineNoise(vec2(p.x * 1.7 + p.y * 0.6, p.y * 0.77));",
            "  float grain = alpineNoise(p * 21.0);",
            "  float grainFade = 1.0 - smoothstep(0.15, 0.58, max(fwidth(p.x), fwidth(p.y)));",
            "  diffuseColor.rgb *= 0.83 + 0.15 * drift + 0.07 * ripple + 0.037 * grain * grainFade;",
            ...(surface === "terrain" ? [
              // The packed pedestrian approach is part of the snow material.
              "  float walk = clamp((-p.y - 1.65) / 18.0, 0.0, 1.0);",
              "  float center = 0.25 + 15.8 * (walk * walk * (3.0 - 2.0 * walk));",
              "  float edge = abs(p.x - center) + (ripple - 0.5) * 0.47;",
              "  float tread = (1.0 - smoothstep(0.48, 1.45, edge))",
              "               * smoothstep(0.75, 2.5, -p.y) * (1.0 - smoothstep(17.2, 20.7, -p.y));",
              "  diffuseColor.rgb *= mix(vec3(1.0), vec3(0.78, 0.82, 0.87), tread * (0.68 + 0.20 * ripple));",
            ] : []),
          ]).join("\n")
        );
        if (surface === "terrain") {
          shader.fragmentShader = shader.fragmentShader.replace("#include <normal_fragment_maps>", [
            "#include <normal_fragment_maps>",
            "{",
            "  float relief = ((drift - 0.5) * 0.035 + (ripple - 0.5) * 0.018",
            "                + (grain - 0.5) * grainFade * 0.0015) * (1.0 - tread * 0.68);",
            "  vec3 dx = dFdx(-vViewPosition);",
            "  vec3 dy = dFdy(-vViewPosition);",
            "  vec3 r1 = cross(dy, normal);",
            "  vec3 r2 = cross(normal, dx);",
            "  float det = dot(dx, r1);",
            "  if (abs(det) > 1e-8) {",
            "    vec3 gradient = sign(det) * (dFdx(relief) * r1 + dFdy(relief) * r2);",
            "    normal = normalize(abs(det) * normal - gradient);",
            "  }",
            "}",
          ].join("\n"));
        }
      };
      m.needsUpdate = true;
    }
    function lookPass(root, file) {
      const indoor = INDOOR_FILE.test(file || "");
      const woods = new Map();
      root.traverse(function (o) {
        if (!o.isMesh || !o.material) return;
        const multi = Array.isArray(o.material);
        const list = multi ? o.material.slice() : [o.material];
        let changed = false;
        for (let i = 0; i < list.length; i++) {
          const m = list[i];
          if (!m) continue;
          // Стекло не должно отбрасывать тень: через витрину в зал идёт солнце.
          if (m.transparent && m.opacity < 0.6) o.castShadow = false;
          if (!m.userData.lookDone) {
            m.userData.lookDone = true;
            const rule = LOOK[m.name];
            if (rule) {
              if (rule.color != null && m.color) m.color.setHex(rule.color);
              if (rule.roughness != null) m.roughness = rule.roughness;
              if (rule.metalness != null) m.metalness = rule.metalness;
            }
            if (indoor && typeof m.envMapIntensity === "number") m.envMapIntensity = INDOOR_ENV;
            if (m.name && m.name.indexOf("M_Snow") === 0) {
              shadeAlpineSurface(m, file === "terrain.glb" ? "terrain" : "snow");
            }
            if (m.name === "M_RidgeSurface") shadeAlpineSurface(m, "rock");
          }
          if (indoor && /^M_Wood(?:Light|Dark)?$/.test(m.name)) {
            const name = o.name || "";
            const axis = /divider|jamb|leg|post/.test(name) ? "y" : /wall_left|wall_right|^shelf/.test(name) ? "z" : "x";
            const planked = file === "shop.glb" && /^wall_/.test(name);
            const key = m.uuid + "|" + axis + "|" + planked;
            if (!woods.has(key)) woods.set(key, shadeShopWood(m.clone(), axis, planked));
            list[i] = woods.get(key);
            changed = true;
          }
        }
        if (changed) o.material = multi ? list : list[0];
      });
      return root;
    }
    function prepModel(root, file) {
      root.traverse(function (o) {
        if (o.isMesh) {
          o.castShadow = true;
          o.receiveShadow = true;
        }
      });
      return lookPass(root, file);
    }
    function loadResort(file, done) {
      if (!THREE.GLTFLoader) return;
      new THREE.GLTFLoader().load(
        "assets/resort/" + file + "?v=20261208season",
        function (gltf) { done(prepModel(gltf.scene, file)); },
        undefined,
        function () { done(null); }
      );
    }
    const hillShift = new THREE.Vector3(0, -0.35, -15);
    let mountainsLoaded = false;
    function updateAlpineDistance() {
      camera.far = mountainsLoaded ? 640 : 360;
      camera.updateProjectionMatrix();
      scene.fog.near = 53;
      scene.fog.far = mountainsLoaded ? 510 : 240;
    }

    const pineTpls = [null, null, null];
    let pinesPlaced = false;
    loadResort("terrain.glb", function (model) {
      if (!model) return;
      model.position.copy(hillShift);
      terrainModel = model;
      scene.add(model);
      model.updateMatrixWorld(true);
      updateGarageRamp();
      fallbackPeaks.visible = false;
      updateAlpineDistance();
      buildRearValley();
      dressGarageYard();
      placeAlpineGroundDetail();
      dressResortExterior();
      tryPines();
    });

    function alpineRandom(seed) {
      let n = seed >>> 0;
      return function () {
        n = (Math.imul(n, 1664525) + 1013904223) >>> 0;
        return n / 4294967296;
      };
    }

    function placeAlpineInstances(parent, name, geometry, material, spots, castShadow, partMatrix, tint = true) {
      if (!spots.length) return;
      const batch = new THREE.InstancedMesh(geometry, material, spots.length);
      batch.name = name;
      const pose = new THREE.Object3D();
      const transform = new THREE.Matrix4();
      spots.forEach(function (spot, i) {
        pose.position.set(spot.x, spot.y, spot.z);
        pose.rotation.y = spot.yaw;
        pose.scale.set(spot.size, spot.height, spot.size);
        pose.updateMatrix();
        transform.copy(pose.matrix);
        if (partMatrix) transform.multiply(partMatrix);
        batch.setMatrixAt(i, transform);
        if (tint && spot.color) batch.setColorAt(i, spot.color);
      });
      batch.castShadow = castShadow;
      batch.receiveShadow = true;
      batch.instanceMatrix.needsUpdate = true;
      if (batch.instanceColor) batch.instanceColor.needsUpdate = true;
      batch.computeBoundingSphere();
      parent.add(batch);
    }

    function valleyRoadCenter(z) {
      return -15 + 13 * Math.sin((z - 10) * 0.029) - (z - 10) * 0.19;
    }

    function valleyHeight(x, z) {
      const rise = THREE.MathUtils.smoothstep(z, 12, 72);
      const shoulder = THREE.MathUtils.smoothstep(Math.abs(x - valleyRoadCenter(z)), 3, 32);
      const hills = 5 + 2.4 * Math.sin(x * 0.062 + z * 0.075) + 1.5 * Math.cos(x * 0.105 - z * 0.042);
      return -0.77 + rise * (1.3 + shoulder * hills);
    }

    function placeResortProp(file, spots) {
      loadResort("props/" + file + ".glb", function (template) {
        if (!template) return;
        spots.forEach(function ([x, z, yaw, scale = 1, shelfY]) {
          const y = shelfY ?? (z > 10 ? valleyHeight(x, z) : onTerrain(x, z, snowY(x, z)));
          const model = template.clone(true);
          model.position.set(x, y, z);
          model.rotation.y = yaw;
          model.scale.setScalar(scale);
          model.traverse(function (part) {
            if (part.isMesh) part.raycast = NO_RAY;
          });
          scene.add(model);
        });
      });
    }

    function dressResortExterior() {
      placeResortProp("snow-cannon", [[-25.8, -23.5, 0.48], [25.9, -47.5, -0.65]]);
      placeResortProp("slalom-gate", [[27.7, -34.8, -0.12, 0.85]]);
      placeResortProp("rescue-toboggan", [[-19.2, 2.5, 0.24]]);
      placeResortProp("metal-tool-chest", [[-17.5, 4.4, Math.PI - 0.3]]);

      placeResortProp("kenney-bench", [[11.3, 2.7, -0.15, 1.22]]);
      placeResortProp("kenney-bench-short", [[13.4, 3.2, -0.27, 1.07]]);
      placeResortProp("kenney-sled", [[12.8, 4.25, 0.6]]);
      placeResortProp("kenney-snow-pile", [[11.9, 4.8, 1, 1.3], [14.5, 4.25, -0.4, 1.65], [-17.2, 5.9, 0.5, 1.5]]);
      placeResortProp("kenney-rocks-large", [[21.1, 8.7, 0.7, 0.94], [-28.2, 10.7, 2.1, 0.88]]);
      placeResortProp("quaternius-birch-snow", [[17.1, 9.5, -0.55, 0.92], [-29.5, 13.5, 0.8, 0.84]]);
      placeResortProp("quaternius-bush-snow", [[14.8, 6.5, 0.1, 0.74], [20.4, 9.9, 1.8, 0.83], [-24.9, 8.4, 0.7, 0.86]]);
      placeResortProp("quaternius-wood-log", [[-25.7, 4.1, Math.PI / 2, 0.82], [22.2, 10.5, -0.55, 0.78]]);
    }

    function buildRearValley() {
      const geometry = new THREE.PlaneGeometry(396, 242, 198, 121);
      geometry.rotateX(-Math.PI / 2);
      geometry.translate(0, 0, 129);
      const positions = geometry.getAttribute("position");
      const colors = new Float32Array(positions.count * 3);
      const snow = new THREE.Color(0xeaf0f6);
      const packedSnow = new THREE.Color(0x9caab5);
      const color = new THREE.Color();
      for (let i = 0; i < positions.count; i++) {
        const x = positions.getX(i);
        const z = positions.getZ(i);
        const roadEdge = Math.abs(x - valleyRoadCenter(z)) + 0.22 * Math.sin(z * 0.9);
        const road = (1 - THREE.MathUtils.smoothstep(roadEdge, 1.6, 3.8)) *
          THREE.MathUtils.smoothstep(z, 9, 15) * (1 - THREE.MathUtils.smoothstep(z, 96, 123));
        positions.setY(i, valleyHeight(x, z));
        color.copy(snow).lerp(packedSnow, road).toArray(colors, i * 3);
      }
      geometry.setAttribute("color", new THREE.BufferAttribute(colors, 3));
      geometry.computeVertexNormals();
      const material = mat(0xffffff, { vertexColors: true, roughness: 0.94 });
      shadeAlpineSurface(material, "snow");
      const valley = new THREE.Mesh(geometry, material);
      valley.name = "Rear valley and snow road";
      valley.receiveShadow = true;
      scene.add(valley);

      const shelter = new THREE.Group();
      shelter.name = "Valley service hut";
      shelter.position.set(17, valleyHeight(17, 26) - 0.13, 26);
      shelter.rotation.y = -0.20;
      scene.add(shelter);
      const wood = shopWood(0x694e40, "x", 0.86);
      const trim = mat(0x37434a, { roughness: 0.85 });
      const roofSnow = mat(snow, { roughness: 0.94 });
      const glass = mat(0xf4c987, { emissive: 0xda9447, emissiveIntensity: 0.75, roughness: 0.4 });
      prop(new THREE.BoxGeometry(4.6, 2.55, 3.1), wood, 0, 1.25, 0, shelter);
      prop(new THREE.BoxGeometry(0.9, 1.8, 0.08), trim, 1.15, 0.9, -1.57, shelter);
      prop(new THREE.BoxGeometry(1.16, 0.84, 0.10), trim, -0.85, 1.51, -1.58, shelter);
      for (const x of [-1.12, -0.58]) {
        prop(new THREE.BoxGeometry(0.46, 0.65, 0.05), glass, x, 1.51, -1.64, shelter);
      }
      for (const side of [-1, 1]) {
        const roof = prop(new THREE.BoxGeometry(2.83, 0.20, 3.62), trim, side * 1.31, 2.97, 0, shelter);
        roof.rotation.z = -side * 0.35;
        const cap = prop(new THREE.BoxGeometry(2.83, 0.12, 3.62), roofSnow, side * 1.33, 3.11, 0, shelter);
        cap.rotation.z = roof.rotation.z;
      }
      const gable = new THREE.Shape();
      gable.moveTo(-2.28, 0);
      gable.lineTo(0, 0.84);
      gable.lineTo(2.28, 0);
      gable.closePath();
      prop(new THREE.ExtrudeGeometry(gable, { depth: 3.10, bevelEnabled: false }), wood, 0, 2.51, -1.55, shelter);
    }

    function dressGarageYard() {
      const yard = new THREE.Group();
      yard.name = "Garage wood storage";
      yard.position.set(-20.5, onTerrain(-20.5, 5.2, -0.35), 5.2);
      yard.rotation.y = -0.20;
      scene.add(yard);

      const timber = shopWood(0x735343, "x", 0.92);
      const snow = mat(0xeaf0f6, { roughness: 0.94 });
      const post = new THREE.BoxGeometry(0.17, 1.26, 0.17);
      const rail = new THREE.BoxGeometry(2.74, 0.17, 0.12);
      const railSnow = new THREE.BoxGeometry(2.74, 0.044, 0.125);
      for (let i = 0; i < 4; i++) {
        prop(post, timber, -5.2 + i * 2.6, 0.56, 1.6, yard);
      }
      for (const x of [-3.9, -1.3, 1.3]) {
        prop(rail, timber, x, 0.43, 1.6, yard);
        prop(rail, timber, x, 0.91, 1.6, yard);
        prop(railSnow, snow, x, 1.01, 1.6, yard);
      }

      const log = new THREE.CylinderGeometry(0.16, 0.17, 1.55, 9);
      log.rotateX(Math.PI / 2);
      const bark = mat(0x4f3c36, { roughness: 1 });
      const endGrain = mat(0xad8560, { roughness: 0.95 });
      for (let row = 0; row < 3; row++) {
        for (let column = 0; column < 6 - row; column++) {
          const x = (column - (5 - row) / 2) * 0.31;
          const z = 0.36 + 0.09 * Math.sin(column * 4.1 + row);
          prop(log, [bark, endGrain, endGrain], x, 0.19 + row * 0.265, z, yard);
        }
      }
    }

    function forestGroves() {
      const random = alpineRandom(187);
      const basePines = [
        [15.7, 6.4, 0.5, 0.72, 0], [19.2, 7.7, 2, 0.82, 1],
        [-23.8, 9.1, 2.2, 0.75, 2], [-26.2, 9.5, 0.9, 0.68, 0],
        [36.4, 20.6, 1.2, 0.74, 2], [28.2, 12.1, 1.2, 0.70, 1],
      ];
      const locations = [
        [-31, -15, 6, 8, 6], [30, -20, 6, 9, 7],
        [-36, -36, 8, 9, 9], [34, -42, 8, 10, 9],
        [-42, -60, 10, 11, 8], [41, -67, 9, 10, 9],
        [-38, -92, 9, 14, 8], [41, -98, 9, 13, 8],
        [-30, -116, 5, 6, 5], [30, -118, 5, 6, 5],
        [-31, 20, 10, 7, 9], [28, 21, 8, 7, 8],
        [-24, 38, 13, 10, 13], [11, 40, 13, 8, 12], [45, 37, 12, 13, 12],
        [-52, 63, 20, 18, 14], [6, 68, 20, 18, 14], [55, 70, 18, 15, 13],
        [-31, 8, 8, 4, 9], [-47, 20, 11, 12, 12], [-66, 41, 12, 14, 11],
        [19, 9, 6, 5, 8], [35, 11, 10, 7, 11], [58, 24, 13, 11, 12],
      ];
      const groves = locations.map(function ([gx, gz, dx, dz, count]) {
        const spots = [];
        for (let attempt = 0; attempt < count * 6 && spots.length < count; attempt++) {
          const x = gx + (random() * 2 - 1) * dx;
          const z = gz + (random() * 2 - 1) * dz;
          const rear = z > 10;
          if (rear ? Math.abs(x - valleyRoadCenter(z)) < 4.5 : Math.abs(x) < (z >= 4 ? 15 : 26.6)) continue;
          if (x > -28 && x < -16 && z > 1 && z < 10) continue;
          if (rear && Math.abs(x - 17) < 4 && Math.abs(z - 26) < 4) continue;
          if (z >= 4 && basePines.some(function ([px, pz]) { return Math.hypot(px - x, pz - z) < 2.7; })) continue;
          if (spots.some(function (s) { return Math.hypot(s.x - x, s.z - z) < 2.8; })) continue;
          const size = 0.62 + random() * 0.45;
          const ground = rear ? valleyHeight(x, z) : onTerrain(x, z, snowY(x, z));
          spots.push({ x: x, y: ground - 0.07, z: z,
            yaw: random() * Math.PI * 2, kind: Math.floor(random() * 3), size: size * (0.82 + random() * 0.22),
            height: size * (0.90 + random() * 0.38),
            color: new THREE.Color().setRGB(0.78 + random() * 0.19, 0.82 + random() * 0.17, 0.77 + random() * 0.20) });
        }
        return spots;
      });
      groves.push(basePines.map(function ([x, z, yaw, size, kind]) {
        const ground = z > 10 ? valleyHeight(x, z) : onTerrain(x, z, snowY(x, z));
        return { x, y: ground - 0.07, z, yaw, size, height: size, kind, color: new THREE.Color(0xe4ebe7) };
      }));
      return groves;
    }

    function makeAlpineRock(seed) {
      const geometry = new THREE.IcosahedronGeometry(1, 2);
      const position = geometry.getAttribute("position");
      const colors = new Float32Array(position.count * 3);
      const stone = new THREE.Color(0x667280);
      const snowCap = new THREE.Color(0xe4eff7);
      const color = new THREE.Color();
      for (let i = 0; i < position.count; i++) {
        const x = position.getX(i), y = position.getY(i), z = position.getZ(i);
        const ridge = Math.sin(5.3*x + 7.8*z + seed);
        const chip = Math.sin(12.1*z - 8.4*x + 6.4*y + seed * 0.63);
        const jitter = 1 + 0.16 * ridge + 0.075 * chip;
        position.setXYZ(i, (x + 0.19*y) * jitter, (Math.min(y, 0.80) + 0.12*z) * jitter, z * jitter);
        const cap = clamp01((y - 0.39 + 0.12*ridge + 0.04*chip) * 4.3);
        color.copy(stone).multiplyScalar(0.82 + 0.15*ridge + 0.09*chip).lerp(snowCap, cap);
        color.toArray(colors, i * 3);
      }
      geometry.computeVertexNormals();
      geometry.setAttribute("color", new THREE.BufferAttribute(colors, 3));
      return geometry;
    }

    function makeWinterTuft() {
      const random = alpineRandom(507);
      const vertices = [], faces = [];
      for (let i = 0; i < 10; i++) {
        const a = i * Math.PI * 0.76;
        const x = Math.cos(a), z = Math.sin(a);
        const height = 0.14 + random() * 0.25;
        const lean = 0.07 + random() * 0.17;
        const width = 0.010 + random() * 0.010;
        const root = 0.015 + random() * 0.065;
        const k = vertices.length / 3;
        vertices.push(x * root - z * width, 0, z * root + x * width,
          x * root + z * width, 0, z * root - x * width,
          x * (root + lean * 0.37) - z * width * 0.58, height * 0.59, z * (root + lean * 0.37) + x * width * 0.58,
          x * (root + lean * 0.37) + z * width * 0.58, height * 0.59, z * (root + lean * 0.37) - x * width * 0.58,
          x * (root + lean), height, z * (root + lean));
        faces.push(k, k + 1, k + 2, k + 2, k + 1, k + 3, k + 2, k + 3, k + 4);
      }
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute("position", new THREE.Float32BufferAttribute(vertices, 3));
      geometry.setIndex(faces);
      geometry.computeVertexNormals();
      return geometry;
    }

    function placeAlpineGroundDetail() {
      const detail = new THREE.Group();
      detail.name = "Alpine ground detail";
      scene.add(detail);
      const random = alpineRandom(409);
      const rock = mat(0xffffff, { vertexColors: true, roughness: 0.95, metalness: 0 });
      const outcrops = [[-28,-17], [28,-21], [-32,-38], [30,-43], [-29,-64], [30,-72], [-34,-105], [27,-113],
        [-29,5], [-37,12], [15,5], [25,9], [34,16]];
      for (let variant = 0; variant < 3; variant++) {
        const rocks = [];
        outcrops.forEach(function ([gx, gz], index) {
          for (let j = 0; j < 3; j++) {
            const x = gx + Math.sign(gx) * random() * 4.0;
            const z = gz + (random() - 0.5) * 5.2;
            const size = (j === 0 && index % 3 === variant ? 0.88 : 0.20) + random() * 0.59;
            const ground = z > 10 ? valleyHeight(x, z) : onTerrain(x, z, snowY(x, z));
            rocks.push({ x: x, z: z, y: ground - size * 0.17,
              yaw: random() * Math.PI * 2, size: size, height: size * (0.38 + random() * 0.45) });
          }
        });
        placeAlpineInstances(detail, "Snow-covered rock", makeAlpineRock(variant * 5 + 2), rock, rocks, true);
      }
      const shrubs = [[-7,-11], [8,-12], [-14,-17], [12,-19], [-22,-17], [23,-20],
        [-24,-31], [24,-34], [-26,-56], [25,-60], [-27,-83], [27,-82], [-26,-112], [27,-113]];
      const grass = mat(0xffffff, { roughness: 1, metalness: 0, side: THREE.DoubleSide });
      const shrubColors = [new THREE.Color(0x9b8054), new THREE.Color(0x806b47), new THREE.Color(0xa58f64)];
      const tufts = [];
      shrubs.forEach(function ([gx, gz]) {
        for (let j = 0; j < 7; j++) {
          const x = gx + (random() - 0.5) * 3.1;
          const z = gz + (random() - 0.5) * 2.9;
          const size = 0.36 + random() * 0.58;
          tufts.push({ x: x, z: z, y: onTerrain(x, z, snowY(x, z)) - 0.012, size: size,
            height: size, yaw: random() * Math.PI * 2, color: shrubColors[j % shrubColors.length] });
        }
      });
      placeAlpineInstances(detail, "Winter tuft", makeWinterTuft(), grass, tufts, false);
    }

    function tryPines() {
      if (pinesPlaced || !terrainModel || !pineTpls.every(Boolean)) return;
      pinesPlaced = true;
      const root = new THREE.Group();
      root.name = "Alpine groves";
      scene.add(root);
      const groves = forestGroves();
      pineTpls.forEach(function (tree, kind) {
        const batches = [groves.slice(0, 4).flat(), groves.slice(4).flat()]
          .map(function (spots) { return spots.filter(function (spot) { return spot.kind === kind; }); });
        tree.updateMatrixWorld(true);
        tree.traverse(function (part) {
          if (!part.isMesh || !part.material) return;
          batches.forEach(function (spots, i) {
            placeAlpineInstances(root, "Pine " + part.name, part.geometry, part.material, spots, i === 0,
              part.matrixWorld, part.material.name === "M_Pine");
          });
        });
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
      const ridges = [
        [22, -1, 40, Math.PI + 0.10, 1.22, 0.67],
        [-26, -4, 17, 1.73, 1.04, 0.43],
        [20, -4, 26, -1.83, 1.12, 0.50],
      ];
      ridges.forEach(function ([x, y, z, yaw, width, height]) {
        const ridge = model.clone(true);
        ridge.name = "Distant valley ridge";
        ridge.position.set(x, y, z);
        ridge.rotation.y = yaw;
        ridge.scale.set(width, height, 1);
        ridge.traverse(function (part) { part.castShadow = false; });
        scene.add(ridge);
      });
      fallbackPeaks.visible = false;
      mountainsLoaded = true;
      updateAlpineDistance();
    });
    // slope_groomed_full.glb and groom_strip.glb are extra snow ribbons.
    // They are not added: the only slope surface is terrain.glb.
    loadResort("completion_glow.glb", function (model) {
      if (!model) return;
      model.visible = false;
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
    function seatSignPole(model, poleName, boardName) {
      const pole = model.getObjectByName(poleName);
      const board = model.getObjectByName(boardName);
      if (!pole || !board) return;
      model.updateMatrixWorld(true);
      const boardBox = new THREE.Box3().setFromObject(board);
      const poleBox = new THREE.Box3().setFromObject(pole);
      const oldH = Math.max(0.05, poleBox.max.y - poleBox.min.y);
      const top = boardBox.min.y - 0.01;
      const newH = Math.max(0.35, top - poleBox.min.y);
      pole.scale.y *= newH / oldH;
      model.updateMatrixWorld(true);
      const next = new THREE.Box3().setFromObject(pole);
      const parent = pole.parent || model;
      const from = pole.getWorldPosition(new THREE.Vector3());
      const to = from.clone();
      to.y += top - next.max.y;
      const localFrom = parent.worldToLocal(from.clone());
      const localTo = parent.worldToLocal(to.clone());
      pole.position.add(localTo.sub(localFrom));
    }
    function hangTerminalCaption(model) {
      let host = null;
      model.traverse(function (o) {
        if (!host && /^purchase_terminal/.test(o.name || "")) host = o;
      });
      if (!host) return;
      const cap = labelPlane("Улучшай и покупай новую технику", 0.72, 0.16, "#1d4e89", "#fff6ea");
      cap.name = "purchase_caption";
      host.add(cap);
      host.updateWorldMatrix(true, false);
      const box = new THREE.Box3().setFromObject(host);
      const size = box.getSize(new THREE.Vector3());
      cap.position.set(0, -Math.max(0.35, size.y * 0.42), Math.max(0.04, size.z * 0.08));
    }
    function mountAwards(model) {
      const cabinet = model.getObjectByName("rest_award_cabinet_root");
      if (!cabinet) return;
      cabinet.traverse(function (part) {
        if (!part.isMesh || !part.name.startsWith("rest_award_cabinet_shelf")) return;
        part.geometry.computeBoundingBox();
        awardShelfHeights.push(part.position.y + part.geometry.boundingBox.max.y);
      });
      awardShelfHeights.sort(function (a, b) { return b - a; });
      awardShelfHeights.splice(0, 2); // Верхняя ячейка занята вывеской, следующая полка служит ей дном.
      awardRoot.position.z = -0.075;
      awardRoot.rotation.y = Math.PI;
      cabinet.add(awardRoot);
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
        } else if (o.name && o.name.indexOf("lift_start") === 0) {
          o.userData.kind = "lift";
        }
      });
      shaibaLineModel = model;
      scene.add(model);
      seatSignPole(model, "lift_start_pole", "lift_start_board");
      seatSignPole(model, "lift_upgrade_pole", "lift_upgrade_board");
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
    // ------------------------------------------------------------------
    // Уют зала и крыльца. Только вид: ничто из этого не ловит взгляд и клик
    // (raycast отключён), не стоит в проходах, на стойке и на столе заказов.
    // Собирается вместе с shop.glb: координаты — от его стен
    // (зал: x −3.9…3.9, z 0.1…5.9, пол y 0.16, потолок y 3.1).
    // ------------------------------------------------------------------
    const decor = new THREE.Group();
    decor.name = "cozy_decor";
    scene.add(decor);
    const NO_RAY = function () {};
    let decorSeed = 11;
    function drand() {
      decorSeed = (decorSeed * 16807) % 2147483647;
      return decorSeed / 2147483647;
    }
    function dmat(color, rough, extra) {
      return new THREE.MeshStandardMaterial(Object.assign({
        color: color,
        roughness: rough == null ? 0.85 : rough,
        metalness: 0,
        envMapIntensity: INDOOR_ENV,
      }, extra || {}));
    }
    function prop(geo, material, x, y, z, parent) {
      const m = new THREE.Mesh(geo, material);
      m.position.set(x, y, z);
      m.castShadow = true;
      m.receiveShadow = true;
      m.raycast = NO_RAY;
      (parent || decor).add(m);
      return m;
    }
    function canvasTex(w, h, paint) {
      const c = document.createElement("canvas");
      c.width = w;
      c.height = h;
      paint(c.getContext("2d"), w, h);
      const t = new THREE.CanvasTexture(c);
      t.colorSpace = THREE.SRGBColorSpace;
      t.anisotropy = 4;
      return t;
    }
    function tiled(tex, rx, ry) {
      tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
      tex.repeat.set(rx, ry);
      return tex;
    }
    // Доски: ряды вдоль U, стыки вразбежку, лёгкая разница тона и волокно.
    function paintPlanks(g, w, h, rows, tones, seam) {
      const rh = h / rows;
      for (let r = 0; r < rows; r++) {
        const joint = Math.round((0.18 + ((r * 0.37) % 0.64)) * w);
        g.fillStyle = tones[(r * 3) % tones.length];
        g.fillRect(0, r * rh, joint, rh);
        g.fillStyle = tones[(r * 3 + 1 + (r % 2)) % tones.length];
        g.fillRect(joint, r * rh, w - joint, rh);
        g.strokeStyle = "rgba(70,36,14,0.09)";
        g.lineWidth = 1;
        for (let i = 0; i < 4; i++) {
          const y = r * rh + rh * (0.2 + 0.2 * i) + (drand() - 0.5) * 3;
          g.beginPath();
          g.moveTo(0, y);
          g.bezierCurveTo(w * 0.3, y + 2.5, w * 0.65, y - 2.5, w, y);
          g.stroke();
        }
        g.fillStyle = seam;
        g.fillRect(0, r * rh, w, 2);
        g.fillRect(joint, r * rh, 2, rh);
      }
    }
    function poly(g, w, h, color, pts) {
      g.fillStyle = color;
      g.beginPath();
      for (let i = 0; i < pts.length; i++) {
        if (i === 0) g.moveTo(pts[i][0] * w, pts[i][1] * h);
        else g.lineTo(pts[i][0] * w, pts[i][1] * h);
      }
      g.closePath();
      g.fill();
    }
    function title(g, text, x, y, px, color, weight) {
      g.fillStyle = color;
      g.font = (weight || "700") + " " + px + "px Georgia, 'Times New Roman', serif";
      g.textAlign = "center";
      g.textBaseline = "middle";
      g.fillText(text, x, y);
    }
    // Афиша «Let it Snow»: солнце, три гряды, ёлки. Плоские пятна, без фото.
    function paintPeaks(g, w, h) {
      const sky = g.createLinearGradient(0, 0, 0, h * 0.75);
      sky.addColorStop(0, "#f7dcae");
      sky.addColorStop(1, "#f2b88c");
      g.fillStyle = sky;
      g.fillRect(0, 0, w, h);
      g.fillStyle = "#fdf1d6";
      g.beginPath();
      g.arc(w * 0.68, h * 0.25, w * 0.17, 0, 7);
      g.fill();
      poly(g, w, h, "#9db5d3", [[-0.05, 0.76], [0.17, 0.4], [0.33, 0.58], [0.47, 0.36], [0.78, 0.76]]);
      poly(g, w, h, "#fbf3e4", [[0.17, 0.4], [0.115, 0.49], [0.16, 0.475], [0.19, 0.505], [0.225, 0.465]]);
      poly(g, w, h, "#6189b8", [[0.2, 0.8], [0.63, 0.3], [1.06, 0.8]]);
      poly(g, w, h, "#fbf3e4", [[0.63, 0.3], [0.53, 0.417], [0.585, 0.395], [0.63, 0.445], [0.675, 0.395], [0.73, 0.417]]);
      poly(g, w, h, "#2f5f7c", [[-0.06, 0.82], [0.29, 0.52], [0.66, 0.82]]);
      poly(g, w, h, "#fbf3e4", [[0.29, 0.52], [0.215, 0.585], [0.26, 0.572], [0.3, 0.61], [0.335, 0.568], [0.365, 0.585]]);
      g.fillStyle = "#fbf3e4";
      g.beginPath();
      g.moveTo(0, h * 0.8);
      g.bezierCurveTo(w * 0.3, h * 0.755, w * 0.7, h * 0.83, w, h * 0.775);
      g.lineTo(w, h);
      g.lineTo(0, h);
      g.closePath();
      g.fill();
      const pines = [[0.08, 0.83, 0.07], [0.17, 0.85, 0.05], [0.84, 0.82, 0.08], [0.93, 0.845, 0.055], [0.74, 0.85, 0.045]];
      pines.forEach(function (p) {
        for (let k = 0; k < 3; k++) {
          const s = p[2] * (1 - k * 0.24);
          const top = p[1] - p[2] * 2.1 + k * p[2] * 0.2 - k * p[2] * 0.62;
          poly(g, w, h, "#24504f", [[p[0], top], [p[0] - s * 0.62, top + s * 1.1], [p[0] + s * 0.62, top + s * 1.1]]);
        }
      });
      g.fillStyle = "#b5483a";
      g.fillRect(0, h * 0.845, w, h * 0.155);
      title(g, "LET IT SNOW", w / 2, h * 0.898, Math.round(w * 0.105), "#fdf1d6");
      title(g, "горнолыжный курорт", w / 2, h * 0.953, Math.round(w * 0.046), "#f7dcae", "400");
      g.strokeStyle = "#fdf1d6";
      g.lineWidth = Math.max(3, w * 0.012);
      g.strokeRect(w * 0.035, w * 0.035, w * 0.93, h - w * 0.07);
    }
    // Схема трасс на бумаге: три линии по цвету сложности и пунктир подъёмника.
    function paintTrailMap(g, w, h) {
      g.fillStyle = "#f5ecd8";
      g.fillRect(0, 0, w, h);
      poly(g, w, h, "#dfe9f0", [[0.06, 0.9], [0.3, 0.42], [0.42, 0.56], [0.6, 0.2], [0.78, 0.5], [0.95, 0.9]]);
      poly(g, w, h, "#ffffff", [[0.6, 0.2], [0.535, 0.33], [0.58, 0.31], [0.61, 0.36], [0.65, 0.31], [0.68, 0.335]]);
      function piste(color, pts) {
        g.strokeStyle = color;
        g.lineWidth = w * 0.014;
        g.lineCap = "round";
        g.beginPath();
        g.moveTo(pts[0] * w, pts[1] * h);
        g.bezierCurveTo(pts[2] * w, pts[3] * h, pts[4] * w, pts[5] * h, pts[6] * w, pts[7] * h);
        g.stroke();
      }
      g.setLineDash([w * 0.028, w * 0.016]);
      piste("#3f9d5e", [0.6, 0.27, 0.4, 0.5, 0.52, 0.66, 0.3, 0.86]);
      piste("#3a7ac6", [0.61, 0.27, 0.62, 0.5, 0.48, 0.62, 0.55, 0.86]);
      piste("#cf4d42", [0.62, 0.27, 0.8, 0.45, 0.66, 0.62, 0.78, 0.86]);
      g.setLineDash([]);
      g.strokeStyle = "#3a2c24";
      g.lineWidth = w * 0.006;
      g.setLineDash([w * 0.02, w * 0.014]);
      g.beginPath();
      g.moveTo(0.88 * w, 0.86 * h);
      g.lineTo(0.64 * w, 0.24 * h);
      g.stroke();
      g.setLineDash([]);
      g.fillStyle = "#3a2c24";
      [[0.88, 0.86], [0.8, 0.653], [0.72, 0.447], [0.64, 0.24]].forEach(function (p) {
        g.fillRect(p[0] * w - w * 0.01, p[1] * h - w * 0.01, w * 0.02, w * 0.02);
      });
      poly(g, w, h, "#8a5a3c", [[0.12, 0.9], [0.12, 0.83], [0.2, 0.83], [0.2, 0.9]]);
      poly(g, w, h, "#b5483a", [[0.105, 0.835], [0.16, 0.775], [0.215, 0.835]]);
      title(g, "СХЕМА ТРАСС", w * 0.27, h * 0.105, Math.round(h * 0.085), "#2f5f6a");
      g.fillStyle = "#b5483a";
      g.fillRect(w * 0.06, h * 0.165, w * 0.42, h * 0.012);
      const legend = [["#3f9d5e", "лёгкая"], ["#3a7ac6", "средняя"], ["#cf4d42", "сложная"]];
      legend.forEach(function (l, i) {
        g.fillStyle = l[0];
        g.beginPath();
        g.arc(w * 0.085, h * (0.25 + i * 0.075), h * 0.02, 0, 7);
        g.fill();
        g.fillStyle = "#3a2c24";
        g.font = "400 " + Math.round(h * 0.048) + "px Georgia, 'Times New Roman', serif";
        g.textAlign = "left";
        g.textBaseline = "middle";
        g.fillText(l[1], w * 0.115, h * (0.252 + i * 0.075));
      });
      g.strokeStyle = "#cbb894";
      g.lineWidth = w * 0.008;
      g.strokeRect(w * 0.02, w * 0.02, w * 0.96, h - w * 0.04);
    }
    // Уличная доска на стене комнаты отдыха: вид на склон и правила для гостей.
    function paintGuestBoard(g, w, h) {
      g.fillStyle = "#fff6ea";
      g.fillRect(0, 0, w, h);
      const pictureW = w * 0.62;
      const sky = g.createLinearGradient(0, 28, 0, h * 0.62);
      sky.addColorStop(0, "#2f6fd0");
      sky.addColorStop(0.45, "#7ec0f0");
      sky.addColorStop(1, "#ffb15a");
      g.fillStyle = sky;
      g.fillRect(28, 28, pictureW, h - 56);
      g.fillStyle = "rgba(255,236,170,0.55)";
      g.beginPath();
      g.arc(w * 0.5, h * 0.2, h * 0.11, 0, 7);
      g.fill();
      g.fillStyle = "#ffe56a";
      g.beginPath();
      g.arc(w * 0.5, h * 0.2, h * 0.07, 0, 7);
      g.fill();
      g.fillStyle = "#3c6eae";
      g.beginPath();
      g.moveTo(36, h * 0.5);
      g.lineTo(w * 0.14, h * 0.2);
      g.lineTo(w * 0.26, h * 0.4);
      g.lineTo(w * 0.38, h * 0.14);
      g.lineTo(w * 0.54, h * 0.4);
      g.lineTo(pictureW + 20, h * 0.5);
      g.fill();
      g.fillStyle = "#f7fbff";
      g.beginPath();
      g.moveTo(w * 0.1, h * 0.28);
      g.lineTo(w * 0.16, h * 0.2);
      g.lineTo(w * 0.2, h * 0.3);
      g.fill();
      g.beginPath();
      g.moveTo(w * 0.32, h * 0.24);
      g.lineTo(w * 0.4, h * 0.14);
      g.lineTo(w * 0.46, h * 0.28);
      g.fill();
      g.fillStyle = "#e9f6ff";
      g.beginPath();
      g.moveTo(36, h * 0.5);
      g.lineTo(w * 0.2, h * 0.34);
      g.lineTo(pictureW + 20, h * 0.52);
      g.lineTo(pictureW + 20, h - 36);
      g.lineTo(36, h - 36);
      g.fill();
      g.fillStyle = "#c5e4f8";
      g.beginPath();
      g.moveTo(36, h * 0.72);
      g.lineTo(w * 0.28, h * 0.58);
      g.lineTo(pictureW + 20, h * 0.78);
      g.lineTo(pictureW + 20, h - 36);
      g.lineTo(36, h - 36);
      g.fill();
      function pine(x, y, s) {
        g.fillStyle = "#1f8a4c";
        g.beginPath();
        g.moveTo(x, y - s);
        g.lineTo(x - s * 0.42, y);
        g.lineTo(x + s * 0.42, y);
        g.fill();
        g.fillStyle = "#46c56e";
        g.beginPath();
        g.moveTo(x, y - s * 0.72);
        g.lineTo(x - s * 0.28, y - s * 0.18);
        g.lineTo(x + s * 0.28, y - s * 0.18);
        g.fill();
        g.fillStyle = "#fff";
        g.beginPath();
        g.moveTo(x, y - s);
        g.lineTo(x - s * 0.16, y - s * 0.62);
        g.lineTo(x + s * 0.16, y - s * 0.62);
        g.fill();
      }
      pine(w * 0.08, h * 0.78, h * 0.1);
      pine(w * 0.16, h * 0.84, h * 0.12);
      pine(w * 0.46, h * 0.8, h * 0.09);
      function run(color, x0, y0, x1, y1) {
        g.strokeStyle = color;
        g.lineWidth = 14;
        g.lineCap = "round";
        g.setLineDash([22, 14]);
        g.beginPath();
        g.moveTo(x0, y0);
        g.lineTo(x1, y1);
        g.stroke();
      }
      run("#ffd23a", w * 0.3, h * 0.82, w * 0.2, h * 0.4);
      run("#2f9bff", w * 0.22, h * 0.84, w * 0.25, h * 0.38);
      run("#ff3d8a", w * 0.38, h * 0.84, w * 0.31, h * 0.38);
      run("#2fce62", w * 0.12, h * 0.8, w * 0.14, h * 0.48);
      g.setLineDash([]);
      g.fillStyle = "#e24b3a";
      g.fillRect(w * 0.07, h * 0.66, w * 0.11, h * 0.045);
      g.fillStyle = "#f0a04a";
      g.fillRect(w * 0.075, h * 0.7, w * 0.1, h * 0.11);
      g.fillStyle = "#ffe56a";
      g.fillRect(w * 0.09, h * 0.73, w * 0.025, h * 0.03);
      g.fillRect(w * 0.13, h * 0.73, w * 0.025, h * 0.03);
      g.fillStyle = "#1d3354";
      g.font = "700 " + Math.round(h * 0.045) + "px Segoe UI, sans-serif";
      g.textAlign = "left";
      g.fillText("Пунктир — трассы", 48, h * 0.16);
      const rx = w * 0.66;
      g.fillStyle = "#1d3354";
      g.font = "800 " + Math.round(h * 0.055) + "px Segoe UI, sans-serif";
      g.fillText("ПРАВИЛА", rx, h * 0.12);
      g.font = "600 " + Math.round(h * 0.038) + "px Segoe UI, sans-serif";
      const rules = [
        "Шлем на склоне обязателен.",
        "Смотрите цвет трассы.",
        "Кто ниже — тот главный.",
        "Не стойте под подъёмником.",
        "Лыжи берите в прокате.",
        "Прокат закрывается в 21:00.",
      ];
      rules.forEach(function (line, i) {
        g.fillStyle = i % 2 ? "#1d3354" : "#9a2f4a";
        g.fillText((i + 1) + ".  " + line, rx, h * (0.24 + i * 0.1));
      });
      g.strokeStyle = "#8a3d2f";
      g.lineWidth = 14;
      g.strokeRect(14, 14, w - 28, h - 28);
    }
    // Афиша «Горка»: лыжник на белом склоне, бирюзовый фон.
    function paintRider(g, w, h) {
      g.fillStyle = "#2f6f6a";
      g.fillRect(0, 0, w, h);
      g.fillStyle = "#f4c36a";
      g.beginPath();
      g.arc(w * 0.3, h * 0.3, w * 0.2, 0, 7);
      g.fill();
      poly(g, w, h, "#3f8780", [[0.35, 0.62], [0.72, 0.3], [1.1, 0.62]]);
      poly(g, w, h, "#fbf3e4", [[-0.05, 0.5], [1.05, 0.82], [1.05, 1.05], [-0.05, 1.05]]);
      g.save();
      g.translate(w * 0.55, h * 0.63);
      g.rotate(0.28);
      const u = w * 0.01;
      g.fillStyle = "#3a2c24";
      g.fillRect(-u * 15, u * 9.2, u * 32, u * 1.5);
      g.fillStyle = "#28364a";
      g.fillRect(-u * 4.5, u * 1, u * 4, u * 8.5);
      g.fillRect(u * 1.5, u * 1, u * 4, u * 8.5);
      g.fillStyle = "#e5673c";
      g.beginPath();
      g.moveTo(-u * 6, -u * 11);
      g.lineTo(u * 6.5, -u * 11);
      g.lineTo(u * 6, u * 2);
      g.lineTo(-u * 5.5, u * 2);
      g.closePath();
      g.fill();
      g.fillRect(u * 4, -u * 9, u * 8, u * 3.6);
      g.fillStyle = "#f2c9a8";
      g.beginPath();
      g.arc(u * 0.6, -u * 15, u * 4.3, 0, 7);
      g.fill();
      g.fillStyle = "#fbf3e4";
      g.beginPath();
      g.arc(u * 0.6, -u * 16.2, u * 4.6, Math.PI, 0);
      g.fill();
      g.fillStyle = "#28364a";
      g.fillRect(-u * 3.6, -u * 16.4, u * 8.6, u * 2.2);
      g.strokeStyle = "#3a2c24";
      g.lineWidth = u * 0.9;
      g.beginPath();
      g.moveTo(u * 11.5, -u * 7);
      g.lineTo(u * 15, u * 9.5);
      g.stroke();
      g.restore();
      title(g, "ГОРКА", w / 2, h * 0.115, Math.round(w * 0.17), "#fbf3e4");
      title(g, "зима · снег · горы", w / 2, h * 0.925, Math.round(w * 0.06), "#2f6f6a", "400");
      g.strokeStyle = "#f4c36a";
      g.lineWidth = Math.max(3, w * 0.012);
      g.strokeRect(w * 0.035, w * 0.035, w * 0.93, h - w * 0.07);
    }
    function paintFlake(g, w, h) {
      g.fillStyle = "#3f7f8c";
      g.fillRect(0, 0, w, h);
      g.strokeStyle = "#fbf3e4";
      g.lineCap = "round";
      g.lineWidth = w * 0.045;
      for (let i = 0; i < 6; i++) {
        const a = i * Math.PI / 3;
        const cx = w / 2, cy = h / 2, r = w * 0.34;
        g.beginPath();
        g.moveTo(cx, cy);
        g.lineTo(cx + Math.cos(a) * r, cy + Math.sin(a) * r);
        g.stroke();
        for (let s = -1; s <= 1; s += 2) {
          g.beginPath();
          g.moveTo(cx + Math.cos(a) * r * 0.62, cy + Math.sin(a) * r * 0.62);
          g.lineTo(cx + Math.cos(a) * r * 0.62 + Math.cos(a + s * 0.9) * r * 0.26, cy + Math.sin(a) * r * 0.62 + Math.sin(a + s * 0.9) * r * 0.26);
          g.stroke();
        }
      }
    }
    function paintPine(g, w, h) {
      g.fillStyle = "#f5ecd8";
      g.fillRect(0, 0, w, h);
      g.fillStyle = "#8a5a3c";
      g.fillRect(w * 0.46, h * 0.74, w * 0.08, h * 0.12);
      poly(g, w, h, "#3c7a55", [[0.5, 0.14], [0.3, 0.42], [0.7, 0.42]]);
      poly(g, w, h, "#3c7a55", [[0.5, 0.3], [0.24, 0.6], [0.76, 0.6]]);
      poly(g, w, h, "#3c7a55", [[0.5, 0.46], [0.18, 0.78], [0.82, 0.78]]);
      poly(g, w, h, "#fbfbf6", [[0.5, 0.14], [0.42, 0.25], [0.5, 0.225], [0.58, 0.25]]);
    }
    function paintRug(g, w, h) {
      g.fillStyle = "#b9553e";
      g.fillRect(0, 0, w, h);
      g.fillStyle = "#f1dfc0";
      g.fillRect(18, 18, w - 36, h - 36);
      g.fillStyle = "#2f6f6a";
      g.fillRect(30, 30, w - 60, h - 60);
      g.fillStyle = "#c4614a";
      g.fillRect(44, 44, w - 88, h - 88);
      const n = 5;
      for (let i = 0; i < n; i++) {
        const cx = 44 + (w - 88) * ((i + 0.5) / n);
        const cy = h / 2;
        const rx = (w - 88) / n * 0.42, ry = (h - 88) * 0.4;
        g.fillStyle = "#f1dfc0";
        g.beginPath();
        g.moveTo(cx, cy - ry);
        g.lineTo(cx + rx, cy);
        g.lineTo(cx, cy + ry);
        g.lineTo(cx - rx, cy);
        g.closePath();
        g.fill();
        g.fillStyle = i % 2 ? "#e0a03e" : "#2f6f6a";
        g.beginPath();
        g.moveTo(cx, cy - ry * 0.52);
        g.lineTo(cx + rx * 0.52, cy);
        g.lineTo(cx, cy + ry * 0.52);
        g.lineTo(cx - rx * 0.52, cy);
        g.closePath();
        g.fill();
      }
      g.fillStyle = "#f1dfc0";
      for (let y = 6; y < h - 4; y += 12) {
        g.fillRect(0, y, 12, 5);
        g.fillRect(w - 12, y, 12, 5);
      }
    }
    function paintMat(g, w, h) {
      g.fillStyle = "#8f6f48";
      g.fillRect(0, 0, w, h);
      g.fillStyle = "rgba(60,40,22,0.25)";
      for (let y = 0; y < h; y += 6) g.fillRect(0, y, w, 2);
      g.strokeStyle = "#5c4129";
      g.lineWidth = 12;
      g.strokeRect(10, 10, w - 20, h - 20);
      g.strokeStyle = "#b5483a";
      g.lineWidth = 5;
      g.strokeRect(24, 24, w - 48, h - 48);
    }
    function framed(tex, w, h, x, y, z, yaw, frameColor) {
      const g = new THREE.Group();
      g.position.set(x, y, z);
      g.rotation.y = yaw;
      prop(new THREE.BoxGeometry(w + 0.08, h + 0.08, 0.03), dmat(frameColor || 0x6b452e, 0.8), 0, 0, 0.015, g);
      const art = prop(new THREE.PlaneGeometry(w, h), dmat(0xffffff, 0.95, { map: tex }), 0, 0, 0.0315, g);
      art.castShadow = false;
      decor.add(g);
      return g;
    }
    // Тёмная панель из отдельных досок по низу стен: один InstancedMesh.
    function wainscot(runs) {
      const PW = 0.2, H = 0.66, T = 0.028, Y0 = 0.16;
      const tones = [0x8e6245, 0x9a704f, 0x895a3e, 0xa07854, 0x926447];
      let total = 0;
      runs.forEach(function (r) {
        r.len = Math.hypot(r.bx - r.ax, r.bz - r.az);
        r.n = Math.max(1, Math.round(r.len / PW));
        total += r.n;
      });
      const planks = new THREE.InstancedMesh(new THREE.BoxGeometry(1, H, T), shopWood(0xffffff, "y", 0.73), total);
      const m4 = new THREE.Matrix4(), q = new THREE.Quaternion();
      const p = new THREE.Vector3(), s = new THREE.Vector3(), col = new THREE.Color();
      const up = new THREE.Vector3(0, 1, 0);
      const rail = shopWood(0x79543a, "x", 0.77);
      const back = dmat(0x4e3222, 0.9);
      let k = 0;
      runs.forEach(function (r) {
        const dx = (r.bx - r.ax) / r.len, dz = (r.bz - r.az) / r.len;
        const yaw = Math.atan2(-dz, dx);
        q.setFromAxisAngle(up, yaw);
        const w = r.len / r.n;
        for (let i = 0; i < r.n; i++) {
          const t = (i + 0.5) * w;
          p.set(r.ax + dx * t + r.nx * (0.01 + T / 2), Y0 + H / 2, r.az + dz * t + r.nz * (0.01 + T / 2));
          s.set(w - 0.014, 1, 1);
          m4.compose(p, q, s);
          planks.setMatrixAt(k, m4);
          planks.setColorAt(k, col.setHex(tones[Math.floor(drand() * tones.length)]));
          k++;
        }
        const cx = (r.ax + r.bx) / 2, cz = (r.az + r.bz) / 2;
        const board = prop(new THREE.BoxGeometry(r.len, H, 0.01), back, cx + r.nx * 0.005, Y0 + H / 2, cz + r.nz * 0.005);
        board.rotation.y = yaw;
        board.castShadow = false;
        const cap = prop(new THREE.BoxGeometry(r.len, 0.045, 0.062), rail, cx + r.nx * 0.031, Y0 + H + 0.0225, cz + r.nz * 0.031);
        cap.rotation.y = yaw;
        cap.castShadow = false;
        const base = prop(new THREE.BoxGeometry(r.len, 0.09, 0.05), rail, cx + r.nx * 0.025, Y0 + 0.045, cz + r.nz * 0.025);
        base.rotation.y = yaw;
        base.castShadow = false;
      });
      planks.instanceMatrix.needsUpdate = true;
      if (planks.instanceColor) planks.instanceColor.needsUpdate = true;
      planks.castShadow = false;
      planks.receiveShadow = true;
      planks.raycast = NO_RAY;
      decor.add(planks);
    }
    function pottedPlant(x, z, kind, s, y0, potColor) {
      const g = new THREE.Group();
      g.position.set(x, y0 == null ? 0.16 : y0, z);
      g.scale.setScalar(s || 1);
      const potMat = dmat(potColor || 0xb8623f, 0.9, { flatShading: true });
      prop(new THREE.CylinderGeometry(0.16, 0.115, 0.26, 8), potMat, 0, 0.13, 0, g);
      prop(new THREE.CylinderGeometry(0.17, 0.17, 0.036, 8), potMat, 0, 0.256, 0, g);
      prop(new THREE.CylinderGeometry(0.142, 0.142, 0.02, 8), dmat(0x4a3324, 1), 0, 0.268, 0, g).castShadow = false;
      const greens = [0x4f9f62, 0x3f8752, 0x68b472, 0x5aa869];
      if (kind === "ficus") {
        prop(new THREE.CylinderGeometry(0.018, 0.03, 0.6, 5), dmat(0x6b4a30, 0.9), 0, 0.56, 0, g);
        const spots = [
          [0, 0.99, 0, 0.2], [0.12, 0.83, 0.05, 0.15], [-0.11, 0.87, -0.06, 0.16],
          [0.03, 0.75, -0.12, 0.13], [-0.04, 1.15, 0.04, 0.14], [0.02, 0.79, 0.13, 0.12],
        ];
        spots.forEach(function (sp, i) {
          const leaf = prop(new THREE.IcosahedronGeometry(sp[3], 0),
            dmat(greens[i % greens.length], 0.85, { flatShading: true }), sp[0], sp[1], sp[2], g);
          leaf.rotation.set(drand() * 3, drand() * 3, drand() * 3);
          leaf.scale.y = 0.86;
        });
      } else if (kind === "snake") {
        for (let i = 0; i < 7; i++) {
          const bh = 0.44 + drand() * 0.36;
          const a = i * 0.9 + drand() * 0.4;
          const r = i === 0 ? 0 : 0.05 + drand() * 0.04;
          const blade = prop(new THREE.ConeGeometry(0.052, bh, 4),
            dmat(i % 3 === 0 ? 0x86bd62 : greens[i % greens.length], 0.8, { flatShading: true }),
            Math.cos(a) * r, 0.26 + bh / 2, Math.sin(a) * r, g);
          blade.scale.z = 0.35;
          blade.rotation.set(0, -a, i === 0 ? 0 : -(0.12 + drand() * 0.1));
        }
      } else {
        // «bush»: низкий кустик, с kind === "vine" — ещё и свисающие плети.
        const blobs = [[0, 0.36, 0, 0.13], [0.09, 0.31, 0.04, 0.09], [-0.08, 0.32, -0.05, 0.1], [0.01, 0.3, -0.1, 0.085]];
        blobs.forEach(function (sp, i) {
          const leaf = prop(new THREE.IcosahedronGeometry(sp[3], 0),
            dmat(greens[(i + 1) % greens.length], 0.85, { flatShading: true }), sp[0], sp[1], sp[2], g);
          leaf.rotation.set(drand() * 3, drand() * 3, drand() * 3);
        });
        if (kind === "vine") {
          [[0.17, 0.02, 0.5], [0.15, 0.13, 0.34], [0.16, -0.12, 0.42]].forEach(function (v, i) {
            const strand = prop(new THREE.ConeGeometry(0.035, v[2], 4),
              dmat(greens[i % greens.length], 0.85, { flatShading: true }), v[0], 0.27 - v[2] / 2, v[1], g);
            strand.rotation.x = Math.PI;
            strand.scale.z = 0.5;
          });
        }
      }
      decor.add(g);
      return g;
    }
    let rentalBootShell = null;
    function bootShellGeometry() {
      const profile = [
        [0.028, 0.014, 0.122, 0.047], [0.041, 0.014, 0.127, 0.047],
        [0.075, 0.015, 0.112, 0.044], [0.102, -0.012, 0.091, 0.043],
        [0.134, -0.034, 0.074, 0.041], [0.180, -0.050, 0.059, 0.043],
        [0.239, -0.056, 0.052, 0.046], [0.271, -0.057, 0.049, 0.045],
      ];
      const n = 24;
      const vertices = [], faces = [];
      profile.forEach(function ([y, cx, rx, rz], row) {
        for (let i = 0; i < n; i++) {
          const a = i * 2 * Math.PI / n;
          vertices.push(cx + Math.cos(a) * rx, y, Math.sin(a) * rz);
          if (row === 0) continue;
          const k = (row - 1) * n + i, next = (row - 1) * n + (i + 1) % n;
          faces.push(k, k + n, next, next, k + n, next + n);
        }
      });
      const geo = new THREE.BufferGeometry();
      geo.setAttribute("position", new THREE.Float32BufferAttribute(vertices, 3));
      geo.setIndex(faces);
      geo.computeVertexNormals();
      return geo;
    }

    function shelfBoots(x, y, z, color) {
      if (!rentalBootShell) rentalBootShell = bootShellGeometry();
      const shell = dmat(color, 0.45);
      const dark = dmat(0x20262d, 0.83);
      const clip = dmat(0xbcc2c4, 0.39, { metalness: 0.54 });
      const tread = new THREE.BoxGeometry(0.021, 0.013, 0.094);
      const latch = new THREE.BoxGeometry(0.034, 0.011, 0.056);
      for (let k = 0; k < 2; k++) {
        const g = new THREE.Group();
        g.position.set(x, y, z + k * 0.125);
        g.rotation.y = (k ? -0.08 : 0.1);
        prop(new THREE.SphereGeometry(1, 24, 10), dark, 0.012, 0.024, 0, g).scale.set(0.134, 0.026, 0.049);
        for (let i = 0; i < 7; i++) prop(tread, dark, -0.086 + 0.031*i, 0.012, 0, g).castShadow = false;
        prop(rentalBootShell, shell, 0, 0, 0, g);
        prop(new THREE.CylinderGeometry(1, 1, 1, 24), dark, -0.057, 0.267, 0, g).scale.set(0.051, 0.026, 0.047);
        [[0.072,0.094], [0.021,0.13], [-0.005,0.189], [-0.010,0.238]].forEach(function ([lx, ly]) {
          const buckle = prop(latch, clip, lx, ly, 0.025, g);
          buckle.rotation.z = -0.57;
          buckle.castShadow = false;
        });
        decor.add(g);
      }
    }

    let rentalLensGeometry = null;
    function visorGeometry() {
      const vertices = [], faces = [];
      const n = 36;
      for (let row = 0; row <= 5; row++) {
        const r = (row + 0.07) / 5.07;
        for (let i = 0; i < n; i++) {
          const angle = i * 2 * Math.PI / n;
          const u = Math.cos(angle), v = Math.sin(angle);
          const z = Math.sign(u) * Math.abs(u) ** 0.72 * r;
          const y = Math.sign(v) * Math.abs(v) ** 0.82 * r + (1 - Math.abs(z)) * Math.max(0, -v) * 0.18;
          vertices.push(0.8 - 0.65 * z*z - 0.17 * r*r, y, z);
          if (row === 0) continue;
          const j = (row - 1) * n + i, next = (row - 1) * n + (i + 1) % n;
          faces.push(j, next, j + n, next, next + n, j + n);
        }
      }
      for (let i = 1; i < n - 1; i++) faces.push(0, i, i + 1);
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute("position", new THREE.Float32BufferAttribute(vertices, 3));
      geometry.setIndex(faces);
      geometry.computeVertexNormals();
      return geometry;
    }

    function decorateVisor(group, x, y, halfWidth, halfHeight, lensColor) {
      if (!rentalLensGeometry) rentalLensGeometry = visorGeometry();
      const cushion = dmat(0x282c32, 0.73, { side: THREE.DoubleSide });
      prop(rentalLensGeometry, cushion, x - 0.006, y, 0, group).scale.set(0.055, halfHeight * 1.22, halfWidth * 1.11);
      const optical = new THREE.MeshPhysicalMaterial({
        color: lensColor, roughness: 0.19, metalness: 0.28, clearcoat: 0.65, clearcoatRoughness: 0.10,
        envMapIntensity: 0.96, side: THREE.DoubleSide,
      });
      const lens = prop(rentalLensGeometry, optical, x, y, 0, group);
      lens.scale.set(0.059, halfHeight, halfWidth);
      lens.castShadow = false;
    }

    function shelfGoggles(x, y, z, lensColor, strapColor) {
      const g = new THREE.Group();
      g.position.set(x, y, z);
      g.rotation.y = (drand() - 0.5) * 0.5;
      const band = prop(new THREE.TorusGeometry(1, 0.12, 7, 36), dmat(strapColor, 0.84), -0.025, 0.035, 0, g);
      band.rotation.x = -Math.PI / 2;
      band.scale.set(0.075, 0.083, 0.14);
      decorateVisor(g, 0.017, 0.047, 0.088, 0.035, lensColor);
      decor.add(g);
    }
    function shelfThermos(x, y, z, color) {
      prop(new THREE.CylinderGeometry(0.04, 0.04, 0.2, 10), dmat(color, 0.35), x, y + 0.1, z);
      prop(new THREE.CylinderGeometry(0.03, 0.042, 0.05, 10), dmat(0xf1e6d0, 0.5), x, y + 0.225, z);
    }
    function shelfMug(x, y, z, color) {
      prop(new THREE.CylinderGeometry(0.042, 0.036, 0.085, 10), dmat(color, 0.4), x, y + 0.0425, z);
      const ear = prop(new THREE.TorusGeometry(0.026, 0.008, 6, 10), dmat(color, 0.4), x, y + 0.045, z + 0.046);
      ear.rotation.y = Math.PI / 2;
    }
    function shelfBoxes(x, y, z, colors) {
      let top = y;
      colors.forEach(function (c, i) {
        const hh = 0.045 + (i % 2) * 0.012;
        const b = prop(new THREE.BoxGeometry(0.2 - i * 0.02, hh, 0.14 - i * 0.012), dmat(c, 0.8), x, top + hh / 2, z);
        b.rotation.y = (drand() - 0.5) * 0.5;
        top += hh;
      });
    }
    function shelfBeanie(x, y, z, color, pom) {
      const g = new THREE.Group();
      g.position.set(x, y, z);
      prop(new THREE.SphereGeometry(0.085, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2), dmat(color, 0.95, { flatShading: true }), 0, 0.035, 0, g);
      prop(new THREE.CylinderGeometry(0.09, 0.09, 0.04, 10), dmat(pom, 0.95), 0, 0.02, 0, g);
      prop(new THREE.IcosahedronGeometry(0.03, 0), dmat(pom, 0.95, { flatShading: true }), 0, 0.135, 0, g);
      decor.add(g);
    }
    function shelfLantern(x, y, z) {
      const iron = dmat(0x2c2a2a, 0.6, { metalness: 0.3 });
      prop(new THREE.BoxGeometry(0.11, 0.02, 0.11), iron, x, y + 0.01, z);
      prop(new THREE.BoxGeometry(0.11, 0.02, 0.11), iron, x, y + 0.17, z);
      prop(new THREE.ConeGeometry(0.07, 0.05, 4), iron, x, y + 0.205, z).rotation.y = Math.PI / 4;
      [[-1, -1], [1, -1], [-1, 1], [1, 1]].forEach(function (c) {
        prop(new THREE.BoxGeometry(0.012, 0.15, 0.012), iron, x + c[0] * 0.048, y + 0.09, z + c[1] * 0.048);
      });
      const core = prop(new THREE.BoxGeometry(0.07, 0.11, 0.07),
        new THREE.MeshStandardMaterial({ color: 0xffe2b0, emissive: 0xffb45a, emissiveIntensity: 1.5, roughness: 0.5 }),
        x, y + 0.085, z);
      core.castShadow = false;
    }
    function dressHelmets(model) {
      const strap = dmat(0x2a2f36, 0.81);
      const shell = new THREE.SphereGeometry(1, 36, 22, 0, Math.PI * 2, 0, Math.PI * 0.78);
      const padding = new THREE.CylinderGeometry(1, 0.87, 1, 32, 1, true);
      const bands = new THREE.SphereGeometry(1.023, 36, 5, 0, Math.PI * 2, Math.PI * 0.444, Math.PI * 0.080);
      const vent = new THREE.SphereGeometry(1, 12, 8);
      const lenses = [0xc77c37, 0x4997b7, 0xb45e52];
      let n = 0;
      model.updateMatrixWorld(true);
      model.traverse(function (o) {
        if (!o.isMesh || !/^rental_helmet/.test(o.name || "")) return;
        const p = o.getWorldPosition(new THREE.Vector3());
        const sx = o.scale.x, sy = o.scale.y, sz = o.scale.z;
        o.geometry = shell;
        o.material = o.material.clone();
        o.material.roughness = 0.36;
        const liner = prop(padding, strap, p.x, p.y - sy * 0.77, p.z);
        liner.scale.set(sx * 0.69, sy * 0.25, sz * 0.69);
        const band = prop(bands, strap, p.x, p.y, p.z);
        band.scale.set(sx, sy, sz);
        band.castShadow = false;
        const g = new THREE.Group();
        g.position.copy(p);
        decor.add(g);
        decorateVisor(g, sx * 0.94, sy * 0.05, sz * 0.47, sy * 0.26, lenses[n % lenses.length]);
        for (let i = -1; i <= 1; i++) {
          const slot = prop(vent, strap, -sx * 0.16, sy * (0.97 - Math.abs(i) * 0.035), sz * i * 0.24, g);
          slot.scale.set(sx * 0.24, sy * 0.045, sz * 0.065);
          slot.castShadow = false;
        }
        n++;
      });
    }
    let haloTex = null;
    function halo(x, y, z, size) {
      if (!haloTex) {
        haloTex = canvasTex(128, 128, function (g) {
          const gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);
          gr.addColorStop(0, "rgba(255,226,170,0.85)");
          gr.addColorStop(0.35, "rgba(255,196,120,0.3)");
          gr.addColorStop(1, "rgba(255,180,100,0)");
          g.fillStyle = gr;
          g.fillRect(0, 0, 128, 128);
        });
      }
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({
        map: haloTex, transparent: true, opacity: 0.34, depthWrite: false,
        blending: THREE.AdditiveBlending, fog: false,
      }));
      sp.position.set(x, y, z);
      sp.scale.setScalar(size);
      sp.raycast = NO_RAY;
      decor.add(sp);
      warmHalos.push(sp);
      return sp;
    }
    // Гирлянда над витриной: провисающий провод и тёплые лампочки. Света не
    // даёт (без лишних источников), лампочки слегка мерцают (applyDay).
    let garland = null;
    function hangGarland(x0, x1, y, z, spans, sag) {
      const tints = [0xffd98a, 0xff9f5e, 0xfff0c8, 0x8fdcc6, 0xff8273];
      const pts = [];
      const bulbsAt = [];
      const step = (x1 - x0) / spans;
      for (let sI = 0; sI < spans; sI++) {
        for (let j = 0; j <= 10; j++) {
          if (sI > 0 && j === 0) continue;
          const u = j / 10;
          const px = x0 + (sI + u) * step;
          const py = y - sag * 4 * u * (1 - u);
          pts.push(new THREE.Vector3(px, py, z));
          if (j % 2 === 1) bulbsAt.push([px, py - 0.035]);
        }
      }
      const wire = new THREE.Line(
        new THREE.BufferGeometry().setFromPoints(pts),
        new THREE.LineBasicMaterial({ color: 0x2b211c })
      );
      wire.raycast = NO_RAY;
      decor.add(wire);
      const bulbs = new THREE.InstancedMesh(
        new THREE.SphereGeometry(0.03, 8, 6),
        new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false }),
        bulbsAt.length
      );
      const m4 = new THREE.Matrix4();
      const base = [];
      const col = new THREE.Color();
      for (let i = 0; i < bulbsAt.length; i++) {
        m4.makeTranslation(bulbsAt[i][0], bulbsAt[i][1], z);
        bulbs.setMatrixAt(i, m4);
        base.push(new THREE.Color(tints[i % tints.length]));
        bulbs.setColorAt(i, col.copy(base[i]));
      }
      bulbs.instanceMatrix.needsUpdate = true;
      bulbs.raycast = NO_RAY;
      decor.add(bulbs);
      garland = { mesh: bulbs, base: base, tmp: col };
    }
    function twinkleGarland(level) {
      if (!garland) return;
      const g = garland;
      for (let i = 0; i < g.base.length; i++) {
        const k = level * (0.82 + 0.18 * Math.sin(clock.t * 1.6 + i * 2.1));
        g.mesh.setColorAt(i, g.tmp.copy(g.base[i]).multiplyScalar(k));
      }
      g.mesh.instanceColor.needsUpdate = true;
    }
    // Снежная шапка: брусок с осевшими краями и неровным верхом.
    const capSnowMat = new THREE.MeshStandardMaterial({ color: 0xf6f9fd, roughness: 0.95, metalness: 0, flatShading: true });
    function snowCap(w, h, d, x, y, z) {
      const sx = Math.max(2, Math.round(w / 0.35)), sz = Math.max(2, Math.round(d / 0.3));
      const geo = new THREE.BoxGeometry(w, h, d, sx, 1, sz);
      const pos = geo.attributes.position;
      for (let i = 0; i < pos.count; i++) {
        if (pos.getY(i) < 0) continue;
        const px = pos.getX(i), pz = pos.getZ(i);
        const edge = Math.max(Math.abs(px) / (w / 2), Math.abs(pz) / (d / 2));
        // Шум от координат: совпавшие вершины соседних граней сдвигаются одинаково.
        const n = Math.sin(px * 7.3 + pz * 3.1) * 0.5 + Math.sin(px * 2.9 - pz * 8.7) * 0.5;
        const drop = edge > 0.98 ? h * 0.55 : 0;
        pos.setY(i, pos.getY(i) - drop + n * h * 0.28 * (edge > 0.98 ? 0.3 : 1));
      }
      geo.computeVertexNormals();
      return prop(geo, capSnowMat, x, y, z);
    }

    // Сборка декора зала. Вызывается один раз из загрузчика shop.glb.
    function dressShop(model) {
      // Лампы — туда, где у модели висят лампочки (мир: ±2, 2.3, 2.4).
      lampA.position.set(-2, 2.14, 2.4);
      lampB.position.set(2, 2.14, 2.4);
      halo(-2, 2.28, 2.4, 0.62);
      halo(2, 2.28, 2.4, 0.62);
      model.traverse(function (o) {
        if (!o.isMesh || !o.material || o.material.name !== "M_LampWarm") return;
        if (/^lamp_bulb/.test(o.name || "")) {
          o.material = o.material.clone();
          o.material.emissiveIntensity = 1.65;
          o.castShadow = false;
        }
      });

      // Мягкий верхний свет с тенью: один прожектор под потолком вместо
      // ровной заливки. Тени от стойки, стола, стеллажей и гостей.
      const key = warmLight(new THREE.SpotLight(0xffd3a3, 27, 7, 1.06, 0.85, 1.65), 27, 0.77);
      key.position.set(0.35, 2.91, 2.85);
      key.target.position.set(0.1, 0.62, 1.65);
      key.castShadow = true;
      key.shadow.mapSize.set(1024, 1024);
      key.shadow.camera.near = 0.3;
      key.shadow.camera.far = 9;
      key.shadow.bias = -0.002;
      key.shadow.normalBias = 0.03;
      key.shadow.radius = 5;
      scene.add(key, key.target);
      const snowBounce = new THREE.PointLight(0xb9d5f7, 3.8, 4.2, 2);
      snowBounce.position.set(1.75, 1.44, 0.29);
      scene.add(snowBounce);

      // Пол, потолок, балки.
      const floorTex = tiled(canvasTex(512, 512, function (g, w, h) {
        paintPlanks(g, w, h, 8, ["#8d694f", "#9b775b", "#87634b", "#a27c5f", "#947056"], "rgba(52,33,24,0.50)");
      }), 4, 3);
      prop(new THREE.BoxGeometry(7.8, 0.012, 5.8), shopWood(0xffffff, "x", 0.72, { map: floorTex }), 0, 0.165, 3.0).castShadow = false;
      const ceilTex = tiled(canvasTex(512, 512, function (g, w, h) {
        paintPlanks(g, w, h, 8, ["#dcb88c", "#e3c196", "#d5ae80", "#e0bc8e"], "rgba(120,80,45,0.4)");
      }), 4, 3);
      prop(new THREE.BoxGeometry(7.8, 0.02, 5.8), shopWood(0xffffff, "x", 0.84, { map: ceilTex }), 0, 3.088, 3.0).castShadow = false;
      const beamMat = shopWood(0x6f4b37, "z", 0.78);
      [-3, -1, 1, 3].forEach(function (bx) {
        prop(new THREE.BoxGeometry(0.15, 0.17, 5.8), beamMat, bx, 2.995, 3.0).castShadow = false;
      });

      wainscot([
        { ax: -3.9, az: 0.1, bx: -3.9, bz: 5.9, nx: 1, nz: 0 },
        { ax: -3.9, az: 5.9, bx: 3.9, bz: 5.9, nx: 0, nz: -1 },
        { ax: 3.9, az: 3.12, bx: 3.9, bz: 5.9, nx: -1, nz: 0 },
        { ax: 3.9, az: 0.1, bx: 3.9, bz: 1.88, nx: -1, nz: 0 },
        { ax: -3.9, az: 0.1, bx: -0.8, bz: 0.1, nx: 0, nz: 1 },
        { ax: 0.8, az: 0.1, bx: 3.9, bz: 0.1, nx: 0, nz: 1 },
      ]);

      // Ковёр в рабочей зоне и коврик у входа: плоские, ходить не мешают.
      const rug = prop(new THREE.PlaneGeometry(2.6, 1.5), dmat(0xffffff, 1, { map: canvasTex(512, 296, paintRug) }), 0.6, 0.174, 3.45);
      rug.rotation.x = -Math.PI / 2;
      rug.castShadow = false;
      const doormat = prop(new THREE.PlaneGeometry(1.3, 0.62), dmat(0xffffff, 1, { map: canvasTex(256, 122, paintMat) }), 0, 0.174, 0.74);
      doormat.rotation.x = -Math.PI / 2;
      doormat.castShadow = false;

      // Растения по углам, вне зоны ходьбы (|x| > 3.35 или z < 0.4).
      pottedPlant(-3.6, 0.4, "ficus", 0.95);
      pottedPlant(3.6, 0.4, "snake", 1.1, null, 0x3f7f8c);
      pottedPlant(-3.64, 5.66, "snake", 0.95, null, 0xe0c9a0);

      // Афиши и рамки. Задняя стена — z 5.9, правая — x 3.9, левая — x −3.9.
      framed(canvasTex(512, 700, paintPeaks), 0.95, 1.3, -0.45, 1.78, 5.9, Math.PI);
      framed(canvasTex(640, 448, paintTrailMap), 1.4, 0.98, 1.2, 1.72, 5.9, Math.PI, 0x8a5a3c);
      framed(canvasTex(448, 620, paintRider), 0.8, 1.1, 3.9, 1.74, 1.0, -Math.PI / 2);
      framed(canvasTex(256, 256, paintFlake), 0.4, 0.4, -3.9, 2.14, 0.78, Math.PI / 2, 0xe6c392);
      framed(canvasTex(256, 256, paintPine), 0.4, 0.4, -3.9, 1.64, 0.78, Math.PI / 2, 0xe6c392);

      // Мелочь на полках шлемов (x −3.55; верх полок y 0.93 / 1.53 / 2.13).
      const SX = -3.5;
      shelfBeanie(SX, 0.93, 3.17, 0x2f6f6a, 0xf1dfc0);
      shelfBoots(SX, 0.93, 4.1, 0xe5673c);
      shelfBoxes(SX - 0.02, 0.93, 4.46, [0x3f7f8c, 0xe0a03e, 0xb5483a]);
      pottedPlant(SX - 0.02, 5.25, "bush", 0.55, 0.93, 0xe0c9a0);
      shelfThermos(SX + 0.04, 1.53, 3.1, 0xb5483a);
      shelfMug(SX + 0.08, 1.53, 3.25, 0xf1e6d0);
      shelfGoggles(SX + 0.1, 1.53, 4.08, 0xf0a23c, 0x2f6f6a);
      shelfGoggles(SX + 0.1, 1.53, 4.36, 0x7cc8e0, 0xb5483a);
      shelfBoxes(SX - 0.02, 1.53, 5.24, [0xe6c392, 0x4f9f62]);
      shelfLantern(SX + 0.05, 2.13, 3.17);
      pottedPlant(SX + 0.12, 4.22, "vine", 0.62, 2.13, 0x3f7f8c);
      shelfBeanie(SX, 2.13, 5.24, 0xb5483a, 0xf1dfc0);
      dressHelmets(model);
      placeResortProp("ski-boots", [[SX, 3.63, Math.PI / 2, 0.94, 0.93]]);
      placeResortProp("snowboard-boots", [[SX, 4.88, Math.PI / 2, 0.94, 0.93]]);
      placeResortProp("ski-helmet", [[SX, 4.83, Math.PI / 2, 0.93, 1.53]]);
      placeResortProp("ski-poles", [[-3.68, 5.37, Math.PI / 2, 0.94, 0.174]]);

      // Гирлянда над витриной (изнутри, под верхней балкой окна).
      hangGarland(-3.75, 3.75, 2.38, 0.22, 6, 0.1);

      // Снаружи: снег на подоконниках и над дверью, фонарь под карнизом.
      snowCap(3.16, 0.075, 0.2, -2.39, 0.995, -0.165);
      snowCap(3.16, 0.075, 0.2, 2.39, 0.995, -0.165);
      snowCap(1.92, 0.07, 0.2, 0, 2.325, -0.17);
      const iron = new THREE.MeshStandardMaterial({ color: 0x2c2a2a, roughness: 0.6, metalness: 0.3 });
      prop(new THREE.BoxGeometry(0.035, 0.035, 0.26), iron, 0, 2.93, -0.23);
      prop(new THREE.BoxGeometry(0.014, 0.1, 0.014), iron, 0, 2.87, -0.33);
      prop(new THREE.BoxGeometry(0.15, 0.02, 0.15), iron, 0, 2.82, -0.33);
      prop(new THREE.BoxGeometry(0.13, 0.02, 0.13), iron, 0, 2.63, -0.33);
      prop(new THREE.BoxGeometry(0.09, 0.17, 0.09),
        new THREE.MeshStandardMaterial({ color: 0xffe2b0, emissive: 0xffb45a, emissiveIntensity: 1.8, roughness: 0.5 }),
        0, 2.725, -0.33).castShadow = false;
      halo(0, 2.725, -0.33, 0.8);
      const porch = warmLight(new THREE.PointLight(0xffc98a, 9, 7, 2), 9, 0.12);
      porch.position.set(0, 2.55, -0.62);
      scene.add(porch);

      // Сосульки только под доской карниза, не в проёме двери. Широкий край упирается в софит.
      const ice = dmat(0xe9f4fb, 0.18);
      const soffit = 2.58;
      for (let ix = -3.15; ix <= 3.15; ix += 0.46) {
        if (Math.abs(ix) < 1.05) continue;
        const len = 0.18 + Math.abs((ix * 1.7) % 1) * 0.16;
        const drop = prop(new THREE.ConeGeometry(0.03, len, 5), ice, ix, soffit - len / 2, -0.42);
        drop.rotation.x = Math.PI;
        drop.castShadow = false;
      }
      // Утоптанный снег у двери, плоский, взгляд не ловит.
      const padY = onTerrain(0, -1.15, 0.03);
      const pad = prop(
        new THREE.CircleGeometry(1.05, 18),
        dmat(0xb7c4d2, 0.96),
        0, (typeof padY === "number" ? padY : 0.03) + 0.025, -1.15
      );
      pad.rotation.x = -Math.PI / 2;
      pad.scale.set(0.72, 1.55, 1);
      pad.castShadow = false;
    }

    loadResort("shop.glb", function (model) {
      if (!model) return;
      // Front of her shop is local z ≈ -3. Shift puts that wall on the slope.
      model.position.set(0, 0, 3);
      model.traverse(function (o) {
        if (!o.isMesh || !o.name) return;
        if (o.name === "window" || o.name === "sill") cutDoorGlass(o);
        if (o.name.indexOf("mullion") === 0 && Math.abs(o.position.x) < 0.4) o.visible = false;
        if (o.name === "counter" || o.name === "counter_top") {
          const prev = Array.isArray(o.material) ? o.material[0] : o.material;
          const color = prev && prev.color ? prev.color.clone() : new THREE.Color(0x8b5a32);
          o.material = shopWood(color, "x", 0.66, {
            metalness: 0,
            side: THREE.DoubleSide,
            transparent: false,
            opacity: 1,
            depthWrite: true,
          });
          o.castShadow = true;
          o.receiveShadow = true;
        }
      });
      // Столешница — самая крупная поверхность перед глазами: вместо ровной
      // оранжевой плиты — светлые доски (та же геометрия и место).
      const lidTex = tiled(canvasTex(512, 256, function (g, w, h) {
        paintPlanks(g, w, h, 4, ["#be9a72", "#c8a47c", "#b78f67", "#c39c73"], "rgba(77,51,32,0.47)");
      }), 2, 1);
      const counterLid = new THREE.Mesh(
        new THREE.BoxGeometry(4.82, 0.08, 0.98),
        shopWood(0xffffff, "x", 0.49, {
          map: lidTex,
          side: THREE.DoubleSide,
        })
      );
      counterLid.position.set(0, 1.15, -1.2);
      counterLid.castShadow = true;
      counterLid.receiveShadow = true;
      model.add(counterLid);
      const edgeWood = shopWood(0x956947, "x", 0.59);
      for (const z of [-1.679, -0.721]) {
        prop(new THREE.BoxGeometry(4.79, 0.022, 0.026), edgeWood, 0, 1.167, z, model);
      }
      const faceWood = shopWood(0xa4724e, "y", 0.72);
      for (let i = 0; i < 17; i++) {
        prop(new THREE.BoxGeometry(0.253, 0.73, 0.026), faceWood, (i - 8) * 0.264, 0.61, -1.608, model);
      }
      const counterRail = shopWood(0x775035, "x", 0.67);
      prop(new THREE.BoxGeometry(4.54, 0.062, 0.051), counterRail, 0, 0.27, -1.624, model);
      prop(new THREE.BoxGeometry(4.54, 0.044, 0.055), counterRail, 0, 0.968, -1.627, model);
      scene.add(model);
      fallbackShop.visible = false;
      fallbackPorch.visible = !model.getObjectByName("porch_deck");
      mountHallDoors(model);
      // Двери зала — крашеные, цветом отделены от стен (узлы и имена прежние).
      const doorPaint = new THREE.MeshStandardMaterial({ color: 0x3d756c, roughness: 0.72, metalness: 0, envMapIntensity: INDOOR_ENV });
      const doorPanel = new THREE.MeshStandardMaterial({ color: 0x7ec4b6, roughness: 0.6, metalness: 0, envMapIntensity: INDOOR_ENV });
      const doorBrass = new THREE.MeshStandardMaterial({ color: 0xd7b15a, roughness: 0.36, metalness: 0.5, envMapIntensity: 0.7 });
      function dressDoorSlab(slab) {
        if (!slab.geometry || slab.userData.doorDressed) return;
        slab.userData.doorDressed = true;
        slab.geometry.computeBoundingBox();
        const b = slab.geometry.boundingBox;
        const sx = b.max.x - b.min.x;
        const sy = b.max.y - b.min.y;
        const sz = b.max.z - b.min.z;
        const cx = (b.min.x + b.max.x) / 2;
        const cy = (b.min.y + b.max.y) / 2;
        const cz = (b.min.z + b.max.z) / 2;
        let thin = "z";
        if (sx <= sy && sx <= sz) thin = "x";
        else if (sy <= sx && sy <= sz) thin = "y";
        if (thin === "y") return;
        function addPanel(face, lift) {
          const geo = thin === "z"
            ? new THREE.BoxGeometry(sx * 0.72, sy * 0.3, 0.012)
            : new THREE.BoxGeometry(0.012, sy * 0.3, sz * 0.72);
          const mesh = new THREE.Mesh(geo, doorPanel);
          mesh.position.set(
            thin === "x" ? (face < 0 ? b.min.x - 0.008 : b.max.x + 0.008) : cx,
            cy + lift,
            thin === "z" ? (face < 0 ? b.min.z - 0.008 : b.max.z + 0.008) : cz
          );
          mesh.raycast = NO_RAY;
          mesh.castShadow = false;
          slab.add(mesh);
        }
        addPanel(-1, sy * 0.2);
        addPanel(-1, -sy * 0.2);
        addPanel(1, sy * 0.2);
        addPanel(1, -sy * 0.2);
        const edge = new THREE.Vector3(b.min.x, cy, cz);
        const other = new THREE.Vector3(b.max.x, cy, cz);
        slab.updateWorldMatrix(true, false);
        const edgeW = slab.localToWorld(edge.clone());
        const otherW = slab.localToWorld(other.clone());
        const atMin = Math.abs(edgeW.x) <= Math.abs(otherW.x);
        const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, Math.min(0.18, sy * 0.12), 8), doorBrass);
        grip.position.set(atMin ? b.min.x : b.max.x, b.min.y + sy * 0.46, cz);
        if (thin === "z") grip.position.z = b.max.z + 0.02;
        if (thin === "x") grip.position.x = atMin ? b.min.x - 0.02 : b.max.x + 0.02;
        grip.raycast = NO_RAY;
        grip.castShadow = false;
        slab.add(grip);
      }
      model.traverse(function (o) {
        if (o.isMesh && /^hall_door_slab/.test(o.name || "")) {
          o.material = doorPaint;
          dressDoorSlab(o);
        }
      });
      dressShop(model);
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
      hangTerminalCaption(model);
      garageShell.visible = false;
      garageFloor = model.getObjectByName("garage_floor") || garageFloor;
      updateGarageRamp();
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
    function showRackGear(model, countOrSlots) {
      if (!model) return;
      const slots = Array.isArray(countOrSlots) ? countOrSlots : null;
      const n = slots ? 0 : Math.max(0, countOrSlots | 0);
      model.traverse(function (o) {
        const slot = gearSlot(o);
        if (slot < 0) return;
        o.visible = slots ? (Number(slots[slot]) || 0) > 0 : slot < n;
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
    // Две читаемые стороны одного знака на стекле у входа.
    const streetFace = labelPlane("Закрыто", 0.62, 0.26, "#8a2e2e", "#fff6ea");
    streetFace.position.set(2.15, 1.55, -0.055);
    streetFace.rotation.y = Math.PI;
    const insideFace = streetFace.clone();
    insideFace.position.set(streetFace.position.x, streetFace.position.y, 0.055);
    insideFace.rotation.set(0, 0, 0);
    const closedSignMaterial = streetFace.material;
    const openFace = labelPlane("Открыто", 0.62, 0.26, "#2f6a3a", "#fff6ea");
    const openSignMaterial = openFace.material;
    openFace.geometry.dispose();
    streetFace.userData.kind = insideFace.userData.kind = "closedSign";
    scene.add(streetFace, insideFace);
    // Текстуры из assets/ui (банкнота-«звезда», скипасс) — грузятся асинхронно.
    const uiTexLoader = new THREE.TextureLoader();
    function loadUiTex(url) {
      const t = uiTexLoader.load(url);
      t.colorSpace = THREE.SRGBColorSpace;
      t.anisotropy = 4;
      return t;
    }
    // Коробка карточек скипасса на кассовой стороне прилавка.
    // Прилавок shop.glb: мир z ≈ 1.4…2.2, верх ≈ 1.12.
    (function makePassBox() {
      const g = new THREE.Group();
      const tray = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.09, 0.2), shopWood(0x9b6946, "x", 0.74));
      tray.position.y = 0.045;
      g.add(tray);
      const passTexLocal = loadUiTex("assets/ui/skipass.png");
      passTex = passTexLocal;
      for (let i = 0; i < 6; i++) {
        const top = i === 5;
        const side = mat(top ? 0x2f6fad : 0xf7f1e6, { roughness: 0.4 });
        // Верхняя карточка — с напечатанным дизайном скипасса (грань +Y).
        const mats = top
          ? [side, side, new THREE.MeshBasicMaterial({ map: passTex }), side, side, side]
          : side;
        const card = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.008, 0.15), mats);
        if (top) {
          card.position.set(0, 0.2, 0.04);
          card.rotation.set(-1.15, Math.PI, 0);
        } else {
          card.position.set(0, 0.1 + i * 0.009, 0);
          card.rotation.z = (i - 2.5) * 0.035;
        }
        g.add(card);
      }
      const lip = labelPlane("СКИПАС", 0.28, 0.07, "#2f6fad", "#fff6ea");
      lip.position.set(0, 0.16, 0.12);
      g.add(lip);
      g.position.set(0.95, 1.19, 2.12);
      g.userData.kind = "pass";
      scene.add(g);
    })();
    // Стопка банкнот «звёзд» у кассы + пара рассыпанных купюр.
    (function makeCashStack() {
      const billTex = loadUiTex("assets/ui/star_bill.png");
      const edge = mat(0xd9d3b2, { roughness: 0.85 });
      const billMats = [edge, edge, new THREE.MeshBasicMaterial({ map: billTex }), edge, edge, edge];
      const geo = new THREE.BoxGeometry(0.16, 0.0016, 0.069);
      // Деньги появляются только когда гость положил оплату.
      for (let i = 0; i < 4; i++) {
        const b = new THREE.Mesh(geo, billMats);
        b.position.set((i - 1.5) * 0.012, i * 0.0022, (i - 1.5) * 0.006);
        b.rotation.y = (i - 1.5) * 0.22;
        tillPay.add(b);
      }
      tillPay.position.set(0.15, 1.193, 1.9);
    })();
    function paintClosed(open) {
      const material = open ? openSignMaterial : closedSignMaterial;
      streetFace.material = insideFace.material = material;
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
        g.fillStyle = "#292b2a";
        g.strokeStyle = "#ae936b";
        g.lineWidth = 4;
        g.beginPath();
        g.roundRect(63, 22, 130, 84, 14);
        g.fill();
        g.stroke();
        g.fillStyle = "#f7ebd7";
        g.font = "650 65px Segoe UI, sans-serif";
        g.textAlign = "center";
        g.textBaseline = "middle";
        g.fillText(text, 128, 65);
        tex.needsUpdate = true;
      };
      mesh.userData.setText("—");
      mesh.renderOrder = 2;
      return mesh;
    }
    function classTag(text) {
      const c = document.createElement("canvas");
      c.width = 512;
      c.height = 128;
      const g = c.getContext("2d");
      g.clearRect(0, 0, c.width, c.height);
      let size = 69;
      g.textAlign = "center";
      g.textBaseline = "middle";
      g.font = "700 " + size + "px Arial, sans-serif";
      while (size > 34 && g.measureText(text).width > 461) {
        size -= 4;
        g.font = "700 " + size + "px Arial, sans-serif";
      }
      g.fillStyle = "#3b3029";
      g.beginPath();
      g.roundRect(8, 13, 496, 101, 16);
      g.fill();
      g.fillStyle = "#f5ead9";
      g.fillText(text, 256, 66);
      const tex = new THREE.CanvasTexture(c);
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.anisotropy = 4;
      return new THREE.Mesh(
        new THREE.PlaneGeometry(0.38, 0.075),
        new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false })
      );
    }
    function mountRackSigns(model, title, captions) {
      let bakedFront = false;
      model.traverse(function (o) {
        if (o.userData && o.userData.labels_front) bakedFront = true;
      });
      model.userData.stockLabels = [];
      model.traverse(function (o) {
        const n = o.name || "";
        if (/_stock_[1-5]$/.test(n) || /stock_[1-5]$/.test(n)) o.visible = false;
        else if (!bakedFront && /stock_title$/.test(n)) o.visible = false;
      });
      if (!bakedFront) {
        const head = labelPlane(title, 1.7, 0.2);
        head.position.set(0, 2.02, 0.075);
        model.add(head);
      }
      const names = captions || [];
      for (let i = 0; i < 5; i++) {
        const cell = makeStockCounter();
        cell.position.set(-0.8 + i * 0.4, 1.76, 0.09);
        model.add(cell);
        model.userData.stockLabels.push(cell);
        if (!names[i]) continue;
        const tag = classTag(names[i]);
        tag.position.set(-0.8 + i * 0.4, 1.64, 0.096);
        tag.renderOrder = 3;
        model.add(tag);
      }
    }

    function dressRentalRack(model, isBoard) {
      const hardware = dmat(0x353836, 0.56, { metalness: 0.42 });
      const brass = dmat(0xa68a59, 0.52, { metalness: 0.58 });
      const rubber = dmat(0x2d2e2a, 0.91);
      const plate = new THREE.BoxGeometry(0.045, 0.114, 0.017);
      const bolt = new THREE.CylinderGeometry(0.009, 0.009, 0.008, 8);
      bolt.rotateX(Math.PI / 2);
      const depth = isBoard ? 0.250 : 0.225;
      for (let i = 0; i < 6; i++) {
        const x = (i - 2.5) * 0.4;
        for (const y of [0.27, 1.06]) {
          prop(plate, hardware, x, y, depth + 0.008, model);
          prop(bolt, brass, x, y - 0.033, depth + 0.019, model).castShadow = false;
          prop(bolt, brass, x, y + 0.033, depth + 0.019, model).castShadow = false;
        }
      }
      const matGeometry = new THREE.BoxGeometry(0.323, 0.012, depth * 1.46);
      for (let i = 0; i < 5; i++) {
        prop(matGeometry, rubber, (i - 2) * 0.4, 0.124, 0.033, model);
      }
      for (const x of [-1.06, 1.06]) {
        for (const y of [1.665, 2.088]) {
          prop(bolt, brass, x, y, 0.083, model).castShadow = false;
        }
      }
      const integration = new THREE.Group();
      integration.position.set(0, 2.18, 0.15);
      model.add(integration);
      const armGeo = new THREE.BoxGeometry(0.026, 0.030, 0.12);
      for (const x of [-0.49, 0.49]) {
        prop(armGeo, hardware, x, 0, -0.044, integration);
      }
      prop(new THREE.BoxGeometry(1.11, 0.038, 0.067), hardware, 0, 0, 0.02, integration);
      const strip = prop(
        new THREE.BoxGeometry(1.02, 0.010, 0.055),
        new THREE.MeshStandardMaterial({ color: 0xffe2b5, emissive: 0xffc687, emissiveIntensity: 0.8, roughness: 0.62 }),
        0, -0.02, 0.02, integration
      );
      strip.castShadow = false;
      const wash = warmLight(new THREE.SpotLight(0xffd8ac, 4.8, 3.0, 0.89, 0.79, 1.65), 4.8, 0.78);
      wash.position.set(0, -0.035, 0.065);
      wash.target.position.set(0, -1.32, -0.19);
      integration.add(wash, wash.target);
    }
    function updateRackStock(model, values) {
      if (!model || !model.userData.stockLabels) return null;
      const counts = stockCounts(values);
      model.userData.hasStockCounts = !!counts;
      model.userData.stockLabels.forEach(function (cell, i) {
        cell.userData.setText(counts ? String(counts[i]) : "0");
      });
      return counts;
    }
    loadResort("rack_five_colors.glb", function (model) {
      if (!model) return;
      model.position.set(-2.55, 0, 2.4);
      model.rotation.y = Math.PI / 2;
      scene.add(model);
      model.userData.kind = "skiRack";
      skiRackModel = model;
      showRackGear(model, 0);
      fallbackRacks.visible = false;
      mountRackSigns(model, "Лыжи", ["Учебные", "Трассовые", "Спортивные"]);
      dressRentalRack(model, false);
      rackPanel.visible = false;
    });
    loadResort("snowboard_rack.glb", function (model) {
      if (!model) return;
      const rail = model.getObjectByName("board_rack_bar");
      // Перекладина проходит между креплениями и перед плоскостью сноуборда.
      if (rail) rail.position.set(0, 0.88, 0.15);
      model.position.set(2.55, 0, 4.55);
      model.rotation.y = -Math.PI / 2;
      scene.add(model);
      model.userData.kind = "boardRack";
      boardRackModel = model;
      showRackGear(model, 0);
      mountRackSigns(model, "Сноуборды", ["Учебный", "Трассовый", "Спортивный"]);
      dressRentalRack(model, true);
      boardPanel.visible = false;
    });
    loadResort("order_table.glb", function (model) {
      if (!model) return;
      const wood = shopWood(0x6b3a22, "x", 0.72, {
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
        shadeShopWood(o.material, /leg/.test(o.name) ? "y" : "x");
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
      shadeShopWood(slab.material, "x");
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
    // Комната отдыха: в модели только стены и две балки. Потолок, лампа и
    // мелочь по углам — здесь. Взгляд не ловят, дверь (x ≈ 4.4, z ≈ 2.5)
    // и компьютер (5.75, 3.15) остаются свободными.
    function dressRestRoom() {
      const ceilTex = tiled(canvasTex(512, 512, function (g, w, h) {
        paintPlanks(g, w, h, 7, ["#e4c7a0", "#d7b48a", "#eccda8", "#c9a67c"], "rgba(110,72,40,0.35)");
      }), 4, 3);
      const ceil = prop(new THREE.BoxGeometry(5.35, 0.035, 4.25), dmat(0xffffff, 0.9, { map: ceilTex }), 7.2, 2.8, 2.55);
      ceil.castShadow = false;
      const beam = dmat(0x6a4030, 0.86);
      [1.2, 2.55, 3.9].forEach(function (z) {
        prop(new THREE.BoxGeometry(5.15, 0.1, 0.09), beam, 7.2, 2.72, z).castShadow = false;
      });

      const iron = dmat(0x2c2826, 0.55, { metalness: 0.35 });
      prop(new THREE.CylinderGeometry(0.01, 0.01, 0.48, 6), iron, 6.5, 2.52, 2.4).castShadow = false;
      const shade = prop(
        new THREE.CylinderGeometry(0.26, 0.11, 0.16, 10),
        dmat(0xf6e7c8, 0.62),
        6.5, 2.22, 2.4
      );
      shade.castShadow = false;
      const bulb = prop(
        new THREE.SphereGeometry(0.045, 10, 8),
        new THREE.MeshStandardMaterial({ color: 0xffe6c0, emissive: 0xffb45a, emissiveIntensity: 2.2, roughness: 0.4 }),
        6.5, 2.16, 2.4
      );
      bulb.castShadow = false;
      halo(6.5, 2.16, 2.4, 1.05);
      const lamp = warmLight(new THREE.PointLight(0xffc98a, 16, 9, 2), 16, 0.4);
      lamp.position.set(6.5, 2.15, 2.4);
      scene.add(lamp);

      wainscot([
        { ax: 4.7, az: 0.42, bx: 9.75, bz: 0.42, nx: 0, nz: 1 },
        { ax: 4.7, az: 4.62, bx: 9.75, bz: 4.62, nx: 0, nz: -1 },
        { ax: 9.78, az: 0.5, bx: 9.78, bz: 4.55, nx: -1, nz: 0 },
        { ax: 4.62, az: 0.5, bx: 4.62, bz: 1.85, nx: 1, nz: 0 },
        { ax: 4.62, az: 3.2, bx: 4.62, bz: 4.55, nx: 1, nz: 0 },
      ]);

      framed(canvasTex(512, 700, paintPeaks), 0.72, 0.96, 7.15, 1.55, 0.4, 0);
      framed(canvasTex(256, 256, paintPine), 0.42, 0.42, 9.7, 1.7, 1.15, -Math.PI / 2, 0xe6c392);

      pottedPlant(9.45, 0.7, "snake", 0.75);
      const stand = prop(new THREE.BoxGeometry(0.38, 0.42, 0.38), dmat(0x8d5a38, 0.82), 8.05, 0.37, 0.72);
      stand.castShadow = true;
      shelfMug(8.05, 0.58, 0.66, 0xf4efe4);
      shelfThermos(7.9, 0.58, 0.8, 0xb5483a);
      // Улица смотрит на −Z. Доска на глухой стене пристройки, дверь магазина слева не закрыта.
      framed(canvasTex(1280, 720, paintGuestBoard), 4.4, 1.95, 7.2, 1.5, 0.02, Math.PI);
    }

    loadResort("rest_room.glb", function (model) {
      if (!model) return;
      model.position.set(7.2, 0, 2.5);
      model.traverse(function (o) {
        const n = o.name || "";
        // В GLB лицевая сторона надписи обращена к задней стенке шкафа.
        if (n === "rest_award_cabinet_title") o.rotateOnWorldAxis(new THREE.Vector3(0, 1, 0), Math.PI);
        if (/monitor|computer_/.test(n)) o.userData.kind = "computer";
        if (/^rest_bed/.test(n)) o.userData.kind = "bed";
      });
      scene.add(model);
      mountAwards(model);
      dressRestRoom();
      fallbackComputer.visible = false;
    });
    loadResort("character.glb", function (model) {
      if (!model) return;
      const box = new THREE.Box3().setFromObject(model);
      const h = box.max.y - Math.min(0, box.min.y);
      if (h > 0.05) model.scale.setScalar(1.75 / h);
      characterTpl = model;
      setupReturnFigure(model);
      while (guest.children.length) guest.remove(guest.children[0]);
      const fig = model.clone(true);
      standardGuest = fig;
      clubGuest = model.clone(true);
      tintNamedMaterials(clubGuest, { M_Suit: 0x7d4288, M_Helmet: 0xffc284 });
      guest.add(standardGuest, clubGuest);
      [0x734b90, 0x397d65, 0x284e8c].forEach(function (color, i) {
        const visitor = model.clone(true);
        tintNamedMaterials(visitor, { M_Suit: color });
        visitor.position.set(-0.94 - i * 0.82, 0, 0.50 + i * 0.14);
        visitor.rotation.y = 0.36;
        visitor.visible = false;
        waitingGuests.add(visitor);
      });
      // Модель снимает всё с группы гостя, в том числе табличку заказа.
      guestLabel.position.y = 2.35;
      guest.add(guestLabel);
      const seated = model.clone(true);
      sitOnSeat(seated);
      driver.add(seated);
      while (ridersRoot.children.length) ridersRoot.remove(ridersRoot.children[0]);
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
    const chaseSolids = [
      new THREE.Box3(new THREE.Vector3(-4.46, 0, -0.46), new THREE.Vector3(4.46, 3.58, 6.46)),
      new THREE.Box3(new THREE.Vector3(4.28, 0, -0.06), new THREE.Vector3(10.2, 3.52, 4.99)),
      // Стены и крыша garage.glb, с отдельным свободным проёмом под перемычкой.
      ...[
        [-4.18, 0, -2.94, -3.84, 4.22, 2.94],
        [-4.12, 0, -2.95, 4.13, 4.22, -2.63],
        [-4.12, 0, 2.63, 4.13, 4.22, 2.95],
        [3.77, 3.35, -2.84, 4.23, 4.24, 2.84],
        [-4.42, 4.15, -3.25, 4.42, 4.61, 3.25],
      ].map(function ([x0, y0, z0, x1, y1, z1]) {
        return new THREE.Box3(new THREE.Vector3(GARAGE_X + x0, y0, GARAGE_Z + z0),
          new THREE.Vector3(GARAGE_X + x1, y1, GARAGE_Z + z1));
      }),
    ];
    function inBox(x, z, b) {
      return x > b.x0 && x < b.x1 && z > b.z0 && z < b.z1;
    }

    function keepChaseClear(pos) {
      chaseRay.direction.subVectors(pos, chasePivot);
      const distance = chaseRay.direction.length();
      if (distance < 1e-4) return;
      chaseRay.origin.copy(chasePivot);
      chaseRay.direction.multiplyScalar(1 / distance);
      const clear = chaseDistance(chaseRay, distance, chaseSolids, chaseHit);
      if (clear < distance) chaseRay.at(clear, pos);
    }

    let lastFrameAt = 0;
    function frame(opts) {
      const nowMs = typeof performance !== "undefined" ? performance.now() : 0;
      const dt = lastFrameAt ? Math.min(0.05, Math.max(0.001, (nowMs - lastFrameAt) / 1000)) : 0.016;
      lastFrameAt = nowMs;
      clock.t += dt;
      const wantFov = opts.title ? 68 : 52;
      if (Math.abs(camera.fov - wantFov) > 0.1) {
        camera.fov = wantFov;
        camera.updateProjectionMatrix();
      }
      const mode = opts.mode || "counter";
      // Поездка на ратраке: opts.drive задаёт позу машины, камера — от
      // третьего лица и следит за ней (SYNC.md).
      const drive = (opts.drive && typeof opts.drive.x === "number" && typeof opts.drive.z === "number") ? opts.drive : null;
      const driveSupport = drive ? machineSupport(drive) : null;
      if (opts.sleepView) {
        chaseInit = false;
        camera.position.set(opts.sleepView.x, opts.sleepView.y, opts.sleepView.z);
        camera.lookAt(opts.sleepView.tx, opts.sleepView.ty, opts.sleepView.tz);
      } else if (drive) {
        // yaw = 0 — нос на -Z, нос смотрит на (-sin yaw, 0, -cos yaw)
        // (та же конвенция, что у FPS-камеры).
        const yaw = typeof drive.yaw === "number" ? drive.yaw : 0;
        const gy = driveSupport.y;
        const orbit = yaw + (typeof drive.orbit === "number" ? drive.orbit : 0);
        const camPitch = typeof drive.camPitch === "number" ? drive.camPitch : 0;
        chasePivot.set(drive.x, gy + 1.65, drive.z);
        const chaseLength = drive.inGarage ? 3.2 : 11;
        const chaseHeight = drive.inGarage ? 2.45 : 5.6;
        look.set(drive.x + Math.sin(orbit) * chaseLength, gy + chaseHeight, drive.z + Math.cos(orbit) * chaseLength);
        keepChaseClear(look);
        if (!chaseInit) { chasePos.copy(look); chaseInit = true; }
        else chasePos.lerp(look, 1 - Math.exp(-dt * 7));
        keepChaseClear(chasePos);
        camera.position.copy(chasePos);
        const aim = chaseLength;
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
      if (opts.sleepView) showSleeper(opts.lie);
      else if (sleeper) sleeper.visible = false;
      // Шкала подготовки склона: значение из opts.groomPct (0..100).
      if (gmEl) {
        if (typeof opts.groomPct === "number") {
          const p = Math.max(0, Math.min(100, opts.groomPct));
          gmEl.hidden = false;
          const ready = p >= 99.5;
          const title = gmEl.querySelector(".gm-title");
          if (gmFill) gmFill.style.width = (ready ? 100 : p).toFixed(1) + "%";
          if (title) title.textContent = ready ? "Склон очищен" : "Склон подготовлен";
          if (gmPct) gmPct.textContent = (ready ? 100 : Math.round(p)) + "%";
          gmEl.classList.toggle("done", ready);
        } else {
          gmEl.hidden = true;
        }
      }
      syncRiders(opts.rentals || [], opts.rideWidth);
      syncStrips(Array.isArray(opts.strips) ? opts.strips : []);
      syncGuide(opts.phase === "groom" ? opts.guide : null);
      waitingGuests.children.forEach(function (visitor, i) {
        visitor.visible = opts.phase === "open" && opts.queue > i + 1;
      });
      if (opts.phase === "open" && opts.queue > 0) {
        if (guestWalk.id !== opts.guestId) {
          guestWalk.id = opts.guestId || 0;
          guestWalk.t = 0;
        }
        guestWalk.t = Math.min(1, guestWalk.t + 0.016 / 2.4);
        const doorZ = 0.22;
        const tillZ = 0.62;
        guest.position.set(0, 0, doorZ + (tillZ - doorZ) * guestWalk.t);
        guest.rotation.y = 0;
        guest.visible = true;
        if (standardGuest) standardGuest.visible = !opts.clubGuest;
        if (clubGuest) clubGuest.visible = !!opts.clubGuest;
        guestLabel.visible = !!opts.guestNeed;
        guestLabel.userData.setLines(opts.guestNeed || "");
        guestLabel.lookAt(camera.position);
      } else {
        guest.visible = false;
        guestWalk.t = 1;
        guestLabel.visible = false;
      }
      if (opts.returnNeed) {
        const item = opts.returning || {};
        const token = item.token || opts.returnToken || item.id || 0;
        if (returnWalk.token !== token) {
          returnWalk.token = token;
          returnWalk.t = 0;
        }
        returnWalk.t = Math.min(1, returnWalk.t + dt / 1.25);
        const t = returnWalk.t;
        const across = clamp01((t - 0.36) / 0.64);
        const eased = across * across * (3 - 2 * across);
        // Сначала пройти в дверной проём, затем повернуть к левому краю стойки.
        returner.position.set(-0.38 - 1.90 * eased, 0, -0.43 + 1.09 * clamp01(t / 0.58));
        returner.rotation.y = -0.9 + 0.85 * eased;
        if (animateReturner) animateReturner(t);
        const gear = returnKit(item);
        if (returnWalk.gear !== gear) {
          if (returnWalk.gear) returner.remove(returnWalk.gear);
          returnWalk.gear = gear;
          returner.add(gear);
        }
        returner.visible = true;
        returnLabel.visible = true;
        returnLabel.userData.setLines(opts.returnNeed);
        returnLabel.lookAt(camera.position);
      } else {
        returner.visible = false;
        returnWalk.token = null;
      }
      tillPay.visible = (opts.till | 0) > 0;
      if (loosePass) loosePass.visible = !(opts.hands && opts.hands.kind === "pass");
      const held = opts.hands;
      const board = held && (held.cat === "board" || /^board/.test(held.id || ""));
      const skiModelReady = held && held.kind !== "pass" && !board && !!skiTpl;
      const heldKey = held ? [held.kind, held.id, held.color, skiModelReady].join(":") : "";
      if (!held || opts.drive) {
        carry.visible = false;
        carryKind = "";
      } else {
        if (carryKind !== heldKey) {
          carryKind = heldKey;
          while (carry.children.length) carry.remove(carry.children[0]);
          if (held.kind === "pass") {
            const face = new THREE.MeshBasicMaterial({ map: passTex, side: THREE.DoubleSide });
            const card = new THREE.Mesh(new THREE.PlaneGeometry(0.24, 0.15), face);
            card.rotation.x = -0.55;
            carry.add(card);
          } else {
            const color = held.color ?? 0xf2b134;
            if (board) {
              const deck = boardTpl ? boardTpl.clone(true) : makeSki(held.id || "board1", color);
              deck.scale.setScalar(0.62);
              deck.rotation.set(-1.05, 0.35, 0.15);
              carry.add(deck);
            } else {
              for (let s = -1; s <= 1; s += 2) {
                const ski = skiModelReady ? skiTpl.clone(true) : makeSki(held.id || "ski1", color);
                if (skiModelReady) {
                  ski.rotation.x = Math.PI / 2;
                  tintNamedMaterials(ski, { M_Ski_Red: color });
                }
                ski.scale.setScalar(0.46);
                ski.position.x = s * 0.045;
                ski.rotation.z = s * 0.06;
                carry.add(ski);
              }
            }
          }
        }
        carry.visible = true;
        carry.position.copy(camera.position);
        carry.quaternion.copy(camera.quaternion);
        carry.translateX(0.22);
        carry.translateY(-0.18);
        carry.translateZ(-0.55);
      }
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
        machineAnchor.position.set(drive.x, driveSupport.y, drive.z);
        machineAnchor.rotation.set(0, yaw - Math.PI / 2, 0);
        machineAnchor.rotateZ(-driveSupport.pitch);
        driver.visible = true;
      } else if (activeBay >= 0) {
        const z = baySlots[activeBay].position.z;
        machineAnchor.position.set(GARAGE_X, machineSupport({ x: GARAGE_X, z, yaw: -Math.PI / 2 }).y, z);
        machineAnchor.rotation.set(0, Math.PI, 0); // носом к фасаду гаража
      } else if (opts.machineAt && typeof opts.machineAt.x === "number") {
        const yaw = typeof opts.machineAt.yaw === "number" ? opts.machineAt.yaw : 0;
        const support = machineSupport(opts.machineAt);
        machineAnchor.position.set(opts.machineAt.x, support.y, opts.machineAt.z);
        machineAnchor.rotation.set(0, yaw - Math.PI / 2, 0);
        machineAnchor.rotateZ(-support.pitch);
      } else {
        machineAnchor.position.set(-5.4, 0, -1.1);
        machineAnchor.rotation.set(0, -Math.PI / 2, 0);
      }
      if (!drive) driver.visible = false;
      swingHallDoors(!!opts.doorsOpen);
      showRackGear(skiRackModel, Array.isArray(opts.rackStockByType) ? opts.rackStockByType : opts.rackStock);
      showRackGear(boardRackModel, Array.isArray(opts.boardRackStockByType) ? opts.boardRackStockByType : opts.boardRackStock);
      updateRackStock(skiRackModel, opts.rackStockByType);
      updateRackStock(boardRackModel, opts.boardRackStockByType);
      // Рабочий орган: drive.bladeDown плавно опускает ковш ратрака / волокушу.
      const bladeTarget = drive && drive.bladeDown ? 1 : 0;
      bladeT += (bladeTarget - bladeT) * 0.1;
      for (let bi = 0; bi < 5; bi++) {
        const pv = machineBlades[bi];
        if (!pv) continue;
        // У нового снегохода знак оси отвала обратный: −0.4 поднимает нож, 0 опускает.
        if (bi === 0) pv.rotation.x = -0.4 * (1 - bladeT);
        else pv.rotation.x = (bi === 1 ? 0.34 : -0.4) * bladeT;
      }
      if (fbBlade) {
        fbBlade.rotation.z = -0.35 - 0.2 * bladeT;
        fbBlade.position.y = 0.4 - 0.1 * bladeT;
      }
      // No code snow ribbon. Groom progress stays in the meter, not on the mesh.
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
      // На старте — шайба. Кресла появляются с opts.lift >= 2;
      // без поля уровня безопасный вид — шайба, как в SYNC.md.
      const liftOn = opts.liftRunning === true;
      const liftLevel = typeof opts.lift === "number" ? Math.max(0, Math.min(4, Math.round(opts.lift))) : 0;
      if (shaibaLineModel) shaibaLineModel.visible = liftLevel === 0;
      if (chairLineModel) chairLineModel.visible = liftLevel >= 2;
      if (liftOn && liftLevel >= 2) liftTravel += 6 * dt;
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
          pl.position.z -= 1.2 * dt;
          if (pl.position.z < -26.2) pl.position.z = -7.8;
        }
      }
      if (liftLevel === 0) {
        const carrierCount = typeof opts.liftCarriers === "number" ? opts.liftCarriers : 2;
        syncShaibaCarrierCount(carrierCount);
        if (liftOn) shaibaTravel += 1.2 * dt;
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
        if (liftOn) for (let wi = 0; wi < shaibaWheels.length; wi++) shaibaWheels[wi].rotation.y += 3.6 * dt;
      }
      if (typeof opts.groomPct === "number" && opts.groomPct >= 99) slopeReady = true;
      if (groomFullModel) groomFullModel.visible = false;
      if (groomStripModel) groomStripModel.visible = false;
      if (glowModel) glowModel.visible = false;
      renderer.render(scene, camera);
      gazeDirty = true;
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
      function shown(object) {
        let o = object;
        while (o) {
          if (o.visible === false) return false;
          o = o.parent;
        }
        return true;
      }
      function blocksLook(object) {
        if (!object.isMesh) return false;
        const list = Array.isArray(object.material) ? object.material : [object.material];
        return list.some(function (m) { return m && !m.transparent && m.opacity !== 0; });
      }
      const hits = raycaster.intersectObjects(scene.children, true);
      for (const hit of hits) {
        if (!shown(hit.object)) continue;
        const found = kindOf(hit.object);
        if (found) return { kind: found.kind, id: found.id, distance: hit.distance };
        if (blocksLook(hit.object)) return null;
      }
      const eye = camera.position;
      if (!injuredCache.size || Math.abs(eye.x) > 3.35 || eye.z < 0.4 || eye.z > 5.85) return null;
      rescueRay.setFromCamera(pointer, camera);
      const markers = Array.from(injuredCache.values(), function (fig) { return fig.userData.mark; });
      const hit = rescueRay.intersectObjects(markers, false)[0];
      if (hit) return { kind: "injured", id: hit.object.userData.id, distance: hit.distance };
      return null;
    }
    function pick(clientX, clientY) { return pickAt(false, clientX, clientY); }
    function gaze() {
      if (gazeDirty) {
        lastGaze = pickAt(true);
        gazeDirty = false;
      }
      return lastGaze;
    }

    function resize(cssW, cssH) {
      renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
      renderer.setSize(cssW, cssH, false);
      camera.aspect = cssW / Math.max(1, cssH);
      camera.updateProjectionMatrix();
      gazeDirty = true;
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

    function layStrip(mesh, s) {
      const w = Math.max(0.05, s.w || 1);
      const l = Math.max(0.05, s.l || 1);
      const segX = Math.max(1, Math.min(4, Math.ceil(w / 1.1)));
      const segZ = Math.max(1, Math.min(40, Math.ceil(l / 1.6)));
      const sx = typeof s.x === "number" ? s.x : 0;
      const sz = typeof s.z === "number" ? s.z : 0;
      const stripKey = segX + ":" + segZ + ":" + w.toFixed(2) + ":" + l.toFixed(2) + ":" + sx.toFixed(2) + ":" + sz.toFixed(2);
      if (mesh.userData.stripKey === stripKey) return;
      mesh.userData.stripKey = stripKey;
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
        pos.setXYZ(i, lx, snowY(sx + lx, sz + lz) + 0.08, lz);
      }
      pos.needsUpdate = true;
      mesh.geometry.computeVertexNormals();
      mesh.position.set(sx, 0, sz);
      mesh.rotation.set(0, 0, 0);
      mesh.scale.set(1, 1, 1);
    }
    function syncStrips(list) {
      const strips = Array.isArray(list) ? list : [];
      while (stripPool.length < strips.length) {
        const mesh = new THREE.Mesh(new THREE.BufferGeometry(), stripMat);
        mesh.frustumCulled = false;
        mesh.renderOrder = 4;
        mesh.receiveShadow = true;
        stripsRoot.add(mesh);
        stripPool.push(mesh);
      }
      for (let i = 0; i < stripPool.length; i++) {
        const mesh = stripPool[i];
        if (i >= strips.length) {
          mesh.visible = false;
          continue;
        }
        mesh.visible = true;
        layStrip(mesh, strips[i]);
      }
    }
    let guideMesh = null;
    let guideKey = "";
    function syncGuide(lanes) {
      if (!lanes || !lanes.length) {
        if (guideMesh) guideMesh.visible = false;
        return;
      }
      const key = JSON.stringify(lanes);
      if (key !== guideKey) {
        guideKey = key;
        const verts = [], idx = [];
        const dashLength = 2.2, gap = 1.6, cols = 4;
        function addDash(x0, x1, z0, z1) {
          if (z1 - z0 < 0.025) return;
          const rows = Math.ceil((z1 - z0) / 0.7);
          const base = verts.length / 3;
          for (let j = 0; j <= rows; j++) {
            const z = z0 + (z1 - z0) * (j / rows);
            for (let i = 0; i <= cols; i++) {
              const x = x0 + (x1 - x0) * (i / cols);
              verts.push(x, snowY(x, z) + 0.075, z);
            }
          }
          for (let j = 0; j < rows; j++) {
            for (let i = 0; i < cols; i++) {
              const a = base + j * (cols + 1) + i, b = a + 1;
              const c = a + cols + 1, d = c + 1;
              idx.push(a, c, b, b, c, d);
            }
          }
        }
        for (const lane of lanes) {
          const inset = lanes.length > 1 ? 0.8 : 0;
          for (let z = lane.z0; z < lane.z1; z += dashLength + gap) {
            const end = Math.min(z + dashLength, lane.z1);
            let cursor = z;
            for (const [from, to] of lane.cleared) {
              if (to <= cursor) continue;
              if (from >= end) break;
              addDash(lane.x0 + inset, lane.x1 - inset, cursor, from);
              cursor = Math.max(cursor, to);
              if (cursor >= end) break;
            }
            addDash(lane.x0 + inset, lane.x1 - inset, cursor, end);
          }
        }
        const geo = new THREE.BufferGeometry();
        geo.setAttribute("position", new THREE.Float32BufferAttribute(verts, 3));
        geo.setIndex(idx);
        if (!guideMesh) {
          guideMesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({
            color: 0xf2c14e, transparent: true, opacity: 0.82,
            depthTest: true, depthWrite: false, side: THREE.DoubleSide,
          }));
          guideMesh.renderOrder = 2;
          scene.add(guideMesh);
        } else {
          guideMesh.geometry.dispose();
          guideMesh.geometry = geo;
        }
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
      const flake = document.createElement("canvas");
      flake.width = flake.height = 32;
      const ctx = flake.getContext("2d");
      const shape = ctx.createRadialGradient(16, 16, 0, 16, 16, 16);
      shape.addColorStop(0, "rgba(255,255,255,0.96)");
      shape.addColorStop(0.36, "rgba(255,255,255,0.78)");
      shape.addColorStop(0.68, "rgba(255,255,255,0.20)");
      shape.addColorStop(1, "rgba(255,255,255,0)");
      ctx.fillStyle = shape;
      ctx.fillRect(0, 0, 32, 32);
      const flakeMap = new THREE.CanvasTexture(flake);
      const pts = new THREE.Points(
        geo,
        new THREE.PointsMaterial({ color: 0xffffff, size: 0.052, map: flakeMap,
          transparent: true, opacity: 0.85, depthWrite: false })
      );
      return pts;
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
        new THREE.MeshBasicMaterial({ map: fallMarkMap, transparent: true, depthWrite: false, side: THREE.DoubleSide })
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
        const mark = fig.userData.mark;
        mark.lookAt(camera.position);
        mark.scale.setScalar(Math.max(1, camera.position.distanceTo(fig.position) / 27));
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
      c.width = 256;
      c.height = 256;
      const g = c.getContext("2d");
      g.fillStyle = "#f2f6fa";
      g.fillRect(0, 0, 256, 256);
      // Мягкие холодные и тёплые пятна — микрорельеф снега вместо шума-«крупы».
      for (let i = 0; i < 90; i++) {
        const x = Math.random() * 256;
        const y = Math.random() * 256;
        const r = 8 + Math.random() * 26;
        const gr = g.createRadialGradient(x, y, 0, x, y, r);
        if (Math.random() < 0.5) {
          gr.addColorStop(0, "rgba(210,226,240,0.34)");
        } else {
          gr.addColorStop(0, "rgba(255,255,255,0.5)");
        }
        gr.addColorStop(1, "rgba(255,255,255,0)");
        g.fillStyle = gr;
        g.beginPath();
        g.arc(x, y, r, 0, 7);
        g.fill();
      }
      // Снежные блёстки.
      g.fillStyle = "rgba(255,255,255,0.85)";
      for (let i = 0; i < 170; i++) {
        g.fillRect(Math.random() * 256, Math.random() * 256, 1.3, 1.3);
      }
      const t = new THREE.CanvasTexture(c);
      t.wrapS = t.wrapT = THREE.RepeatWrapping;
      t.repeat.set(12, 12);
      t.colorSpace = THREE.SRGBColorSpace;
      t.anisotropy = 4;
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
      chaseDistance: chaseDistance,
      garageSurfaceHeight: garageSurfaceHeight,
    };
  }
  if (typeof window !== "undefined") window.ShopWorld = { create: create };
})();
