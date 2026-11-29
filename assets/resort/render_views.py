# Контрольные виды локации: view_forest, view_summit, day, dusk, night.
# Запуск: blender -b assets/resort/resort.blend -P assets/resort/render_views.py
# После рендеров сцена возвращается в рассветное состояние и сохраняется.
import bpy, math, random, mathutils

OUT = "/Users/dimasova/Desktop/game let/letitsnow/assets/resort"
random.seed(11)

scene = bpy.context.scene
scene.render.engine = 'BLENDER_EEVEE'
scene.render.resolution_x = 1800
scene.render.resolution_y = 1000
scene.render.resolution_percentage = 100

cam_main = bpy.data.objects["cam_main"]
MAIN_POS = (34, -48, 24)
MAIN_TARGET = (-5, 35, 8)


def aim(obj, target):
    obj.rotation_euler = (mathutils.Vector(target) - obj.location).to_track_quat('-Z', 'Y').to_euler()


def render_to(name):
    scene.render.filepath = OUT + "/" + name
    bpy.ops.render.render(write_still=True)


def make_cam(name, loc, target, lens):
    data = bpy.data.cameras.new(name)
    data.lens = lens
    obj = bpy.data.objects.new(name, data)
    scene.collection.objects.link(obj)
    obj.location = loc
    aim(obj, target)
    scene.camera = obj
    return obj


# --- рассветное состояние (для восстановления) ---
world = scene.world
nt = world.node_tree
sky = next(n for n in nt.nodes if n.type == 'TEX_SKY')
bg = next(n for n in nt.nodes if n.type == 'BACKGROUND')
sun = bpy.data.objects["Sun"]
sun_data = sun.data
fill = bpy.data.objects["Fill"]
fill_data = fill.data

dawn = {
    "elev": sky.sun_elevation, "rot": sky.sun_rotation,
    "dust": getattr(sky, "dust_density", None),
    "strength": bg.inputs["Strength"].default_value,
    "sun_energy": sun_data.energy, "sun_color": tuple(sun_data.color),
    "sun_rot": tuple(sun.rotation_euler),
    "fill_energy": fill_data.energy, "fill_color": tuple(fill_data.color),
}

snowfall = bpy.data.collections.get("weather_snowfall")


def set_sky(elev, rot, dust, strength):
    sky.sun_elevation = math.radians(elev)
    sky.sun_rotation = math.radians(rot)
    if dawn["dust"] is not None:
        sky.dust_density = dust
    bg.inputs["Strength"].default_value = strength


def set_sun(energy, color, rot):
    sun_data.energy = energy
    sun_data.color = color
    sun.rotation_euler = (math.radians(rot[0]), math.radians(rot[1]), math.radians(rot[2]))


def set_fill(energy, color):
    fill_data.energy = energy
    fill_data.color = color


# --- коллекция ночного неба (остаётся в файле, скрыта по умолчанию) ---
# Повторный запуск не должен плодить дубли: старые копии удаляем.
for old in [c for c in bpy.data.collections if c.name.startswith("night_sky")]:
    for o in list(old.all_objects):
        bpy.data.objects.remove(o)
    for parent in list(bpy.data.collections) + [scene.collection]:
        if old.name in parent.children:
            parent.children.unlink(old)
    bpy.data.collections.remove(old)
for m in [m for m in bpy.data.materials if m.name.startswith(("M_Star", "M_Moon"))]:
    bpy.data.materials.remove(m)

night_coll = bpy.data.collections.new("night_sky")
scene.collection.children.link(night_coll)

star_mat = bpy.data.materials.new("M_Star")
star_mat.use_nodes = True
sb = next(n for n in star_mat.node_tree.nodes if n.type == 'BSDF_PRINCIPLED')
sb.inputs["Base Color"].default_value = (1, 1, 1, 1)
sb.inputs["Emission Color"].default_value = (0.9, 0.95, 1.0, 1)
sb.inputs["Emission Strength"].default_value = 6.0

moon_mat = bpy.data.materials.new("M_Moon")
moon_mat.use_nodes = True
mb = next(n for n in moon_mat.node_tree.nodes if n.type == 'BSDF_PRINCIPLED')
mb.inputs["Base Color"].default_value = (0.82, 0.88, 1.0, 1)
mb.inputs["Emission Color"].default_value = (0.82, 0.88, 1.0, 1)
mb.inputs["Emission Strength"].default_value = 3.2

before = set(bpy.data.objects)
for i in range(170):
    az = random.uniform(0, math.tau)
    el = random.uniform(0.08, 1.35)
    r = random.uniform(230, 300)
    x = r * math.cos(el) * math.cos(az)
    y = r * math.cos(el) * math.sin(az)
    z = r * math.sin(el)
    bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=1, radius=random.uniform(0.35, 0.85), location=(x, y, z))
    s = bpy.context.object
    s.name = "star_%03d" % i
    s.data.materials.append(star_mat)

bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=3, radius=7.0, location=(150, 235, 185))
moon = bpy.context.object
moon.name = "moon"
moon.scale = (1, 1, 0.28)
moon.data.materials.append(moon_mat)
for o in set(bpy.data.objects) - before:
    for c in list(o.users_collection):
        c.objects.unlink(o)
    night_coll.objects.link(o)
night_coll.hide_render = True
night_coll.hide_viewport = True

# --- 1. вид в лесу (рассвет) ---
cam_forest = make_cam("cam_view_forest", (18, 16, 7.5), (-8, 48, 16), 30)
render_to("view_forest.png")

# --- 2. вид с вершины (рассвет); объём дымки и плита дальних холмов дают
# тёмные кромки у камеры — на время кадра прячем их ---
cam_summit = make_cam("cam_view_summit", (-6, 118, 42), (2, -30, 2), 24)
haze_obj = bpy.data.objects.get("haze")
hills_obj = bpy.data.objects.get("distant_hills")
haze_obj.hide_render = True
hills_obj.hide_render = True
render_to("view_summit.png")
haze_obj.hide_render = False
hills_obj.hide_render = False

# --- рассветная база уже снята (view_base.png) — дальше световые варианты с cam_main ---
scene.camera = cam_main
cam_main.location = MAIN_POS
aim(cam_main, MAIN_TARGET)
cam_main.data.lens = 26

# --- 3. день ---
set_sky(45, 65, 0.8, 0.4)
set_sun(2.5, (1.0, 0.95, 0.88), (48, 0, 65))
set_fill(400, (1.0, 0.98, 0.94))
render_to("day.png")

# --- 4. закат ---
set_sky(2, 115, 2.6, 0.28)
set_sun(1.2, (1.0, 0.55, 0.5), (82, 0, 115))
set_fill(330, (1.0, 0.72, 0.66))
render_to("dusk.png")

# --- 5. ночь ---
set_sky(-12, 115, 1.0, 0.05)
set_sun(0.12, (0.55, 0.65, 1.0), (82, 0, 115))
set_fill(140, (0.45, 0.58, 0.95))
night_coll.hide_render = False
night_coll.hide_viewport = False
snowfall.hide_render = True
render_to("night.png")

# --- восстановление рассвета ---
set_sky(math.degrees(dawn["elev"]), math.degrees(dawn["rot"]),
        dawn["dust"] if dawn["dust"] is not None else 1.6, dawn["strength"])
sun_data.energy = dawn["sun_energy"]
sun_data.color = dawn["sun_color"]
sun.rotation_euler = dawn["sun_rot"]
fill_data.energy = dawn["fill_energy"]
fill_data.color = dawn["fill_color"]
night_coll.hide_render = True
night_coll.hide_viewport = True
snowfall.hide_render = False
for c in (cam_forest, cam_summit):
    bpy.data.objects.remove(c)
scene.camera = cam_main
cam_main.location = MAIN_POS
aim(cam_main, MAIN_TARGET)
cam_main.data.lens = 26
bpy.ops.wm.save_as_mainfile(filepath=OUT + "/resort.blend")
print("VIEWS_DONE")
