"""Run inside Blender with the resort scene open."""
import bpy
import mathutils

root = bpy.data.objects["shop_root"]
left = bpy.data.objects.get("hall_door_left")
right = bpy.data.objects.get("hall_door_right")
assert left is not None and right is not None, "Missing hall_door_left/right hinge groups"
assert left.type == right.type == "EMPTY", "Door hinges must be empty groups"
for hinge, x in ((left, -0.78), (right, 0.78)):
    assert hinge.parent == root, f"{hinge.name}: wrong parent"
    assert (hinge.location - mathutils.Vector((x, 3.1, 0))).length < 0.001, (
        f"{hinge.name}: wrong hinge pivot {tuple(hinge.location)}"
    )
    slabs = [o for o in hinge.children if o.name.startswith("hall_door_slab_")]
    assert len(slabs) == 1, f"{hinge.name}: expected one wooden slab"

assert bpy.data.objects.get("door") is not None, "Rear door must remain"
assert abs(bpy.data.objects["door"].location.x - 2.6) < 0.001, "Rear door moved"
assert bpy.data.objects.get("window") is None, "Old solid window still covers the entrance"
assert bpy.data.objects.get("sill") is None, "Old solid sill still crosses the entrance"

inverse = root.matrix_world.inverted()
checked = []
for obj in root.children_recursive:
    if not (obj.name.startswith("window") or obj.name.startswith("sill") or obj.name.startswith("mullion")):
        continue
    if obj.type != "MESH":
        continue
    for vertex in obj.data.vertices:
        p = inverse @ obj.matrix_world @ vertex.co
        in_passage = abs(p.x) < 0.779 and -0.001 < p.z < 2.149
        assert not in_passage, f"{obj.name}: geometry blocks doorway at {tuple(p)}"
    checked.append(obj.name)

result = {"status": "ok", "door_hinges": [left.name, right.name], "clear_facade_parts": checked}
print(result)
