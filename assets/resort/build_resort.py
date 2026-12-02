# Let It Snow — первая локация у Петербурга, целиком.
# Запуск внутри Blender 5.3+: exec(compile(open(PATH).read(), PATH, "exec"))
# Оси: склон растёт вдоль +Y (0 — подножие/магазин, 90 — вершина, +14 м).
# Снег в коридоре склона серый до уборки; белая полоса — за ратраком.
import bpy, math, os, random
import mathutils

OUT = os.environ.get("RESORT_OUT", "/Users/dimasova/Desktop/game let/letitsnow/assets/resort")
os.makedirs(OUT, exist_ok=True)
random.seed(7)

# ---------- helpers ----------
def bsdf_of(m):
    return next(n for n in m.node_tree.nodes if n.type == 'BSDF_PRINCIPLED')

def M(name, color, rough=0.6, metal=0.0, emit=0.0, alpha=1.0):
    m = bpy.data.materials.get(name) or bpy.data.materials.new(name)
    m.use_nodes = True
    b = bsdf_of(m)
    b.inputs["Base Color"].default_value = (*color, 1)
    b.inputs["Roughness"].default_value = rough
    b.inputs["Metallic"].default_value = metal
    if emit:
        b.inputs["Emission Color"].default_value = (*color, 1)
        b.inputs["Emission Strength"].default_value = emit
    if alpha < 1.0:
        b.inputs["Alpha"].default_value = alpha
        try:
            m.surface_render_method = 'DITHERED'
        except Exception:
            pass
    return m

def link_scene(o):
    bpy.context.scene.collection.objects.link(o)
    return o

def box(name, loc, scale, mat, parent=None, bevel=0.02, rot=None):
    bpy.ops.mesh.primitive_cube_add(size=1, location=loc)
    o = bpy.context.object
    o.name = name
    o.scale = scale
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    if rot:
        o.rotation_euler = rot
    if bevel:
        mod = o.modifiers.new("Bevel", "BEVEL")
        mod.width = bevel
        mod.segments = 2
    o.data.materials.append(mat)
    if parent:
        o.parent = parent
    return o

def cyl(name, loc, radius, depth, mat, parent=None, rot=None, verts=16):
    bpy.ops.mesh.primitive_cylinder_add(radius=radius, depth=depth, vertices=verts, location=loc)
    o = bpy.context.object
    o.name = name
    if rot:
        o.rotation_euler = rot
    o.data.materials.append(mat)
    if parent:
        o.parent = parent
    return o

def sphere(name, loc, scale, mat, parent=None):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=16, ring_count=12, radius=1, location=loc)
    o = bpy.context.object
    o.name = name
    o.scale = scale
    o.data.materials.append(mat)
    if parent:
        o.parent = parent
    return o

def cone(name, loc, r1, r2, depth, mat, parent=None, verts=12):
    bpy.ops.mesh.primitive_cone_add(vertices=verts, radius1=r1, radius2=r2, depth=depth, location=loc)
    o = bpy.context.object
    o.name = name
    o.data.materials.append(mat)
    if parent:
        o.parent = parent
    return o

def mesh_obj(name, verts, faces, mat, parent=None):
    me = bpy.data.meshes.new(name)
    me.from_pydata(verts, [], faces)
    me.update()
    o = bpy.data.objects.new(name, me)
    link_scene(o)
    o.data.materials.append(mat)
    if parent:
        o.parent = parent
    return o

def new_coll(name, x=0.0):
    coll = bpy.data.collections.new(name)
    bpy.context.scene.collection.children.link(coll)
    root = bpy.data.objects.new(name + "_root", None)
    coll.objects.link(root)
    root.location.x = x
    return coll, root

def move_to(o, coll):
    for c in list(o.users_collection):
        c.objects.unlink(o)
    coll.objects.link(o)

# ---------- terrain ----------
def slope_z(x, y):
    t = max(0.0, min(1.0, y / 90.0))
    base = 14.0 * t * t * (3 - 2 * t)
    if abs(x) > 15:
        bank = min(3.0, (abs(x) - 15) * 0.18)
        base += bank * (0.6 + 0.4 * math.sin(y * 0.09 + x * 0.05))
    if abs(x) < 14 and 0 < y < 90:
        return base  # коридор гладкий, чтобы ходить
    return base + 0.22 * math.sin(x * 0.6) * math.sin(y * 0.45)

graySnow = M("M_Snow_Raw", (0.52, 0.54, 0.57), 0.95)   # серый до уборки
whiteSnow = M("M_Snow_Groomed", (0.93, 0.96, 1.0), 0.85)
forestSnow = M("M_Snow_Forest", (0.86, 0.9, 0.95), 0.9)

def build_terrain():
    nx, ny = 60, 80
    verts = []
    for j in range(ny + 1):
        y = -25 + j * 140 / ny
        for i in range(nx + 1):
            x = -60 + i * 120 / nx
            verts.append((x, y, slope_z(x, y)))
    faces = []
    for j in range(ny):
        for i in range(nx):
            a = j * (nx + 1) + i
            faces.append((a, a + 1, a + nx + 2, a + nx + 1))
    o = mesh_obj("terrain", verts, faces, graySnow)
    o.data.materials.append(forestSnow)
    # Полигонам коридора — серый, остальным — лесной белый
    for p in o.data.polygons:
        c = p.center
        # p.center может быть нулевым до update; считаем из вершин
        xs = [o.data.vertices[v].co for v in p.vertices]
        cx = sum(v.x for v in xs) / len(xs)
        cy = sum(v.y for v in xs) / len(xs)
        if abs(cx) < 14 and 0 < cy < 88:
            p.material_index = 0
        else:
            p.material_index = 1
    for p in o.data.polygons:
        p.use_smooth = True
    return o

# Узкая стартовая лыжная полоса у снегохода; широкие трассы открываются позже.
def build_strip(x=-5.4, y0=2.0, y1=24.0, w=2.2):
    verts = []
    n = 40
    for j in range(n + 1):
        y = y0 + (y1 - y0) * j / n
        for sx in (-1, 1):
            xx = x + sx * w / 2
            verts.append((xx, y, slope_z(xx, y) + 0.04))
    faces = []
    for j in range(n):
        faces.append((j * 2, j * 2 + 1, j * 2 + 3, j * 2 + 2))
    o = mesh_obj("groom_strip", verts, faces, whiteSnow)
    # Кордуан: мелкий поперечный рельеф через bump
    m = whiteSnow
    nt = m.node_tree
    b = bsdf_of(m)
    wave = nt.nodes.new("ShaderNodeTexWave")
    wave.wave_type = 'BANDS'
    wave.bands_direction = 'Y'
    wave.inputs["Scale"].default_value = 22.0
    bump = nt.nodes.new("ShaderNodeBump")
    bump.inputs["Strength"].default_value = 0.25
    bump.inputs["Distance"].default_value = 0.03
    nt.links.new(wave.outputs["Color"], bump.inputs["Height"])
    nt.links.new(bump.outputs["Normal"], b.inputs["Normal"])
    return o

# Полностью белый коридор для финала (скрыт по умолчанию)
def build_white_slope():
    verts = []
    n = 60
    for j in range(n + 1):
        y = 0 + 88.0 * j / n
        for sx in (-1, 1):
            xx = sx * 14.0
            verts.append((xx, y, slope_z(xx, y) + 0.05))
    faces = [(j * 2, j * 2 + 1, j * 2 + 3, j * 2 + 2) for j in range(n)]
    o = mesh_obj("slope_groomed_full", verts, faces, whiteSnow)
    o.hide_render = True
    o.hide_viewport = True
    return o

# Свечение сверху вниз на вершине (скрыто по умолчанию)
def build_glow():
    glowMat = M("M_Glow", (0.65, 0.85, 1.0), 0.4, emit=3.0, alpha=0.16)
    o = cyl("completion_glow", (0, 88, slope_z(0, 88) + 7), 2.2, 16, glowMat, verts=32)
    o.hide_render = True
    o.hide_viewport = True
    return o

# ---------- forest ----------
bark = M("M_Bark", (0.2, 0.13, 0.09), 0.9)
pineGreen = M("M_Pine", (0.08, 0.2, 0.14), 0.9)
pineSnow = M("M_PineSnow", (0.88, 0.92, 0.97), 0.85)

def pine_variant(coll, root, idx):
    h = [5.5, 7.0, 4.4][idx]
    cyl("trunk", (0, 0, h * 0.18), 0.12, h * 0.36, bark, root)
    tiers = 4
    for t in range(tiers):
        f = t / tiers
        z = h * (0.25 + 0.6 * f)
        r = h * 0.22 * (1 - f * 0.72)
        d = h * 0.34 * (1 - f * 0.5)
        cone("needles", (0, 0, z), r, 0.02, d, pineGreen, root)
        cone("snowcap", (0, 0, z + d * 0.28), r * 0.82, 0.01, d * 0.55, pineSnow, root)

def build_forest():
    variants = []
    for i in range(3):
        # Исходники стоят в нуле: коллекционные инстансы сами задают позицию.
        coll, root = new_coll("pine_%d" % i)
        before = set(bpy.data.objects)
        pine_variant(coll, root, i)
        for o in set(bpy.data.objects) - before:
            move_to(o, coll)
        variants.append(coll)
    forest = bpy.data.collections.new("forest")
    bpy.context.scene.collection.children.link(forest)
    count = 0
    positions = []
    for side in (-1, 1):
        for k in range(42):
            x = side * random.uniform(19, 48)
            y = random.uniform(-18, 100)
            positions.append((x, y))
    for k in range(26):
        positions.append((random.uniform(-40, 40), random.uniform(96, 112)))
    for (x, y) in positions:
        # Оставляем свободную площадку гаража и подъезд к нему.
        if -35 < x < -13 and -14 < y < 11:
            continue
        src = random.choice(variants)
        inst = bpy.data.objects.new("pine_inst", None)
        inst.instance_type = 'COLLECTION'
        inst.instance_collection = src
        inst.location = (x, y, slope_z(x, y) - 0.05)
        s = random.uniform(0.75, 1.35)
        inst.scale = (s, s, s)
        inst.rotation_euler.z = random.uniform(0, 6.28)
        forest.objects.link(inst)
        count += 1
    # Библиотечные исходники не должны стоять в центре склона.
    for src in variants:
        bpy.context.scene.collection.children.unlink(src)
    return count

# ---------- shop ----------
wood = M("M_Wood", (0.42, 0.28, 0.16), 0.7)
woodDark = M("M_WoodDark", (0.26, 0.16, 0.1), 0.75)
woodLight = M("M_WoodLight", (0.6, 0.42, 0.26), 0.65)
roofMat = M("M_Roof", (0.18, 0.2, 0.24), 0.6, 0.3)
lampWarm = M("M_LampWarm", (1.0, 0.72, 0.4), 0.4, emit=3.5)
shopGlass = M("M_ShopGlass", (0.5, 0.68, 0.8), 0.08, 0.3, alpha=0.25)

def build_shop():
    coll, root = new_coll("shop")
    before = set(bpy.data.objects)
    W, D, H = 8.0, 6.0, 3.1
    # Пол и крыша
    box("floor", (0, 0, 0.08), (W + 0.4, D + 0.4, 0.16), woodDark, root)
    box("roof", (0, 0, H + 0.15), (W + 0.8, D + 0.8, 0.3), roofMat, root)
    box("roof_snow", (0, 0, H + 0.36), (W + 0.85, D + 0.85, 0.16), whiteSnow, root)
    # Стены: задняя (-Y) цельная, передняя (+Y) с большим окном вверх на склон
    box("wall_back", (0, -D / 2, H / 2), (W, 0.2, H), wood, root)
    box("wall_left", (-W / 2, 0, H / 2), (0.2, D, H), wood, root)
    # В правой стене — проход в комнату отдыха. В GLB это local z=-0.5,
    # после сдвига магазина на z=3 мировой z=2.5, как в контракте SYNC.md.
    doorY, doorW, doorH = 0.5, 1.1, 2.1
    yA, yB = doorY - doorW / 2, doorY + doorW / 2
    box("wall_right_back", (W / 2, (-D / 2 + yA) / 2, H / 2), (0.2, yA + D / 2, H), wood, root)
    box("wall_right_front", (W / 2, (yB + D / 2) / 2, H / 2), (0.2, D / 2 - yB, H), wood, root)
    box("wall_right_header", (W / 2, doorY, (doorH + H) / 2), (0.2, doorW, H - doorH), wood, root)
    for yy in (yA, yB):
        box("rest_door_shop_jamb", (W / 2, yy, doorH / 2), (0.28, 0.09, doorH), woodDark, root, 0.01)
    box("rest_door_shop_lintel", (W / 2, doorY, doorH), (0.28, doorW + 0.18, 0.12), woodDark, root, 0.01)
    box("rest_door_shop_threshold", (W / 2, doorY, 0.055), (0.4, doorW, 0.11), woodLight, root, 0.01)
    # Окно во всю переднюю стену, но проём входа остаётся действительно пустым:
    # стекло и подоконник разделены, центральной стойки между створками нет.
    seg_w = W / 2 - 0.78
    box("front_low_l", (-(0.78 + seg_w / 2), D / 2, 0.45), (seg_w, 0.2, 0.9), wood, root)
    box("front_low_r", (0.78 + seg_w / 2, D / 2, 0.45), (seg_w, 0.2, 0.9), wood, root)
    box("front_top", (0, D / 2, H - 0.25), (W, 0.2, 0.5), wood, root)
    sideGlassW = (W - 0.6) / 2 - 0.78
    sideGlassX = 0.78 + sideGlassW / 2
    box("window_l", (-sideGlassX, D / 2, 1.85), (sideGlassW, 0.06, 1.8), shopGlass, root, 0.01)
    box("window_r", (sideGlassX, D / 2, 1.85), (sideGlassW, 0.06, 1.8), shopGlass, root, 0.01)
    box("window_top", (0, D / 2, 2.45), (1.56, 0.06, 0.6), shopGlass, root, 0.01)
    for i in (0, 1, 3, 4):
        box("mullion", (-W / 2 + 0.5 + i * (W - 1) / 4, D / 2, 1.85), (0.08, 0.16, 1.8), woodDark, root, 0.005)
    sillW = W / 2 - 0.78
    sillX = 0.78 + sillW / 2
    box("sill_l", (-sillX, D / 2 + 0.12, 0.92), (sillW, 0.3, 0.08), woodLight, root)
    box("sill_r", (sillX, D / 2 + 0.12, 0.92), (sillW, 0.3, 0.08), woodLight, root)
    # Петли находятся на внешних краях проёма. world3d.js вращает именно эти
    # пустые группы вокруг GLB Y; створки открываются наружу, механика не меняется.
    for side, hingeX, direction in (("left", -0.78, 1), ("right", 0.78, -1)):
        hinge = bpy.data.objects.new("hall_door_" + side, None)
        link_scene(hinge)
        hinge.parent = root
        hinge.location = (hingeX, D / 2 + 0.1, 0)
        hinge.empty_display_size = 0.15
        box("hall_door_slab_" + side, (direction * 0.37, 0, 1.025), (0.74, 0.055, 2.05), wood, hinge, 0.018)
        box("hall_door_kick_" + side, (direction * 0.37, 0.035, 0.24), (0.62, 0.025, 0.32), woodDark, hinge, 0.012)
        box("hall_door_handle_" + side, (direction * 0.62, 0.065, 1.02), (0.045, 0.09, 0.22), liftSteel if 'liftSteel' in globals() else roofMat, hinge, 0.015)
    # Стойка проката
    box("counter", (0, 1.2, 0.55), (4.6, 0.8, 1.0), woodDark, root)
    box("counter_top", (0, 1.2, 1.08), (4.8, 0.95, 0.08), woodLight, root)
    # Стеллаж с шестью шлемами
    helmetMats = [skiColors["red"], skiColors["blue"], skiColors["gold"]]
    for row in range(3):
        shelfZ = 0.9 + row * 0.6
        box("shelf", (-W / 2 + 0.45, -1.2, shelfZ), (0.7, 2.4, 0.06), woodLight, root)
        for col in range(2):
            sphere("rental_helmet", (-W / 2 + 0.45, -1.85 + col * 1.25, shelfZ + 0.2), (0.22, 0.25, 0.19), helmetMats[(row + col) % 3], root)
    # Касса на стойке: основание, экран и небольшой терминал.
    box("cash_register", (1.45, 1.15, 1.22), (0.6, 0.5, 0.24), skiBlack, root, 0.04)
    box("cash_screen", (1.45, 1.0, 1.52), (0.55, 0.08, 0.4), skiBlack, root, 0.025, (math.radians(-12), 0, 0))
    box("cash_screen_glow", (1.45, 0.95, 1.52), (0.45, 0.025, 0.3), M("M_CashScreen", (0.15, 0.65, 0.72), 0.3, emit=0.8), root, 0.01)
    box("card_terminal", (0.85, 0.95, 1.18), (0.18, 0.28, 0.12), skiBlack, root, 0.025)
    # Скамья сдвинута к задней стене, чтобы не перекрывать проход в комнату.
    box("bench", (3.35, -2.0, 0.48), (0.65, 1.4, 0.14), woodLight, root)
    for by in (-2.4, -1.6):
        box("bench_leg", (3.35, by, 0.25), (0.45, 0.1, 0.45), woodDark, root)
    # Лампы
    for lx in (-2.0, 2.0):
        cyl("lamp_cord", (lx, 0.6, H - 0.4), 0.015, 0.5, woodDark, root)
        cone("lamp_shade", (lx, 0.6, H - 0.7), 0.3, 0.08, 0.22, woodDark, root)
        sphere("lamp_bulb", (lx, 0.6, H - 0.8), (0.09, 0.09, 0.09), lampWarm, root)
        ld = bpy.data.lights.new("shop_point", 'POINT')
        ld.energy = 120
        ld.color = (1.0, 0.72, 0.45)
        lo = bpy.data.objects.new("shop_point", ld)
        link_scene(lo)
        lo.location = (lx, 0.6, H - 1.0)
        lo.parent = root
    # Вывеска на задней стене (читается при подходе снизу)
    font = None
    try:
        font = bpy.data.fonts.load("/System/Library/Fonts/Supplemental/Arial.ttf")
    except Exception:
        font = None
    bpy.ops.object.text_add(location=(0, -D / 2 - 0.16, H - 0.55))
    txt = bpy.context.object
    txt.name = "sign_let_it_snow"
    txt.data.body = "Let It Snow"
    txt.data.size = 0.85
    txt.data.extrude = 0.02
    txt.data.align_x = 'CENTER'
    if font:
        txt.data.font = font
    txt.rotation_euler = (math.pi / 2, 0, 0)
    txt.data.materials.append(lampWarm)
    txt.parent = root
    # Дверь сбоку задней стены
    box("door", (2.6, -D / 2 - 0.02, 1.0), (1.0, 0.12, 2.0), woodDark, root)
    box("door_step", (2.6, -D / 2 - 0.5, 0.12), (1.4, 0.8, 0.14), woodLight, root)
    # Тамбур снаружи фасада (на склон): крыльцо, косяки и перемычка проёма.
    # Координаты — как у коллизии механики (SYNC.md «Вход»); world3d.js при
    # загрузке shop.glb прячет свой процедурный фолбэк с теми же размерами.
    box("porch_deck", (0, D / 2 + 0.85, 0.08), (2.5, 1.7, 0.12), woodLight, root, 0.03)
    box("porch_jamb_l", (-0.86, D / 2 + 0.17, 1.15), (0.14, 0.16, 2.3), wood, root, 0.015)
    box("porch_jamb_r", (0.86, D / 2 + 0.17, 1.15), (0.14, 0.16, 2.3), wood, root, 0.015)
    box("porch_lintel", (0, D / 2 + 0.17, 2.22), (1.86, 0.16, 0.14), wood, root, 0.015)
    for o in set(bpy.data.objects) - before:
        move_to(o, coll)
    root.location = (0, -9, 0)
    return coll

# ---------- skis / snowboard ----------
skiColors = {
    "gold":  M("M_Ski_Gold", (0.85, 0.62, 0.14), 0.3, 0.6),
    "green": M("M_Ski_Green", (0.16, 0.55, 0.3), 0.35, 0.3),
    "red":   M("M_Ski_Red", (0.7, 0.12, 0.12), 0.35, 0.3),
    "blue":  M("M_Ski_Blue", (0.12, 0.32, 0.72), 0.35, 0.3),
    "pink":  M("M_Ski_Pink", (0.9, 0.4, 0.62), 0.35, 0.3),
}
skiBlack = M("M_SkiBinding", (0.08, 0.09, 0.11), 0.5, 0.3)
steel2 = M("M_SkiEdge", (0.7, 0.74, 0.78), 0.25, 0.9)

def ski_mesh(name, mat, root):
    # Одна модель лыжи: длина 1.6, загнутый нос, кантики
    L, W = 1.6, 0.1
    verts = []
    n = 10
    for i in range(n + 1):
        t = i / n
        y = -L / 2 + L * t
        lift = 0.12 * max(0, (t - 0.82) / 0.18) ** 2  # нос вверх
        w = W * (0.8 + 0.2 * math.sin(t * math.pi))   # талия
        verts.append((-w / 2, y, lift))
        verts.append((w / 2, y, lift))
    faces = [(i * 2, i * 2 + 1, i * 2 + 3, i * 2 + 2) for i in range(n)]
    o = mesh_obj(name, verts, faces, mat, root)
    sol = o.modifiers.new("Solidify", "SOLIDIFY")
    sol.thickness = 0.014
    bev = o.modifiers.new("Bevel", "BEVEL")
    bev.width = 0.01
    bev.segments = 2
    box(name + "_binding", (0, -0.1, 0.035), (0.07, 0.3, 0.05), skiBlack, root, 0.01)
    return o

def build_ski_library():
    coll, root = new_coll("ski", 220)
    before = set(bpy.data.objects)
    ski_mesh("ski_base", skiColors["red"], root)
    for o in set(bpy.data.objects) - before:
        move_to(o, coll)
    return coll

def build_board_library():
    coll, root = new_coll("snowboard", 226)
    before = set(bpy.data.objects)
    boardMat = M("M_Board", (0.2, 0.2, 0.24), 0.4, 0.3)
    L, W = 1.45, 0.28
    verts = []
    n = 10
    for i in range(n + 1):
        t = i / n
        y = -L / 2 + L * t
        lift = 0.09 * (abs(t - 0.5) * 2) ** 3
        w = W * (0.85 + 0.15 * math.sin(t * math.pi))
        verts.append((-w / 2, y, lift))
        verts.append((w / 2, y, lift))
    faces = [(i * 2, i * 2 + 1, i * 2 + 3, i * 2 + 2) for i in range(n)]
    o = mesh_obj("board_base", verts, faces, boardMat, root)
    sol = o.modifiers.new("Solidify", "SOLIDIFY")
    sol.thickness = 0.016
    for off in (-0.25, 0.25):
        box("board_binding", (0, off, 0.05), (0.22, 0.12, 0.06), skiBlack, root, 0.01, (0, 0, 0.5))
    for o in set(bpy.data.objects) - before:
        move_to(o, coll)
    return coll

def add_stock_text(root, name, body, location, size):
    bpy.ops.object.text_add(location=location)
    txt = bpy.context.object
    txt.name = name
    txt.data.body = body
    txt.data.size = size
    txt.data.align_x = 'CENTER'
    txt.data.align_y = 'CENTER'
    txt.data.extrude = 0.004
    # Лицевая грань к залу в GLB — +Z, то есть Blender local −Y.
    txt.rotation_euler = (math.pi / 2, 0, 0)
    txt.data.materials.append(lampWarm)
    try:
        txt.data.font = bpy.data.fonts.load("/System/Library/Fonts/Supplemental/Arial.ttf")
    except Exception:
        pass
    txt.parent = root
    root["labels_front"] = True
    return txt

def build_board_rack():
    # Пять типов сноубордов: собственный цвет и счётчик в каждой ячейке.
    coll, root = new_coll("board_rack")
    before = set(bpy.data.objects)
    box("board_rack_base", (0, 0, 0.06), (2.2, 0.6, 0.12), woodDark, root)
    box("board_rack_bar", (0, 0, 1.15), (2.1, 0.06, 0.06), woodLight, root)
    for i in range(6):
        box("board_rack_divider", (-1.0 + i * 0.4, 0, 0.82), (0.045, 0.5, 1.55), woodDark, root, 0.008)
    source = bpy.data.collections["snowboard"]
    source_objects = [o for o in source.all_objects if o.type == 'MESH']
    for i, (cname, cmat) in enumerate(skiColors.items()):
        item = bpy.data.objects.new("board_cell_item_%s" % cname, None)
        link_scene(item)
        item.parent = root
        item.location = (-0.8 + i * 0.4, 0, 0.88)
        item.rotation_euler = (math.pi / 2 - 0.12, 0, 0)
        for src in source_objects:
            dup = src.copy()
            # У основы собственный mesh, иначе смена материала окрасит все доски.
            dup.data = src.data.copy() if src.name == "board_base" else src.data
            link_scene(dup)
            dup.name = "board_cell_%d_%s" % (i + 1, src.name)
            dup.parent = item
            dup.location = src.location.copy()
            dup.rotation_euler = src.rotation_euler.copy()
            dup.scale = src.scale.copy()
            if src.name == "board_base":
                dup.data.materials.clear()
                dup.data.materials.append(cmat)
    box("board_stock_panel", (0, 0, 1.88), (2.25, 0.12, 0.5), woodDark, root, 0.025)
    add_stock_text(root, "board_stock_title", "СНОУБОРДЫ", (0, -0.075, 1.98), 0.17)
    for i in range(5):
        add_stock_text(root, "board_stock_%d" % (i + 1), "0", (-0.8 + i * 0.4, -0.075, 1.75), 0.18)
    for o in set(bpy.data.objects) - before:
        move_to(o, coll)
    # Внутри проката: правая половина задней стены (мировые координаты).
    root.location = (1.5, -11.1, 0)
    return coll

def build_rack():
    # Общая станина: 5 типов, у каждого свой демонстрационный счётчик.
    coll, root = new_coll("rack")
    before = set(bpy.data.objects)
    box("rack_base", (0, 0, 0.06), (2.2, 0.55, 0.12), woodDark, root)
    box("rack_bar", (0, 0, 1.15), (2.1, 0.06, 0.06), woodLight, root)
    for i in range(6):
        box("rack_divider", (-1.0 + i * 0.4, 0, 0.82), (0.045, 0.45, 1.55), woodDark, root, 0.008)
    for i, (cname, cmat) in enumerate(skiColors.items()):
        for side, suffix in ((-1, "a"), (1, "b")):
            before2 = set(bpy.data.objects)
            sk = ski_mesh("ski_%s_%s" % (cname, suffix), cmat, None)
            sk.parent = root
            sk.rotation_euler = (math.pi / 2 - 0.12, 0, 0)
            sk.location = (-0.8 + i * 0.4 + side * 0.07, 0, 0.86)
            for o in set(bpy.data.objects) - before2:
                if o.parent is None and o != sk:
                    o.parent = sk
                    o.location = (0, -0.1, 0.035)
    # Табло — только внешний вид; реальные числа подставляет механика.
    box("rack_stock_panel", (0, 0, 1.88), (2.25, 0.12, 0.5), woodDark, root, 0.025)
    add_stock_text(root, "rack_stock_title", "ЛЫЖИ", (0, -0.075, 1.98), 0.17)
    for i in range(5):
        add_stock_text(root, "rack_stock_%d" % (i + 1), "0", (-0.8 + i * 0.4, -0.075, 1.75), 0.18)
    for o in set(bpy.data.objects) - before:
        move_to(o, coll)
    # Внутри проката: левая половина задней стены (мировые координаты).
    root.location = (-1.5, -11.1, 0)
    return coll

# ---------- order table / rest room furniture ----------
def copy_asset_into(source, target, target_root, prefix, location):
    """Копия иерархии для сборки комнаты; исходный ассет остаётся отдельным GLB."""
    mapping = {}
    for src in list(source.all_objects):
        dup = src.copy()
        dup.name = prefix + src.name
        target.objects.link(dup)
        mapping[src] = dup
    for src, dup in mapping.items():
        if src.parent in mapping:
            dup.parent = mapping[src.parent]
        else:
            dup.parent = target_root
            dup.location = location
    return mapping


def build_order_table():
    coll, root = new_coll("order_table")
    before = set(bpy.data.objects)
    box("order_table_top", (0, 0, 0.78), (1.05, 0.65, 0.08), woodLight, root, 0.025)
    box("order_table_shelf", (0, 0, 0.25), (0.85, 0.48, 0.05), wood, root, 0.015)
    for x in (-0.43, 0.43):
        for y in (-0.24, 0.24):
            box("order_table_leg", (x, y, 0.39), (0.07, 0.07, 0.74), woodDark, root, 0.012)
    for o in set(bpy.data.objects) - before:
        move_to(o, coll)
    # Совпадает с игровой точкой x=-1.55, z=2.35 (фасад магазина y=-6).
    root.location = (-1.55, -8.35, 0)
    return coll


def build_delivery_box():
    coll, root = new_coll("delivery_box")
    before = set(bpy.data.objects)
    cardboard = M("M_Cardboard", (0.55, 0.36, 0.18), 0.88)
    tape = M("M_BoxTape", (0.85, 0.62, 0.14), 0.55)
    label = M("M_BoxLabel", (0.9, 0.88, 0.78), 0.8)
    box("delivery_box_body", (0, 0, 0.19), (0.58, 0.44, 0.38), cardboard, root, 0.018)
    box("delivery_box_lid", (0, 0, 0.395), (0.6, 0.46, 0.035), cardboard, root, 0.01)
    box("delivery_box_tape_long", (0, 0, 0.417), (0.1, 0.465, 0.012), tape, root, 0.003)
    box("delivery_box_tape_cross", (0, 0, 0.418), (0.605, 0.08, 0.012), tape, root, 0.003)
    box("delivery_box_label", (0.15, 0.224, 0.22), (0.2, 0.012, 0.12), label, root, 0.003)
    root["asset_role"] = "delivery_box"
    root["color_material"] = "M_BoxTape"
    for o in set(bpy.data.objects) - before:
        move_to(o, coll)
    # Одна демонстрационная коробка; механика создаёт/убирает экземпляры по opts.boxes.
    root.location = (-1.55, -8.35, 0.83)
    return coll


def build_bed_asset():
    coll, root = new_coll("bed")
    before = set(bpy.data.objects)
    linen = M("M_BedLinen", (0.86, 0.88, 0.9), 0.92)
    blanket = M("M_BedBlanket", (0.16, 0.35, 0.5), 0.86)
    box("bed_frame", (0, 0, 0.3), (1.2, 2.1, 0.18), woodDark, root, 0.035)
    box("bed_mattress", (0, 0, 0.46), (1.12, 2.0, 0.22), linen, root, 0.09)
    box("bed_blanket", (0, 0.35, 0.59), (1.14, 1.25, 0.08), blanket, root, 0.06)
    box("bed_headboard", (0, -1.04, 0.75), (1.25, 0.1, 1.15), wood, root, 0.035)
    for x in (-0.28, 0.28):
        box("bed_pillow", (x, -0.7, 0.64), (0.48, 0.42, 0.14), linen, root, 0.1)
    for x in (-0.48, 0.48):
        for y in (-0.85, 0.85):
            box("bed_leg", (x, y, 0.15), (0.1, 0.1, 0.3), woodDark, root, 0.015)
    for o in set(bpy.data.objects) - before:
        move_to(o, coll)
    return coll


def build_computer_desk_asset():
    coll, root = new_coll("computer_desk")
    before = set(bpy.data.objects)
    screen = M("M_ComputerScreen", (0.15, 0.65, 0.78), 0.3, emit=1.2)
    led = M("M_ComputerLED", (0.2, 0.9, 0.45), 0.3, emit=2.0)
    box("computer_table_top", (0, 0, 0.77), (1.45, 0.7, 0.08), woodLight, root, 0.025)
    for x in (-0.62, 0.62):
        for y in (-0.25, 0.25):
            box("computer_table_leg", (x, y, 0.38), (0.07, 0.07, 0.74), woodDark, root, 0.012)
    box("monitor_stand", (0, -0.12, 0.91), (0.08, 0.08, 0.24), skiBlack, root, 0.015)
    box("monitor_base", (0, -0.08, 0.82), (0.3, 0.22, 0.035), skiBlack, root, 0.015)
    box("monitor_body", (0, -0.12, 1.17), (0.72, 0.08, 0.46), skiBlack, root, 0.035)
    box("monitor_screen", (0, -0.075, 1.17), (0.64, 0.012, 0.38), screen, root, 0.012)
    box("computer_keyboard", (0, 0.19, 0.825), (0.52, 0.18, 0.035), skiBlack, root, 0.012)
    sphere("computer_mouse", (0.4, 0.18, 0.84), (0.055, 0.085, 0.035), skiBlack, root)
    box("computer_tower", (0.5, -0.03, 0.4), (0.25, 0.45, 0.65), skiBlack, root, 0.025)
    sphere("computer_power_led", (0.5, 0.2, 0.58), (0.018, 0.012, 0.018), led, root)
    # Рабочее кресло перед столом.
    box("office_chair_seat", (0, 0.88, 0.48), (0.52, 0.5, 0.12), skiBlack, root, 0.06)
    box("office_chair_back", (0, 1.1, 0.85), (0.52, 0.1, 0.65), skiBlack, root, 0.06, (math.radians(-8), 0, 0))
    cyl("office_chair_post", (0, 0.88, 0.25), 0.045, 0.42, steel2, root)
    for angle in (0, 2.094, 4.189):
        box("office_chair_base", (0.2 * math.cos(angle), 0.88 + 0.2 * math.sin(angle), 0.08), (0.42, 0.055, 0.05), skiBlack, root, 0.012, (0, 0, angle))
    for o in set(bpy.data.objects) - before:
        move_to(o, coll)
    return coll


def build_award_cabinet_asset():
    coll, root = new_coll("award_cabinet")
    before = set(bpy.data.objects)
    # Пустой шкаф: два ряда секций и три уровня под будущие кубки.
    box("award_cabinet_back", (0, -0.22, 1.12), (1.6, 0.06, 2.2), woodDark, root, 0.015)
    for x in (-0.78, 0, 0.78):
        box("award_cabinet_side", (x, 0, 1.12), (0.07, 0.48, 2.2), wood, root, 0.015)
    for z in (0.08, 0.58, 1.13, 1.68, 2.2):
        box("award_cabinet_shelf", (0, 0, z), (1.6, 0.5, 0.07), woodLight, root, 0.018)
    add_stock_text(root, "award_cabinet_title", "НАГРАДЫ", (0, 0.255, 1.87), 0.16)
    for o in set(bpy.data.objects) - before:
        move_to(o, coll)
    return coll


def build_rest_room(bed_asset, computer_asset, cabinet_asset):
    coll, root = new_coll("rest_room", 220)
    before = set(bpy.data.objects)
    W, D, H = 5.6, 4.6, 2.85
    wall = M("M_RestWall", (0.38, 0.29, 0.22), 0.88)
    rug = M("M_RestRug", (0.18, 0.27, 0.33), 0.95)
    box("rest_floor", (0, 0, 0.06), (W, D, 0.12), woodDark, root, 0.015)
    box("rest_wall_back", (0, -D / 2, H / 2), (W, 0.16, H), wall, root, 0.02)
    # Наружная сторона к склону полностью закрыта, входа с улицы нет.
    box("rest_wall_front", (0, D / 2, H / 2), (W, 0.16, H), wall, root, 0.02)
    box("rest_baseboard_back", (0, -D / 2 + 0.09, 0.16), (W, 0.08, 0.18), woodLight, root, 0.012)
    box("rest_baseboard_front", (0, D / 2 - 0.09, 0.16), (W, 0.08, 0.18), woodLight, root, 0.012)
    box("rest_wall_right", (W / 2, 0, H / 2), (0.16, D, H), wall, root, 0.02)
    box("rest_baseboard_right", (W / 2 * 0.98, 0, 0.16), (0.08, D, 0.18), woodLight, root, 0.012)
    # Единственный проход — в левой стене, из магазина: 1.1 × 2.1 м.
    doorW, doorH = 1.1, 2.1
    yA, yB = -doorW / 2, doorW / 2
    box("rest_wall_left_a", (-W / 2, (-D / 2 + yA) / 2, H / 2), (0.16, yA + D / 2, H), wall, root, 0.02)
    box("rest_wall_left_b", (-W / 2, (yB + D / 2) / 2, H / 2), (0.16, D / 2 - yB, H), wall, root, 0.02)
    box("rest_wall_left_header", (-W / 2, 0, (doorH + H) / 2), (0.16, doorW, H - doorH), wall, root, 0.02)
    for yy in (yA, yB):
        box("rest_door_jamb", (-W / 2, yy, doorH / 2), (0.24, 0.09, doorH), woodDark, root, 0.01)
    box("rest_door_lintel", (-W / 2, 0, doorH), (0.24, doorW + 0.18, 0.12), woodDark, root, 0.01)
    box("rest_door_threshold", (-W / 2, 0, 0.055), (0.4, doorW, 0.11), woodLight, root, 0.01)
    # Коридор длиной 0.4 м закрывает промежуток x=4.0…4.4 в игровой сцене.
    box("rest_connector_floor", (-W / 2 - 0.2, 0, 0.06), (0.4, doorW, 0.12), woodDark, root, 0.01)
    for yy in (yA - 0.05, yB + 0.05):
        box("rest_connector_side", (-W / 2 - 0.2, yy, doorH / 2), (0.4, 0.1, doorH), wall, root, 0.01)
    for y in (-1.9, 1.9):
        box("rest_ceiling_beam", (0, y, H), (W, 0.14, 0.16), woodDark, root, 0.015)
    box("rest_rug", (1.55, -0.35, 0.135), (1.75, 2.65, 0.025), rug, root, 0.04)
    copy_asset_into(bed_asset, coll, root, "rest_", (1.85, -0.75, 0.12))
    copy_asset_into(computer_asset, coll, root, "rest_", (-1.45, -1.55, 0.12))
    copy_asset_into(cabinet_asset, coll, root, "rest_", (0.45, -2.02, 0.12))
    ld = bpy.data.lights.new("rest_room_warm_light", 'POINT')
    ld.energy = 180
    ld.color = (1.0, 0.74, 0.48)
    lo = bpy.data.objects.new("rest_room_warm_light", ld)
    link_scene(lo)
    lo.location = (0, 0.2, 2.45)
    lo.parent = root
    for o in set(bpy.data.objects) - before:
        if o.name not in coll.objects:
            move_to(o, coll)
    return coll

# ---------- character ----------
def build_character():
    # Контракт с игрой (world3d.js), ломать нельзя:
    # - посадка водителя sitOnSeat двигает узлы leg/boot/arm/glove (+ ".001" = правая
    #   сторона): каждая конечность — ОДНА сетка, геометрия центрирована на origin
    #   и вытянута вдоль локальной Z;
    # - перекраска райдеров ищет материалы M_Suit/M_Helmet и имена ^(torso|arm)/^helmet;
    # - рост 1.70 м, подошвы на z=0 — запекается в конце, как раньше.
    coll, root = new_coll("character", 232)
    before = set(bpy.data.objects)
    suit = M("M_Suit", (0.75, 0.3, 0.12), 0.7)
    pants = M("M_Pants", (0.12, 0.16, 0.24), 0.8)
    skin = M("M_Skin", (0.85, 0.62, 0.5), 0.6)
    helmet = M("M_Helmet", (0.9, 0.9, 0.92), 0.35)
    goggles = M("M_Goggles", (0.1, 0.2, 0.3), 0.15, 0.5)
    trim = M("M_SuitTrim", (0.16, 0.17, 0.2), 0.6)

    def smooth(o):
        for p in o.data.polygons:
            p.use_smooth = True
        return o

    def apply_mods(o):
        bpy.ops.object.select_all(action='DESELECT')
        o.select_set(True)
        bpy.context.view_layer.objects.active = o
        for m in list(o.modifiers):
            bpy.ops.object.modifier_apply(modifier=m.name)
        return o

    def join_into(main, parts):
        for p in [main] + parts:
            apply_mods(p)
        bpy.ops.object.select_all(action='DESELECT')
        for p in parts:
            p.select_set(True)
        main.select_set(True)
        bpy.context.view_layer.objects.active = main
        bpy.ops.object.join()
        return main

    # --- голова и шлем (лицо смотрит на −Y) ---
    smooth(sphere("head", (0, -0.004, 1.525), (0.115, 0.112, 0.124), skin, root))
    box("nose", (0, -0.112, 1.515), (0.034, 0.03, 0.045), skin, root, 0.012)
    smooth(sphere("helmet", (0, 0.008, 1.60), (0.132, 0.132, 0.115), helmet, root))
    box("helmet_brim", (0, -0.125, 1.63), (0.17, 0.085, 0.018), helmet, root, 0.008, (-0.12, 0, 0))
    for s in (-1, 1):
        smooth(sphere("helmet_ear", (s * 0.126, 0.0, 1.545), (0.032, 0.03, 0.04), helmet, root))
    box("goggles", (0, -0.112, 1.55), (0.215, 0.055, 0.08), goggles, root, 0.02)
    box("goggle_strap", (0, 0.005, 1.56), (0.265, 0.255, 0.028), trim, root, 0.008)

    # --- торс: куртка с плечами, воротником, молнией и кромкой ---
    torso = cone("torso", (0, 0, 1.14), 0.185, 0.225, 0.52, suit, root, verts=16)
    torso.scale.y = 0.78
    bpy.ops.object.transform_apply(scale=True)
    smooth(torso)
    shoulder = smooth(sphere("torso_shoulder", (0, 0.005, 1.375), (0.20, 0.155, 0.095), suit, root))
    join_into(torso, [shoulder])
    box("zipper", (0, -0.152, 1.16), (0.022, 0.025, 0.44), trim, root, 0.006)
    smooth(cone("collar", (0, 0, 1.42), 0.225, 0.21, 0.06, trim, root, verts=16))
    box("hem", (0, 0, 0.90), (0.38, 0.29, 0.06), trim, root, 0.02)

    # --- рюкзак: статичный узел на спине (+Y), sitOnSeat его не трогает ---
    box("backpack", (0, 0.17, 1.12), (0.26, 0.12, 0.34), trim, root, 0.04)
    box("backpack_pocket", (0, 0.245, 1.04), (0.18, 0.055, 0.13), suit, root, 0.02)
    for s in (-1, 1):
        box("backpack_strap", (s * 0.11, -0.02, 1.385), (0.05, 0.24, 0.03), trim, root, 0.01)

    # --- конечности: по одной сетке, origin в центре, ось вдоль Z ---
    for s in (-1, 1):
        arm = cone("arm", (s * 0.235, 0.0, 1.05), 0.050, 0.068, 0.62, suit, root, verts=14)
        arm.rotation_euler = (0, -s * 0.07, 0)
        bpy.ops.object.transform_apply(rotation=True)
        smooth(arm)
        cap = smooth(sphere("arm_shoulder", (s * 0.235, 0, 1.345), (0.078, 0.075, 0.075), suit, root))
        elb = smooth(sphere("arm_elbow", (s * 0.252, 0, 1.06), (0.058, 0.056, 0.058), suit, root))
        join_into(arm, [cap, elb])

        glove = smooth(sphere("glove", (s * 0.272, -0.005, 0.70), (0.062, 0.06, 0.075), skiBlack, root))
        thumb = smooth(sphere("glove_thumb", (s * 0.238, -0.05, 0.70), (0.028, 0.032, 0.042), skiBlack, root))
        join_into(glove, [thumb])

        leg = cone("leg", (s * 0.10, 0, 0.51), 0.065, 0.088, 0.70, pants, root, verts=14)
        smooth(leg)
        knee = smooth(sphere("leg_knee", (s * 0.10, -0.01, 0.48), (0.078, 0.075, 0.07), pants, root))
        join_into(leg, [knee])

        boot = box("boot", (s * 0.10, -0.02, 0.095), (0.14, 0.25, 0.12), skiBlack, root, 0)
        toe = smooth(sphere("boot_toe", (s * 0.10, -0.15, 0.07), (0.07, 0.085, 0.055), skiBlack, root))
        sole = box("boot_sole", (s * 0.10, -0.03, 0.018), (0.15, 0.28, 0.035), skiBlack, root, 0)
        join_into(boot, [toe, sole])
        bev = boot.modifiers.new("Bevel", "BEVEL")
        bev.width = 0.02
        bev.segments = 2

    # Запекаем рост 1.7 м и ноль на подошвах в самих объектах, а не в корне:
    # экспорт нейтрализует root, поэтому дополнительный масштаб клона не нужен.
    bpy.context.view_layer.update()
    meshes = [o for o in set(bpy.data.objects) - before if o.type == 'MESH']
    points = [o.matrix_world @ mathutils.Vector(corner) for o in meshes for corner in o.bound_box]
    minZ = min(p.z for p in points)
    maxZ = max(p.z for p in points)
    factor = 1.7 / (maxZ - minZ)
    for o in meshes:
        o.location *= factor
        o.scale *= factor
        o.location.z -= minZ * factor
    for o in set(bpy.data.objects) - before:
        move_to(o, coll)
    return coll

# ---------- lifts ----------
liftSteel = M("M_LiftSteel", (0.3, 0.34, 0.4), 0.4, 0.7)
liftRed = M("M_LiftRed", (0.6, 0.1, 0.14), 0.45)
liftCab = M("M_LiftCab", (0.85, 0.86, 0.88), 0.35, 0.4)
cableMat = M("M_Cable", (0.1, 0.11, 0.13), 0.5, 0.6)

def lift_tower(root, y, zBase, h=5.5):
    cyl("tower", (0, y, zBase + h / 2), 0.14, h, liftSteel, root)
    box("tower_arm", (0, y, zBase + h), (2.4, 0.16, 0.16), liftSteel, root)
    for s in (-1, 1):
        cyl("sheave", (s * 1.0, y, zBase + h - 0.1), 0.22, 0.08, cableMat, root, (math.pi / 2, 0, 0))

def build_lift(kind):
    coll, root = new_coll("lift_" + kind, 240 + 10 * ["shaiba", "shvabra", "chairs", "gondola"].index(kind))
    before = set(bpy.data.objects)
    # Локальный пролёт 24 м: две опоры и кабель
    lift_tower(root, 0, 0)
    lift_tower(root, 24, 0)
    for s in (-1, 1):
        cyl("cable", (s * 1.0, 12, 5.35), 0.02, 24.4, cableMat, root, (math.pi / 2, 0, 0))
    carrier_count = 2 if kind == "shaiba" else 4
    for k in range(carrier_count):
        # Два редких носителя на стартовой шайбе; каждый диск везёт одного гостя.
        y = 4 + k * 12 if kind == "shaiba" else 3 + k * 6
        if kind == "shaiba":
            # Шайба: диск на палке, низко
            cyl("disk_stick", (1.0, y, 2.6), 0.025, 5.3, liftSteel, root)
            cyl("disk", (1.0, y, 0.6), 0.32, 0.08, liftRed, root)
        elif kind == "shvabra":
            # Швабра: Т-образная палка
            cyl("t_stick", (1.0, y, 2.7), 0.03, 5.2, liftSteel, root)
            box("t_bar", (1.0, y, 0.5), (0.7, 0.06, 0.06), liftRed, root)
            cyl("t_hanger", (1.0, y, 5.2), 0.03, 0.4, liftSteel, root, (0, 0.5, 0))
        elif kind == "chairs":
            box("chair_seat", (1.0, y, 3.4), (1.1, 0.5, 0.08), liftRed, root)
            box("chair_back", (1.0, y + 0.24, 3.7), (1.1, 0.08, 0.55), liftRed, root)
            cyl("chair_hanger", (1.0, y, 4.4), 0.035, 1.9, liftSteel, root)
            box("chair_frame", (1.0, y, 3.15), (1.1, 0.06, 0.06), liftSteel, root)
        else:
            sphere("cab_body", (1.0, y, 3.6), (0.75, 0.7, 0.85), liftCab, root)
            box("cab_window", (1.0, y - 0.62, 3.7), (1.1, 0.06, 0.6), shopGlass, root, 0.05)
            cyl("cab_hanger", (1.0, y, 4.8), 0.04, 1.2, liftSteel, root)
    for o in set(bpy.data.objects) - before:
        move_to(o, coll)
    return coll

def place_chairs_in_scene(liftColl):
    # Кресельная канатка вдоль правого края склона (x=18), от подножия к вершине
    inst_root = bpy.data.objects.new("lift_line", None)
    link_scene(inst_root)
    # Детали уже заданы в мировых координатах, поэтому корень остаётся в нуле.
    inst_root.location = (0, 0, 0)
    towers_y = [0, 22, 45, 68, 88]
    for y in towers_y:
        inst = bpy.data.objects.new("tower_inst", None)
        # только опоры: строим отдельно
        z = slope_z(18, y)
        cyl("line_tower", (18, y, z + 3.2), 0.16, 6.4, liftSteel, inst_root)
        box("line_arm", (18, y, z + 6.4), (2.6, 0.18, 0.18), liftSteel, inst_root)
    # Кабель двумя пролётами по высоте
    for i in range(len(towers_y) - 1):
        y0, y1 = towers_y[i], towers_y[i + 1]
        z0 = slope_z(18, y0) + 6.3
        z1 = slope_z(18, y1) + 6.3
        mid = ((y0 + y1) / 2, (z0 + z1) / 2)
        length = math.hypot(y1 - y0, z1 - z0)
        ang = math.atan2(z1 - z0, y1 - y0)
        cyl("line_cable", (18, mid[0], mid[1]), 0.025, length, cableMat, inst_root, (math.pi / 2 - ang, 0, 0))
    # Кресла по линии
    for k in range(9):
        y = 4 + k * 9.5
        z = slope_z(18, y) + 6.3
        cyl("chair_hang", (18.8, y, z - 1.0), 0.035, 2.0, liftSteel, inst_root)
        box("chair_seat", (18.8, y, z - 2.0), (1.1, 0.5, 0.08), liftRed, inst_root)
        box("chair_back", (18.8, y + 0.24, z - 1.7), (1.1, 0.08, 0.55), liftRed, inst_root)

def build_shaiba_line():
    coll, root = new_coll("lift_shaiba_line")
    before = set(bpy.data.objects)
    signMat = M("M_LiftSign", (0.10, 0.20, 0.29), 0.55)
    signText = M("M_LiftSignText", (1.0, 0.82, 0.32), 0.45, emit=0.7)
    ys = [12, 32, 52, 70]
    # Первая опора ниже: у места посадки нет неестественно длинной подвески.
    towerHeights = [4.6, 6.4, 6.4, 6.4]
    def cable_offset(y):
        if y <= ys[0]:
            return towerHeights[0] - 0.1
        for i in range(len(ys) - 1):
            if y <= ys[i + 1]:
                t = (y - ys[i]) / (ys[i + 1] - ys[i])
                return (towerHeights[i] - 0.1) * (1 - t) + (towerHeights[i + 1] - 0.1) * t
        return towerHeights[-1] - 0.1
    for y, h in zip(ys, towerHeights):
        z = slope_z(18, y)
        cyl("shaiba_tower", (18, y, z + h / 2), 0.16, h, liftSteel, root)
        box("shaiba_tower_arm", (18, y, z + h), (2.6, 0.18, 0.18), liftSteel, root)
        for x in (17.4, 18.6):
            cyl("shaiba_sheave", (x, y, z + h - 0.1), 0.32, 0.12, liftRed, root,
                (math.pi / 2, 0, 0), verts=24)
    for i in range(len(ys) - 1):
        y0, y1 = ys[i], ys[i + 1]
        for x in (17.4, 18.6):
            p0 = mathutils.Vector((x, y0, slope_z(x, y0) + cable_offset(y0)))
            p1 = mathutils.Vector((x, y1, slope_z(x, y1) + cable_offset(y1)))
            delta = p1 - p0
            cyl("shaiba_cable", (p0 + p1) / 2, 0.025,
                delta.length, cableMat, root, delta.to_track_quat('Z', 'Y').to_euler())
    # Два редких носителя. Пустые группы двигает world3d.js по рельефу.
    for i, y in enumerate((12, 41)):
        carrier = bpy.data.objects.new("shaiba_carrier_%d" % i, None)
        link_scene(carrier)
        carrier.parent = root
        carrier.location = (17.4, y, slope_z(17.4, y))
        stickH = cable_offset(y)
        cyl("shaiba_disk_stick", (0, 0, stickH / 2), 0.03, stickH, liftSteel, carrier)
        cyl("shaiba_disk", (0, 0, 0.6), 0.34, 0.09, liftRed, carrier, verts=24)
    # Направляющие очереди снизу и выхода сверху. Гости не едут по кругу:
    # входят на левую ветвь, сходят наверху, пустые носители возвращаются справа.
    def queue_rail(p0, p1):
        a = mathutils.Vector((p0[0], p0[1], slope_z(p0[0], p0[1]) + 0.9))
        b = mathutils.Vector((p1[0], p1[1], slope_z(p1[0], p1[1]) + 0.9))
        delta = b - a
        cyl("shaiba_queue_rail", (a + b) / 2, 0.035, delta.length,
            liftSteel, root, delta.to_track_quat('Z', 'Y').to_euler())
        for p in (a, b):
            ground = slope_z(p.x, p.y)
            cyl("shaiba_queue_post", (p.x, p.y, ground + 0.45), 0.04, 0.9, liftSteel, root)
    queue_rail((15.2, 7), (15.2, 10))
    queue_rail((16.6, 7), (16.6, 10))
    queue_rail((15.2, 10), (16.7, 12))
    queue_rail((16.6, 10), (18.1, 12))
    # Выход сверху: только от левой ветви вниз по склону, проём на ось жёлтой
    # полосы (x 15.0…16.8 на y = 66). Рельсов к y = 73 больше нет (2026-11-30).
    queue_rail((16.2, 70), (15.0, 66))
    queue_rail((17.4, 70), (16.8, 66))
    try:
        font = bpy.data.fonts.load("/System/Library/Fonts/Supplemental/Arial.ttf")
    except Exception:
        font = None
    def sign(name, text, x, y, width, height, text_size):
        ground = slope_z(x, y)
        cyl(name + "_pole", (x, y, ground + 1.1), 0.07, 2.2, liftSteel, root)
        box(name + "_board", (x, y, ground + 2.25), (width, 0.12, height), signMat, root, 0.05)
        bpy.ops.object.text_add(location=(x, y - 0.075, ground + 2.25))
        txt = bpy.context.object
        txt.name = name + "_text"
        txt.data.body = text
        txt.data.size = text_size
        txt.data.align_x = 'CENTER'
        txt.data.align_y = 'CENTER'
        txt.data.extrude = 0.006
        txt.rotation_euler = (math.pi / 2, 0, 0)
        txt.data.materials.append(signText)
        if font:
            txt.data.font = font
        txt.parent = root
    sign("lift_start", "СТАРТ", 18, 10.5, 2.2, 0.72, 0.46)
    sign("lift_upgrade", "УЛУЧШАЙ ПОДЪЁМНИК\nВ КОМПЬЮТЕРЕ НА БАЗЕ", 13.7, 11.2, 4.8, 1.05, 0.25)
    for obj in set(bpy.data.objects) - before:
        move_to(obj, coll)
    return coll

# ---------- garage: парковка и покупка техники, без машин на локации ----------
def build_garage():
    coll, root = new_coll("garage")
    before = set(bpy.data.objects)
    concrete = M("M_GarageConcrete", (0.26, 0.29, 0.32), 0.92)
    metal = M("M_GarageMetal", (0.16, 0.21, 0.25), 0.48, 0.55)
    doorMat = M("M_GarageDoors", (0.1, 0.14, 0.18), 0.55, 0.45)
    marking = M("M_GarageMarking", (0.82, 0.86, 0.88), 0.75)
    screen = M("M_GarageScreen", (0.12, 0.65, 0.86), 0.25, 0.25, emit=1.4)
    W, D, H = 5.6, 8.0, 4.2
    box("garage_floor", (0, 0, 0.08), (W + 1.0, D + 1.6, 0.16), concrete, root)
    box("garage_back", (0, D / 2, H / 2), (W, 0.25, H), metal, root)
    for s in (-1, 1):
        box("garage_side", (s * W / 2, 0, H / 2), (0.25, D, H), metal, root)
        box("garage_column", (s * 2.45, -D / 2, 1.8), (0.25, 0.35, 3.6), doorMat, root)
        box("bay_line", (s * 2.2, -0.2, 0.18), (0.07, 6.8, 0.02), marking, root, 0)
    box("garage_roof", (0, 0, H + 0.12), (W + 0.7, D + 0.7, 0.25), roofMat, root)
    box("garage_roof_snow", (0, 0, H + 0.3), (W + 0.8, D + 0.8, 0.14), whiteSnow, root)
    box("garage_header", (0, -D / 2, 3.8), (W, 0.35, 0.8), metal, root)
    # Единственное место: покупка возможна только после прихода к терминалу.
    box("bay_stop", (0, 2.6, 0.25), (2.2, 0.22, 0.22), doorMat, root)
    box("bay_light", (0, 0, H - 0.18), (2.2, 0.18, 0.08), lampWarm, root, 0.01)
    ld = bpy.data.lights.new("garage_point", 'POINT')
    ld.energy = 120
    ld.color = (1.0, 0.78, 0.52)
    lo = bpy.data.objects.new("garage_point", ld)
    link_scene(lo)
    lo.location = (0, -0.5, H - 0.5)
    lo.parent = root
    box("purchase_terminal", (1.8, -4.6, 1.15), (0.85, 0.55, 1.8), doorMat, root, 0.08)
    box("purchase_screen", (1.8, -4.9, 1.45), (0.65, 0.05, 0.7), screen, root, 0.04)
    box("purchase_base", (1.8, -4.6, 0.18), (1.15, 0.85, 0.18), concrete, root)
    try:
        font = bpy.data.fonts.load("/System/Library/Fonts/Supplemental/Arial.ttf")
    except Exception:
        font = None
    def garage_text(name, body, loc, size):
        bpy.ops.object.text_add(location=loc)
        txt = bpy.context.object
        txt.name = name
        txt.data.body = body
        txt.data.size = size
        txt.data.align_x = 'CENTER'
        txt.data.extrude = 0.008
        txt.rotation_euler = (math.pi / 2, 0, 0)
        txt.data.materials.append(lampWarm)
        if font:
            txt.data.font = font
        txt.parent = root
    garage_text("garage_sign", "ГАРАЖ", (0, -D / 2 - 0.2, 3.58), 0.58)
    garage_text("purchase_sign", "ТЕХНИКА", (1.8, -4.92, 2.25), 0.19)
    for o in set(bpy.data.objects) - before:
        move_to(o, coll)
    root.location = (-18, -3, 0)
    return coll

# ---------- distant snowy hills and forest horizon ----------
def build_backdrop():
    # Большая снежная основа закрывает края основной карты.
    box("snow_ground", (0, 70, -0.7), (2000, 2000, 1.0), forestSnow, None, 0)
    verts, faces = [], []
    nx, ny = 100, 24
    def hill_z(x, y):
        t = max(0.0, min(1.0, (y - 112.0) / 148.0))
        return 14.2 + 18.0 * t + 5.0 * math.sin(x * 0.026 + t * 2.0) * math.sin(t * math.pi) + 2.0 * math.sin(x * 0.07) * math.sin(t * math.pi)
    for j in range(ny + 1):
        y = 112 + j * 148 / ny
        for i in range(nx + 1):
            x = -500 + i * 1000 / nx
            verts.append((x, y, hill_z(x, y)))
    for j in range(ny):
        for i in range(nx):
            a = j * (nx + 1) + i
            faces.append((a, a + 1, a + nx + 2, a + nx + 1))
    hills = mesh_obj("distant_hills", verts, faces, forestSnow)
    for p in hills.data.polygons:
        p.use_smooth = True
    variants = [bpy.data.collections["pine_%d" % i] for i in range(3)]
    forest = bpy.data.collections.new("distant_forest")
    bpy.context.scene.collection.children.link(forest)
    for i in range(180):
        x = random.uniform(-260, 260)
        y = random.uniform(119, 190)
        inst = bpy.data.objects.new("distant_pine", None)
        inst.instance_type = 'COLLECTION'
        inst.instance_collection = random.choice(variants)
        inst.location = (x, y, hill_z(x, y) - 0.05)
        s = random.uniform(1.0, 1.8)
        inst.scale = (s, s, s)
        inst.rotation_euler.z = random.uniform(0, 6.28)
        forest.objects.link(inst)
    # Видимый диск низкого солнца, основной свет по-прежнему даёт объект Sun.
    sunDisk = M("M_SunDisk", (1.0, 0.58, 0.3), 0.5, emit=4.0)
    sphere("dawn_sun_disk", (-70, 180, 34), (3.5, 3.5, 3.5), sunDisk)

def build_mountain_range():
    coll, root = new_coll("mountain_range")
    before = set(bpy.data.objects)
    rock = M("M_MountainRock", (0.18, 0.25, 0.34), 0.92)
    rock_dark = M("M_MountainRockDark", (0.12, 0.18, 0.26), 0.96)
    cap = M("M_MountainCap", (0.88, 0.94, 1.0), 0.96)
    peaks = [(-95,185,42,34), (-48,205,58,42), (5,218,68,48),
             (58,205,54,40), (105,190,44,35)]
    segments, rings = 20, 10
    for i, (x, y, h, radius) in enumerate(peaks):
        verts, faces, snow_faces = [], [], []
        for j in range(rings):
            t = j / rings
            drift_x = h * 0.055 * math.sin(t * 2.8 + i)
            drift_y = h * 0.035 * math.sin(t * 3.7 + i * 0.6)
            for k in range(segments):
                a = 2 * math.pi * k / segments + i * 0.31 + t * 0.09
                ridge = 1 + 0.17 * math.sin(3 * a + i) + 0.08 * math.sin(7 * a + j * 0.45)
                r = radius * ((1 - t) ** 0.83) * ridge
                rugged = (1 - t) * h * 0.025 * math.sin(5 * a + j * 1.7 + i)
                verts.append((x + drift_x + r * math.cos(a),
                              y + drift_y + r * 0.82 * math.sin(a),
                              12 + h * t + rugged))
        top = len(verts)
        verts.append((x + h * 0.055 * math.sin(2.8 + i),
                      y + h * 0.035 * math.sin(3.7 + i * 0.6), 12 + h))
        for j in range(rings - 1):
            for k in range(segments):
                face = (j * segments + k, j * segments + (k + 1) % segments,
                        (j + 1) * segments + (k + 1) % segments, (j + 1) * segments + k)
                faces.append(face)
                a = 2 * math.pi * (k + 0.5) / segments + i * 0.31
                snowline = 0.62 + 0.10 * math.sin(3 * a + i) + 0.05 * math.sin(7 * a + i)
                if j / rings >= snowline:
                    snow_faces.append(face)
        for k in range(segments):
            face = ((rings - 1) * segments + k,
                    (rings - 1) * segments + (k + 1) % segments, top)
            faces.append(face)
            snow_faces.append(face)
        peak = mesh_obj("mountain_peak_%d" % i, verts, faces, rock, root)
        peak.data.materials.append(rock_dark)
        for p in peak.data.polygons:
            p.use_smooth = True
            if p.index < (rings - 1) * segments and math.sin(p.index * 1.73 + i) > 0.72:
                p.material_index = 1
        cap_verts = []
        for vx, vy, vz in verts:
            dx, dy = vx - x, vy - y
            length = max(0.001, math.hypot(dx, dy))
            cap_verts.append((vx + 0.08 * dx / length, vy + 0.08 * dy / length, vz + 0.10))
        snowcap = mesh_obj("mountain_snowcap_%d" % i, cap_verts, snow_faces, cap, root)
        for polygon in snowcap.data.polygons:
            polygon.use_smooth = True
    for obj in set(bpy.data.objects) - before:
        move_to(obj, coll)
    return coll

# ---------- weather ----------
def build_snowfall():
    flake = M("M_Flake", (0.95, 0.97, 1.0), 0.6, emit=0.4)
    coll = bpy.data.collections.new("weather_snowfall")
    bpy.context.scene.collection.children.link(coll)
    bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=1, radius=0.03, location=(0, 0, -100))
    proto = bpy.context.object
    proto.name = "flake_proto"
    proto.data.materials.append(flake)
    move_to(proto, coll)
    for i in range(350):
        o = bpy.data.objects.new("flake", proto.data)
        x = random.uniform(-28, 28)
        y = random.uniform(-14, 96)
        z = slope_z(x, y) + random.uniform(1, 17)
        o.location = (x, y, z)
        coll.objects.link(o)
    proto.hide_render = True
    proto.hide_viewport = True

# ---------- sky / light ----------
def make_world(dusk=False):
    world = bpy.data.worlds.new("Dusk" if dusk else "Dawn")
    world.use_nodes = True
    nt = world.node_tree
    bg = next(n for n in nt.nodes if n.type == 'BACKGROUND')
    sky = nt.nodes.new("ShaderNodeTexSky")
    try:
        sky.sky_type = 'NISHITA'
    except Exception:
        pass
    sky.sun_elevation = math.radians(2 if dusk else 6)
    sky.sun_rotation = math.radians(115 if dusk else 65)
    sky.altitude = 0.1
    sky.air_density = 1.1
    if hasattr(sky, "dust_density"):
        sky.dust_density = 2.6 if dusk else 1.6
    bg.inputs["Strength"].default_value = 0.28 if dusk else 0.32
    nt.links.new(sky.outputs["Color"], bg.inputs["Color"])
    return world

def setup_light(dusk=False):
    sun_data = bpy.data.lights.new("Sun", 'SUN')
    sun_data.energy = 1.2 if dusk else 1.9
    sun_data.color = (1.0, 0.55, 0.5) if dusk else (1.0, 0.78, 0.55)
    sun_data.angle = 0.08
    sun = bpy.data.objects.new("Sun", sun_data)
    link_scene(sun)
    sun.rotation_euler = (math.radians(82 if dusk else 74), 0, math.radians(115 if dusk else 65))
    # Мягкий fill снега
    area_data = bpy.data.lights.new("Fill", 'AREA')
    area_data.energy = 380
    area_data.size = 25
    area = bpy.data.objects.new("Fill", area_data)
    link_scene(area)
    area.location = (0, 35, 45)
    # Дымка
    if not bpy.data.objects.get("haze"):
        hazeMat = bpy.data.materials.new("M_Haze")
        hazeMat.use_nodes = True
        nt = hazeMat.node_tree
        nt.nodes.clear()
        vol = nt.nodes.new("ShaderNodeVolumePrincipled")
        vol.inputs["Density"].default_value = 0.0012
        vol.inputs["Color"].default_value = (0.75, 0.82, 0.92, 1)
        vol.inputs["Anisotropy"].default_value = 0.35
        outN = nt.nodes.new("ShaderNodeOutputMaterial")
        nt.links.new(vol.outputs["Volume"], outN.inputs["Volume"])
        haze = box("haze", (0, 45, 25), (150, 170, 70), hazeMat, None, 0)
    return sun

# ---------- cameras ----------
def setup_camera():
    bpy.ops.object.camera_add(location=(34, -48, 24))
    cam = bpy.context.object
    cam.name = "cam_main"
    cam.rotation_euler = (mathutils.Vector((-5, 35, 8)) - cam.location).to_track_quat('-Z', 'Y').to_euler()
    cam.data.lens = 26
    bpy.context.scene.camera = cam
    scene = bpy.context.scene
    scene.render.engine = 'BLENDER_EEVEE'
    scene.render.resolution_x = 1800
    scene.render.resolution_y = 1000
    scene.render.resolution_percentage = 100
    try:
        scene.eevee.use_raytracing = False
    except Exception:
        pass
    return cam

# ---------- build all ----------
terrain = build_terrain()
strip = build_strip()
whiteFull = build_white_slope()
glow = build_glow()
forestCount = build_forest()
build_backdrop()
build_mountain_range()
shopColl = build_shop()
rackColl = build_rack()
skiColl = build_ski_library()
boardColl = build_board_library()
charColl = build_character()
# Персонаж у входа в магазин
charColl.objects["character_root"].location = (2.0, -13.5, 0)
charColl.objects["character_root"].rotation_euler.z = math.pi
# Общая пятиячеечная станина сноубордов рядом с лыжной.
boardRackColl = build_board_rack()
# Стол и демонстрационная коробка в магазине; число коробок задаёт механика.
orderTableColl = build_order_table()
deliveryBoxColl = build_delivery_box()
# Отдельная комната отдыха собирается из тех же экспортируемых ассетов.
bedAssetColl = build_bed_asset()
computerAssetColl = build_computer_desk_asset()
cabinetAssetColl = build_award_cabinet_asset()
restRoomColl = build_rest_room(bedAssetColl, computerAssetColl, cabinetAssetColl)
# В исходной сцене двери магазина и комнаты выровнены по y=-8.5;
# игровая постановка остаётся (7.2, 0, 2.5) по контракту Cursor.
restRoomColl.objects["rest_room_root"].location = (7.2, -8.5, 0)
# Исходные ассеты спрятаны, но остаются в файле: export_resort.py экспортирует
# их по одному (отцепленные коллекции Blender при сохранении выбрасывает).
for assetColl in (bedAssetColl, computerAssetColl, cabinetAssetColl):
    assetColl.hide_viewport = True
    assetColl.hide_render = True

liftColls = {k: build_lift(k) for k in ("shaiba", "shvabra", "chairs", "gondola")}
place_chairs_in_scene(liftColls["chairs"])
# В стартовой сцене видна полная одноместная шайба вдоль рабочего склона.
# Короткие модульные пролёты и кресельная линия сохранены для улучшений и экспорта.
liftColls["shaiba"].objects["lift_shaiba_root"].location = (0.6, 0, 0)
for kind in ("shaiba", "shvabra", "chairs", "gondola"):
    liftColls[kind].hide_viewport = True
    liftColls[kind].hide_render = True
build_shaiba_line()
lineRoot = bpy.data.objects["lift_line"]
lineRoot.hide_viewport = True
lineRoot.hide_render = True
for lineObject in lineRoot.children_recursive:
    lineObject.hide_viewport = True
    lineObject.hide_render = True

# Вся техника хранится отдельно; в стартовой локации виден только пустой гараж.
garageColl = build_garage()

build_snowfall()
scene = bpy.context.scene
scene.world = make_world(dusk=False)
setup_light(dusk=False)
setup_camera()
bpy.ops.wm.save_as_mainfile(filepath=OUT + "/resort.blend")
result = {"objects": len(bpy.data.objects), "forest": forestCount, "blend": OUT + "/resort.blend"}
