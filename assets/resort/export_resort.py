# Запускать внутри Blender после build_resort.py. Исходный .blend после экспорта не сохраняется.
import bpy
import os

OUT = os.environ.get("RESORT_OUT", "/Users/dimasova/Desktop/game let/letitsnow/assets/resort")
os.makedirs(OUT, exist_ok=True)
exported = []


def clear_selection():
    for obj in list(bpy.context.selected_objects):
        obj.select_set(False)


def restore_selection(selected, active):
    clear_selection()
    for obj in selected:
        if obj.name in bpy.data.objects:
            obj.select_set(True)
    if active and active.name in bpy.data.objects:
        bpy.context.view_layer.objects.active = active


def export_named(objects, filename):
    assert objects and len(objects) <= 80, (filename, len(objects))
    path = os.path.join(OUT, filename)
    old_selection = list(bpy.context.selected_objects)
    old_active = bpy.context.view_layer.objects.active
    old_hidden = {obj.name: obj.hide_viewport for obj in objects}
    for obj in objects:
        obj.hide_viewport = False
    clear_selection()
    for obj in objects:
        obj.select_set(True)
    bpy.context.view_layer.objects.active = objects[0]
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
    for obj in objects:
        obj.hide_viewport = old_hidden[obj.name]
    restore_selection(old_selection, old_active)
    size = os.path.getsize(path)
    assert size > 20, path
    exported.append({"file": filename, "objects": len(objects), "bytes": size})


def export_collection(coll_name, filename, neutral=True, temporarily_link=False):
    coll = bpy.data.collections[coll_name]
    if temporarily_link and coll.name not in bpy.context.scene.collection.children:
        bpy.context.scene.collection.children.link(coll)
    # Скрытые библиотечные коллекции временно показываем: иначе GLB будет пустым.
    old_coll_flags = (coll.hide_viewport, coll.hide_render)
    coll.hide_viewport = False
    coll.hide_render = False
    root = coll.objects.get(coll_name + "_root")
    old_transform = None
    if root and neutral:
        old_transform = (root.location.copy(), root.rotation_euler.copy(), root.scale.copy())
        root.location = (0, 0, 0)
        root.rotation_euler = (0, 0, 0)
        root.scale = (1, 1, 1)
    # glTF работает с мешами; вывески конвертируем только в памяти, без сохранения .blend.
    for obj in list(coll.all_objects):
        if obj.type in {'FONT', 'CURVE'}:
            clear_selection()
            obj.hide_viewport = False
            obj.select_set(True)
            bpy.context.view_layer.objects.active = obj
            bpy.ops.object.convert(target='MESH')
    objects = list(coll.all_objects)
    export_named(objects, filename)
    assert os.path.getsize(os.path.join(OUT, filename)) > 132, (filename, "empty GLB")
    if root and old_transform:
        root.location = old_transform[0]
        root.rotation_euler = old_transform[1]
        root.scale = old_transform[2]
    coll.hide_viewport, coll.hide_render = old_coll_flags
    if temporarily_link and coll.name in bpy.context.scene.collection.children:
        bpy.context.scene.collection.children.unlink(coll)


for coll_name, filename in [
    ("ski", "ski.glb"),
    ("snowboard", "snowboard.glb"),
    ("character", "character.glb"),
    ("shop", "shop.glb"),
    ("garage", "garage.glb"),
    ("rack", "rack_five_colors.glb"),
    ("board_rack", "snowboard_rack.glb"),
    ("order_table", "order_table.glb"),
    ("delivery_box", "delivery_box.glb"),
    ("rest_room", "rest_room.glb"),
    ("lift_shaiba", "lift_shaiba.glb"),
    ("lift_shaiba_line", "lift_shaiba_line.glb"),
    ("lift_shvabra", "lift_shvabra.glb"),
    ("lift_chairs", "lift_chairs.glb"),
    ("lift_gondola", "lift_gondola.glb"),
]:
    export_collection(coll_name, filename)

# Отдельные ассеты для Cursor: коллекции скрыты в сцене, но экспортируются как есть.
for coll_name, filename in [
    ("bed", "bed.glb"),
    ("computer_desk", "computer_desk.glb"),
    ("award_cabinet", "award_cabinet.glb"),
]:
    export_collection(coll_name, filename)

for i in range(3):
    export_collection("pine_%d" % i, "pine_%d.glb" % i, neutral=False, temporarily_link=True)

line_root = bpy.data.objects["lift_line"]
export_named([line_root] + list(line_root.children_recursive), "lift_line.glb")

for names, filename in [
    (["terrain"], "terrain.glb"),
    (["groom_strip"], "groom_strip.glb"),
    (["slope_groomed_full"], "slope_groomed_full.glb"),
    (["completion_glow"], "completion_glow.glb"),
]:
    export_named([bpy.data.objects[name] for name in names], filename)

export_named(list(bpy.data.collections["mountain_range"].all_objects), "mountain_range.glb")

result = {"exports": exported, "count": len(exported)}
