"""Run inside Blender with the resort scene open, before GLB text conversion."""
import bpy
import math
from mathutils import Vector

result = {}
for prefix, root_name, title in (("rack", "rack_root", "ЛЫЖИ"), ("board", "board_rack_root", "СНОУБОРДЫ")):
    root = bpy.data.objects[root_name]
    assert root.get("labels_front") is True, f"{root_name}: missing labels_front marker"
    title_obj = bpy.data.objects[prefix + "_stock_title"]
    assert title_obj.type == "FONT" and title_obj.data.body == title
    assert math.isclose(title_obj.location.y, -0.075, abs_tol=0.0001)
    assert math.isclose(title_obj.data.size, 0.17, abs_tol=0.0001)
    normal = title_obj.rotation_euler.to_matrix() @ Vector((0, 0, 1))
    assert normal.y < -0.999, f"{title_obj.name}: text does not face GLB +Z"
    for i in range(1, 6):
        obj = bpy.data.objects[f"{prefix}_stock_{i}"]
        assert obj.type == "FONT" and obj.data.body == "0", f"{obj.name}: expected neutral stock template 0"
        assert math.isclose(obj.location.x, -0.8 + (i - 1) * 0.4, abs_tol=0.0001)
        assert math.isclose(obj.location.y, -0.075, abs_tol=0.0001)
        assert math.isclose(obj.data.size, 0.18, abs_tol=0.0001)
        normal = obj.rotation_euler.to_matrix() @ Vector((0, 0, 1))
        assert normal.y < -0.999, f"{obj.name}: wrong facing"
    result[prefix] = "title + five front-facing cell labels"
result["status"] = "ok"
print(result)
