# Пересборка машин после реалистичного апгрейда machine_0 (+ отвал blade*).
# Режим build:   blender --background --python rebuild_machine0.py -- build
#   Полный прогон build_machines.py, сохраняет machines.blend.
# Режим export:  blender --background machines.blend --python rebuild_machine0.py -- export
#   Экспортирует machine_0.glb и machine_1.glb с нейтрализованными корнями.
# Режим render:  blender --background machines.blend --python rebuild_machine0.py -- render
#   Кадры machine_0: отвал поднят / опущен (симуляция игрового pivota), плюс machine_1.
import bpy, math, os, sys
import mathutils

BASE = os.path.dirname(os.path.abspath(__file__))
os.environ["MACHINES_OUT"] = BASE

argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else ["build"]
mode = argv[0]

if mode == "build":
    src = open(os.path.join(BASE, "build_machines.py"), encoding="utf-8").read()
    exec(compile(src, "build_machines.py", "exec"), {})
    print("MACHINES_BUILD_DONE")

elif mode == "export":
    exported = []

    def clear_selection():
        for obj in list(bpy.context.selected_objects):
            obj.select_set(False)

    def export_machine(idx):
        coll = bpy.data.collections["machine_%d" % idx]
        root = coll.objects.get("machine_%d_root" % idx)
        old_loc = root.location.copy()
        root.location = (0, 0, 0)
        objects = [o for o in coll.all_objects]
        clear_selection()
        for o in objects:
            o.hide_viewport = False
            o.select_set(True)
        bpy.context.view_layer.objects.active = root
        path = os.path.join(BASE, "machine_%d.glb" % idx)
        bpy.ops.export_scene.gltf(
            filepath=path,
            export_format='GLB',
            use_selection=True,
            export_apply=True,
            export_animations=False,
            export_extras=True,
            use_visible=False,
            use_renderable=False,
        )
        root.location = old_loc
        clear_selection()
        exported.append({"file": "machine_%d.glb" % idx, "objects": len(objects),
                         "bytes": os.path.getsize(path)})

    # Все пять: фикс box() чинит съехавшие повёрнутые детали и на machine_2..4.
    for i in range(5):
        export_machine(i)
    print("MACHINES_EXPORT_DONE", exported)

elif mode == "render":
    scene = bpy.context.scene
    scene.render.engine = 'BLENDER_EEVEE'
    scene.render.resolution_x = 1400
    scene.render.resolution_y = 900
    scene.render.resolution_percentage = 100

    def aim(obj, target):
        obj.rotation_euler = (mathutils.Vector(target) - obj.location).to_track_quat('-Z', 'Y').to_euler()

    def shot(fname, loc, target, lens=50):
        data = bpy.data.cameras.new("cam_dbg")
        data.lens = lens
        cam = bpy.data.objects.new("cam_dbg", data)
        scene.collection.objects.link(cam)
        cam.location = loc
        aim(cam, target)
        scene.camera = cam
        scene.render.filepath = os.path.join(BASE, fname)
        bpy.ops.render.render(write_still=True)
        bpy.data.objects.remove(cam)
        print("RENDERED", fname)

    # machine_0: корни машин стоят с шагом 6 м по X
    shot("machine0_blade_up.png", (-2.9, -4.3, 2.3), (0, -0.4, 0.45), 52)

    # Симуляция игрового пивота: все blade* крутятся на -0.4 рад вокруг центра их bbox.
    coll0 = bpy.data.collections["machine_0"]
    parts = []
    for o in coll0.all_objects:
        if o.type != 'MESH':
            continue
        clean = o.name.split(".")[0]
        if clean == "blade" or clean.startswith("blade_"):
            parts.append(o)
    pts = []
    for o in parts:
        for corner in o.bound_box:
            pts.append(o.matrix_world @ mathutils.Vector(corner))
    cx = sum(p.x for p in pts) / len(pts)
    cy = sum(p.y for p in pts) / len(pts)
    cz = sum(p.z for p in pts) / len(pts)
    center = mathutils.Vector((cx, cy, cz))
    rot = mathutils.Matrix.Translation(center) @ mathutils.Matrix.Rotation(-0.4, 4, 'X') @ mathutils.Matrix.Translation(-center)
    for o in parts:
        o.matrix_world = rot @ o.matrix_world
    print("BLADE_ROTATED", len(parts), "parts around", tuple(round(v, 2) for v in center))
    shot("machine0_blade_down.png", (-2.9, -4.3, 2.3), (0, -0.4, 0.45), 52)

    # machine_1 унаследовал новый снегоход (красный, с волокушей, без отвала)
    shot("machine1_check.png", (6 - 2.9, -4.3, 2.3), (6, -0.2, 0.45), 52)
    print("MACHINES_RENDER_DONE")
