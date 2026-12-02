# Let it Snow — машины, реалистичная версия.
# Запуск внутри Blender (5.3+): exec(compile(open(PATH).read(), PATH, "exec"))
# Пять машин: machine_0..4, нос на -Y (GLB: -Z), pivot на земле по центру.
import bpy, math, os
import mathutils

OUT = os.environ.get("MACHINES_OUT", "/Users/dimasova/Desktop/game let/letitsnow/assets/machines")
os.makedirs(OUT, exist_ok=True)

bpy.ops.object.select_all(action='SELECT')
bpy.ops.object.delete(use_global=False)
for c in list(bpy.data.collections):
    if c.name.startswith("machine_"):
        bpy.data.collections.remove(c)

def bsdf_of(m):
    return next(n for n in m.node_tree.nodes if n.type == 'BSDF_PRINCIPLED')

def M(name, color, rough=0.5, metal=0.0, emit=0.0):
    m = bpy.data.materials.get(name) or bpy.data.materials.new(name)
    m.use_nodes = True
    b = bsdf_of(m)
    b.inputs["Base Color"].default_value = (*color, 1)
    b.inputs["Roughness"].default_value = rough
    b.inputs["Metallic"].default_value = metal
    if emit:
        b.inputs["Emission Color"].default_value = (*color, 1)
        b.inputs["Emission Strength"].default_value = emit
    return m

paintOrange = M("M_Sled_Orange", (0.66, 0.24, 0.09), 0.42, 0.25)
paintRed = M("M_Sled_Red", (0.58, 0.10, 0.10), 0.38, 0.25)
paintBlue = M("M_Compact_Blue", (0.16, 0.34, 0.52), 0.35, 0.35)
paintSilver = M("M_Modern_Silver", (0.62, 0.68, 0.74), 0.32, 0.45)
paintYellow = M("M_Pro_Yellow", (0.88, 0.62, 0.08), 0.36, 0.35)
paintDark = M("M_Pro_Dark", (0.12, 0.13, 0.15), 0.4, 0.4)
rubber = M("M_Rubber", (0.035, 0.038, 0.042), 0.92)
rubberPad = M("M_RubberPad", (0.06, 0.065, 0.07), 0.85)
steel = M("M_Steel", (0.52, 0.56, 0.6), 0.28, 0.85)
steelDark = M("M_SteelDark", (0.2, 0.22, 0.25), 0.4, 0.7)
chrome = M("M_Chrome", (0.8, 0.83, 0.86), 0.15, 1.0)
glass = M("M_Glass", (0.16, 0.26, 0.34), 0.06, 0.55)
seatMat = M("M_Seat", (0.08, 0.08, 0.09), 0.8)
lampWhite = M("M_LampWhite", (1.0, 0.95, 0.82), 0.3, 0.0, 3.0)
lampRed = M("M_LampRed", (0.8, 0.06, 0.05), 0.3, 0.0, 1.6)
beaconMat = M("M_Beacon", (1.0, 0.5, 0.1), 0.3, 0.0, 2.5)
stripeWhite = M("M_StripeWhite", (0.92, 0.94, 0.96), 0.4)

def box(name, loc, scale, mat, parent=None, bevel=0.02, rot=None):
    bpy.ops.mesh.primitive_cube_add(size=1, location=loc)
    o = bpy.context.object
    o.name = name
    o.scale = scale
    # Только scale: location/rotation не запекаем, иначе rot потом крутит
    # деталь вокруг мирового нуля, а не вокруг собственной оси.
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    if rot:
        o.rotation_euler = rot
    if bevel:
        mod = o.modifiers.new("Bevel", "BEVEL")
        mod.width = bevel
        mod.segments = 3
    o.data.materials.append(mat)
    if parent:
        o.parent = parent
    return o

def cyl(name, loc, radius, depth, mat, parent=None, rot=None, verts=20):
    bpy.ops.mesh.primitive_cylinder_add(radius=radius, depth=depth, vertices=verts, location=loc)
    o = bpy.context.object
    o.name = name
    if rot:
        o.rotation_euler = rot
    o.data.materials.append(mat)
    mod = o.modifiers.new("Bevel", "BEVEL")
    mod.width = 0.008
    mod.segments = 2
    if parent:
        o.parent = parent
    return o

def mesh_obj(name, verts, faces, mat, parent=None):
    me = bpy.data.meshes.new(name)
    me.from_pydata(verts, [], faces)
    me.update()
    o = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(o)
    o.data.materials.append(mat)
    if parent:
        o.parent = parent
    return o

# Stadium-shaped track loop in YZ plane with tread pads and road wheels.
def track_loop(name, xOff, yC, L, W, parent, R=0.24):
    zC = R + 0.04
    S = L - 2 * R
    # Inner frame
    box(name + "_frame", (xOff, yC, zC), (W * 0.7, S * 0.8, R * 0.6), steelDark, parent)
    # Road wheels + end sprockets
    for j in range(4):
        cyl(name + "_wheel", (xOff, yC - S * 0.32 + j * S * 0.21, zC), R * 0.55, W * 0.9, steelDark, parent, (0, math.pi / 2, 0))
    for s in (-1, 1):
        cyl(name + "_sprocket", (xOff, yC + s * S / 2, zC), R * 0.82, W * 0.92, steel, parent, (0, math.pi / 2, 0))
    # Tread pads along the stadium path
    pads = []
    nTop = max(4, int(S / 0.11))
    for i in range(nTop):
        y = yC - S / 2 + (i + 0.5) * S / nTop
        pads.append((y, zC + R, 0.0))
        pads.append((yC * 0 + yC - (y - yC), zC - R, 0.0))
    nCap = 7
    for i in range(nCap):
        a = (i + 0.5) * math.pi / nCap
        y = yC + S / 2 + R * math.sin(a)
        z = zC + R * math.cos(a)
        pads.append((y, z, a))
        y2 = yC - S / 2 - R * math.sin(a)
        pads.append((y2, z, -a))
    for k, (y, z, a) in enumerate(pads):
        box(name + "_pad", (xOff, y, z), (W, 0.07, 0.045), rubberPad, parent, 0.008, (a, 0, 0))
    # Guide ribs on outside
    box(name + "_side", (xOff, yC, zC), (W + 0.02, S * 0.92, 0.03), rubber, parent, 0.005)

def curved_blade(name, yC, zC, W, H, mat, parent):
    # Moldboard: arc profile, scoop faces -Y.
    Rb = H * 0.9
    verts = []
    nA = 8
    for i in range(nA + 1):
        a = -0.45 + (i / nA) * 1.55
        y = yC - Rb * math.cos(a)
        z = zC + Rb * math.sin(a) + H * 0.35
        verts.append((-W / 2, y, z))
        verts.append((W / 2, y, z))
    faces = []
    for i in range(nA):
        faces.append((i * 2, i * 2 + 1, i * 2 + 3, i * 2 + 2))
    o = mesh_obj(name, verts, faces, mat, parent)
    sol = o.modifiers.new("Solidify", "SOLIDIFY")
    sol.thickness = 0.03
    # Cutting edge
    box(name + "_edge", (0, yC - Rb * math.cos(-0.45), zC + Rb * math.sin(-0.45) + H * 0.35), (W, 0.06, 0.09), steel, parent, 0.01)
    # Top lip
    box(name + "_lip", (0, yC - Rb * math.cos(1.1), zC + Rb * math.sin(1.1) + H * 0.35), (W, 0.1, 0.06), mat, parent, 0.01)
    # Side plates
    for s in (-1, 1):
        box(name + "_wing", (s * (W / 2 - 0.02), yC - Rb * 0.55, zC + H * 0.35), (0.04, Rb * 1.1, H * 0.9), mat, parent)
    # Hydraulic push arms + piston
    for s in (-1, 1):
        box(name + "_arm", (s * W * 0.18, yC + 0.35, zC + 0.1), (0.08, 0.85, 0.08), steelDark, parent, 0.01, (0.25, 0, 0))
        cyl(name + "_piston", (s * W * 0.18, yC + 0.1, zC + 0.28), 0.035, 0.5, chrome, parent, (math.pi / 2 - 0.4, 0, 0))
    return o

def cab(name, xC, yC, zBase, W, L, H, paint, parent, slant=0.22):
    # Cab with slanted windshield face (-Y).
    x0, x1 = xC - W / 2, xC + W / 2
    y0, y1 = yC - L / 2, yC + L / 2
    z0, z1 = zBase, zBase + H
    verts = [
        (x0, y0, z0), (x1, y0, z0), (x1, y1, z0), (x0, y1, z0),
        (x0 + 0.03, y0 + slant, z1), (x1 - 0.03, y0 + slant, z1), (x1 - 0.03, y1, z1), (x0 + 0.03, y1, z1),
    ]
    faces = [(0, 3, 2, 1), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7), (4, 5, 6, 7)]
    o = mesh_obj(name, verts, faces, paint, parent)
    bev = o.modifiers.new("Bevel", "BEVEL")
    bev.width = 0.025
    bev.segments = 2
    # Windshield (slanted, follows front face)
    midZ = (z0 + z1) / 2
    box(name + "_windshield", (xC, y0 + slant * 0.5 - 0.015, midZ + 0.04), (W * 0.82, 0.025, H * 0.62), glass, parent, 0.008, (-math.atan2(slant, H), 0, 0))
    # Wiper
    box(name + "_wiper", (xC - W * 0.15, y0 + slant * 0.35 - 0.04, midZ - 0.05), (W * 0.4, 0.02, 0.025), rubber, parent, 0.005, (-math.atan2(slant, H), 0, 0.25))
    # Side windows
    for s in (-1, 1):
        box(name + "_sideglass", (xC + s * (W / 2 - 0.01), yC + 0.02, midZ + 0.05), (0.025, L * 0.62, H * 0.5), glass, parent, 0.008)
        # Mirror on arm
        box(name + "_mirror_arm", (xC + s * (W / 2 + 0.12), y0 + 0.1, z1 - 0.1), (0.25, 0.035, 0.035), steelDark, parent, 0.008)
        box(name + "_mirror", (xC + s * (W / 2 + 0.24), y0 + 0.1, z1 - 0.12), (0.04, 0.1, 0.16), steelDark, parent, 0.01)
        # Handrail + step
        cyl(name + "_rail", (xC + s * (W / 2 + 0.06), y1 - 0.1, zBase + 0.35), 0.02, 0.6, steel, parent, (math.pi / 2, 0, 0))
        box(name + "_step", (xC + s * (W / 2 + 0.1), yC + 0.1, zBase - 0.22), (0.24, 0.4, 0.05), steelDark, parent, 0.01)
    # Roof
    box(name + "_roof", (xC, yC + slant / 2, z1 + 0.02), (W + 0.06, L - slant + 0.1, 0.06), paint, parent)
    return o

def lights_pair(name, y, z, W, parent):
    for s in (-1, 1):
        box(name + "_head", (s * W / 2, y, z), (0.14, 0.05, 0.08), lampWhite, parent, 0.01)
        box(name + "_tail", (s * W / 2, -y, z), (0.1, 0.04, 0.06), lampRed, parent, 0.01)

def beacon(name, loc, parent):
    cyl(name + "_base", loc, 0.07, 0.05, steelDark, parent)
    cyl(name, (loc[0], loc[1], loc[2] + 0.08), 0.06, 0.12, beaconMat, parent)

def exhaust(name, loc, parent):
    cyl(name, loc, 0.035, 0.5, steelDark, parent)
    cyl(name + "_tip", (loc[0], loc[1], loc[2] + 0.26), 0.045, 0.04, black_or(steelDark), parent)

def black_or(m):
    return m

# ---------------- machine 0: old snowmobile ----------------
def sled_old(root, with_blade=False):
    # Кузов: туннель, боковины, подножки. Префиксы hull*/hood*/ski* сохранены:
    # sled_drag перекрашивает именно их в красный для machine_1.
    box("hull", (0, 0.3, 0.5), (0.62, 1.6, 0.3), paintOrange, root, 0.05)
    box("hull_tunnel", (0, 0.72, 0.68), (0.44, 0.85, 0.2), paintOrange, root, 0.04)
    for s in (-1, 1):
        box("hull_side", (s * 0.30, 0.25, 0.58), (0.06, 1.5, 0.22), paintOrange, root, 0.02)
        box("foot_board", (s * 0.40, 0.1, 0.40), (0.15, 1.15, 0.045), steelDark, root, 0.01)
        for i in range(4):
            box("foot_grip", (s * 0.40, -0.35 + i * 0.3, 0.43), (0.13, 0.03, 0.02), rubberPad, root, 0.004)
    # Капот: клиновидный нос, воздухозаборник, фара с рамкой
    verts = [
        (-0.28, -1.2, 0.40), (0.28, -1.2, 0.40), (0.30, -0.3, 0.42), (-0.30, -0.3, 0.42),
        (-0.24, -1.05, 0.66), (0.24, -1.05, 0.66), (0.28, -0.3, 0.85), (-0.28, -0.3, 0.85),
    ]
    hood = mesh_obj("hood", verts, [(0, 3, 2, 1), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7), (4, 5, 6, 7)], paintOrange, root)
    bev = hood.modifiers.new("Bevel", "BEVEL")
    bev.width = 0.03
    bev.segments = 2
    box("hood_stripe", (0, -0.68, 0.745), (0.14, 0.5, 0.015), stripeWhite, root, 0.005, (-0.30, 0, 0))
    box("grille_vent", (0, -0.52, 0.82), (0.2, 0.28, 0.02), steelDark, root, 0.006, (-0.1, 0, 0))
    box("headlight_rim", (0, -1.175, 0.55), (0.38, 0.05, 0.14), steelDark, root, 0.02)
    box("headlight", (0, -1.19, 0.55), (0.33, 0.05, 0.10), lampWhite, root, 0.02)
    # Зад: багажник, фонарь, снеговой фартук
    box("rack", (0, 1.12, 0.84), (0.44, 0.32, 0.035), steelDark, root, 0.008)
    box("tail_light", (0, 1.18, 0.62), (0.24, 0.04, 0.08), lampRed, root, 0.015)
    box("snow_flap", (0, 1.32, 0.26), (0.36, 0.03, 0.3), rubber, root, 0.01, (0.35, 0, 0))
    # Сиденье двухъярусное
    box("seat", (0, 0.28, 0.74), (0.42, 0.72, 0.16), seatMat, root, 0.06)
    box("seat_rear", (0, 0.84, 0.80), (0.40, 0.36, 0.14), seatMat, root, 0.05)
    box("seat_back", (0, 1.02, 0.92), (0.4, 0.1, 0.22), seatMat, root, 0.045)
    # Руль: стойка, приборка, грипсы, зеркала, тормозная ручка
    cyl("bar_post", (0, -0.18, 0.95), 0.025, 0.3, steelDark, root, (0.3, 0, 0))
    box("dash", (0, -0.24, 1.02), (0.24, 0.14, 0.08), steelDark, root, 0.02, (0.3, 0, 0))
    box("dash_screen", (0, -0.28, 1.07), (0.14, 0.06, 0.03), glass, root, 0.008, (0.3, 0, 0))
    cyl("bar", (0, -0.3, 1.10), 0.022, 0.56, steelDark, root, (0, math.pi / 2, 0))
    for s in (-1, 1):
        cyl("grip", (s * 0.25, -0.3, 1.10), 0.03, 0.12, rubber, root, (0, math.pi / 2, 0))
        cyl("mirror_stalk", (s * 0.24, -0.32, 1.18), 0.012, 0.12, steelDark, root, (0, 0, s * 0.3))
        box("mirror", (s * 0.28, -0.32, 1.25), (0.1, 0.02, 0.07), steelDark, root, 0.012)
    box("brake", (0.22, -0.335, 1.07), (0.02, 0.1, 0.02), steel, root, 0.004, (0.4, 0, 0))
    # Двухсекционное ветровое стекло
    box("windshield", (0, -0.46, 1.0), (0.46, 0.02, 0.24), glass, root, 0.01, (-0.55, 0, 0))
    box("windshield_top", (0, -0.52, 1.19), (0.4, 0.02, 0.16), glass, root, 0.01, (-0.35, 0, 0))
    # Гусеница + передняя подвеска на лыжах
    track_loop("track", 0, 0.55, 1.15, 0.42, root, 0.2)
    for s in (-1, 1):
        box("a_arm", (s * 0.26, -0.6, 0.3), (0.04, 0.5, 0.05), steelDark, root, 0.01, (0.25, 0, s * 0.2))
        cyl("shock", (s * 0.28, -0.7, 0.35), 0.025, 0.3, chrome, root, (0.4, 0, 0))
        cyl("spindle", (s * 0.34, -0.72, 0.18), 0.02, 0.22, steelDark, root, (0.15, 0, 0))
        box("ski", (s * 0.34, -0.75, 0.08), (0.13, 1.3, 0.035), paintOrange, root, 0.015)
        box("ski_tip", (s * 0.34, -1.42, 0.14), (0.13, 0.18, 0.03), paintOrange, root, 0.01, (-0.5, 0, 0))
        box("ski_keel", (s * 0.34, -0.75, 0.045), (0.03, 1.1, 0.03), steel, root, 0.005)
        cyl("ski_handle", (s * 0.34, -1.45, 0.22), 0.015, 0.14, steelDark, root, (0.5, 0, 0))
    exhaust("exhaust", (0.24, 0.75, 0.6), root)
    if with_blade:
        # Отвал как у ратраков, уменьшенный под снегоход. Узлы blade* подхватывает
        # makeWorkPivot в world3d.js: drive.bladeDown крутит их на -0.4 рад.
        curved_blade("blade", -1.62, 0.12, 1.15, 0.42, paintRed, root)
        for s in (-1, 1):
            box("blade_mount", (s * 0.2, -1.05, 0.32), (0.06, 0.7, 0.06), steelDark, root, 0.01, (0.35, 0, 0))

def build_machine0(root):
    sled_old(root, with_blade=True)

# ---------------- machine 1: snowmobile + drag ----------------
def sled_drag(root):
    sled_old(root)
    # Repaint via distinct red parts
    for o in root.children:
        if o.name.startswith(("hull", "hood", "ski")) and o.type == 'MESH':
            o.data.materials.clear()
            o.data.materials.append(paintRed)
    # Drag with frame, teeth, lift piston
    for s in (-1, 1):
        box("drag_arm", (s * 0.22, 1.1, 0.35), (0.05, 0.9, 0.05), steelDark, root, 0.01, (0.35, 0, 0))
    box("drag_frame", (0, 1.6, 0.14), (1.6, 0.55, 0.07), steel, root, 0.01)
    for i in range(8):
        box("drag_tooth", (-0.7 + i * 0.2, 1.6, 0.07), (0.035, 0.55, 0.08), steelDark, root, 0.008)
    cyl("drag_piston", (0, 1.15, 0.4), 0.03, 0.6, chrome, root, (math.pi / 2 - 0.5, 0, 0))

# ---------------- groomers ----------------
def groomer(root, L, W, cabH, bladeW, paint, pro=False):
    # Chassis + belly
    box("chassis", (0, 0, 0.62), (W * 0.72, L, 0.42), paint, root, 0.06)
    box("belly", (0, 0, 0.42), (W * 0.6, L * 0.9, 0.16), steelDark, root, 0.03)
    # Tracks
    tw = W * 0.28
    for s in (-1, 1):
        track_loop("track", s * (W / 2 - tw / 2), 0, L * 0.92, tw, root, 0.26)
    # Cab
    cabW = W * 0.62
    cab("cab", 0, -L * 0.1, 0.95, cabW, L * 0.44, cabH, paint, root)
    beacon("beacon", (0, -L * 0.1, 0.95 + cabH + 0.06), root)
    if pro:
        beacon("beacon2", (cabW * 0.38, -L * 0.1, 0.95 + cabH + 0.06), root)
    # Hood / engine deck behind cab
    box("engine", (0, L * 0.3, 0.98), (W * 0.6, L * 0.3, 0.3), paint, root, 0.05)
    # Grille slats
    for i in range(5):
        box("grille", (0, L * 0.3 - L * 0.12 + i * L * 0.06, 1.135), (W * 0.44, 0.03, 0.015), steelDark, root, 0.005)
    exhaust("exhaust", (W * 0.24, L * 0.32, 1.25), root)
    lights_pair("lamp", -L * 0.42, 0.72, W * 0.5, root)
    # Side stripe decal
    for s in (-1, 1):
        box("stripe", (s * (W * 0.36 + 0.005), 0, 0.66), (0.01, L * 0.85, 0.08), stripeWhite, root, 0.005)
    curved_blade("blade", -L * 0.5 - 0.3, 0.3, bladeW, 0.62, paintRed if not pro else paintYellow, root)
    if pro:
        # Rear tiller with hydraulic arms
        for s in (-1, 1):
            box("tiller_arm", (s * 0.3, L * 0.5 + 0.25, 0.5), (0.07, 0.7, 0.07), steelDark, root, 0.01, (-0.4, 0, 0))
        box("tiller", (0, L * 0.5 + 0.65, 0.28), (bladeW * 0.92, 0.6, 0.22), paintDark, root, 0.03)
        cyl("tiller_drum", (0, L * 0.5 + 0.65, 0.28), 0.16, bladeW * 0.86, steel, root, (0, math.pi / 2, 0))
        box("tiller_flap", (0, L * 0.5 + 0.95, 0.16), (bladeW * 0.9, 0.05, 0.24), rubber, root, 0.01, (0.3, 0, 0))

def groomer_compact(root):
    groomer(root, 2.3, 1.35, 0.75, 1.7, paintBlue)

def groomer_modern(root):
    groomer(root, 2.9, 1.65, 0.9, 2.2, paintSilver)

def groomer_pro(root):
    groomer(root, 3.5, 2.05, 1.05, 2.8, paintYellow, pro=True)

builders = [build_machine0, sled_drag, groomer_compact, groomer_modern, groomer_pro]
for i, fn in enumerate(builders):
    coll = bpy.data.collections.new("machine_%d" % i)
    bpy.context.scene.collection.children.link(coll)
    root = bpy.data.objects.new("machine_%d_root" % i, None)
    coll.objects.link(root)
    root.location.x = i * 6.0
    before = set(bpy.data.objects)
    fn(root)
    for o in set(bpy.data.objects) - before:
        for c in list(o.users_collection):
            c.objects.unlink(o)
        coll.objects.link(o)

# Studio
ground = M("M_Ground", (0.82, 0.85, 0.9), 0.9)
box("ground", (12, 0, -0.06), (70, 50, 0.1), ground, None, 0)
world = bpy.data.worlds.new("World")
world.use_nodes = True
bg = next(n for n in world.node_tree.nodes if n.type == 'BACKGROUND')
bg.inputs["Color"].default_value = (0.65, 0.75, 0.9, 1)
bg.inputs["Strength"].default_value = 0.35
bpy.context.scene.world = world
bpy.ops.object.light_add(type='SUN', location=(6, -8, 14))
sun = bpy.context.object
sun.data.energy = 1.8
sun.rotation_euler = (0.6, -0.4, 0.3)
bpy.ops.object.light_add(type='AREA', location=(12, -6, 10))
area = bpy.context.object
area.data.energy = 700
area.data.size = 12
bpy.ops.object.camera_add(location=(12, -30, 15))
cam = bpy.context.object
cam.rotation_euler = (mathutils.Vector((12, 0.6, 0.6)) - cam.location).to_track_quat('-Z', 'Y').to_euler()
cam.data.lens = 32
scene = bpy.context.scene
scene.camera = cam
scene.render.engine = 'BLENDER_EEVEE'
scene.render.resolution_x = 1800
scene.render.resolution_y = 750
scene.render.resolution_percentage = 100
bpy.ops.wm.save_as_mainfile(filepath=OUT + "/machines.blend")

result = {"machines": 5, "objects": len(bpy.data.objects)}
