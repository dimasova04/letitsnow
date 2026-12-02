# Пересборка персонажа после детализации (2026-11-30).
# Режим build:   blender --background --python rebuild_character.py -- build
#   Полный прогон build_resort.py, сохраняет resort.blend.
# Режим export:  blender --background resort.blend --python rebuild_character.py -- export
#   Экспортирует только character.glb и снимает контрольный крупный план.
import bpy, math, os, sys
import mathutils

BASE = os.path.dirname(os.path.abspath(__file__))
os.environ["RESORT_OUT"] = BASE

argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else ["build"]
mode = argv[0]

if mode == "build":
    src = open(os.path.join(BASE, "build_resort.py"), encoding="utf-8").read()
    exec(compile(src, "build_resort.py", "exec"), {})
    print("CHAR_BUILD_DONE")

elif mode == "export":
    src = open(os.path.join(BASE, "export_resort.py"), encoding="utf-8").read()
    head = src.split("for coll_name, filename in [", 1)[0]
    g = {}
    exec(compile(head, "export_resort.py", "exec"), g)
    g["export_collection"]("character", "character.glb")
    print("CHAR_EXPORT_DONE", g["exported"])

    # Контрольный кадр: фигурка стоит у магазина в (2.0, -13.5, 0), повёрнута на pi.
    scene = bpy.context.scene
    scene.render.engine = 'BLENDER_EEVEE'
    scene.render.resolution_x = 1200
    scene.render.resolution_y = 1200
    scene.render.resolution_percentage = 100

    def aim(obj, target):
        obj.rotation_euler = (mathutils.Vector(target) - obj.location).to_track_quat('-Z', 'Y').to_euler()

    cam_data = bpy.data.cameras.new("cam_char")
    cam_data.lens = 50
    cam = bpy.data.objects.new("cam_char", cam_data)
    scene.collection.objects.link(cam)
    cam.location = (2.0 + 1.7, -13.5 - 2.4, 1.45)
    aim(cam, (2.0, -13.5, 0.9))
    scene.camera = cam
    scene.render.filepath = os.path.join(BASE, "character.png")
    bpy.ops.render.render(write_still=True)
    print("CHAR_FRAME_DONE")
    bpy.data.objects.remove(cam)
