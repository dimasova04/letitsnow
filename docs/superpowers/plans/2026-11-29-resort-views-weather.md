# Resort Views and Weather Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add expressive mountain views, dawn/day/dusk/night lighting, occasional snowfall, and verify the existing dashed grooming guide in both Blender and the live game.

**Architecture:** Keep gameplay in Cursor's files. Build and export a separate mountain-range asset from Blender; add visual-only helpers and effects to `world3d.js`; preserve the existing `opts.dayT`, `opts.phase`, and `opts.guide` contracts and optionally consume `opts.sleepT`.

**Tech Stack:** Blender 5.3 Python/bpy, GLB, Three.js, browser JavaScript, Node.js built-in test runner and static preview server.

## Global Constraints

- Do not modify `game.js` or `balance.js`.
- Snowfall and lighting never change guests, machines, economy, or grooming progress.
- `opts.sleepT` is optional and ranges from 0 to 1; without it there is no invented night phase.
- Existing model transforms and `hillShift = (0, -0.35, -40)` remain unchanged.
- Commit only owned files; never add `.kimi-watcher-state` or `COLLAB.md`.
- Run `git pull --ff-only` before commits and inspect parallel Cursor changes before staging.

---

### Task 1: Testable visual-cycle helpers

**Files:**
- Modify: `world3d.js:1-5,1855-1859`
- Create: `tests/visual_cycle_test.js`

**Interfaces:**
- Produces: `sleepNight(sleepT): number`, `snowfallIntensity(timeSeconds): number` in the 0..1 range.
- Consumes: no game state; helpers are pure and usable from Node tests.

- [ ] **Step 1: Write failing helper tests**

```javascript
const test = require('node:test');
const assert = require('node:assert/strict');
const { sleepNight, snowfallIntensity } = require('../world3d.js');

test('night appears only during the sleep transition', () => {
  assert.equal(sleepNight(undefined), 0);
  assert.equal(sleepNight(0), 0);
  assert.ok(sleepNight(0.5) > 0.99);
  assert.equal(sleepNight(1), 0);
});

test('snowfall is periodic and bounded', () => {
  assert.equal(snowfallIntensity(0), 0);
  assert.equal(snowfallIntensity(10), 1);
  assert.equal(snowfallIntensity(50), 0);
  assert.equal(snowfallIntensity(106), 1);
});
```

- [ ] **Step 2: Run tests and verify failure**

Run: `node --test tests/visual_cycle_test.js`
Expected: FAIL because the helpers are not exported yet.

- [ ] **Step 3: Add pure helpers and safe exports**

At the top of the existing IIFE add:

```javascript
function clamp01(value) {
  return Math.max(0, Math.min(1, value));
}
function sleepNight(sleepT) {
  return typeof sleepT === 'number' ? Math.sin(Math.PI * clamp01(sleepT)) : 0;
}
function snowfallIntensity(timeSeconds) {
  const phase = ((timeSeconds % 96) + 96) % 96;
  if (phase >= 28) return 0;
  if (phase < 4) return phase / 4;
  if (phase > 24) return (28 - phase) / 4;
  return 1;
}
```

Before the final IIFE closure add conditional Node exports, and guard the browser global:

```javascript
if (typeof module !== 'undefined' && module.exports) {
  module.exports = { sleepNight, snowfallIntensity };
}
if (typeof window !== 'undefined') window.ShopWorld = { create: create };
```

- [ ] **Step 4: Run tests and syntax check**

Run: `node --test tests/visual_cycle_test.js && node --check world3d.js`
Expected: 2 PASS and no syntax errors.

- [ ] **Step 5: Commit helpers**

```bash
git add world3d.js tests/visual_cycle_test.js
git commit -m "графика: тестируемые правила ночи и снегопада"
```

### Task 2: Mountain range and scenic Blender views

**Files:**
- Modify: `assets/resort/build_resort.py:845-953`
- Modify: `assets/resort/export_resort.py:118-127`
- Create: `assets/resort/mountain_range.glb`
- Create: `assets/resort/view_base.png`, `view_forest.png`, `view_summit.png`, `day.png`, `dusk.png`, `night.png`

**Interfaces:**
- Produces: `mountain_range.glb` in terrain coordinates, loaded with the existing `hillShift`.
- Produces: named Blender collections `mountain_range`, `night_sky`; default saved mood remains dawn.

- [ ] **Step 1: Add a separate mountain-range builder**

Add and call this builder after `build_backdrop()`:

```python
def build_mountain_range():
    coll, root = new_coll("mountain_range")
    before = set(bpy.data.objects)
    rock = M("M_MountainRock", (0.24, 0.31, 0.40), 0.92)
    cap = M("M_MountainCap", (0.88, 0.94, 1.0), 0.96)
    peaks = [(-95,185,42,34), (-48,205,58,42), (5,218,68,48),
             (58,205,54,40), (105,190,44,35)]
    for i, (x, y, h, radius) in enumerate(peaks):
        bpy.ops.mesh.primitive_cone_add(vertices=7, radius1=radius, radius2=0,
            depth=h, location=(x, y, 12 + h / 2), rotation=(0, 0, i * 0.31))
        peak = bpy.context.object
        peak.name = "mountain_peak_%d" % i
        peak.data.materials.append(rock)
        peak.parent = root
        bpy.ops.mesh.primitive_cone_add(vertices=7, radius1=radius * 0.42, radius2=0,
            depth=h * 0.30, location=(x, y, 12 + h * 0.85), rotation=(0, 0, i * 0.31))
        snowcap = bpy.context.object
        snowcap.name = "mountain_snowcap_%d" % i
        snowcap.data.materials.append(cap)
        snowcap.parent = root
        for polygon in snowcap.data.polygons:
            polygon.use_smooth = True
    for obj in set(bpy.data.objects) - before:
        move_to(obj, coll)
    return coll
```

- [ ] **Step 2: Export only the new background asset**

Append to the named exports in `export_resort.py`:

```python
for names, filename in [
    (["mountain_range"], "mountain_range.glb"),
]:
    export_named(list(bpy.data.collections[names[0]].all_objects), filename)
```

Use the collection's actual objects if the root has a different name; do not export forest instances, snowfall, lights, or cameras.

- [ ] **Step 3: Rebuild and render controlled views**

Run the generator through the official Blender MCP. Render base, forest, and summit cameras plus day/dusk/night variants. Night may hide `weather_snowfall`, show emissive stars/moon, reduce sun intensity, and use blue ambient light. Restore `cam_main` at `(34,-48,24)`, target `(-5,35,8)`, lens 26, dawn lighting, and save `resort.blend`.

- [ ] **Step 4: Verify visually and by reimport**

Open every new PNG with `ReadMediaFile`. Reimport `mountain_range.glb`; assert at least five rock peaks, five snowcaps, nonempty bounds, and file size above 132 bytes. Reopen the saved `.blend` after export so font objects remain editable.

- [ ] **Step 5: Commit Blender views**

```bash
git add assets/resort/build_resort.py assets/resort/export_resort.py assets/resort/resort.blend assets/resort/mountain_range.glb assets/resort/view_*.png assets/resort/day.png assets/resort/dusk.png assets/resort/night.png
git commit -m "графика: горная панорама и внешние виды"
```

### Task 3: Live lighting, night sky, mountains, and snowfall

**Files:**
- Modify: `world3d.js:58-101,568-569,694-723,868-1015`
- Modify: `assets/resort/mountain_range.glb` only through Task 2 export

**Interfaces:**
- Consumes: `sleepNight`, `snowfallIntensity`, `opts.dayT`, optional `opts.sleepT`.
- Produces: no mechanics fields; optional night remains visual-only.

- [ ] **Step 1: Extend `applyDay` without changing existing timing**

Keep current sun motion and colors, then blend toward night by `night = sleepNight(opts.sleepT)`: sky `0x071426`, fog `0x14253b`, sun color `0x9ebcff`, minimum sun intensity `0.08`, hemisphere minimum `0.18`, lamps at full warm intensity. Add a star `THREE.Points` field and moon sphere whose opacity/visibility follows `night`; do not move the gameplay camera.

- [ ] **Step 2: Load the mountain range with terrain**

After terrain loading add:

```javascript
loadResort('mountain_range.glb', function (model) {
  if (!model) return;
  model.position.copy(hillShift);
  scene.add(model);
});
```

Do not hide it when procedural fallback peaks are hidden.

- [ ] **Step 3: Make snowfall occasional and camera-local**

Each frame compute `snowAmount = snowfallIntensity(clock.t)`, set `flakes.visible = snowAmount > 0.01 && cameraIsOutside`, set material opacity to `0.85 * snowAmount`, center flakes near the camera, and animate only while visible. Preserve fixed particle count and reuse geometry. Determine indoors with the same shop/rest-room bounds used by the camera logic.

- [ ] **Step 4: Run automated checks**

Run: `node --test tests/visual_cycle_test.js && node --check world3d.js`
Expected: all tests PASS.

- [ ] **Step 5: Commit live atmosphere**

```bash
git add world3d.js
git commit -m "графика: день, ночь и периодический снегопад"
```

### Task 4: Verify dashed guide and live preview

**Files:**
- Modify only if verification exposes a defect: `world3d.js:1511-1567`
- Create: `package.json`, `dev-server.mjs`
- Modify: `SYNC.md`

**Interfaces:**
- Consumes: existing `opts.guide = {x0,x1,z0,z1}` and `opts.phase === 'groom'`.
- Produces: `npm run dev -- --host 0.0.0.0 --port 7100` for preview; no gameplay contract changes except optional `opts.sleepT` documentation.

- [ ] **Step 1: Verify current dashed implementation**

Confirm `syncGuide` builds one cached indexed geometry, uses 2.2 m dashes and 1.6 m gaps, places vertices at `snowY + 0.10`, and hides outside `groom`. Do not rewrite it if these checks pass.

- [ ] **Step 2: Add dependency-free preview command**

`package.json`:

```json
{"name":"let-it-snow","private":true,"scripts":{"dev":"node dev-server.mjs"}}
```

Create `dev-server.mjs`:

```javascript
import http from 'node:http';
import { createReadStream, statSync } from 'node:fs';
import { extname, resolve, sep } from 'node:path';

const args = process.argv.slice(2);
function option(name, fallback) {
  const i = args.indexOf(name);
  return i >= 0 && args[i + 1] ? args[i + 1] : fallback;
}
const host = option('--host', '0.0.0.0');
const port = Number(option('--port', '7100'));
const root = process.cwd();
const mime = { '.html':'text/html; charset=utf-8', '.js':'text/javascript; charset=utf-8',
  '.css':'text/css; charset=utf-8', '.glb':'model/gltf-binary', '.png':'image/png' };
http.createServer((req, res) => {
  const pathname = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
  let file = resolve(root, '.' + (pathname === '/' ? '/index.html' : pathname));
  if (file !== root && !file.startsWith(root + sep)) { res.writeHead(403).end(); return; }
  try {
    const stat = statSync(file);
    if (stat.isDirectory()) file = resolve(file, 'index.html');
    res.writeHead(200, { 'Content-Type': mime[extname(file)] || 'application/octet-stream' });
    createReadStream(file).pipe(res);
  } catch {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }).end('Not found');
  }
}).listen(port, host, () => console.log(`Let it Snow: http://${host}:${port}/`));
```

- [ ] **Step 3: Validate live states**

Start the server only for testing. Check that the game loads without console errors, mountains appear, guide is dashed and visible in `groom`, hidden in `open`, snowfall alternates, and optional night is absent when `sleepT` is missing. Stop the test server before completion; Kimi Work owns the persistent preview lifecycle.

- [ ] **Step 4: Document integration**

Append to `SYNC.md`: mountain asset placement with `hillShift`, periodic snow is visual-only, optional `opts.sleepT`, and confirmation that the dashed guide was verified without changing `game.js`/`balance.js`.

- [ ] **Step 5: Final checks and commit**

Run: `node --test tests/visual_cycle_test.js && node --check world3d.js && git diff --check`
Expected: all PASS, no whitespace errors, no unrelated files staged.

```bash
git add package.json dev-server.mjs SYNC.md world3d.js tests/visual_cycle_test.js
git commit -m "стыковка: проверка погоды, гор и пунктирной цели"
git push
```


### Task 5: Distinct guests, riding stances, and visible help

**Files:**
- Modify: `world3d.js:488-566,1733-1743`
- Modify: `tests/visual_cycle_test.js`

**Interfaces:**
- Produces: pure `riderBodyYaw(id): number` — `Math.PI / 2` for `board*`, zero otherwise.
- Consumes: existing `opts.rentals` and `opts.injuries`; produces no mechanics changes.

- [ ] **Step 1: Add a failing stance test**

```javascript
const { riderBodyYaw } = require('../world3d.js');
assert.equal(riderBodyYaw('board2'), Math.PI / 2);
assert.equal(riderBodyYaw('ski2'), 0);
```

Run `node --test tests/visual_cycle_test.js`; expect failure until the helper is exported.

- [ ] **Step 2: Add the pure stance helper**

```javascript
function riderBodyYaw(id) {
  return /^board/.test(id || '') ? Math.PI / 2 : 0;
}
```

Include it in the conditional Node exports and use it for a separate body subgroup so the board itself keeps the travel yaw.

- [ ] **Step 3: Vary guests and correct lift/down poses**

In `makeRider`, create `body` and `gear` subgroups. Clone suit/helmet materials before recoloring; choose from fixed burgundy, teal, mustard, blue, and violet palettes using the stable rider seed. Apply a 0.94..1.05 body scale. Show `tow` only for `phase === 'up'`, apply `riderBodyYaw(id)` to the body, keep equipment aligned to travel, and retain the mild downhill lean.

- [ ] **Step 4: Replace the injured box with a cached fallen guest**

Cache injured figures by `inj.id`; clone the character template when available, rotate the body onto its side, preserve `userData.kind = 'injured'` and `id`, and add a high-contrast exclamation marker plus a pulsing ring driven by `clock.t`. Keep the existing `inj.x` mapping and click contract.

- [ ] **Step 5: Verify and commit**

Run `node --test tests/visual_cycle_test.js && node --check world3d.js`; inspect ski/board/down/up/injured states in the live preview. Commit only `world3d.js`, its tests, and updated plan/spec documentation.
