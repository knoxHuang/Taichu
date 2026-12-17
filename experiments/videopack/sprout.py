"""Original second story, 一滴. Build the four incoming shots from a single 3D stage.
Blender -b --factory-startup -t 4 --python-exit-code 1 -P ... -- OUT frames width samples
"""

import random
import sys
import time
from math import cos, pi, sin, sqrt
from pathlib import Path

import bpy
from mathutils import Vector

root, selection, width, samples = sys.argv[sys.argv.index("--") + 1 :]
out = Path(root).resolve()
out.mkdir(parents=True, exist_ok=True)
random.seed(72)
rand = random.uniform
V = Vector
bpy.ops.wm.read_factory_settings(use_empty=True)
sc = bpy.context.scene
sc.render.engine = "CYCLES"
sc.cycles.device = "CPU"
sc.cycles.samples = int(samples)
sc.cycles.use_denoising = True
sc.cycles.max_bounces = 4
sc.cycles.transparent_max_bounces = 3
sc.cycles.sample_clamp_indirect = 3
sc.render.use_persistent_data = True
sc.render.resolution_x = int(width)
sc.render.resolution_y = int(width) * 16 // 9
sc.render.resolution_percentage = 100
sc.render.image_settings.file_format = "PNG"
sc.render.fps = 25
sc.view_settings.view_transform = "AgX"
sc.view_settings.look = "AgX - Medium High Contrast"
sc.world = bpy.data.worlds.new("Dawn")
sc.world.color = (0.09, 0.145, 0.25)


def mat(name, color, metal=0, rough=0.4, emission=0, glass=0):
    m = bpy.data.materials.new(name)
    if bpy.app.version < (5, 0, 0):
        m.use_nodes = True
    bs = m.node_tree.nodes.get("Principled BSDF")
    bs.inputs["Base Color"].default_value = (*color, 1)
    bs.inputs["Metallic"].default_value = metal
    bs.inputs["Roughness"].default_value = rough
    bs.inputs["Transmission Weight"].default_value = glass
    bs.inputs["IOR"].default_value = 1.333 if glass else 1.5
    if emission:
        bs.inputs["Emission Color"].default_value = (*color, 1)
        bs.inputs["Emission Strength"].default_value = emission
    return m


def finish(obj, m, bevel=0, smooth=True):
    obj.data.materials.append(m)
    if bevel:
        mod = obj.modifiers.new("Soft edges", "BEVEL")
        mod.width = bevel
        mod.segments = 3
        mod.harden_normals = True
    if smooth:
        for face in obj.data.polygons:
            face.use_smooth = True
    return obj


def orb(pos, scale, m, segments=32, smooth=True):
    bpy.ops.mesh.primitive_uv_sphere_add(
        segments=segments, ring_count=max(5, segments // 2), location=pos
    )
    obj = finish(bpy.context.object, m, smooth=smooth)
    obj.scale = scale if isinstance(scale, tuple) else (scale,) * 3
    return obj


def tube(start, stop, r, m, b=0.005, n=48):
    d = V(stop) - V(start)
    bpy.ops.mesh.primitive_cylinder_add(
        vertices=n, radius=r, depth=d.length, location=(V(start) + V(stop)) / 2
    )
    c = finish(bpy.context.object, m, b, False)
    c.rotation_euler = d.to_track_quat("Z", "Y").to_euler()
    for face in c.data.polygons:
        if len(face.vertices) == 4:
            face.use_smooth = True
    return c


def ring(pos, r, w, m, angle=(0, 0, 0)):
    bpy.ops.mesh.primitive_torus_add(
        major_radius=r,
        minor_radius=w,
        major_segments=80,
        minor_segments=10,
        location=pos,
        rotation=angle,
    )
    return finish(bpy.context.object, m)


def line(points, w, m):
    path = bpy.data.curves.new("path", "CURVE")
    path.dimensions = "3D"
    path.resolution_u = 12
    path.bevel_depth = w
    path.bevel_resolution = 3
    spline = path.splines.new("BEZIER")
    spline.bezier_points.add(len(points) - 1)
    for handle, coord in zip(spline.bezier_points, points):
        handle.co = coord
        handle.handle_left_type = "AUTO"
        handle.handle_right_type = "AUTO"
    obj = bpy.data.objects.new("tube", path)
    sc.collection.objects.link(obj)
    obj.data.materials.append(m)
    return obj


def mesh(name, vertices, faces, m):
    shape = bpy.data.meshes.new(name)
    shape.from_pydata(vertices, [], faces)
    shape.update()
    obj = bpy.data.objects.new(name, shape)
    sc.collection.objects.link(obj)
    return finish(obj, m)


def point(obj, target):
    obj.rotation_euler = (V(target) - obj.location).to_track_quat("-Z", "Y").to_euler()


def area(pos, target, color, size, power):
    bpy.ops.object.light_add(type="AREA", location=pos)
    light = bpy.context.object
    light.data.energy = power
    light.data.shape = "DISK"
    light.data.color = color
    light.data.size = size
    point(light, target)
    return light


teal = mat("Turquoise enamel", (0.028, 0.34, 0.34), 0.22, 0.21)
deep = mat("Marine blue", (0.005, 0.041, 0.067), 0.48, 0.29)
copper = mat("Brushed brass", (0.64, 0.242, 0.042), 0.8, 0.21)
bone = mat("Ivory", (0.73, 0.68, 0.51), 0.12, 0.32)
dark = mat("Lens", (0.004, 0.013, 0.025), 0.35, 0.13)
gold = mat("Indicator", (1, 0.49, 0.065), 0.3, 0.17, 4)
signal = mat("Cyan status", (0.035, 0.97, 0.88), 0.15, 0.18, 3)
green = mat("Spring green", (0.15, 0.58, 0.025), 0, 0.28, 0.06)
lime = mat("Leaf veins", (0.58, 0.9, 0.045), 0.08, 0.31, 0.18)
water = mat("Rain", (0.28, 0.83, 0.98), 0.12, 0.055, 0.06, 0.72)
ground = mat("Ochre dust", (0.245, 0.073, 0.036), 0.03, 0.92)
soils = [
    mat("Sand" + str(i), (0.12 * x, 0.041 * x, 0.018 * x), 0, 0.88)
    for i, x in enumerate([0.35, 0.65, 1.15, 1.67])
]
# Planet and silhouettes
bpy.ops.mesh.primitive_plane_add(size=80, location=(0, 0, -0.05))
finish(bpy.context.object, ground)
sky = mat("Night", (0.008, 0.055, 0.135), 0, 1, 0.36)
bpy.ops.mesh.primitive_plane_add(size=100, location=(0, 25, 0), rotation=(pi / 2, 0, 0))
finish(bpy.context.object, sky)
planet = (1.47, 14, 3.49)
orb(planet, 1.56, mat("Gas giant", (0.14, 0.42, 0.63), 0.07, 0.51, 0.12), 72)
for i in range(4):
    ring(
        planet,
        1.87 + i * 0.115,
        0.014 if i != 1 else 0.052,
        mat("Rings " + str(i), (0.43, 0.65, 0.83), 0.28, 0.36, 0.32),
        (0.36, -0.31, -0.28),
    )
for i in range(230):
    orb(
        (rand(-14, 14), rand(18, 21), rand(0.8, 13)),
        rand(0.005, 0.025),
        gold if i % 6 == 0 else signal,
        8,
    )
for i in range(45):
    x = rand(-17, 17)
    d = rand(5, 12)
    radius = rand(0.6, 2.1)
    obj = orb((x, d, -0.66), (radius, radius, rand(0.9, 2.8)), ground, 10, False)
    obj.rotation_euler.y = rand(-0.45, 0.45)
# A small garden tray in the dust.
for i in range(120):
    x, y = rand(-4, 4), rand(-1.5, 4)
    if x * x + y * y < 0.29:
        continue
    r = rand(0.01, 0.12)
    orb((x, y, -0.048), (r, r * rand(0.5, 1.4), r * rand(0.4, 1.2)), random.choice(soils), 8, False)
tube((0, 0, -0.045), (0, 0, 0.093), 0.46, deep, 0.022, 80)
tube((0, 0, 0.059), (0, 0, 0.151), 0.502, teal, 0.016, 80)
ring((0, 0, 0.14), 0.485, 0.026, copper)
ring((0, 0, 0.077), 0.498, 0.006, gold)
orb((0, 0, 0.139), (0.469, 0.469, 0.065), soils[0], 64)
for i in range(260):
    a = rand(0, 2 * pi)
    r = sqrt(rand(0.006, 0.212))
    v = rand(0.007, 0.032)
    rock = orb(
        (r * cos(a), r * sin(a), 0.139 + 0.063 * sqrt(1 - (r / 0.47) ** 2)),
        (v, v * 0.78, v * 0.68),
        random.choice(soils),
        8,
        False,
    )
    rock.rotation_euler.z = a
# Three feet and geared instrument mast
x, y = 0.42, 0.73
for a in [-0.52, 1.52, 3.49]:
    knee = (x + 0.47 * cos(a), y + 0.47 * sin(a), 0.41)
    foot = (x + 0.65 * cos(a), y + 0.65 * sin(a), 0.031)
    tube((x, y, 0.54), knee, 0.075, teal, 0.018)
    tube(knee, foot, 0.039, copper)
    orb(knee, 0.082, bone)
    orb(foot, (0.107, 0.107, 0.078), deep)
tube((x, y, 0.37), (x, y, 0.48), 0.27, deep, 0.02)
ring((x, y, 0.47), 0.27, 0.021, copper)
tube((x, y, 0.48), (x, y, 1.27), 0.395, teal, 0.062, 80)
orb((x, y, 1.23), (0.385, 0.385, 0.18), teal, 64)
ring((x, y, 0.6), 0.393, 0.011, copper)
ring((x, y, 1.22), 0.401, 0.025, copper)
tube((x, y, 1.36), (x, y, 1.5), 0.093, deep, 0.02)
orb((x, y, 1.5), (0.073, 0.073, 0.10), gold)
# Front-facing concave status display and brass-lined sensor
for yy, r, m in [(y - 0.389, 0.213, copper), (y - 0.41, 0.193, deep), (y - 0.427, 0.166, dark)]:
    tube((x, yy + 0.065, 0.938), (x, yy, 0.938), r, m, 0.012, 68)
ring((x, y - 0.427, 0.938), 0.159, 0.008, signal, (pi / 2, 0, 0))
eye = orb((x - 0.037, y - 0.44, 0.925), (0.057, 0.017, 0.068), signal)
smile = line(
    [
        (x - 0.107, y - 0.443, 0.90),
        (x - 0.066, y - 0.443, 0.954),
        (x - 0.01, y - 0.443, 0.963),
        (x + 0.048, y - 0.443, 0.916),
    ],
    0.014,
    signal,
)
for i in range(5):
    a = -0.65 + i * 0.24
    tube(
        (x + 0.39 * cos(a), y + 0.39 * sin(a), 0.743),
        (x + 0.39 * cos(a), y + 0.39 * sin(a), 1.11),
        0.019,
        copper,
    )
for i in range(9):
    a = 3.72 + i * 0.244
    orb((x + 0.399 * cos(a), y + 0.399 * sin(a), 0.573), 0.013, bone, 12)
line(
    [
        (x - 0.34, y, 1.13),
        (-0.215, 0.64, 1.13),
        (-0.316, 0.33, 1.28),
        (-0.2, 0.04, 1.35),
        (0, 0, 1.27),
        (0, 0, 1.13),
    ],
    0.039,
    copper,
)
tube((0, 0, 1.08), (0, 0, 1.189), 0.072, deep, 0.012)
ring((0, 0, 1.095), 0.069, 0.011, copper)
tube((0, 0, 1.036), (0, 0, 1.085), 0.042, bone)
ring((0, 0, 1.038), 0.042, 0.006, copper)
rain = orb((0, 0, 0.998), 0.04, water, 48)
for v in rain.data.vertices:
    v.co.x *= 1 - 0.35 * v.co.z
    v.co.y *= 1 - 0.35 * v.co.z
# Sprout with folded laminae that unfold as the stem grows.
stem = line([(0, 0, 0), (0.036, 0, 0.185), (-0.034, 0, 0.315), (-0.018, 0, 0.488)], 0.012, green)
stem.location = (0, 0, 0.193)
leaves = []
for azimuth, h, L, w in [
    (-0.34, 0.455, 0.36, 0.12),
    (pi + 0.33, 0.397, 0.31, 0.11),
    (1.14, 0.31, 0.23, 0.09),
]:
    vertices = []
    faces = []
    for i in range(21):
        t = i / 20
        width_at = w * max(0, sin(t * pi)) ** 0.7
        for j in range(7):
            q = (j - 3) / 3
            vertices.append(
                (L * t, q * width_at, 0.089 * sin(t * pi) + 0.031 * q * q * sin(t * pi) + 0.06 * t)
            )
            if i * j:
                k = i * 7 + j
                faces.append((k - 8, k - 7, k, k - 1))
    leaf = mesh("Leaf", vertices, faces, green)
    mod = leaf.modifiers.new("Surface", "SOLIDIFY")
    mod.thickness = 0.002
    vein = line([(a, b, c + 0.003) for a, b, c in vertices[3::7]], 0.003, lime)
    vein.parent = leaf
    leaves.append((leaf, azimuth, h))
ripples = [ring((0, 0, 0.208), 1, 0.013, signal) for _ in range(2)]
drops = [orb((0, 0, 0), 0.01, water, 12) for _ in range(15)]
for i, drop in enumerate(drops):
    drop.rotation_euler.z = i
wet = orb((0, 0, 0.198), (0.14, 0.14, 0.011), mat("Wet earth", (0.021, 0.012, 0.008), 0.06, 0.21))
area((-3, -3, 4), (0, 0, 0.6), (0.46, 0.73, 1), 3.7, 290)
area((1.8, 1, 3), (0, 0.25, 0.78), (1, 0.43, 0.13), 1.5, 433)
area((-0.75, 0.72, 1.9), (0, 0, 0.9), (0.12, 0.68, 1), 1.1, 114)
sunrise = area((-1.6, -1, 1.69), (0, 0, 0.3), (1, 0.68, 0.2), 1.56, 26)
bpy.ops.object.light_add(type="SUN", location=(1.6, 0, 5))
sun = bpy.context.object
sun.rotation_euler = (0.8, -0.93, -1.18)
sun.data.energy = 1.3
sun.data.color = (1, 0.45, 0.22)
sun.data.angle = 0.12
bpy.ops.object.camera_add()
cam = bpy.context.object
sc.camera = cam
cam.data.sensor_fit = "VERTICAL"
cam.data.dof.use_dof = True
cam.data.dof.aperture_blades = 8
cam.data.dof.aperture_fstop = 1.9


def smooth(x):
    x = min(1, max(0, x))
    return x * x * (3 - 2 * x)


def camera(pos, target, lens, focus, aperture):
    cam.location = pos
    point(cam, target)
    cam.data.lens = lens
    cam.data.dof.focus_distance = (V(pos) - V(focus)).length
    cam.data.dof.aperture_fstop = aperture


def animate(f):
    # First 200 frames show the build-up of the droplet. Slow motion for its final descent.
    a = smooth((f - 14) / 190)
    dt = min(1, max(0, (f - 202) / 36))
    z = 1.036 - 0.064 * a - 0.75 * dt * dt
    rain.location = (0, 0, z)
    rain.scale = (0.009 + 0.037 * a, 0.009 + 0.037 * a, 0.012 + 0.063 * a - 0.028 * dt)
    rain.hide_render = f >= 238
    for i, d in enumerate(drops):
        age = (f - 238 - i % 3) / 25
        velocity = 0.84 + (i * 11 % 17) / 17 * 0.8
        lift = velocity * age - 2.4 * age * age
        d.hide_render = age <= 0 or lift < 0
        d.location = (age * cos(i * 2.4) * 0.54, age * sin(i * 2.4) * 0.54, 0.209 + lift)
        d.scale = (0.004 + i % 4 * 0.002,) * 3
    for i, r in enumerate(ripples):
        age = (f - 238 - i * 4) / 30
        r.hide_render = not 0 < age < 1
        r.scale = (max(0.01, 0.24 * age), max(0.01, 0.24 * age), 0.093 * (1 - age))
    wet.scale = (0.205 * smooth((f - 237) / 40), 0.185 * smooth((f - 237) / 40), 0.01)
    wet.hide_render = f < 238
    eye.location.x = x - 0.027 - 0.044 * smooth((f - 72) / 45) + 0.022 * smooth((f - 374) / 28)
    eye.location.z = 0.932 - 0.053 * smooth((f - 58) / 50) + 0.045 * smooth((f - 286) / 106)
    blink = min(abs(f - i) for i in (22, 74, 177, 253, 305, 415))
    eye.scale.z = 0.063 * max(0.08, smooth(blink / 4))
    eye.hide_render = f > 415
    smile.hide_render = f <= 415
    growth = smooth((f - 275) / 124)
    stem.scale = (0.48 + 0.52 * growth, 0.48 + 0.52 * growth, max(0.001, growth))
    stem.hide_render = f < 283
    for i, (obj, azimuth, h) in enumerate(leaves):
        opened = smooth((f - 321 - i * 8) / 77)
        size = (0.16 + 0.84 * opened) * growth
        obj.scale = (size,) * 3
        obj.location = ((-0.027, -0.035, -0.034)[i] * (0.48 + 0.52 * growth), 0, 0.193 + growth * h)
        obj.rotation_euler = (
            0.18 * sin(f * 0.06 + i),
            -1.36 + 1.11 * opened + 0.045 * sin(f * 0.08 + i),
            azimuth,
        )
    sunrise.data.energy = 13 + 128 * smooth((f - 267) / 123)
    if f <= 100:
        t = f / 100
        camera(
            (-0.85 + 0.3 * t, -3.75 + 0.32 * t, 1.18 + 0.10 * t),
            (0.213, 0.3, 0.924),
            34,
            (0.15, 0, 0.86),
            3.9,
        )
    elif f <= 200:
        t = (f - 100) / 100
        camera(
            (-0.37 + 0.11 * t, -1.27 + 0.17 * t, 1.07), (0.096, 0.24, 1.04), 48, (0, 0, 1.0), 1.45
        )
    elif f <= 300:
        t = smooth((f - 200) / 47)
        camera(
            (-0.18, -1.18 - 0.095 * t, 0.86 - 0.44 * t),
            (0, 0.06, 0.73 - 0.438 * t),
            33 + 19 * t,
            (0, 0, max(0.21, z)),
            2.3,
        )
    else:
        t = (f - 300) / 150
        camera(
            (-0.07 + 0.22 * t, -1.75 - 1.03 * t, 0.44 + 0.28 * t),
            (0.112, 0.22, 0.50 + 0.20 * t),
            35 - 2 * t,
            (0, 0, 0.48),
            2.45,
        )


def chosen():
    for item in selection.split(","):
        args = list(map(int, item.split("-")))
        yield from range(args[0], args[-1] + 1)


for f in chosen():
    file = out / ("%04d.png" % f)
    if file.exists():
        continue
    started = time.monotonic()
    sc.frame_set(f)
    animate(f)
    sc.render.filepath = str(file)
    bpy.ops.render.render(write_still=True)
    print("FRAME", f, round(time.monotonic() - started, 3), flush=True)
