"""Run inside Blender with the resort scene open."""
import bpy
import mathutils


def cylinder_endpoints(obj):
    depth = max(v.co.z for v in obj.data.vertices) - min(v.co.z for v in obj.data.vertices)
    return (
        obj.matrix_world @ mathutils.Vector((0, 0, -depth / 2)),
        obj.matrix_world @ mathutils.Vector((0, 0, depth / 2)),
    )


sheaves = [o.matrix_world.translation.copy() for o in bpy.data.objects if o.name.startswith("shaiba_sheave")]
cables = [o for o in bpy.data.objects if o.name.startswith("shaiba_cable")]
assert len(sheaves) == 8, f"Expected 8 sheaves, got {len(sheaves)}"
assert len(cables) == 6, f"Expected 6 cable segments, got {len(cables)}"
for cable in cables:
    for endpoint in cylinder_endpoints(cable):
        distance = min((endpoint - sheave).length for sheave in sheaves)
        assert distance < 0.001, f"{cable.name}: endpoint misses sheave by {distance:.3f} m"

first_tower = bpy.data.objects["shaiba_tower"]
first_height = max(v.co.z for v in first_tower.data.vertices) - min(v.co.z for v in first_tower.data.vertices)
assert abs(first_height - 4.6) < 0.001, f"First tower should be 4.6 m, got {first_height:.3f} m"

def expected_cable_offset(y):
    if y <= 12:
        return 4.5
    if y < 32:
        return 4.5 + (y - 12) / 20 * 1.8
    return 6.3

sticks = [o for o in bpy.data.objects if o.name.startswith("shaiba_disk_stick")]
assert len(sticks) == 2, f"Expected 2 carrier sticks, got {len(sticks)}"
for stick in sticks:
    depth = max(v.co.z for v in stick.data.vertices) - min(v.co.z for v in stick.data.vertices)
    top_in_carrier_space = stick.location.z + depth / 2
    expected = expected_cable_offset(stick.parent.location.y)
    assert abs(top_in_carrier_space - expected) < 0.001, (
        f"{stick.name}: hanger ends at {top_in_carrier_space:.3f} m instead of cable height {expected:.3f} m"
    )

queue_rails = [o for o in bpy.data.objects if o.name.startswith("shaiba_queue_rail")]
assert len(queue_rails) == 6, f"Expected 6 queue and exit rails, got {len(queue_rails)}"

result = {"status": "ok", "connected_cable_endpoints": len(cables) * 2, "connected_carriers": len(sticks), "queue_rails": len(queue_rails)}
print(result)
