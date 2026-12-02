"""Финал: interior.png (прилавок) + бонусный кадр зала со стойками лицом."""
import bpy, mathutils, os

OUT = os.path.dirname(os.path.abspath(__file__))
scene = bpy.context.scene
scene.render.engine = 'BLENDER_EEVEE'
scene.render.resolution_x = 1800
scene.render.resolution_y = 1000
scene.render.resolution_percentage = 100

def aim(obj, target):
    obj.rotation_euler = (mathutils.Vector(target) - obj.location).to_track_quat('-Z', 'Y').to_euler()

def shot(fname, loc, target, lens=24):
    data = bpy.data.cameras.new("cam_int_f")
    data.lens = lens
    cam = bpy.data.objects.new("cam_int_f", data)
    scene.collection.objects.link(cam)
    cam.location = loc
    aim(cam, target)
    scene.camera = cam
    scene.render.filepath = os.path.join(OUT, fname)
    bpy.ops.render.render(write_still=True)
    print("RENDERED", fname)
    bpy.data.objects.remove(cam)

# Финальный interior.png: прилавок с кассой главным планом (как try_6)
shot("interior.png", (-1.9, -10.3, 1.78), (1.1, -7.55, 0.9), 26)
# Бонус: вид из-за прилавка в зал — стойки со снаряжением лицом
shot("interior_hall.png", (1.8, -7.05, 1.75), (-1.8, -10.6, 1.0), 24)
print("FINAL_DONE")
