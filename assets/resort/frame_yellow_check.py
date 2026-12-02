# Контрольный кадр: выход шайбы + временная жёлтая пунктирная полоса (как в
# world3d.js по opts.guide). Сцену НЕ сохраняем, GLB не экспортируем.
# Запуск: blender --background resort.blend --python frame_yellow_check.py
import bpy, math, os, mathutils

BASE = os.path.dirname(os.path.abspath(__file__))
scene = bpy.context.scene
scene.render.engine = 'BLENDER_EEVEE'
scene.render.resolution_x = 1600
scene.render.resolution_y = 1000
scene.render.resolution_percentage = 100

for name in ("haze", "distant_hills"):
    obj = bpy.data.objects.get(name)
    if obj:
        obj.hide_render = True

def snow_z(x, y):
    dg = bpy.context.evaluated_depsgraph_get()
    hit, loc, *_ = scene.ray_cast(dg, mathutils.Vector((x, y, 25)),
                                  mathutils.Vector((0, 0, -1)))
    return loc.z if hit else 0.0

# Временная жёлтая пунктирная цель: те же параметры, что рисует world3d.js —
# штрихи 2.2 м с промежутками 1.6 м вдоль полосы, ширина x0…x1, вершины по снегу.
# Мир x 14.4…17.4, z -93…-19  =>  Blender y 4…78 (y = -z - 15). Низ катания
# обрезан по снегу от 0.45 м: мир z -52 => Blender y 37.
mat = bpy.data.materials.new("M_GuideTmp")
mat.use_nodes = True
b = next(n for n in mat.node_tree.nodes if n.type == 'BSDF_PRINCIPLED')
b.inputs["Base Color"].default_value = (1.0, 0.75, 0.05, 1)
b.inputs["Emission Color"].default_value = (1.0, 0.75, 0.05, 1)
b.inputs["Emission Strength"].default_value = 1.2
b.inputs["Roughness"].default_value = 0.6

tmp = []
y = 37.0
while y + 2.2 <= 78.0:
    for x in (14.4, 17.4):
        z0 = snow_z(x, y) + 0.06
        z1 = snow_z(x, y + 2.2) + 0.06
        p0 = mathutils.Vector((x, y, z0))
        p1 = mathutils.Vector((x, y + 2.2, z1))
        d = p1 - p0
        bpy.ops.mesh.primitive_cylinder_add(radius=0.09, depth=d.length,
                                            location=(p0 + p1) / 2,
                                            rotation=d.to_track_quat('Z', 'Y').to_euler())
        o = bpy.context.object
        o.name = "guide_tmp"
        o.data.materials.append(mat)
        tmp.append(o)
    y += 2.2 + 1.6

cam_data = bpy.data.cameras.new("cam_guide_check")
cam_data.lens = 32
cam = bpy.data.objects.new("cam_guide_check", cam_data)
scene.collection.objects.link(cam)
cam.location = (16.5, 75.5, snow_z(16.5, 75.5) + 5.0)
target = mathutils.Vector((16.2, 63, snow_z(16.2, 63)))
cam.rotation_euler = (target - cam.location).to_track_quat('-Z', 'Y').to_euler()
scene.camera = cam
scene.render.filepath = os.path.join(BASE, "lift_exit_yellow.png")
bpy.ops.render.render(write_still=True)
print("YELLOW_CHECK_DONE")
