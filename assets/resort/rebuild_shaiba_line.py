# Пересборка линии шайбы после правки перил выхода (2026-11-30).
# Режим build:   blender --background --python rebuild_shaiba_line.py -- build
#   Полный прогон build_resort.py, сохраняет resort.blend.
# Режим export:  blender --background resort.blend --python rebuild_shaiba_line.py -- export
#   Экспортирует только lift_shaiba_line.glb (функции из export_resort.py)
#   и снимает контрольный кадр верхней станции сверху, взгляд вниз по склону.
import bpy, math, os, sys

import mathutils

BASE = os.path.dirname(os.path.abspath(__file__))
os.environ["RESORT_OUT"] = BASE

argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else ["build"]
mode = argv[0]

if mode == "build":
    src = open(os.path.join(BASE, "build_resort.py"), encoding="utf-8").read()
    exec(compile(src, "build_resort.py", "exec"), {})
    print("SHAIBA_BUILD_DONE")

elif mode == "export":
    # Только определения функций из export_resort.py, без полного цикла экспорта.
    src = open(os.path.join(BASE, "export_resort.py"), encoding="utf-8").read()
    head = src.split("for coll_name, filename in [", 1)[0]
    g = {}
    exec(compile(head, "export_resort.py", "exec"), g)
    g["export_collection"]("lift_shaiba_line", "lift_shaiba_line.glb")
    print("SHAIBA_EXPORT_DONE", g["exported"])

    # Контрольный кадр: верхняя станция сверху, коридор выхода вниз по склону.
    scene = bpy.context.scene
    scene.render.engine = 'BLENDER_EEVEE'
    scene.render.resolution_x = 1600
    scene.render.resolution_y = 1000
    scene.render.resolution_percentage = 100

    # Высоту снега берём лучом вниз. Выше рельефа висят объёмы (дымка и пр.),
    # поэтому луч начинаем с 25 м: вершина склона около +14 м, опоры до ~19 м.
    def snow_z(x, y):
        dg = bpy.context.evaluated_depsgraph_get()
        hit, loc, *_ = scene.ray_cast(dg, mathutils.Vector((x, y, 25)),
                                      mathutils.Vector((0, 0, -1)))
        return loc.z if hit else 0.0

    # У камеры сверху объём дымки и дальние холмы дают тёмные кромки — прячем.
    for name in ("haze", "distant_hills"):
        obj = bpy.data.objects.get(name)
        if obj:
            obj.hide_render = True

    cam_data = bpy.data.cameras.new("cam_lift_exit")
    cam_data.lens = 32
    cam = bpy.data.objects.new("cam_lift_exit", cam_data)
    scene.collection.objects.link(cam)
    cam.location = (16.5, 75.5, snow_z(16.5, 75.5) + 5.0)
    target = mathutils.Vector((16.2, 63, snow_z(16.2, 63)))
    cam.rotation_euler = (target - cam.location).to_track_quat('-Z', 'Y').to_euler()
    scene.camera = cam
    scene.render.filepath = os.path.join(BASE, "lift_exit_top.png")
    bpy.ops.render.render(write_still=True)
    print("SHAIBA_FRAME_DONE")
