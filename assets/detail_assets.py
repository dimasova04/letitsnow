"""Refine the approved Blender scenes and export only the affected game models.

Run Blender in background with resort.blend or machines.blend open:
  --python assets/detail_assets.py -- resort <output-directory>
  --python assets/detail_assets.py -- pines <output-directory>
  --python assets/detail_assets.py -- machines <output-directory>
"""

import math
import sys
from pathlib import Path

import bpy
from mathutils import Matrix, Vector

TAU = math.tau
VERSION_KEY = "let_it_snow_asset_detail"
VERSION = 1
PINE_VERSION_KEY = "let_it_snow_pine_detail"
PINE_VERSION = 2


def material(name, color, roughness, metallic=0):
    mat = bpy.data.materials.get(name) or bpy.data.materials.new(name)
    mat.use_nodes = True
    shader = mat.node_tree.nodes.get("Principled BSDF")
    shader.inputs["Base Color"].default_value = (*color, 1)
    shader.inputs["Roughness"].default_value = roughness
    shader.inputs["Metallic"].default_value = metallic
    return mat


def smooth_between(a, b, t):
    t = min(1.0, max(0.0, (t - a) / (b - a)))
    return t * t * (3 - 2 * t)


def sampled(keys, subdivisions):
    """Sample each segment of a profile with cubic tangents through the control points."""
    for i, (start, end) in enumerate(zip(keys, keys[1:])):
        prev = keys[max(0, i - 1)]
        after = keys[min(len(keys) - 1, i + 2)]
        for step in range(subdivisions):
            t = step / subdivisions
            t2, t3 = t * t, t * t * t
            yield tuple(
                0.5 * ((2 * b) + (-a + c) * t + (2*a - 5*b + 4*c - d) * t2
                       + (-a + 3*b - 3*c + d) * t3)
                for a, b, c, d in zip(prev, start, end, after)
            )
    yield keys[-1]


class Mesh:
    def __init__(self):
        self.vertices = []
        self.faces = []
        self.material_ids = []
        self.smooth = []

    def face(self, indices, material_id=0, smooth=True):
        self.faces.append(indices)
        self.material_ids.append(material_id)
        self.smooth.append(smooth)

    def loops(self, rings, segments, material_id=0, caps=True):
        start = len(self.vertices)
        self.vertices.extend(v for ring in rings for v in ring)
        if caps:
            self.face(tuple(range(start + segments - 1, start - 1, -1)), material_id, False)
        for row in range(len(rings) - 1):
            base = start + row * segments
            for col in range(segments):
                a, b = base + col, base + (col + 1) % segments
                self.face((a, b, b + segments, a + segments), material_id)
        if caps:
            last = start + (len(rings) - 1) * segments
            self.face(tuple(range(last, last + segments)), material_id, False)

    def body(self, profile, segments=32, subdivisions=3, material_id=0):
        rings = [
            [(x + rx * math.cos(a * TAU / segments), y + ry * math.sin(a * TAU / segments), z)
             for a in range(segments)]
            for z, x, y, rx, ry in sampled(profile, subdivisions)
        ]
        self.loops(rings, segments, material_id)

    def tube(self, points, radius, sides=8, material_id=0):
        points = [Vector(p) for p in points]
        rings = []
        for i, point in enumerate(points):
            tangent = (points[min(i + 1, len(points) - 1)] - points[max(0, i - 1)]).normalized()
            up = Vector((0, 0, 1)) if abs(tangent.z) < 0.95 else Vector((0, 1, 0))
            normal = tangent.cross(up).normalized()
            binormal = tangent.cross(normal)
            rings.append([point + radius * (math.cos(a * TAU / sides) * normal +
                                             math.sin(a * TAU / sides) * binormal)
                          for a in range(sides)])
        self.loops(rings, sides, material_id)

    def box(self, center, size, material_id=0):
        x, y, z = center
        dx, dy, dz = (d / 2 for d in size)
        v = len(self.vertices)
        self.vertices.extend([(x + i*dx, y + j*dy, z + k*dz)
                              for k in (-1, 1) for i, j in ((-1,-1),(1,-1),(1,1),(-1,1))])
        for indices in [(3,2,1,0),(0,1,5,4),(1,2,6,5),(2,3,7,6),(3,0,4,7),(4,5,6,7)]:
            self.face(tuple(v + i for i in indices), material_id, False)

    def store(self, obj, materials, transform=None):
        data = bpy.data.meshes.new(obj.name + "_detail")
        vertices = self.vertices if transform is None else [transform @ Vector(v) for v in self.vertices]
        data.from_pydata(vertices, [], self.faces)
        for mat in materials:
            data.materials.append(mat)
        for face, mat_id, smooth in zip(data.polygons, self.material_ids, self.smooth):
            face.material_index = mat_id
            face.use_smooth = smooth
        data.validate()
        data.update()
        assign_mesh(obj, data)
        return obj


def assign_mesh(obj, data):
    previous = obj.data
    obj.data = data
    obj.modifiers.clear()
    if previous is not None and previous != data and not previous.users:
        bpy.data.meshes.remove(previous)


def add_mesh(collection, parent, name, geometry, materials):
    obj = bpy.data.objects.new(name, bpy.data.meshes.new(name))
    collection.objects.link(obj)
    obj.parent = parent
    return geometry.store(obj, materials)


def overwrite_in_parent(obj, geometry, materials=None):
    if materials is None:
        materials = list(obj.data.materials)
    return geometry.store(obj, materials, obj.matrix_basis.inverted())


def soften_edges(obj, width, segments=3):
    edge = obj.modifiers.new("Rounded edges", "BEVEL")
    edge.width = width
    edge.segments = segments
    edge.limit_method = "ANGLE"
    return edge


def character():
    collection = bpy.data.collections["character"]
    root = collection.objects["character_root"]
    fabric = material("M_Suit", (0.55, 0.125, 0.038), 0.78)
    trim = bpy.data.materials["M_SuitTrim"]
    pants = bpy.data.materials["M_Pants"]
    shell = bpy.data.materials["M_Helmet"]
    hardware = material("M_ColdWeatherHardware", (0.25, 0.29, 0.33), 0.40, 0.55)
    gaiter = material("M_WinterGaiter", (0.070, 0.085, 0.11), 0.89)
    reflect = material("M_ReflectivePiping", (0.49, 0.59, 0.64), 0.45, 0.32)

    jacket_profile = [
        (0.825, 0, 0.010, 0.157, 0.111), (0.864, 0, 0.006, 0.180, 0.137),
        (0.929, 0, 0.002, 0.185, 0.142), (1.027, 0, 0.011, 0.165, 0.131),
        (1.137, 0, 0.008, 0.176, 0.143), (1.246, 0, 0.008, 0.192, 0.152),
        (1.327, 0, 0.011, 0.210, 0.147), (1.394, 0, 0.016, 0.184, 0.123),
        (1.430, 0, 0.015, 0.112, 0.091), (1.445, 0, 0.012, 0.084, 0.072),
    ]
    jacket = Mesh()
    jacket.body(jacket_profile, 44)
    overwrite_in_parent(collection.objects["torso"], jacket, [fabric])

    def front_of_jacket(x, z):
        for row, following in zip(jacket_rows, jacket_rows[1:]):
            if row[0] <= z <= following[0]:
                t = (z - row[0]) / (following[0] - row[0])
                x_center, y_center, rx, ry = (a + (b - a) * t for a, b in zip(row[1:], following[1:]))
                at_x = min(1.0, abs(x - x_center) / rx)
                return (x, y_center - ry * math.sqrt(1 - at_x*at_x) - 0.003, z)
        raise ValueError(f"Outside the jacket profile: {x}, {z}")

    jacket_rows = list(sampled(jacket_profile, 3))

    collar = Mesh()
    collar.body([
        (1.405, 0, 0.017, 0.118, 0.105), (1.421, 0, 0.011, 0.114, 0.098),
        (1.462, 0, 0.005, 0.099, 0.092), (1.474, 0, 0.001, 0.094, 0.088),
    ], 40)
    overwrite_in_parent(collection.objects["collar"], collar)

    hem = Mesh()
    hem.body([
        (0.832, 0, 0.009, 0.158, 0.115), (0.845, 0, 0.007, 0.179, 0.134),
        (0.865, 0, 0.006, 0.184, 0.140), (0.878, 0, 0.006, 0.182, 0.141),
    ], 40)
    overwrite_in_parent(collection.objects["hem"], hem)

    jacket_details = Mesh()
    zip_points = [front_of_jacket(0, 0.854 + 0.567 * i / 27) for i in range(28)]
    zip_points.extend([(0,-0.084,1.437), (0,-0.090,1.473)])
    jacket_details.tube(zip_points, 0.005, 8)
    jacket_details.box((0.006, -0.096, 1.459), (0.012, 0.010, 0.024), 1)
    for side in (-1, 1):
        for z in (0.956, 1.195):
            jacket_details.tube([front_of_jacket(side * (0.059 + 0.073*i/7), z + 0.068*i/7)
                                 for i in range(8)], 0.0048, 8)
            x, y, z_handle = front_of_jacket(side * 0.094, z + 0.035)
            jacket_details.box((x, y - 0.006, z_handle), (0.011, 0.009, 0.021), 1)
        jacket_details.tube([(side * 0.072, -0.102, 1.386),
                             (side * 0.124, -0.118, 1.372),
                             (side * 0.182, -0.071, 1.379),
                             (side * 0.199, 0.017, 1.386),
                             (side * 0.176, 0.091, 1.389)], 0.006, 8, 2)
        harness = [(side*0.108, 0.178, 1.254), (side*0.115, 0.113, 1.369), (side*0.105, 0.022, 1.414)]
        harness.extend(front_of_jacket(side * (0.103 + 0.022*i/10), 1.396 - 0.166*i/10)
                       for i in range(11))
        jacket_details.tube(harness, 0.011, 8)
    overwrite_in_parent(collection.objects["zipper"], jacket_details, [trim, hardware, reflect])
    for obj in [o for o in collection.objects if o.name.startswith("backpack_strap")]:
        bpy.data.objects.remove(obj, do_unlink=True)

    for side, suffix in ((-1, ""), (1, ".001")):
        arm = Mesh()
        arm.body([
            (0.713, side*0.273, -0.004, 0.047, 0.043), (0.752, side*0.271, -0.007, 0.052, 0.049),
            (0.825, side*0.268, -0.010, 0.055, 0.052), (0.939, side*0.263, 0.004, 0.063, 0.057),
            (1.055, side*0.253, 0.014, 0.061, 0.060), (1.155, side*0.246, 0.006, 0.070, 0.064),
            (1.272, side*0.237, 0.007, 0.079, 0.072), (1.352, side*0.222, 0.012, 0.078, 0.072),
            (1.402, side*0.203, 0.015, 0.054, 0.056), (1.414, side*0.200, 0.017, 0.029, 0.031),
        ], 36)
        arm_obj = overwrite_in_parent(collection.objects["arm" + suffix], arm, [fabric])
        cuff = Mesh()
        cuff.body([
            (0.707, side*0.273, -0.006, 0.046, 0.044), (0.724, side*0.272, -0.006, 0.051, 0.047),
            (0.743, side*0.272, -0.006, 0.052, 0.049),
        ], 28)
        cuff.tube([(side*0.302, -0.039, 0.943), (side*0.315, -0.017, 0.971),
                   (side*0.319, 0.014, 0.990), (side*0.307, 0.049, 1.007)], 0.005, 8, 1)
        # Sleeve hardware is a child so it follows the existing drive pose.
        cuff_obj = add_mesh(collection, arm_obj, "sleeve_cuff" + suffix, cuff, [trim, reflect])
        cuff_obj.data.transform(arm_obj.matrix_basis.inverted())

        leg = Mesh()
        leg.body([
            (0.105, side*0.100, 0.005, 0.059, 0.064), (0.156, side*0.100, 0.014, 0.065, 0.065),
            (0.220, side*0.103, 0.011, 0.071, 0.071), (0.354, side*0.108, 0.012, 0.073, 0.075),
            (0.465, side*0.109, -0.008, 0.080, 0.080), (0.530, side*0.105, -0.010, 0.082, 0.073),
            (0.650, side*0.102, 0.008, 0.085, 0.082), (0.753, side*0.098, 0.011, 0.090, 0.091),
            (0.832, side*0.092, 0.014, 0.093, 0.095), (0.862, side*0.091, 0.013, 0.080, 0.084),
        ], 36)
        leg_obj = overwrite_in_parent(collection.objects["leg" + suffix], leg, [pants])
        seam = Mesh()
        seam.tube([(side*0.158, 0.028, 0.154), (side*0.176, 0.031, 0.330),
                   (side*0.180, 0.028, 0.474), (side*0.186, 0.025, 0.641),
                   (side*0.185, 0.023, 0.789)], 0.004, 8)
        side_seam = add_mesh(collection, leg_obj, "trouser_seam" + suffix, seam, [trim])
        side_seam.data.transform(leg_obj.matrix_basis.inverted())

        boot = collection.objects["boot" + suffix]
        boot_shape = Mesh()
        boot_shape.body([
            (0.004, side*0.100, -0.054, 0.060, 0.129), (0.020, side*0.100, -0.056, 0.068, 0.140),
            (0.046, side*0.100, -0.053, 0.069, 0.136), (0.073, side*0.100, -0.045, 0.066, 0.128),
            (0.099, side*0.100, -0.023, 0.063, 0.106), (0.128, side*0.100, -0.008, 0.062, 0.068),
            (0.157, side*0.100, -0.001, 0.062, 0.062), (0.175, side*0.100, 0.003, 0.057, 0.054),
        ], 36)
        overwrite_in_parent(boot, boot_shape)
        buckles = Mesh()
        for z, y in ((0.085, -0.130), (0.116, -0.074), (0.155, -0.045)):
            buckles.box((side*0.102, y, z), (0.086, 0.018, 0.012))
            buckles.box((side*0.141, y - 0.001, z + 0.003), (0.020, 0.026, 0.014), 1)
        for y in (-0.160, -0.117, -0.074, -0.031, 0.012, 0.055):
            width = 0.122 * math.sqrt(1 - ((y + 0.054) / 0.136)**2)
            buckles.box((side*0.100, y, 0.008), (width, 0.017, 0.016))
        hardware_obj = add_mesh(collection, boot, "boot_hardware" + suffix, buckles, [trim, hardware])
        hardware_obj.data.transform(boot.matrix_basis.inverted())
        soften_edges(hardware_obj, 0.002)

    face_cover = Mesh()
    face_cover.body([
        (1.414, 0, -0.018, 0.076, 0.074), (1.435, 0, -0.029, 0.092, 0.078),
        (1.465, 0, -0.028, 0.104, 0.082), (1.487, 0, -0.025, 0.106, 0.086),
    ], 40)
    add_mesh(collection, root, "face_cover", face_cover, [gaiter])
    helmet = Mesh()
    helmet.body([
        (1.498, 0, 0.011, 0.104, 0.103), (1.531, 0, 0.009, 0.127, 0.126),
        (1.583, 0, 0.012, 0.135, 0.128), (1.635, 0, 0.019, 0.123, 0.113),
        (1.673, 0, 0.026, 0.087, 0.081), (1.694, 0, 0.028, 0.048, 0.052),
        (1.700, 0, 0.026, 0.005, 0.006),
    ], 48)
    overwrite_in_parent(collection.objects["helmet"], helmet, [shell])

    visor = Mesh()
    lens = material("M_GoggleLens", (0.06, 0.24, 0.32), 0.22, 0.46)
    shader = lens.node_tree.nodes.get("Principled BSDF")
    shader.inputs["Coat Weight"].default_value = 0.42
    shader.inputs["Coat Roughness"].default_value = 0.14
    rings = []
    for fraction, bulge in ((0.08,-0.009), (0.36,-0.008), (0.67,-0.005), (0.94,0.0), (1.0,0.006)):
        ring = []
        for step in range(48):
            a = step * TAU / 48
            x = 0.112 * fraction * math.copysign(abs(math.cos(a)) ** 0.72, math.cos(a))
            z = 1.545 + 0.042 * fraction * math.copysign(abs(math.sin(a)) ** 0.80, math.sin(a))
            z += 0.009 * (1 - abs(x) / 0.112) * max(0.0, -math.sin(a))
            ring.append((x, -0.147 + 0.047 * (x / 0.112) ** 2 + bulge, z))
        rings.append(ring)
    visor.loops(rings, 48, caps=False)
    # Reversed winding gives the lens outward normals toward -Y.
    visor.faces = [tuple(reversed(f)) for f in visor.faces]
    visor.face(tuple(range(48)), 0)
    overwrite_in_parent(collection.objects["goggles"], visor, [lens])

    visor_trim = Mesh()
    visor_trim.tube(rings[-1] + [rings[-1][0]], 0.006, 8)
    visor_trim.tube([(-0.109,-0.085,1.550), (-0.133,-0.041,1.553), (-0.135,0.019,1.556),
                     (-0.108,0.09,1.560), (0,0.134,1.560), (0.108,0.09,1.560),
                     (0.135,0.019,1.556), (0.133,-0.041,1.553), (0.109,-0.085,1.550)], 0.008, 10)
    overwrite_in_parent(collection.objects["goggle_strap"], visor_trim, [trim])
    vents = Mesh()
    for x in (-0.045, -0.016, 0.016, 0.045):
        vents.tube([(x, -0.099, 1.639), (x, -0.087, 1.655), (x, -0.073, 1.668)], 0.0045, 8)
    add_mesh(collection, root, "helmet_vents", vents, [trim])


def runner(length, width, board=False, motor=False):
    """Double-surface profile with sidecut, steel edges, camber and rockered tips."""
    mesh = Mesh()
    stations = 52 if board else 44
    cross = (-1.0, -0.86, -0.69, -0.16, 0.02, 0.13, 0.71, 0.88, 1.0)
    count = len(cross)
    for lower in (False, True):
        for i in range(stations + 1):
            t = i / stations
            outline = (0.78 + 0.22 * abs(2*t - 1) ** 1.45)
            end = min(t, 1 - t)
            if motor:
                round_end = smooth_between(-0.025, 0.065, end) ** 0.4
                lift = 0.087 * (1 - smooth_between(0.0, 0.20, t)) + 0.014 * t ** 9
            else:
                round_end = smooth_between(-0.012, 0.112 if board else 0.085, end) ** 0.42
                tail = (0.072 if board else 0.029) * (1 - smooth_between(0.0, 0.22, t))
                tip = (0.080 if board else 0.112) * smooth_between(0.78, 1.0, t)
                lift = tail + tip + 0.007 * math.sin(math.pi * t) ** 2
            y = length * (t - 0.5)
            for x in cross:
                crown = (0.0025 if board else 0.0035) * (1 - x*x)
                z = lift - (0.012 if lower else 0.0) + (0 if lower else crown)
                mesh.vertices.append((x * width * outline * round_end / 2, y, z))
    bottom = (stations + 1) * count
    for i in range(stations):
        t = i / stations
        for j in range(count - 1):
            a = i * count + j
            face = (a, a + 1, a + count + 1, a + count)
            stripe = (j == 2 and 0.61 < t < 0.88) or (j == 5 and 0.10 < t < 0.37)
            mesh.face(face, 3 if stripe else 0)
            mesh.face(tuple(bottom + x for x in reversed(face)), 2)
        a = i * count
        b = a + count - 1
        mesh.face((a, a + count, bottom + a + count, bottom + a), 1)
        mesh.face((b, bottom + b, bottom + b + count, b + count), 1)
    for j in range(count - 1):
        a = stations * count + j
        mesh.face((j, bottom + j, bottom + j + 1, j + 1), 1)
        mesh.face((a, a + 1, bottom + a + 1, bottom + a), 1)
    return mesh


def equipment():
    equipment_colors = {
        "M_Ski_Red": (0.54, 0.046, 0.078), "M_Ski_Blue": (0.048, 0.178, 0.57),
        "M_Ski_Green": (0.064, 0.38, 0.18), "M_Ski_Gold": (0.73, 0.42, 0.060),
        "M_Ski_Pink": (0.72, 0.215, 0.46), "M_Board": (0.080, 0.138, 0.228),
    }
    for name, color in equipment_colors.items():
        material(name, color, 0.34, 0.06)
    edge = bpy.data.materials["M_SkiEdge"]
    binding = bpy.data.materials["M_SkiBinding"]
    sole = material("M_SinteredBase", (0.026, 0.040, 0.058), 0.60)
    accent = material("M_EquipmentAccent", (0.70, 0.78, 0.79), 0.42, 0.16)
    aluminum = material("M_BindingHardware", (0.30, 0.37, 0.43), 0.35, 0.63)
    cushion = material("M_BindingCushion", (0.068, 0.094, 0.114), 0.84)

    skis = runner(1.6, 0.112)
    boards = runner(1.45, 0.288, board=True)
    ski_binding = Mesh()
    ski_binding.box((0, 0.018, -0.020), (0.070, 0.300, 0.014), 0)
    ski_binding.box((0, 0.126, 0.004), (0.078, 0.069, 0.052), 0)
    ski_binding.box((0, -0.087, 0.004), (0.078, 0.069, 0.054), 0)
    ski_binding.box((0, -0.111, 0.035), (0.035, 0.032, 0.020), 1)
    ski_binding.box((0, 0.143, 0.026), (0.042, 0.025, 0.015), 1)
    for side in (-1, 1):
        ski_binding.tube([(0.026*side, 0.013, -0.009), (0.042*side, 0.011, -0.009),
                          (0.046*side, -0.010, -0.021)], 0.0040, material_id=1)
        ski_binding.box((side * 0.024, -0.055, -0.004), (0.018, 0.048, 0.016), 2)
        ski_binding.box((side * 0.029, 0.096, 0.014), (0.017, 0.030, 0.025), 2)
    board_binding = Mesh()
    board_binding.box((0, 0, -0.020), (0.219, 0.126, 0.022), 0)
    board_binding.box((0, 0.004, -0.004), (0.180, 0.104, 0.014), 2)
    board_binding.box((-0.090, 0, 0.012), (0.056, 0.119, 0.039), 0)
    board_binding.box((-0.107, 0, 0.053), (0.020, 0.094, 0.053), 0)
    for x, height in ((-0.032, 0.049), (0.048, 0.030)):
        board_binding.tube([(x, -0.064, 0), (x, -0.045, height - 0.013),
                            (x, 0, height), (x, 0.044, height - 0.012),
                            (x, 0.062, 0)], 0.013, 10, 0)
        board_binding.box((x, 0.050, height - 0.020), (0.027, 0.022, 0.014), 1)

    shared = {}
    for name in ("ski", "snowboard", "rack", "board_rack"):
        for obj in list(bpy.data.collections[name].all_objects):
            if obj.type != "MESH":
                continue
            if "_binding" in obj.name:
                is_board = "board_binding" in obj.name
                key = ("binding", is_board)
                if key not in shared:
                    model = board_binding if is_board else ski_binding
                    model.store(obj, [binding, aluminum, cushion])
                    soften_edges(obj, 0.003, segments=2)
                    depsgraph = bpy.context.evaluated_depsgraph_get()
                    shared[key] = bpy.data.meshes.new_from_object(obj.evaluated_get(depsgraph))
                assign_mesh(obj, shared[key])
            elif obj.name in ("ski_base", "board_base") or obj.name.startswith("ski_") or (
                    obj.name.startswith("board_cell_") and obj.name.endswith("_board_base")):
                surface = obj.data.materials[0]
                is_board = "board_base" in obj.name
                key = (surface.name, is_board)
                if key not in shared:
                    model = boards if is_board else skis
                    shared[key] = model.store(obj, [surface, edge, sole, accent]).data
                else:
                    assign_mesh(obj, shared[key])


def pine(index):
    collection = bpy.data.collections[f"pine_{index}"]
    root = collection.objects[f"pine_{index}_root"]
    old_meshes = [o for o in collection.objects if o.type == "MESH"]
    bounds = [obj.matrix_basis @ Vector(corner) for obj in old_meshes for corner in obj.bound_box]
    height = max(v.z for v in bounds)
    radius = max(max(abs(v.x), abs(v.y)) for v in bounds) * 0.98
    for obj in old_meshes:
        bpy.data.objects.remove(obj, do_unlink=True)
    bark = bpy.data.materials["M_Bark"]
    foliage = bpy.data.materials["M_Pine"]
    snow = bpy.data.materials["M_PineSnow"]
    trunk, boughs, cover = Mesh(), Mesh(), Mesh()
    trunk.body([(0, 0, 0, 0.12, 0.11), (0.15*height, 0.01, 0, 0.10, 0.09),
                (0.45*height, 0.02, 0.01, 0.062, 0.061),
                (0.78*height, 0.04, 0, 0.028, 0.025),
                (0.98*height, 0.04, 0, 0.009, 0.009)], 14, 2)
    ray_count = 40
    profile = [(0.15,0.07), (0.60,0.02), (0.94,0.10), (1.0,0.19),
               (0.80,0.34), (0.46,0.57), (0.21,0.83), (0.022,1.0)]

    def radius_at(q):
        for (r0, q0), (r1, q1) in zip(profile[3:], profile[4:]):
            if q <= q1:
                return r0 + (r1 - r0) * (q - q0) / (q1 - q0)
        return profile[-1][0]

    for tier in range(7):
        fraction = tier / 6
        phase = tier * 0.87 + index * 1.43
        bottom = height * (0.126 + 0.113*tier + 0.012*math.sin(phase)*(1 - fraction))
        depth = height * (0.30 - 0.105*fraction)
        breadth = radius * (1.0 - 0.865*fraction) ** 1.12 * (0.97 + 0.09*math.sin(phase))
        shift = height * (0.017*math.sin(phase) + 0.011*fraction*(index - 1))

        def branch_point(a, b, q):
            lobe = max(0.0, math.cos(7*a + phase)) ** 2.3
            irregularity = 0.85 + 0.30*lobe + 0.08*math.sin(4*a - phase) + 0.072*math.sin(3*a + tier)
            drop = depth * b * (0.09*lobe + 0.095*math.sin(7*a + phase - 0.7))
            return (shift + breadth*b*irregularity*math.cos(a),
                    0.013*height*math.sin(phase + 2.0) + breadth*b*irregularity*math.sin(a),
                    bottom + q*depth - drop)

        angles = [k * TAU / ray_count for k in range(ray_count)]
        boughs.loops([[branch_point(a, b, q) for a in angles] for b, q in profile], ray_count)
        cap = []
        for row in range(5):
            ring = []
            for a in angles:
                snowline = 0.40 + 0.145*math.sin(3*a + phase) + 0.069*math.sin(8*a - phase)
                snowline += 0.043 * index
                q = snowline + (1 - snowline)*row/4
                x, y, z = branch_point(a, radius_at(q) + 0.014, q)
                ring.append((x, y, z + 0.025 + 0.020*math.sin(math.pi*row/4)))
            cap.append(ring)
        cover.loops(cap, ray_count, caps=False)
    add_mesh(collection, root, "trunk", trunk, [bark])
    add_mesh(collection, root, "needles", boughs, [foliage])
    add_mesh(collection, root, "snowcap", cover, [snow])


def mountains():
    collection = bpy.data.collections["mountain_range"]
    source = [(-95,185,42,34), (-48,205,58,42), (5,218,68,48),
              (58,205,54,40), (105,190,44,35)]
    ridge = material("M_RidgeSurface", (1.0, 1.0, 1.0), 0.92)
    vertex_color = ridge.node_tree.nodes.new("ShaderNodeVertexColor")
    vertex_color.layer_name = "Alpine surface"
    ridge.node_tree.links.new(vertex_color.outputs["Color"],
                              ridge.node_tree.nodes.get("Principled BSDF").inputs["Base Color"])
    summit_offsets = [(-0.15,0.07), (0.21,-0.04), (-0.25,0.05), (0.19,0.08), (-0.11,0.02)]
    for i, (x, y, h, radius) in enumerate(source):
        mesh = Mesh()
        colors = []
        segments, rows = 64, 32
        rings = []
        for j in range(rows + 1):
            t = j / rows
            ring = []
            offset_x, offset_y = summit_offsets[i]
            for k in range(segments):
                a = k * TAU / segments + i * 0.31 + t * 0.095
                rib = 0.21 * math.sin(3*a + i) + 0.12 * math.sin(7*a + 1.7*t)
                grain = 0.057 * math.sin(13*a - 9*t) + 0.022 * math.sin(21*a + 13*t)
                aspect = 0.84 + 0.23 * math.sin(a + i*1.6) + 0.104 * math.cos(2*a - i)
                shoulder = 0.18 * math.sin(math.pi*t)**2 * max(0, math.cos(a - 0.78*i))**4
                r = radius * max(0.0015, (1 - t)**aspect) * (1 + rib + shoulder + grain*(1 - 0.42*t))
                strata = math.sin(17*t + 1.9*math.sin(5*a + i)) * 0.013
                relief = h * (1 - t) * (0.03 * math.sin(5*a + 8.3*t + i) + strata)
                ring.append((x + radius*offset_x*t + h*0.063*math.sin(2.8*t + i) + r*math.cos(a),
                             y + radius*offset_y*t + h*0.040*math.sin(3.7*t + i*0.6) + 0.82*r*math.sin(a),
                             12 + h*t + relief))
                snowline = 0.625 + 0.105*math.sin(3*a + i) + 0.057*math.sin(8*a - 1.4*t)
                snowline += 0.034 * math.sin(15*a + 9*t + i)
                snow = smooth_between(-0.025, 0.025, t - snowline)
                rock_tone = 0.90 + 0.22*rib + 1.25*grain + 2.8*strata
                rock = (0.112*rock_tone, 0.172*rock_tone, 0.242*rock_tone)
                ice_tone = 0.93 + 0.13*rib + grain
                ice = (0.82*ice_tone, 0.88*ice_tone, 0.95*ice_tone)
                colors.append(tuple(dark + (light - dark)*snow for dark, light in zip(rock, ice)) + (1.0,))
            rings.append(ring)
        mesh.loops(rings, segments)
        peak = collection.objects[f"mountain_peak_{i}"]
        mesh.store(peak, [ridge])
        layer = peak.data.color_attributes.new(name="Alpine surface", type="FLOAT_COLOR", domain="POINT")
        for entry, color in zip(layer.data, colors):
            entry.color = color
        peak.data.color_attributes.active_color = layer
        bpy.data.objects.remove(collection.objects[f"mountain_snowcap_{i}"], do_unlink=True)


def named_part(collection, name):
    return next(obj for obj in collection.objects if obj.name.split(".")[0] == name)


def sled_body(collection, root, steel, rubber, reflector):
    hood = named_part(collection, "hood")
    paint = hood.data.materials[0]
    hood_profile = [
        (-1.20,0.225,0.417,0.563), (-1.174,0.264,0.401,0.619),
        (-1.096,0.280,0.404,0.661), (-0.951,0.283,0.411,0.702),
        (-0.756,0.295,0.416,0.749), (-0.562,0.297,0.417,0.831),
        (-0.380,0.290,0.421,0.851), (-0.313,0.267,0.432,0.840),
    ]
    still = Mesh()
    rings = []
    profiles = list(sampled(hood_profile, 4))
    for y, rx, low, high in profiles:
        center = (high + low) / 2
        height = (high - low) / 2
        ring = []
        for j in range(32):
            a = j * TAU / 32
            ca, sa = math.cos(a), math.sin(a)
            ring.append((rx*math.copysign(abs(ca)**0.48, ca), y,
                         center - height*math.copysign(abs(sa)**0.53, sa)))
        rings.append(ring)
    still.loops(rings, 32)
    still.store(hood, [paint])

    stripe = Mesh()
    for side in (-1, 1):
        previous = None
        for y, _, _, top in profiles:
            if not -1.13 < y < -0.60:
                continue
            x = side * (0.075 + 0.015 * (y + 0.90))
            a = len(stripe.vertices)
            stripe.vertices.extend([(x - 0.014, y, top + 0.002),
                                    (x + 0.014, y, top + 0.002)])
            if previous is not None:
                stripe.face((previous, previous + 1, a + 1, a))
            previous = a
    overwrite_in_parent(named_part(collection, "hood_stripe"), stripe, [reflector])
    grille = Mesh()
    grille.box((0,-0.515,0.842), (0.222,0.183,0.018))
    for i in range(6):
        y = -0.586 + 0.028 * i
        z = 0.846 + 0.035 * (y + 0.52)
        grille.box((0,y,z), (0.192, 0.009, 0.009), 1)
    grille_obj = overwrite_in_parent(named_part(collection, "grille_vent"), grille, [rubber, steel])
    soften_edges(grille_obj, 0.002)

    glass = named_part(collection, "windshield").data.materials[0]
    windscreen = Mesh()
    frame = Mesh()

    def screen(u, v):
        z_high = 1.29 - 0.038 * abs(u) ** 3
        z = 0.883 + v * (z_high - 0.883)
        x = u * (0.229 - 0.023*v)
        y = -0.431 - 0.38*(z - 0.883) + 0.072*u*u
        return x, y, z

    cols, rows = 24, 15
    for j in range(rows + 1):
        for i in range(cols + 1):
            windscreen.vertices.append(screen(2*i/cols - 1, j/rows))
    for j in range(rows):
        for i in range(cols):
            k = j * (cols + 1) + i
            windscreen.face((k, k+1, k+cols+2, k+cols+1))
    glass_obj = overwrite_in_parent(named_part(collection, "windshield"), windscreen, [glass])
    thickness = glass_obj.modifiers.new("Polycarbonate thickness", "SOLIDIFY")
    thickness.thickness = 0.006
    frame.tube([screen(2*i/cols - 1, 0) for i in range(cols+1)], 0.010, 10)
    frame.tube([screen(2*i/cols - 1, 1) for i in range(cols+1)], 0.005, 8)
    for side in (-1, 1):
        frame.tube([screen(side, j/rows) for j in range(rows+1)], 0.007, 8)
    overwrite_in_parent(named_part(collection, "windshield_top"), frame, [rubber])

    parts = Mesh()
    # Split the lamp into three reflector chambers; the large lens remains readable at distance.
    for x in (-0.110, 0.110):
        parts.box((x, -1.221, 0.549), (0.005, 0.008, 0.075), 1)
    for side in (-1, 1):
        x = side * 0.315
        parts.tube([(x, -0.755, 0.584), (x, -0.397, 0.613), (x, -0.021, 0.633),
                    (x, 0.401, 0.627), (x, 0.850, 0.605)], 0.009, 8, 2)
        for z, y in ((0.570,-0.390),(0.610,0.138),(0.578,0.706)):
            parts.tube([(x, y, z), (x + side*0.015, y, z)], 0.011, 8)
        parts.tube([(x*0.61, -0.045, 0.786), (x*0.67, 0.237, 0.806),
                    (x*0.63, 0.557, 0.797), (x*0.54, 0.629, 0.769)], 0.0045, 8, 2)
        for i in range(7):
            y = -0.390 + 0.147 * i
            parts.box((side * 0.408, y, 0.427), (0.103, 0.024, 0.010))
        shock = min((o for o in collection.objects if o.name.split(".")[0] == "shock"),
                    key=lambda o: abs(o.location.x - side*0.28))
        points = []
        for k in range(97):
            a = TAU * 8 * k / 96
            points.append(shock.matrix_basis @ Vector((0.030*math.cos(a), 0.030*math.sin(a),
                                                        -0.109 + 0.218*k/96)))
        parts.tube(points, 0.0064, 8)

    track_ski = runner(1.50, 0.145, motor=True)
    for obj in list(collection.objects):
        if obj.name.split(".")[0] == "ski":
            track_ski.store(obj, [paint, steel, rubber, reflector])
        elif obj.name.split(".")[0] == "ski_tip":
            bpy.data.objects.remove(obj, do_unlink=True)
    add_mesh(collection, root, "sled_running_details", parts, [steel, rubber, reflector])


def belt(collection, root, rubber):
    mesh = Mesh()
    for frame in [o for o in collection.objects if o.name.split(".")[0] == "track_frame"]:
        cx, cy, cz = frame.location
        half_width = frame.dimensions.x / 1.4
        half_length = frame.dimensions.y / 1.6
        radius = cz - 0.047
        loops = []
        for x, r in ((cx-half_width,radius), (cx+half_width,radius),
                     (cx+half_width,radius-0.032), (cx-half_width,radius-0.032)):
            yz = [(cy + side * (half_length + r*math.sin(math.pi*i/24)),
                   cz + side*r*math.cos(math.pi*i/24)) for side in (1, -1) for i in range(25)]
            loops.append([(x, y, z) for y, z in reversed(yz)])
        offset = len(mesh.vertices)
        mesh.vertices.extend(v for ring in loops for v in ring)
        n = len(loops[0])
        for ring in range(4):
            a = offset + ring*n
            b = offset + ((ring+1) % 4)*n
            for i in range(n):
                j = (i+1) % n
                mesh.face((a+i, a+j, b+j, b+i))
    add_mesh(collection, root, "continuous_rubber_tracks", mesh, [rubber])


def groomer_panels(collection, root, steel, rubber, reflector):
    engine = named_part(collection, "engine")
    width, length, height = engine.dimensions
    x, y, z = engine.location
    panels = Mesh()
    for side in (-1, 1):
        side_x = x + side * (width/2 + 0.003)
        panels.box((side_x,y,z+0.009), (0.022, length*0.76, height*0.55), 1)
        for i in range(7):
            panels.box((side_x+side*0.012, y + length*(-0.27 + i*0.09), z+0.009),
                       (0.010, length*0.025, height*0.38))
    roof = named_part(collection, "cab_roof")
    rw, rl, rh = roof.dimensions
    rx, ry, rz = roof.location
    for side in (-1, 1):
        px = rx + side*rw*0.38
        panels.tube([(px,ry-rl*.45,rz+rh*.5),(px,ry-rl*.36,rz+rh*.5+0.037),
                     (px,ry+rl*.32,rz+rh*.5+0.037),(px,ry+rl*.42,rz+rh*.5)],
                    0.012, 10, 1)
        panels.box((px,ry-rl/2-0.006,rz-rh*0.33), (rw*0.14, 0.035, 0.064), 1)
        panels.box((px,ry-rl/2-0.026,rz-rh*0.33), (rw*0.105, 0.008, 0.038), 2)
    for glass in [obj for obj in collection.objects if obj.name.split(".")[0] == "cab_sideglass"]:
        px, py, pz = glass.location
        sy = glass.dimensions.y / 2
        sz = glass.dimensions.z / 2
        px += math.copysign(0.014, px)
        panels.tube([(px,py-sy,pz-sz), (px,py-sy,pz+sz), (px,py+sy,pz+sz),
                     (px,py+sy,pz-sz), (px,py-sy,pz-sz)], 0.013, 8, 1)
        panels.box((px,py+sy*.56,pz-sz-0.055), (0.025, 0.10, 0.019))
    panel_obj = add_mesh(collection, root, "cab_and_engine_trim", panels, [steel, rubber, reflector])
    soften_edges(panel_obj, 0.003)


def machines():
    paint = {
        "M_Sled_Orange": ((0.64, 0.13, 0.028), 0.36),
        "M_Sled_Red": ((0.47, 0.041, 0.064), 0.34),
        "M_Compact_Blue": ((0.065, 0.24, 0.48), 0.36),
        "M_Pro_Yellow": ((0.77, 0.43, 0.048), 0.37),
    }
    for name, (color, roughness) in paint.items():
        coat = material(name, color, roughness, 0.06)
        shader = coat.node_tree.nodes.get("Principled BSDF")
        shader.inputs["Coat Weight"].default_value = 0.20
        shader.inputs["Coat Roughness"].default_value = 0.31
    steel = bpy.data.materials["M_Steel"]
    rubber = bpy.data.materials["M_Rubber"]
    reflector = bpy.data.materials["M_StripeWhite"]
    for i in range(5):
        collection = bpy.data.collections[f"machine_{i}"]
        root = collection.objects[f"machine_{i}_root"]
        belt(collection, root, rubber)
        if i < 2:
            sled_body(collection, root, steel, rubber, reflector)
        else:
            groomer_panels(collection, root, steel, rubber, reflector)
        for obj in list(collection.objects):
            if obj.type != "MESH":
                continue
            base = obj.name.split(".")[0]
            if base in {"hull", "hull_tunnel", "seat", "seat_rear", "seat_back", "cab",
                        "cab_roof", "engine", "drag_frame"}:
                for modifier in obj.modifiers:
                    if modifier.type == "BEVEL":
                        modifier.segments = 5
            if base in {"blade_edge", "drag_frame"}:
                fasteners = Mesh()
                half = obj.dimensions.x / 2
                for index in range(8):
                    x = half * (2*(index + 0.5)/8 - 1)
                    if base == "blade_edge":
                        y = -obj.dimensions.y / 2
                        fasteners.tube([(x,y,0.018),(x,y-0.009,0.018)], 0.011, 8)
                    else:
                        z = obj.dimensions.z / 2
                        for y in (-obj.dimensions.y*.35, obj.dimensions.y*.35):
                            fasteners.tube([(x,y,z),(x,y,z+0.011)], 0.011, 8)
                add_mesh(collection, obj, "edge_fasteners", fasteners, [steel])


def export_collection(name, output_path):
    collection = bpy.data.collections[name]
    parent_collection = bpy.context.scene.collection.children
    linked_for_export = name not in parent_collection
    if linked_for_export:
        parent_collection.link(collection)
    old_visibility = collection.hide_viewport, collection.hide_render
    collection.hide_viewport = False
    collection.hide_render = False
    root = collection.objects[name + "_root"]
    old_transform = root.matrix_basis.copy()
    root.matrix_basis = Matrix.Identity(4)
    for obj in list(collection.all_objects):
        if obj.type in {"FONT", "CURVE"}:
            bpy.ops.object.select_all(action="DESELECT")
            obj.hide_viewport = False
            obj.hide_set(False)
            obj.select_set(True)
            bpy.context.view_layer.objects.active = obj
            bpy.ops.object.convert(target="MESH")
    selected = list(collection.all_objects)
    bpy.ops.object.select_all(action="DESELECT")
    for obj in selected:
        obj.hide_viewport = False
        obj.hide_set(False)
        obj.select_set(True)
    bpy.context.view_layer.objects.active = root
    bpy.ops.export_scene.gltf(
        filepath=str(output_path),
        export_format="GLB",
        use_selection=True,
        export_apply=True,
        export_animations=False,
        export_extras=True,
    )
    root.matrix_basis = old_transform
    collection.hide_viewport, collection.hide_render = old_visibility
    if linked_for_export:
        parent_collection.unlink(collection)


def main():
    mode, output = sys.argv[sys.argv.index("--") + 1:]
    if mode not in {"resort", "pines", "machines"}:
        raise ValueError(f"Unknown asset set: {mode}")
    output = Path(output).resolve()
    output.mkdir(parents=True, exist_ok=True)
    scene = bpy.context.scene
    if mode != "pines" and scene.get(VERSION_KEY) != VERSION:
        if mode == "resort":
            character()
            equipment()
            mountains()
        else:
            machines()
        scene[VERSION_KEY] = VERSION
    if mode in {"resort", "pines"} and scene.get(PINE_VERSION_KEY) != PINE_VERSION:
        for index in range(3):
            pine(index)
        scene[PINE_VERSION_KEY] = PINE_VERSION
    bpy.context.view_layer.update()
    scene_name = "resort" if mode == "pines" else mode
    bpy.ops.wm.save_as_mainfile(filepath=str(output / (scene_name + ".blend")),
                               copy=True, compress=True, relative_remap=False)
    if mode == "resort":
        targets = {
            "character": "character", "ski": "ski", "snowboard": "snowboard",
            "rack": "rack_five_colors", "board_rack": "snowboard_rack",
            "pine_0": "pine_0", "pine_1": "pine_1", "pine_2": "pine_2",
            "mountain_range": "mountain_range",
        }
    elif mode == "pines":
        targets = {f"pine_{i}": f"pine_{i}" for i in range(3)}
    else:
        targets = {f"machine_{i}": f"machine_{i}" for i in range(5)}
    for collection, name in targets.items():
        export_collection(collection, output / (name + ".glb"))


if __name__ == "__main__":
    main()
