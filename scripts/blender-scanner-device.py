"""Render the figure scanner's Pokédex: two hinged panels and the closed cover.

    blender --background --factory-startup --python scripts/blender-scanner-device.py -- --output /tmp/scanner

The app uses the `crafted` style; `--style brick` and `--style anime` are the other two looks that were considered. Turn
the PNGs into assets/crafted/scanner/*.webp with `cwebp -q 90 -alpha_q 95 -m 6`. layout.json is the `panels` part of
`<style>.json` with each `logicalSize` as the panel's width and height.

Layout follows the brick-built toy it is based on. Every length below is in iPhone points with a top-left origin, and
one Blender unit is 10 points. The camera looks straight down at the front of the panel, orthographic and framed
exactly on it, so the app can lay native text, video and artwork over the blank screens and keys without any skew.

Writes to --output:
  * `<style>-top.png`, `<style>-bottom.png`, `<style>-cover.png`: transparent, edge to edge, no shadow outside.
  * `<style>-hinge.png`: the barrel that goes between the two panels.
  * `<style>-assembled.png`: top, hinge and bottom stacked, for a quick look.
  * `<style>.json`: normalized rectangles, projected from the modelled parts through the camera.
  * `<style>.blend`: the editable scene.

Draft quickly with `--width 402 --engine eevee --samples 16`; `--check` also draws the rectangles over the renders.
"""

import argparse
import json
import math
import random
import subprocess
import sys
from pathlib import Path

import bmesh
import bpy
from bpy_extras.object_utils import world_to_camera_view
from mathutils import Vector

UNIT = 0.1
# The camera sits this far inside each side of a panel. Right at the rim a pixel is part empty and mirrors the horizon,
# which would leave a pale hairline where two images meet.
TRIM = 0.4
PANELS = {"top": (402, 430), "bottom": (402, 330), "cover": (402, 430), "hinge": (402, 16)}

# Panel A. The raised strip is deep under the lens, then steps up along a 45° edge. The closed cover's diagonal seam
# runs along the same line, so opening the lid lines up.
STRIP_DEEP, STRIP_SHALLOW = 69, 44
STEP_LOW, STEP_HIGH = (139, STRIP_DEEP), (164, STRIP_SHALLOW)
LENS = (38, 35)
LENS_RADIUS = 29
LIGHTS = [(100, 22), (130, 22), (160, 22)]
FRAME = (33, 50, 336, 272)
SCREEN = (51, 75, 300, 225)
SCAN = (49, 371)
SCAN_RADIUS = 32
MINI = (103, 354, 104, 62)
PILLS = [(103, 331, 48, 12), (159, 331, 48, 12)]
DPAD = (317, 375)
DPAD_SIZE, DPAD_ARM = 94, 32

# Panel B.
READOUT = (28, 24, 346, 166)
KEYS = [(28 + i * 70.5, 203, 64, 58) for i in range(5)]
WHITE_KEYS = [(28, 273, 100, 46), (134.5, 273, 100, 46)]
# The toy's keypad is tiles laid side by side, so the brick keys fill the same row with only a seam between them.
BRICK_KEYS = [(28 + i * 69.35, 203, 68.6, 58) for i in range(5)]
BRICK_WHITE_KEYS = [(28, 273, 102.9, 46), (131.6, 273, 102.9, 46)]
VOICE = (350, 296)
VOICE_RADIUS = 21
LEDGE = 14
LEDGE_X = 236


def arguments():
    args = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else []
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--style", choices=("brick", "anime", "crafted"), default="crafted", help="The app uses crafted.")
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--width", type=int, default=1206, help="Pixels across a panel.")
    parser.add_argument("--engine", choices=("cycles", "eevee"), default="cycles")
    parser.add_argument("--samples", type=int, default=128)
    parser.add_argument("--panels", nargs="+", choices=tuple(PANELS), default=list(PANELS))
    parser.add_argument("--check", action="store_true", help="Also write <style>-<panel>-check.png with the rectangles.")
    return parser.parse_args(args)


# --- Outlines, in points -------------------------------------------------------------------------------------------


def fillet(points, radius=0.0):
    """Rounds a polygon's corners. A point may carry its own radius as a third value."""
    corners = [(Vector(p[:2]), p[2] if len(p) > 2 else radius) for p in points]
    out = []
    for i, (corner, r) in enumerate(corners):
        before = (corners[i - 1][0] - corner).normalized()
        after = (corners[(i + 1) % len(corners)][0] - corner).normalized()
        turn = before.angle(after)
        if r <= 0.01 or turn > math.pi - 0.01:
            out.append(corner)
            continue
        reach = r / math.tan(turn / 2)
        center = corner + (before + after).normalized() * (r / math.sin(turn / 2))
        start, end = corner + before * reach - center, corner + after * reach - center
        sweep = start.angle_signed(end)
        steps = max(3, round(abs(math.degrees(sweep)) / 7))
        for step in range(steps + 1):
            angle = -sweep * step / steps
            c, s = math.cos(angle), math.sin(angle)
            out.append(center + Vector((start.x * c - start.y * s, start.x * s + start.y * c)))
    # Two arcs that meet end to end, as on a pill, share a point; a doubled one would crease the edge.
    return [point for i, point in enumerate(out) if (point - out[i - 1]).length > 0.02]


def box(x, y, w, h, r=0.0):
    return fillet([(x, y), (x + w, y), (x + w, y + h), (x, y + h)], min(r, w / 2, h / 2))


def grow(rect, by):
    x, y, w, h = rect
    return x - by, y - by, w + by * 2, h + by * 2


def circle(center, r, steps=72):
    return [
        Vector((center[0] + r * math.cos(a), center[1] + r * math.sin(a)))
        for a in (math.tau * i / steps for i in range(steps))
    ]


def plus(center, size, arm, r=0.0, inner=0.0):
    (x, y), a, b = center, size / 2, arm / 2
    return fillet(
        [
            (x - b, y - a, r), (x + b, y - a, r), (x + b, y - b, inner), (x + a, y - b, r), (x + a, y + b, r),
            (x + b, y + b, inner), (x + b, y + a, r), (x - b, y + a, r), (x - b, y + b, inner), (x - a, y + b, r),
            (x - a, y - b, r), (x - b, y - b, inner),
        ]
    )


def ring_profile(inner, outer, back, front, soft):
    """Cross-section of a ring with a rounded front, as (radius, z) pairs."""
    arc = [math.pi / 2 * i / 8 for i in range(9)]
    return (
        [(inner, back)]
        + [(inner + soft - soft * math.cos(a), front - soft + soft * math.sin(a)) for a in arc]
        + [(outer - soft + soft * math.sin(a), front - soft + soft * math.cos(a)) for a in arc]
        + [(outer, back)]
    )


def cap_profile(radius, back, front, soft, dome=0.0):
    """Cross-section of a round button: a rounded edge, then a face that bulges (or dishes, if negative) by `dome`."""
    flat = radius - soft
    face = [(flat * i / 14, front + dome * (1 - (i / 14) ** 2)) for i in range(15)]
    edge = [(flat + soft * math.sin(a), front - soft + soft * math.cos(a)) for a in (math.pi / 2 * i / 8 for i in range(1, 9))]
    return face + edge + [(radius, back)]


def dome_profile(radius, back, base, height, fullness=2.3):
    """Cross-section of a lamp or push button: one continuous curve, fuller at the shoulder than a plain ellipse."""
    arc = [math.pi / 2 * i / 32 for i in range(33)]
    curve = [(radius * math.sin(a) ** (2 / fullness), base + height * math.cos(a) ** (2 / fullness)) for a in arc[:-1]]
    return [*curve, (radius, base), (radius, back)]


# --- Materials -----------------------------------------------------------------------------------------------------


def rgb(value):
    """An sRGB hex colour as the linear RGB Blender works in."""
    parts = [int(value[i : i + 2], 16) / 255 for i in (1, 3, 5)]
    return tuple(c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4 for c in parts)


def material(
    name, color, *, rough=0.3, coat=0.0, metal=0.0, glow=0.0, vary=0.0, wave=0.0, wave_scale=0.35, grain=0.0,
    brushed=0.0, shine=0.5
):
    """Moulded plastic or metal. `vary` shifts the shade per part, `wave` is the slight unevenness of a moulded face,
    `grain` a powder-coat texture and `brushed` fine horizontal lines."""
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nodes, links = mat.node_tree.nodes, mat.node_tree.links
    bsdf = nodes["Principled BSDF"]
    values = {
        "Base Color": (*rgb(color), 1), "Roughness": rough, "Metallic": metal, "Coat Weight": coat,
        "Coat Roughness": 0.06, "Specular IOR Level": shine, "Emission Color": (*rgb(color), 1), "Emission Strength": glow,
    }
    for key, value in values.items():
        bsdf.inputs[key].default_value = value
    if vary:
        info, spread, shade = (nodes.new(f"ShaderNode{kind}") for kind in ("ObjectInfo", "MapRange", "HueSaturation"))
        spread.inputs["To Min"].default_value, spread.inputs["To Max"].default_value = 1 - vary, 1 + vary
        shade.inputs["Color"].default_value = (*rgb(color), 1)
        links.new(info.outputs["Random"], spread.inputs["Value"])
        links.new(spread.outputs["Result"], shade.inputs["Value"])
        links.new(shade.outputs["Color"], bsdf.inputs["Base Color"])
    normal = None
    for strength, scale, stretch in ((wave, wave_scale, None), (grain, 14, None), (brushed, 5, (0.12, 9, 1))):
        if not strength:
            continue
        place, noise, bump = (nodes.new(f"ShaderNode{kind}") for kind in ("NewGeometry", "TexNoise", "Bump"))
        source = place.outputs["Position"]
        if stretch:
            squash = nodes.new("ShaderNodeVectorMath")
            squash.operation = "MULTIPLY"
            squash.inputs[1].default_value = stretch
            links.new(source, squash.inputs[0])
            source = squash.outputs[0]
        noise.inputs["Scale"].default_value = scale
        noise.inputs["Detail"].default_value = 1 if strength is wave else 3
        bump.inputs["Strength"].default_value = strength
        bump.inputs["Distance"].default_value = 0.1
        links.new(source, noise.inputs["Vector"])
        links.new(noise.outputs["Fac"], bump.inputs["Height"])
        if normal:
            links.new(normal, bump.inputs["Normal"])
        normal = bump.outputs["Normal"]
    if normal:
        links.new(normal, bsdf.inputs["Normal"])
        links.new(normal, bsdf.inputs["Coat Normal"])
    return mat


def iris(name, stops, radius, glow):
    """Concentric colour from the lens centre out, so the glass looks deep instead of like a flat disc."""
    mat = material(name, "#000000", rough=0.18, coat=1)
    nodes, links = mat.node_tree.nodes, mat.node_tree.links
    bsdf = nodes["Principled BSDF"]
    coords, flat, length, ramp = (
        nodes.new(f"ShaderNode{kind}") for kind in ("TexCoord", "VectorMath", "VectorMath", "ValToRGB")
    )
    flat.operation, length.operation = "MULTIPLY", "LENGTH"
    flat.inputs[1].default_value = (1 / (radius * UNIT), 1 / (radius * UNIT), 0)
    elements = ramp.color_ramp.elements
    while len(elements) < len(stops):
        elements.new(0.5)
    for element, (position, color) in zip(elements, stops):
        element.position, element.color = position, (*rgb(color), 1)
    links.new(coords.outputs["Object"], flat.inputs[0])
    links.new(flat.outputs[0], length.inputs[0])
    links.new(length.outputs["Value"], ramp.inputs["Fac"])
    links.new(ramp.outputs["Color"], bsdf.inputs["Base Color"])
    links.new(ramp.outputs["Color"], bsdf.inputs["Emission Color"])
    bsdf.inputs["Emission Strength"].default_value = glow
    return mat


def glass(name, tint="#FFFFFF"):
    """A clear shell that only adds reflections. It keeps what is under it sharp and noise-free in both engines."""
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    mat.surface_render_method = "BLENDED"
    nodes, links = mat.node_tree.nodes, mat.node_tree.links
    clear, shine, edge, mix = (
        nodes.new(f"ShaderNode{kind}") for kind in ("BsdfTransparent", "BsdfAnisotropic", "Fresnel", "MixShader")
    )
    clear.inputs["Color"].default_value = (*rgb(tint), 1)
    shine.inputs["Roughness"].default_value = 0.05
    edge.inputs["IOR"].default_value = 1.5
    links.new(edge.outputs[0], mix.inputs[0])
    links.new(clear.outputs[0], mix.inputs[1])
    links.new(shine.outputs[0], mix.inputs[2])
    links.new(mix.outputs[0], nodes["Material Output"].inputs["Surface"])
    return mat


def palette(style):
    if style == "brick":
        abs_plastic = {"rough": 0.22, "coat": 0.6, "wave": 0.05}
        return {
            "ledge": material("Lower red plate", "#8E1017", vary=0.05, **abs_plastic),
            "shell": material("Red ABS", "#C5161D", vary=0.09, **abs_plastic),
            "strip": material("Red ABS strip", "#CB171E", vary=0.05, **abs_plastic),
            "deep": material("Red plate under the tiles", "#5E0A10", rough=0.5),
            "frame": material("Light grey ABS", "#A9ADB2", vary=0.04, **abs_plastic),
            "ring": material("White ABS", "#EEF1F4", rough=0.2, coat=0.6),
            "black": material("Black ABS", "#1E2125", **abs_plastic),
            "blue": material("Azure ABS", "#1E9BE6", vary=0.05, **abs_plastic),
            "white": material("White key ABS", "#F1F2F0", vary=0.02, **abs_plastic),
            "yellow": material("Yellow ABS", "#FFC20A", rough=0.15, coat=0.8),
            "lcd": material("Green tile", "#35B24A", rough=0.24, coat=0.6, wave=0.04),
            "print": material("Printed ink", "#2A1216", rough=0.4),
            "print_red": material("Printed red", "#E0465A", rough=0.3, coat=0.4),
            "print_blue": material("Printed blue", "#49B4EC", rough=0.3, coat=0.4),
            "iris": iris("Transparent blue dish", [(0, "#A6F0FF"), (0.16, "#35BFEA"), (0.55, "#0A84C2"), (0.85, "#064E86"), (1, "#032643")], 23, 0.12),
        }
    if style == "anime":
        soft = {"rough": 0.34, "coat": 0.35}
        return {
            "ledge": material("Lower red shell", "#A51420", **soft),
            "shell": material("Moulded red", "#DE1F2B", **soft),
            "strip": material("Moulded red strip", "#E4212D", **soft),
            "deep": material("Red shadow line", "#7A0C17", rough=0.5),
            "frame": material("Pearl grey", "#D9DDE1", **soft),
            "ring": material("White ring", "#FAFBFC", rough=0.28, coat=0.5),
            "black": material("Soft black", "#1C1E24", **soft),
            "blue": material("Sky blue key", "#2FA4F2", **soft),
            "white": material("White key", "#F7F7F4", **soft),
            "yellow": material("Warm yellow", "#FFC91C", rough=0.2, coat=0.8),
            "lcd": material("Green screen", "#4CC463", rough=0.35, coat=0.3),
            "print": material("Slot", "#43474D", rough=0.6),
            "print_red": material("Red dot", "#E5273A", rough=0.15, coat=1, glow=0.12),
            "print_blue": material("Blue pill", "#2C8BF0", rough=0.15, coat=1, glow=0.12),
            "iris": iris("Blue lens", [(0, "#C8F4FF"), (0.22, "#6FD8FA"), (0.5, "#2BA6EE"), (0.82, "#1266C4"), (1, "#0A3C86")], 23, 0.22),
        }
    return {
        "shell": material("Coated red alloy", "#B21927", rough=0.36, coat=0.5, grain=0.05),
        "ledge": material("Lower alloy shell", "#7E1620", rough=0.36, coat=0.5, grain=0.05),
        "strip": material("Coated red strip", "#BD1D2B", rough=0.32, coat=0.6, grain=0.04),
        "deep": material("Dark red chassis", "#4A0E16", rough=0.45, metal=0.3),
        "frame": material("Brushed alloy", "#D3D7DA", rough=0.34, metal=0.55, brushed=0.12),
        "ring": material("Pearl bezel", "#E6E9E0", rough=0.26, coat=0.7),
        "black": material("Black elastomer", "#17191C", rough=0.42, coat=0.15, grain=0.04),
        # Dark enough for the small white labels the app prints on the keys.
        "blue": material("Lens blue key", "#1B74A2", rough=0.22, coat=0.9, glow=0.05),
        "white": material("Ivory key", "#ECEEE4", rough=0.26, coat=0.7),
        "yellow": material("Amber lamp", "#FFBE2B", rough=0.12, coat=1, glow=0.18),
        "lcd": material("Display green", "#BFD79A", rough=0.3, coat=0.4),
        "print": material("Dark slot", "#101214", rough=0.6),
        "print_red": material("Red lamp", "#E2384A", rough=0.12, coat=1, glow=0.2),
        "print_blue": material("Blue lamp", "#3FB2DD", rough=0.12, coat=1, glow=0.2),
        "iris": iris("Coated optics", [(0, "#D6F7FF"), (0.12, "#7FDDF7"), (0.42, "#2BA3D6"), (0.7, "#11639B"), (1, "#062A4A")], 21, 0.2),
    }


# --- Parts ---------------------------------------------------------------------------------------------------------


class Panel:
    """One image: its parts, and the rectangles the app needs from them."""

    def __init__(self, name, style, mats):
        self.name, self.style, self.mats = name, style, mats
        self.width, self.height = PANELS[name]
        self.seen = 1 - 2 * TRIM / self.width
        self.collection = bpy.data.collections.new(f"Panel {name}")
        bpy.context.scene.collection.children.link(self.collection)
        self.measured = {}
        self.random = random.Random(name)

    def at(self, x, y, z=0.0):
        return Vector(((x - self.width / 2) * UNIT, (self.height / 2 - y) * UNIT, z * UNIT))

    def add(self, name, data, location, mat):
        obj = bpy.data.objects.new(f"{self.name} {name}", data)
        obj.location = location
        data.materials.append(self.mats[mat] if isinstance(mat, str) else mat)
        self.collection.objects.link(obj)
        return obj

    def plate(self, name, outline, back, front, mat, *, bevel=0.6, holes=(), tilt=0.0):
        """A flat part with softened edges, optionally with holes cut through it. Curves keep it editable."""
        bevel = min(bevel, (front - back) / 2)
        low = [min(p[i] for p in outline) for i in (0, 1)]
        high = [max(p[i] for p in outline) for i in (0, 1)]
        middle = Vector(((low[0] + high[0]) / 2, (low[1] + high[1]) / 2))
        curve = bpy.data.curves.new(name, "CURVE")
        curve.dimensions, curve.fill_mode = "2D", "BOTH"
        curve.bevel_depth, curve.bevel_resolution, curve.offset = bevel * UNIT, 4, -bevel * UNIT
        curve.extrude = ((front - back) / 2 - bevel) * UNIT
        for index, points in enumerate((outline, *holes)):
            points = [Vector((p[0] - middle.x, middle.y - p[1])) for p in points]
            area = sum(a.x * b.y - b.x * a.y for a, b in zip(points, points[1:] + points[:1]))
            # The edge softening insets to the left of travel: outlines run anticlockwise, holes clockwise.
            if (area > 0) != (index == 0):
                points.reverse()
            spline = curve.splines.new("POLY")
            spline.points.add(len(points) - 1)
            for point, target in zip(spline.points, points):
                point.co = (target.x * UNIT, target.y * UNIT, 0, 1)
            spline.use_cyclic_u = True
            spline.use_smooth = True
        obj = self.add(name, curve, self.at(*middle, (back + front) / 2), mat)
        if tilt:
            obj.rotation_euler = [math.radians(self.random.uniform(-tilt, tilt)) for _ in range(2)] + [0]
        return obj

    def turned(self, name, center, profile, mat, *, closed=False, steps=128):
        """A round part: `profile` is its cross-section from the axis outward."""
        verts, faces, count = [], [], len(profile)
        for step in range(steps):
            angle = math.tau * step / steps
            verts += [(r * UNIT * math.cos(angle), r * UNIT * math.sin(angle), z * UNIT) for r, z in profile]
        for step in range(steps):
            here, there = step * count, (step + 1) % steps * count
            for i in range(count if closed else count - 1):
                j = (i + 1) % count
                faces.append((here + i, here + j, there + j, there + i))
        mesh = bpy.data.meshes.new(name)
        mesh.from_pydata(verts, [], faces)
        mesh.validate()
        obj = self.add(name, mesh, self.at(*center), mat)
        self.smooth(obj, 40)
        return obj

    def smooth(self, obj, angle):
        """Rounds the shading over soft edges, but keeps flat fronts perfectly flat right up to where an edge starts."""
        mesh = bmesh.new()
        mesh.from_mesh(obj.data)
        bmesh.ops.remove_doubles(mesh, verts=mesh.verts, dist=1e-5)
        bmesh.ops.recalc_face_normals(mesh, faces=mesh.faces)
        for face in mesh.faces:
            face.smooth = True
        for edge in mesh.edges:
            flat = sum(abs(face.normal.z) > 0.99999 for face in edge.link_faces)
            edge.smooth = flat != 1 and edge.calc_face_angle(0) < math.radians(angle)
        mesh.to_mesh(obj.data)
        mesh.free()

    def carve(self, obj, outlines, front, depth, soft):
        """Cuts slots and wells into a plate's front, each with its own rounded lip."""
        graph = bpy.context.evaluated_depsgraph_get()
        solid = bpy.data.meshes.new_from_object(obj.evaluated_get(graph))
        verts, faces = [], []
        levels = [(soft, front + 1)]
        levels += [(soft * (1 - math.sin(a)), front - soft * (1 - math.cos(a))) for a in (math.pi / 2 * i / 5 for i in range(6))]
        levels.append((0, front - depth))
        for outline in outlines:
            start, count = len(verts), len(outline)
            for by, z in levels:
                verts += [self.at(q.x, q.y, z) for q in shrink(outline, -by)]
            for level in range(len(levels) - 1):
                a, b = start + level * count, start + (level + 1) * count
                faces += [(a + i, a + (i + 1) % count, b + (i + 1) % count, b + i) for i in range(count)]
            faces += [tuple(range(start, start + count)), tuple(range(len(verts) - count, len(verts)))]
        tool = bpy.data.meshes.new("carving tool")
        tool.from_pydata(verts, [], faces)
        for mesh in (solid, tool):
            clean = bmesh.new()
            clean.from_mesh(mesh)
            bmesh.ops.remove_doubles(clean, verts=clean.verts, dist=1e-5)
            bmesh.ops.recalc_face_normals(clean, faces=clean.faces)
            clean.to_mesh(mesh)
            clean.free()
        cutter = bpy.data.objects.new("carving tool", tool)
        part = self.add("carved", solid, obj.location, obj.data.materials[0])
        self.collection.objects.link(cutter)
        cut = part.modifiers.new("Carve", "BOOLEAN")
        cut.operation, cut.solver, cut.object = "DIFFERENCE", "MANIFOLD", cutter
        bpy.context.view_layer.update()
        part.data = bpy.data.meshes.new_from_object(part.evaluated_get(bpy.context.evaluated_depsgraph_get()))
        part.modifiers.clear()
        name = obj.name
        for old in (obj, cutter):
            bpy.data.objects.remove(old, do_unlink=True)
        part.name = name
        self.smooth(part, 40)
        return part

    def barrel(self, name, x, y, w, h, z, mat, *, vertical, soft=0.8):
        """A cylinder lying on the panel: the hinge, or the rounded spine of the closed lid."""
        length, radius = (h, w / 2) if vertical else (w, h / 2)
        profile = [(0, 0), (radius - soft, 0)]
        profile += [(radius - soft + soft * math.sin(a), soft - soft * math.cos(a)) for a in (math.pi / 2 * i / 4 for i in range(1, 5))]
        profile += [(r, length - d) for r, d in reversed(profile)]
        obj = self.turned(name, (x + w / 2, y + h / 2), profile, mat, steps=96)
        obj.rotation_euler = (math.pi / 2, 0, 0) if vertical else (0, math.pi / 2, 0)
        obj.location = self.at(x + w / 2, y, z) if vertical else self.at(x, y + h / 2, z)
        return obj

    def measure(self, key, obj, *, inset=0.0, radius=0.0, clear=False, many=False):
        """Remembers a part to project later. `clear` parts must have nothing in front of them."""
        entry = {"object": obj, "inset": inset, "radius": radius, "clear": clear}
        if many:
            self.measured.setdefault(key, []).append(entry)
        else:
            self.measured[key] = entry


def lens_and_lights(p):
    style, face = p.style, 22
    (x, y), r = LENS, LENS_RADIUS
    if style == "brick":
        inner = 23.5
        ring = p.turned("lens ring", LENS, ring_profile(inner, r, face - 2, face + 6, 1.6), "ring", closed=True)
        p.turned("lens well", LENS, cap_profile(inner + 0.6, face - 4, face + 0.4, 0.2), "gasket")
        # The toy's lens is a clear blue dish: stepped rings around a small centre peg.
        profile = []
        for i in range(91):
            radius = 21.5 * i / 90
            z = face + 6.5 * math.sqrt(max(0, 1 - (radius / 23.5) ** 2))
            z += 0.55 * math.cos(radius * 1.25) + (1.6 if radius < 2.6 else 0)
            profile.append((radius, z))
        dish = p.turned("lens dish", LENS, profile + [(21.5, face - 1)], "iris")
    else:
        inner = 22.5 if style == "anime" else 21
        ring = p.turned("lens ring", LENS, ring_profile(inner, r, face - 2, face + 7, 2.8 if style == "anime" else 2.0), "ring", closed=True)
        if style == "crafted":
            p.turned("lens ring seat", LENS, ring_profile(r - 5.4, r - 4.4, face, face + 7.4, 0.3), "print", closed=True)
        p.turned("lens gasket", LENS, ring_profile(inner - 2, inner + 0.6, face - 2, face + 4, 0.6), "gasket", closed=True)
        dish = p.turned("lens iris", LENS, cap_profile(inner - 1.6, face - 1, face + 3.6, 0.4, -3), "iris")
        if style == "crafted":
            p.turned("lens retainer", LENS, ring_profile(12.6, 13.8, face - 1, face + 3.6, 0.5), "frame", closed=True)
            p.turned("lens inner element", LENS, dome_profile(7.5, face - 1, face + 1, 2.6), "bead")
        p.turned("lens dome", LENS, dome_profile(inner - 0.6, face + 3.4, face + 3.6, 8.5 if style == "anime" else 7, 2.1), p.mats["glass"])
    p.measure("lens", ring)
    p.measure("lensGlass", dish)

    for center, name in zip(LIGHTS, ("red", "yellow", "green")):
        mat = p.mats[f"light_{name}"]
        if style == "brick":
            lamp = p.turned(f"{name} light", center, dome_profile(13.6, face - 1, face + 1, 7, 2.5), mat)
        elif style == "anime":
            p.turned(f"{name} light seat", center, cap_profile(12, face - 1, face + 0.35, 0.3), "deep")
            lamp = p.turned(f"{name} light", center, dome_profile(10.6, face - 1, face + 0.5, 6.5), mat)
        else:
            p.turned(f"{name} light collar", center, ring_profile(9, 11.8, face - 1, face + 2.6, 0.9), "frame", closed=True)
            p.turned(f"{name} light socket", center, cap_profile(9.4, face - 1, face + 0.6, 0.2), "print")
            lamp = p.turned(f"{name} light", center, dome_profile(8.4, face - 1, face + 0.6, 5.4), mat)
        p.measure("lights", lamp, many=True)


def screw(p, center, front, angle):
    p.turned("fastener", center, cap_profile(3.3, front - 1, front + 0.9, 0.7, 0.3), "frame")
    slot = p.plate("fastener slot", box(center[0] - 2.4, center[1] - 0.45, 4.8, 0.9, 0.3), front + 0.9, front + 1.35, "print", bevel=0.05)
    slot.rotation_euler.z = math.radians(angle)


def stud(p, center, front, mat, *, hollow=True):
    if hollow:
        p.turned("stud", center, ring_profile(4.6, 8, front - 1, front + 4.6, 0.7), mat, closed=True, steps=64)
        p.turned("stud well", center, cap_profile(4.8, front - 1, front + 0.4, 0.2), "deep", steps=48)
    else:
        p.turned("stud", center, cap_profile(8.4, front - 1, front + 5.5, 0.9), mat, steps=64)


def tiles(p, pieces, back, front, mat, gap=0.55):
    """Lays tiles edge to edge with a hairline between them. Each sits a fraction of a degree off, like real bricks."""
    for index, piece in enumerate(pieces):
        points = box(*piece) if not isinstance(piece[0], tuple) else [Vector(q[:2]) for q in piece]
        middle = sum(points, Vector((0, 0))) / len(points)
        inset = shrink(points, gap / 2)
        p.plate(f"tile {index}", inset if inset else points, back, front, mat, bevel=0.7, tilt=0.16 if middle else 0)


def shrink(points, by):
    """Moves a polygon's edges inward by `by`."""
    area = sum(a.x * b.y - b.x * a.y for a, b in zip(points, points[1:] + points[:1]))
    side = 1 if area > 0 else -1
    out = []
    for i, corner in enumerate(points):
        d1 = (corner - points[i - 1]).normalized()
        d2 = (points[(i + 1) % len(points)] - corner).normalized()
        n1, n2 = Vector((-d1.y, d1.x)) * side, Vector((-d2.y, d2.x)) * side
        out.append(corner + (n1 + n2) / max(0.2, 1 + n1.dot(n2)) * by)
    return out


def printed(p, name, outline, front, mat, *, rim=1.0):
    """Ink on a tile: a colour with a thin dark outline."""
    p.plate(f"{name} outline", outline, front - 0.2, front + 0.08, "print", bevel=0.02)
    p.plate(name, shrink(outline, rim), front - 0.2, front + 0.14, mat, bevel=0.02)


def strip(p):
    """The raised strip across the top that carries the lens and lights."""
    if p.style == "brick":
        lights = [(85, 0, 30, STRIP_SHALLOW), (115, 0, 30, STRIP_SHALLOW), (145, 0, 30, STRIP_SHALLOW)]
        wedge = [(85, STRIP_SHALLOW), STEP_HIGH, STEP_LOW, (85, STRIP_DEEP)]
        pieces = [(0, 0, 38, STRIP_DEEP), (38, 0, 47, STRIP_DEEP), *lights, wedge]
        tiles(p, [*pieces, (175, 0, 127, STRIP_SHALLOW), (302, 0, 100, STRIP_SHALLOW)], 8, 22, "strip")
        p.plate("strip core", [(1, 1), (401, 1), (401, 43), (163, 43), (138, 68), (1, 68)], 6, 20, "deep", bevel=0)
        return
    r = 17 if p.style == "anime" else 12
    outline = fillet([(0, 0, r), (402, 0, r), (402, STRIP_SHALLOW, 3.6), (*STEP_HIGH, 12), (*STEP_LOW, 12), (0, STRIP_DEEP, 3.6)])
    body = p.plate("strip", outline, 8, 22, "strip", bevel=3.4 if p.style == "anime" else 1.8)
    if p.style == "crafted":
        p.plate("strip vents", box(186, 8, 78, 28), 9, 17, "print", bevel=0)
        p.carve(body, [box(192 + i * 9, 13, 3.4, 18, 1.69) for i in range(8)], 22, 8, 0.9)
        screw(p, (386, 22), 22, 35)


def frame_outline(style, rect):
    x, y, w, h = rect
    if style == "brick":
        return fillet([(x, y, 0), (x + w, y, 0), (x + w, y + h, 0), (x, y + h, 26)])
    r, cut = (9, 24) if style == "anime" else (6, 22)
    return fillet([(x, y, r), (x + w, y, r), (x + w, y + h, r), (x + cut, y + h, r), (x, y + h - cut, r)])


def main_screen(p):
    """The light grey frame, its dots and speaker, and the big blank screen."""
    style, (x, y, w, h), (sx, sy, sw, sh) = p.style, FRAME, SCREEN
    bottom = (sy + sh + (0 if style == "brick" else 4) + y + h) / 2
    dots = [(x + w / 2 - 7 + i * 14, (y + sy) / 2 + 0.5) for i in range(2)]
    lamp, speaker = (x + 50, bottom), (x + w - 50, bottom)
    front = 15
    if style == "brick":
        corner = fillet([(x, sy + sh), (sx, sy + sh), (sx, y + h), (x, y + h, sx - x - 0.1)])
        for name, piece in {
            "top a": box(x, y, 118, sy - y), "top b": box(x + 118, y, 100, sy - y), "top c": box(x + 218, y, 118, sy - y),
            "left a": box(x, sy, sx - x, 118), "left b": box(x, sy + 118, sx - x, sh - 118), "corner": corner,
            "right a": box(sx + sw, sy, x + w - sx - sw, 100), "right b": box(sx + sw, sy + 100, x + w - sx - sw, sh - 100),
            "bottom a": box(sx, sy + sh, 100, y + h - sy - sh), "bottom b": box(sx + 100, sy + sh, 100, y + h - sy - sh),
            "bottom c": box(sx + 200, sy + sh, x + w - sx - 200, y + h - sy - sh),
        }.items():
            p.plate(f"frame {name}", shrink(piece, 0.28), 8, front, "frame", bevel=0.7, tilt=0.12)
        for i, dot in enumerate(dots):
            printed(p, f"frame dot {i}", circle(dot, 5.4), front, "print_red", rim=0.8)
        printed(p, "frame lamp", circle(lamp, 7), front, "print_red", rim=0.9)
        for i in range(5):
            p.plate("speaker line", box(speaker[0] - 13, bottom - 7.6 + i * 3.6, 26, 0.9), front - 0.2, front + 0.1, "print", bevel=0.02)
        p.plate("screen surround", box(sx - 3, sy - 3, sw + 6, sh + 6), 4, 9.4, "black", bevel=0.2)
        lip = 0
    else:
        slots = [box(speaker[0] - 15, bottom - 5.8 + i * 4.6, 30, 1.8, 0.89) for i in range(3)]
        opening = box(*grow(SCREEN, 4), 7 if style == "anime" else 5)
        body = p.plate("frame", frame_outline(style, FRAME), 7, front, "frame", bevel=2.6 if style == "anime" else 1.5)
        p.carve(body, [opening], front, 20, 2 if style == "anime" else 1.4)
        p.carve(p.collection.objects[f"{p.name} frame"], slots, front, 4, 0.6)
        p.plate("frame slots", box(speaker[0] - 17, bottom - 8.5, 34, 17), 8, 12, "print", bevel=0)
        p.plate("screen gasket", box(*grow(SCREEN, 5), 7), 6, 12, "black", bevel=1.4, holes=[box(*SCREEN, 5)])
        for i, dot in enumerate([*dots, lamp]):
            r = 4 if i < 2 else 5
            p.turned("frame dot seat", dot, ring_profile(r - 0.4, r + 1.3, front - 1, front + 0.5, 0.4), "frame" if style == "crafted" else "print", closed=True, steps=64)
            p.turned("frame dot", dot, dome_profile(r, front - 1, front, 2.6), "print_red", steps=64)
        if style == "crafted":
            for corner, angle in (((x + w - 9, y + 9), 20), ((x + w - 9, y + h - 10), -40), ((x + 9, y + h - 38), 75)):
                screw(p, corner, front, angle)
        lip = 5
    panel = p.plate("main screen", box(*SCREEN, lip), 4, 9.8 if style == "brick" else 9, p.mats["screen"], bevel=0.3)
    p.measure("screen", panel, radius=lip, clear=True)


def controls(p):
    """Below the frame: scan button, small green screen, pill lights and D-pad."""
    style = p.style
    floor = 10 if style == "brick" else 11
    # Scan button.
    if style == "brick":
        p.turned("scan seat", SCAN, cap_profile(SCAN_RADIUS + 1.6, 6, floor + 0.3, 0.3), "deep")
        scan = p.turned("scan button", SCAN, dome_profile(SCAN_RADIUS, 6, floor + 1.5, 10, 2.7), "black")
    elif style == "anime":
        p.turned("scan seat", SCAN, ring_profile(SCAN_RADIUS + 0.8, SCAN_RADIUS + 4, 6, floor + 2, 1.4), "strip", closed=True)
        scan = p.turned("scan button", SCAN, dome_profile(SCAN_RADIUS, 6, floor + 1, 9, 3), "black")
    else:
        p.turned("scan collar", SCAN, ring_profile(SCAN_RADIUS + 0.5, SCAN_RADIUS + 5.5, 6, floor + 4, 1.4), "frame", closed=True)
        scan = p.turned("scan button", SCAN, cap_profile(SCAN_RADIUS - 0.4, 6, floor + 6, 2.6, -1.8), "black")
        p.turned("scan inner ring", SCAN, ring_profile(22, 23.2, floor, floor + 6.1, 0.4), "frame", closed=True)
    p.measure("scanButton", scan)

    # Small green screen.
    if style == "brick":
        mini = p.plate("mini screen", box(*MINI), 6, floor + 2.6, "lcd", bevel=0.8, tilt=0.1)
        p.measure("miniScreen", mini, inset=1, clear=True)
    else:
        rim = "print" if style == "anime" else "frame"
        p.plate("mini screen rim", box(*grow(MINI, 4.5), 7), 6, floor + 2.6, rim, bevel=1.4, holes=[box(*MINI, 3.5)])
        mini = p.plate("mini screen", box(*grow(MINI, 0.5), 3.5), 6, floor - 0.5, "lcd", bevel=0.3)
        p.measure("miniScreen", mini, inset=0.8, radius=3.5, clear=True)

    for pill, mat in zip(PILLS, ("print_red", "print_blue")):
        if style == "brick":
            printed(p, "pill", box(*pill, 6), floor, mat, rim=0.8)
        else:
            p.plate("pill seat", box(*grow(pill, 1.6), 9), 6, floor + (0.4 if style == "anime" else 1.4), "deep" if style == "anime" else "frame", bevel=0.4)
            p.plate("pill", box(*pill, 6), 6, floor + 3.4, mat, bevel=2.6)

    # D-pad.
    x, y = DPAD
    half, arm = DPAD_SIZE / 2, DPAD_ARM / 2
    if style == "brick":
        front = floor + 5
        p.plate("d-pad core", plus(DPAD, DPAD_SIZE - 1, DPAD_ARM - 1), 6, front - 1, "black", bevel=0)
        parts = [box(x - half, y - arm, DPAD_SIZE, DPAD_ARM), box(x - arm, y - half, DPAD_ARM, half - arm), box(x - arm, y + arm, DPAD_ARM, half - arm)]
        for part in parts:
            p.plate("d-pad tile", shrink(part, 0.25), 8, front, "black", bevel=0.9, tilt=0.2)
        # Measured as one part: an unseen outline of the three tiles.
        pad = p.plate("d-pad outline", plus(DPAD, DPAD_SIZE, DPAD_ARM), 2, 3, "black", bevel=0)
    else:
        if style == "crafted":
            rim = p.plate("d-pad rim", plus(DPAD, DPAD_SIZE + 9, DPAD_ARM + 9, 7, 1), 6, floor + 2.6, "frame", bevel=1.2)
            p.carve(rim, [plus(DPAD, DPAD_SIZE + 3, DPAD_ARM + 3, 5, 3)], floor + 2.6, 12, 0.8)
        pad = p.plate("d-pad", plus(DPAD, DPAD_SIZE, DPAD_ARM, 6 if style == "anime" else 4, 3), 4, floor + 6.5, "black", bevel=2.8 if style == "anime" else 1.6)
        p.turned("d-pad centre", DPAD, cap_profile(9.5, floor + 5, floor + 6.7, 0.2, -0.1), "deep_black")
        p.turned("d-pad centre dish", DPAD, cap_profile(8.6, floor + 5, floor + 7, 0.6, -0.5), "black")
        for angle in range(4):
            c, s = math.cos(angle * math.pi / 2), math.sin(angle * math.pi / 2)
            def spin(px, py, c=c, s=s):
                return x + px * c - py * s, y + px * s + py * c
            if style == "anime":
                shape, front = fillet([spin(37, 0), spin(29, 6), spin(29, -6)], 1), floor + 6.75
            else:
                shape, front = fillet([spin(32, -4), spin(35, -4), spin(35, 4), spin(32, 4)], 1), floor + 6.9
            p.plate("d-pad mark", shape, floor + 5, front, "mark" if style == "anime" else "frame", bevel=0.1)
    p.measure("dpad", pad)


def top_panel(p):
    if p.style == "brick":
        p.plate("base", box(0, 0, 402, 430), 0, 7, "deep", bevel=0.4)
        x0, x1, x2, x3 = 268, 301, 333, 366
        layout = [
            (0, 69, 33, 101), (0, 170, 33, 67), (0, 237, 33, 85), (369, 44, 33, 67), (369, 111, 33, 101), (369, 212, 33, 110),
            (100, 40, 269, 32), (33, 300.5, 40, 21.5), (0, 322, 98, 82), (0, 404, 98, 26), (98, 322, 114, 28), (98, 350, 114, 70), (98, 420, 114, 10),
            (212, 322, 56, 36), (212, 358, 56, 34), (212, 392, 56, 38),
            (x0, 322, x1 - x0, 37), (x1, 322, x2 - x1, 37), (x2, 322, 402 - x2, 37),
            (x0, 359, 134, 32), (x0, 391, x1 - x0, 39), (x1, 391, x2 - x1, 39), (x2, 391, 402 - x2, 39),
        ]
        tiles(p, layout, 4, 10, "shell")
        for x in (32, 50):
            printed(p, "printed dot", circle((x, 417), 4.6), 10, "print_red", rim=0.7)
        for x in (226.5, 253.5):
            stud(p, (x, 375), 10, "shell", hollow=False)
    else:
        anime = p.style == "anime"
        r = 17 if anime else 12
        p.plate("chassis", box(0, 0, 402, 430, r), 0, 6, "deep", bevel=1)
        holes = [
            plus(DPAD, DPAD_SIZE + (5 if anime else 4), DPAD_ARM + (5 if anime else 4), 8, 2),
            circle(SCAN, SCAN_RADIUS + 1.5), box(*grow(SCREEN, 2)), box(*grow(MINI, 2)),
        ]
        if anime:
            holes += [box(228, 398 + i * 7, 30, 3, 1.5) for i in range(3)]
        else:
            holes += [box(x, 92, 2.6, 210, 1.3) for x in (10, 17, 382.4, 389.4)]
            holes += [box(227 + i * 7.5, 396, 3, 20, 1.5) for i in range(5)]
        body = p.plate("shell", box(0, 0, 402, 430, r), 4, 11, "shell", bevel=3.4 if anime else 2)
        p.carve(body, holes, 11, 20, 1.3 if anime else 0.9)
        if anime:
            for x in (38, 56):
                p.turned("small lamp", (x, 417.5), dome_profile(4.2, 9, 11, 2.6), "print_red", steps=64)
        else:
            for corner, angle in (((13, 417), 10), ((389, 417), 60), ((389, 58), -25), ((13, 322), 40)):
                screw(p, corner, 11, angle)
    strip(p)
    lens_and_lights(p)
    main_screen(p)
    controls(p)


def bottom_panel(p):
    style = p.style
    front = 14
    step = [(LEDGE_X, 0), (LEDGE_X + LEDGE, LEDGE)]
    if style == "brick":
        p.plate("base", box(0, 0, 402, 330), 0, 5, "deep", bevel=0.4)
        tiles(p, [(LEDGE_X - 10, 0, 90, 30), (LEDGE_X + 80, 0, 86, 30)], 2, 7, "ledge")
        rx, ry, rw, rh = READOUT
        under, keys_end, low_end = ry + rh, 262.5, 320.5
        layout = [
            (0, 0, 118, ry), [(118, 0), step[0], step[1], (LEDGE_X + LEDGE, ry), (118, ry)], (LEDGE_X + LEDGE, LEDGE, 152, ry - LEDGE),
            (0, ry, rx, 66), (0, ry + 66, rx, 100), (rx + rw, ry, 28, 100), (rx + rw, ry + 100, 28, 66),
            (0, under, 134, 12), (134, under, 134, 12), (268, under, 134, 12), (0, 202, 28, 60.5), (374, 202, 28, 60.5),
            (0, keys_end, 201, 9.5), (201, keys_end, 201, 9.5), (0, 272, 28, 58), (374, 272, 28, 58),
            (28, low_end, 173, 330 - low_end), (201, low_end, 173, 330 - low_end), (236, 272, 89, 48.5), (325, 272, 49, 48.5),
        ]
        tiles(p, layout, 5, front, "shell")
        p.plate("key bed", box(27, 202, 348, 61), 4, 8, "deep", bevel=0)
        for i in range(2):
            printed(p, "printed slot", box(244 + i * 37, 277, 33, 10, 5), front, "print", rim=0.5)
        p.plate("grey plate", box(254, 293, 50, 25), front - 2, front + 2.4, "frame", bevel=0.6)
        for x in (266.5, 291.5):
            stud(p, (x, 305.5), front + 2.4, "frame")
        screen = p.plate("readout", box(*READOUT), 3, 9.6, p.mats["screen"], bevel=0.3)
        p.measure("readout", screen, clear=True)
    else:
        anime = style == "anime"
        r = 17 if anime else 12
        p.plate("chassis", box(0, 0, 402, 330, r), 0, 4, "deep", bevel=1)
        p.plate("ledge", box(0, 0, 402, 330, r), 1, 7, "ledge", bevel=2.4 if anime else 1.6, holes=[box(10, 26, 382, 290, 6)])
        outline = fillet([(0, 0, r), (*step[0], 10), (*step[1], 10), (402, LEDGE, 8), (402, 330, r), (0, 330, r)])
        gap = 1.6
        holes = [box(*grow(READOUT, 5), 8), circle(VOICE, VOICE_RADIUS + 1)]
        holes += [box(*grow(key, gap), 9 if anime else 6) for key in (*KEYS, *WHITE_KEYS)]
        if anime:
            holes += [box(247 + i * 37, 285, 30, 7, 3.5) for i in range(2)] + [box(247 + i * 37, 300, 30, 7, 3.5) for i in range(2)]
        else:
            holes += [box(248 + i * 8, 284, 3.4, 25, 1.7) for i in range(9)] + [box(x, 40, 2.6, 134, 1.3) for x in (9, 390.4)]
        body = p.plate("shell", outline, 5, front, "shell", bevel=3.2 if anime else 1.9)
        p.carve(body, holes, front, 20, 1.3 if anime else 0.9)
        p.plate("key bed", box(24, 199, 354, 66), 3, front - 3.5, "deep", bevel=0)
        p.plate("white key bed", box(24, 269, 214, 54), 3, front - 3.5, "deep", bevel=0)
        p.plate("vent floor", box(243, 279, 80, 34), 3, 8, "print", bevel=0)
        rim = "print" if anime else "frame"
        p.plate("readout rim", box(*grow(READOUT, 6), 9), 4, front + 1.6, rim, bevel=1.7, holes=[box(*READOUT, 5)])
        screen = p.plate("readout", box(*READOUT, 5), 3, 9, p.mats["screen"], bevel=0.3)
        p.measure("readout", screen, radius=5, clear=True)
        if not anime:
            for corner, angle in (((13, 20), 15), ((389, 27), -50), ((13, 317), 70), ((389, 317), 30)):
                screw(p, corner, front, angle)
    soft = {"brick": 1.1, "anime": 3.2, "crafted": 1.8}[style]
    r = {"brick": 0, "anime": 8, "crafted": 5}[style]
    lift = {"brick": 4, "anime": 6, "crafted": 5}[style]
    blue, white = (BRICK_KEYS, BRICK_WHITE_KEYS) if style == "brick" else (KEYS, WHITE_KEYS)
    for key in blue:
        obj = p.plate("blue key", box(*key, r), 4, front + lift, "blue", bevel=soft, tilt=0.18 if style == "brick" else 0)
        p.measure("keys", obj, clear=True, radius=r, many=True)
    for key in white:
        obj = p.plate("white key", box(*key, r), 4, front + lift, "white", bevel=soft, tilt=0.18 if style == "brick" else 0)
        p.measure("whiteKeys", obj, clear=True, radius=r, many=True)
    if style == "crafted":
        p.turned("voice collar", VOICE, ring_profile(VOICE_RADIUS, VOICE_RADIUS + 3.4, 6, front + 3, 1.2), "frame", closed=True)
    elif style == "anime":
        p.turned("voice seat", VOICE, ring_profile(VOICE_RADIUS - 0.4, VOICE_RADIUS + 2, 6, front + 1, 0.8), "deep", closed=True)
    lamp = p.turned("voice light", VOICE, dome_profile(VOICE_RADIUS - 0.6, 6, front + 0.5, 9.5, 2.5), "yellow")
    p.measure("voiceLight", lamp)


def cover_panel(p):
    """The lid closed over the screens. Its top edge follows the strip's step and carries on down to the latch."""
    style = p.style
    seam_end = (24, 184)
    latch = [(9, 184), (58, 221), (9, 258)]
    if style == "brick":
        p.plate("base", box(0, 0, 374, 430), 0, 9, "deep", bevel=0.4)
        spine = 372
        layout = [
            [(0, 69), STEP_LOW, seam_end, (0, 184)],
            [STEP_HIGH, (164, 118), (90, 118)], (164, 44, 98, 74), (296, 44, 76, 46), (262, 90, 110, 28),
            [(90, 118), (102, 118), (102, 206), (24, 206), seam_end], (102, 118, 68, 88), (0, 184, 24, 47), (24, 206, 44, 25),
            (68, 206, 102, 25), (0, 231, 170, 27), (0, 258, 102, 82), (102, 258, 68, 82),
            (170, 118, 202, 56), (170, 174, 202, 55), (170, 229, 202, 55), (170, 284, 202, 56),
            (0, 340, 68, 90), (68, 340, 174, 27), (68, 367, 174, 28), (68, 395, 174, 35), (242, 340, 70, 90), (312, 340, 60, 28),
        ]
        tiles(p, layout, 6, 20, "shell")
        p.plate("handle outline", box(70, 368.6, 170, 24.8, 12), 19, 20.4, "print", bevel=0.02, holes=[box(71, 369.6, 168, 22.8, 11.2)])
        # The rounded spine runs just past the edge of the image, so its rim never shows as a pale fringe.
        # Dark cores behind the segments, so the seams between them are shadow rather than see-through.
        for y, h, z in ((0, 368, -11), (368, 62, -15)):
            p.barrel("spine core", spine - 27.5, y, 60, h, z, "deep", vertical=True)
        for y, h in ((0, 28), (28, 40), (68, 50), (118, 56), (174, 55), (229, 55), (284, 56), (340, 28)):
            p.barrel("spine", spine - 28, y + 0.25, 61, h - 0.5, -10.5, "strip" if y < 40 else "shell", vertical=True)
        for y, h in ((44, 23), (67, 23)):
            p.barrel("spine notch", 264, y + 0.3, 56, h - 0.6, -10, "shell", vertical=True)
        # Lower right, the lid is cut away around the hinge: a rounded block sits lower, with a shadow gap beside it.
        for y, h in ((368, 31), (399, 31)):
            p.barrel("lower spine", spine - 28, y + 0.3, 61, h - 0.6, -14.5, "strip", vertical=True)
            p.barrel("lower knuckle", 318, y + 0.3, 44, h - 0.6, -6, "shell", vertical=True)
        tiles(p, [(340, 368, 32, 31), (340, 399, 32, 31)], 6, 16.2, "shell")
        p.plate("latch", latch, 14, 27, "yellow", bevel=1.0)
    else:
        anime = style == "anime"
        r = 17 if anime else 12
        p.plate("chassis", box(0, 0, 402, 430, r), 0, 12, "deep", bevel=1)
        lip = 1.1
        lid = fillet(
            [(0, seam_end[1] + 24 + lip, 3), (STEP_HIGH[0] + lip, STRIP_SHALLOW + lip, 6), (402, STRIP_SHALLOW + lip, 3), (402, 430, r), (0, 430, r)]
        )
        wing = fillet([(0, STRIP_DEEP + lip, 3), (STEP_LOW[0] - lip * 2.4, STRIP_DEEP + lip, 3), (0, 208 - lip * 2.4, 3)])
        soft = 3.2 if anime else 1.9
        if anime:
            holes = [box(92, 372, 160, 26, 13), box(371, 62, 2.2, 352, 1.09)]
            p.plate("handle", box(95.5, 375.5, 153, 19, 9.5), 10, 19.5, "shell", bevel=3)
        else:
            holes = [box(100 + i * 10, 372, 4, 28, 2) for i in range(16)] + [box(*rect, 1.29) for rect in ((196, 74, 160, 2.6), (196, 82, 160, 2.6), (376, 80, 2.6, 320))]
            holes.append(fillet([(150, 150, 6), (360, 150, 6), (360, 330, 6), (74, 330, 6), (74, 226, 6)]))
        body = p.plate("lid", lid, 8, 22, "strip" if anime else "shell", bevel=soft)
        p.carve(body, holes, 22, 8, 1.4 if anime else 0.9)
        p.plate("lid wing", wing, 8, 20, "shell", bevel=soft)
        if not anime:
            p.plate("inlay", fillet([(151.4, 153, 5), (357, 153, 5), (357, 327, 5), (77, 327, 5), (77, 227.4, 5)]), 8, 20.4, "strip", bevel=1.4)
            for corner, angle in (((388, 60), 25), ((388, 416), -30), ((14, 416), 65)):
                screw(p, corner, 22, angle)
        p.plate("latch seat", fillet([(4, 175, 5), (68, 221, 5), (4, 267, 5)]), 12, 23, "deep" if anime else "frame", bevel=1)
        p.plate("latch", fillet(latch, 4), 14, 28, "yellow", bevel=2.8 if anime else 1.8)
    strip(p)
    lens_and_lights(p)
    p.measure("latch", next(obj for obj in p.collection.objects if obj.name.endswith(" latch")))


def hinge_panel(p):
    """The barrel between the panels, in knuckles."""
    p.barrel("hinge core", 0.4, 1, 401.2, 14, 3.4, "deep", vertical=False)
    if p.style == "brick":
        edges = [0, 50, 100, 134, 184, 218, 268, 302, 352, 402]
        for i, (a, b) in enumerate(zip(edges, edges[1:])):
            p.barrel("knuckle", a + 0.3, 0, b - a - 0.6, 16, 4, "strip" if i % 2 else "shell", vertical=False, soft=0.7)
        return
    edges = [0, 74, 328, 402] if p.style == "anime" else [0, 62, 74, 195, 207, 328, 340, 402]
    for i, (a, b) in enumerate(zip(edges, edges[1:])):
        metal = p.style == "crafted" and i % 2
        inset = 0 if not metal else 1
        p.barrel("knuckle", a + 0.4, inset, b - a - 0.8, 16 - inset * 2, 4, "frame" if metal else "strip", vertical=False, soft=2.4 if p.style == "anime" else 1.2)


# --- Scene ---------------------------------------------------------------------------------------------------------


def studio(args):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    render = scene.render
    render.film_transparent = True
    render.image_settings.file_format = "PNG"
    render.image_settings.color_mode = "RGBA"
    render.image_settings.compression = 80
    scene.view_settings.view_transform = "Standard"
    if args.engine == "cycles":
        render.engine = "CYCLES"
        scene.cycles.samples = args.samples
        scene.cycles.use_denoising = True
        scene.cycles.max_bounces = 6
        preferences = bpy.context.preferences.addons["cycles"].preferences
        preferences.compute_device_type = "METAL"
        preferences.get_devices()
        for device in preferences.devices:
            device.use = device.type == "METAL"
        scene.cycles.device = "GPU"
    else:
        render.engine = "BLENDER_EEVEE"
        scene.eevee.taa_render_samples = args.samples
        scene.eevee.use_raytracing = True

    # The surroundings are bright low on the top left and dark straight overhead. Flat faces mirror the dark part and
    # keep their colour, while every top-left edge catches light and every lower-right edge falls away.
    world = bpy.data.worlds.new("Studio")
    world.use_nodes = True
    nodes, links = world.node_tree.nodes, world.node_tree.links
    background = nodes["Background"]
    background.inputs[0].default_value = (0.93, 0.95, 1.0, 1)
    coords, split = nodes.new("ShaderNodeTexCoord"), nodes.new("ShaderNodeSeparateXYZ")
    facing, side, above, product = (nodes.new(f"ShaderNode{kind}") for kind in ("VectorMath", "MapRange", "MapRange", "Math"))
    facing.operation = "DOT_PRODUCT"
    facing.inputs[1].default_value = (-0.66, 0.75, 0)
    for node, values in ((side, (-0.9, 0.9, 0.06, 1.5)), (above, (0.70, 0.98, 1.0, 0.16))):
        node.interpolation_type = "SMOOTHSTEP"
        for key, value in zip(("From Min", "From Max", "To Min", "To Max"), values):
            node.inputs[key].default_value = value
    product.operation = "MULTIPLY"
    links.new(coords.outputs["Generated"], facing.inputs[0])
    links.new(coords.outputs["Generated"], split.inputs[0])
    links.new(facing.outputs["Value"], side.inputs["Value"])
    links.new(split.outputs["Z"], above.inputs["Value"])
    links.new(side.outputs["Result"], product.inputs[0])
    links.new(above.outputs["Result"], product.inputs[1])
    links.new(product.outputs[0], background.inputs[1])
    scene.world = world

    camera = bpy.data.objects.new("Camera", bpy.data.cameras.new("Camera"))
    camera.location = (0, 0, 60)
    camera.data.type = "ORTHO"
    scene.collection.objects.link(camera)
    scene.camera = camera

    # A far key from the top left gives every part the same crisp shadow; the fills keep the shadows red, not black.
    for name, location, energy, size, color, target in (
        ("Key softbox", (-34, 38, 44), 21500, 13, (1.0, 0.96, 0.90), (0, 0, 0)),
        ("Cool fill", (40, -26, 34), 4200, 18, (0.78, 0.87, 1.0), (0, 0, 0)),
        ("Top strip", (0, 46, 14), 3600, 16, (1.0, 1.0, 1.0), (0, 0, 0)),
    ):
        light = bpy.data.objects.new(name, bpy.data.lights.new(name, "AREA"))
        light.data.energy, light.data.size, light.data.color = energy, size, color
        light.data.shape = "DISK"
        light.location = location
        light.rotation_euler = (light.location - Vector(target)).to_track_quat("Z", "Y").to_euler()
        # Only the key and the strip show up as highlights; a fill's reflection would hint at a second lamp.
        light.visible_glossy = "fill" not in name
        light.data.specular_factor = float(light.visible_glossy)
        scene.collection.objects.link(light)
    if args.engine == "cycles":
        sheen_card(scene)
    return scene


def sheen_card(scene):
    """A soft pool of light overhead, seen only in reflections: it gives the flat, glossy faces a gradient to mirror."""
    mesh = bpy.data.meshes.new("Sheen card")
    mesh.from_pydata([(-60, -60, 0), (60, -60, 0), (60, 60, 0), (-60, 60, 0)], [], [(0, 1, 2, 3)])
    card = bpy.data.objects.new("Sheen card", mesh)
    card.location = (0, 0, 50)
    card.visible_camera = card.visible_diffuse = card.visible_shadow = False
    mat = bpy.data.materials.new("Sheen card")
    mat.use_nodes = True
    nodes, links = mat.node_tree.nodes, mat.node_tree.links
    coords, offset, spread, fade, light = (
        nodes.new(f"ShaderNode{kind}") for kind in ("TexCoord", "VectorMath", "VectorMath", "MapRange", "Emission")
    )
    offset.operation, spread.operation = "ADD", "LENGTH"
    offset.inputs[1].default_value = (13, -15, 0)
    fade.interpolation_type = "SMOOTHSTEP"
    for key, value in {"From Min": 0, "From Max": 34, "To Min": 0.5, "To Max": 0}.items():
        fade.inputs[key].default_value = value
    links.new(coords.outputs["Object"], offset.inputs[0])
    links.new(offset.outputs[0], spread.inputs[0])
    links.new(spread.outputs["Value"], fade.inputs["Value"])
    links.new(fade.outputs[0], light.inputs["Strength"])
    links.new(light.outputs[0], nodes["Material Output"].inputs["Surface"])
    mesh.materials.append(mat)
    scene.collection.objects.link(card)


def frame_shot(scene, panels, current, width):
    """Shows one panel and fits the camera to it exactly."""
    for panel in panels:
        panel.collection.hide_render = panel.collection.hide_viewport = panel is not current
    scene.render.resolution_x = width
    scene.render.resolution_y = round(width * current.height / current.width)
    # Blender's ortho scale spans the longer side.
    scene.camera.data.ortho_scale = max(current.width, current.height) * UNIT * current.seen
    bpy.context.view_layer.update()


def measure(scene, panel):
    """Projects each measured part through the camera, and proves the blank parts really are unobstructed."""
    graph = bpy.context.evaluated_depsgraph_get()

    def rectangle(entry):
        obj = entry["object"].evaluated_get(graph)
        mesh = obj.to_mesh()
        points = [world_to_camera_view(scene, scene.camera, obj.matrix_world @ v.co) for v in mesh.vertices]
        obj.to_mesh_clear()
        dx, dy = entry["inset"] / panel.width, entry["inset"] / panel.height
        left, right = min(q.x for q in points) + dx, max(q.x for q in points) - dx
        top, bottom = 1 - max(q.y for q in points) + dy, 1 - min(q.y for q in points) - dy
        rect = {"x": left, "y": top, "width": right - left, "height": bottom - top}
        if entry["clear"]:
            unobstructed(entry, rect)
        rect = {key: round(value, 6) for key, value in rect.items()}
        if entry["radius"]:
            rect["cornerRadius"] = round(entry["radius"] / panel.width, 6)
        return rect

    def unobstructed(entry, rect):
        skip = (entry["radius"] + 1.2) / panel.width
        for i in range(41):
            for j in range(41):
                u = rect["x"] + rect["width"] * (0.0015 + 0.997 * i / 40)
                v = rect["y"] + rect["height"] * (0.0025 + 0.995 * j / 40)
                edge_x = min(u - rect["x"], rect["x"] + rect["width"] - u)
                edge_y = min(v - rect["y"], rect["y"] + rect["height"] - v) * panel.height / panel.width
                if edge_x < skip and edge_y < skip:
                    continue
                x, y = ((0.5 + (q - 0.5) * panel.seen) * size for q, size in ((u, panel.width), (v, panel.height)))
                origin = panel.at(x, y, 300)
                hit, _, _, _, obj, _ = scene.ray_cast(graph, origin, (0, 0, -1))
                if not hit or obj.name != entry["object"].name:
                    raise RuntimeError(f"{entry['object'].name} is covered by {obj.name if hit else 'nothing'} at {u:.3f}, {v:.3f}")

    return {key: [rectangle(e) for e in part] if isinstance(part, list) else rectangle(part) for key, part in panel.measured.items()}


def draw_check(path, rects, width, height):
    """Draws the measured rectangles over a render."""
    command = ["magick", str(path), "-background", "white", "-flatten", "-fill", "none", "-strokewidth", str(max(1, width // 300)), "-stroke", "#00FF66"]
    for part in rects.values():
        for rect in part if isinstance(part, list) else [part]:
            x, y = rect["x"] * width, rect["y"] * height
            command += ["-draw", f"rectangle {x:.1f},{y:.1f} {x + rect['width'] * width:.1f},{y + rect['height'] * height:.1f}"]
    subprocess.run([*command, str(path.with_name(f"{path.stem}-check.png"))], check=True)


def main():
    args = arguments()
    args.output.mkdir(parents=True, exist_ok=True)
    output = args.output.resolve()
    scene = studio(args)
    mats = palette(args.style)
    lamp = {"rough": 0.12, "coat": 1.0, "glow": 0.0 if args.style == "brick" else 0.16}
    mats |= {
        "glass": glass("Clear glass"),
        "screen": material("Blank screen", "#070D0D", rough=0.42, shine=0.22),
        "gasket": material("Lens gasket", "#0B0D11", rough=0.4),
        "deep_black": material("Black groove", "#050506", rough=0.6),
        "bead": material("Lens bead", "#9FE6FA", rough=0.1, coat=1, glow=0.25),
        "mark": material("D-pad mark", "#3A3E46", rough=0.5),
        "light_red": material("Red light", "#D21F36" if args.style == "brick" else "#F0303F", **lamp),
        "light_yellow": material("Yellow light", "#FFC20A", **lamp),
        "light_green": material("Green light", "#1F9E3D" if args.style == "brick" else "#33C25A", **lamp),
    }
    build = {"top": top_panel, "bottom": bottom_panel, "cover": cover_panel, "hinge": hinge_panel}
    panels = [Panel(name, args.style, mats) for name in PANELS]
    for panel in panels:
        build[panel.name](panel)

    metadata = {
        "style": args.style,
        "source": "blender-scanner-device.py",
        "camera": "Orthographic, straight on; rectangles are fractions of each image from its top left",
        "panels": {},
    }
    for panel in panels:
        frame_shot(scene, panels, panel, args.width)
        width, height = scene.render.resolution_x, scene.render.resolution_y
        rects = measure(scene, panel)
        metadata["panels"][panel.name] = {
            "width": width, "height": height, "logicalSize": {"width": panel.width, "height": panel.height}, **rects,
        }
        if panel.name in args.panels:
            path = output / f"{args.style}-{panel.name}.png"
            scene.render.filepath = str(path)
            bpy.ops.render.render(write_still=True)
            if args.check and rects:
                draw_check(path, rects, width, height)
    (output / f"{args.style}.json").write_text(json.dumps(metadata, indent=2) + "\n")

    parts = [str(output / f"{args.style}-{name}.png") for name in ("top", "hinge", "bottom")]
    if all(Path(part).exists() for part in parts):
        subprocess.run(["magick", "-background", "none", *parts, "-append", "-resize", "600x", str(output / f"{args.style}-assembled.png")], check=True)

    frame_shot(scene, panels, panels[0], args.width)
    bpy.context.preferences.filepaths.save_version = 0
    bpy.ops.wm.save_as_mainfile(filepath=str(output / f"{args.style}.blend"), compress=True)


main()
