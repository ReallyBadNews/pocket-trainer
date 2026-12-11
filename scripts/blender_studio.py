"""Shared lighting, materials and molded parts for Pocket Pokédex renders."""

import math
from pathlib import Path

import bpy
from mathutils import Vector


ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "assets" / "crafted"
SOURCE = ROOT / "assets" / "blender"
OUT.mkdir(parents=True, exist_ok=True)
SOURCE.mkdir(parents=True, exist_ok=True)


def _set_input(node, names, value):
    for name in names:
        socket = node.inputs.get(name)
        if socket is not None:
            socket.default_value = value
            return


def material(
    name,
    rgb,
    *,
    metal=0.0,
    rough=0.3,
    coat=0.18,
    coat_rough=0.12,
    emission=None,
    emission_strength=0.0,
    transmission=0.0,
    alpha=1.0,
    micro=0.0,
):
    """Create a physically plausible procedural finish."""
    mat = bpy.data.materials.new(name)
    mat.diffuse_color = (*rgb, alpha)
    mat.use_nodes = True
    nodes = mat.node_tree.nodes
    links = mat.node_tree.links
    bsdf = nodes.get("Principled BSDF")
    _set_input(bsdf, ("Base Color",), (*rgb, 1))
    _set_input(bsdf, ("Metallic",), metal)
    _set_input(bsdf, ("Roughness",), rough)
    _set_input(bsdf, ("Coat Weight", "Clearcoat"), coat)
    _set_input(bsdf, ("Coat Roughness", "Clearcoat Roughness"), coat_rough)
    _set_input(bsdf, ("Transmission Weight", "Transmission"), transmission)
    _set_input(bsdf, ("Alpha",), alpha)
    if emission is not None:
        _set_input(bsdf, ("Emission Color", "Emission"), (*emission, 1))
        _set_input(bsdf, ("Emission Strength",), emission_strength)
    if alpha < 1:
        mat.surface_render_method = "DITHERED"
    if micro:
        noise = nodes.new("ShaderNodeTexNoise")
        noise.inputs["Scale"].default_value = 95 if metal < 0.5 else 165
        noise.inputs["Detail"].default_value = 3.0
        noise.inputs["Roughness"].default_value = 0.7
        bump = nodes.new("ShaderNodeBump")
        bump.inputs["Strength"].default_value = micro
        bump.inputs["Distance"].default_value = 0.025
        links.new(noise.outputs["Fac"], bump.inputs["Height"])
        links.new(bump.outputs["Normal"], bsdf.inputs["Normal"])
    return mat


def setup(scale=3.4):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    # Blender 5.2 exposes Eevee under the stable BLENDER_EEVEE identifier.
    scene.render.engine = "BLENDER_EEVEE"
    scene.render.resolution_x = 1024
    scene.render.resolution_y = 1024
    scene.render.resolution_percentage = 100
    scene.render.image_settings.file_format = "PNG"
    scene.render.image_settings.color_mode = "RGBA"
    scene.render.film_transparent = True
    scene.render.image_settings.color_depth = "8"
    scene.render.image_settings.compression = 18
    scene.world = bpy.data.worlds.new("Neutral photo studio")
    scene.world.use_nodes = True
    background = scene.world.node_tree.nodes["Background"]
    background.inputs[0].default_value = (0.15, 0.18, 0.23, 1)
    background.inputs[1].default_value = 0.22
    try:
        scene.view_settings.look = "AgX - Medium High Contrast"
    except TypeError:
        pass

    bpy.ops.object.camera_add(location=(3.3, -7.4, 3.0))
    cam = bpy.context.object
    cam.name = "Product Camera"
    cam.rotation_euler = (Vector((0, 0, 0)) - cam.location).to_track_quat("-Z", "Y").to_euler()
    cam.data.type = "ORTHO"
    cam.data.ortho_scale = scale
    cam.data.lens = 65
    scene.camera = cam

    lights = [
        ("Large softbox", (-3.5, -4.5, 6.2), 780, 4.8, (1.0, 0.82, 0.69)),
        ("Cool fill", (4.5, -2.0, 2.4), 430, 3.7, (0.60, 0.78, 1.0)),
        ("Rim strip", (0.5, 3.8, 4.8), 920, 2.8, (0.80, 0.90, 1.0)),
    ]
    for name, location, energy, size, color in lights:
        bpy.ops.object.light_add(type="AREA", location=location)
        light = bpy.context.object
        light.name = name
        light.data.energy = energy
        light.data.color = color
        light.data.shape = "DISK"
        light.data.size = size
        light.rotation_euler = (-light.location).to_track_quat("-Z", "Y").to_euler()
    return scene


def _smooth(obj):
    if obj.type == "MESH":
        for polygon in obj.data.polygons:
            polygon.use_smooth = True
    return obj


def _weighted_normals(obj):
    try:
        obj.modifiers.new("Weighted surface normals", "WEIGHTED_NORMAL")
    except RuntimeError:
        pass


def sphere(name, location, scale, mat, segments=72):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=segments, ring_count=36, location=location)
    obj = bpy.context.object
    obj.name = name
    obj.scale = scale
    obj.data.materials.append(mat)
    return _smooth(obj)


def cube(name, location, scale, mat, bevel=0.1, rotation=(0, 0, 0)):
    bpy.ops.mesh.primitive_cube_add(size=1, location=location, rotation=rotation)
    obj = bpy.context.object
    obj.name = name
    obj.dimensions = scale
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    obj.data.materials.append(mat)
    if bevel:
        modifier = obj.modifiers.new("Precision molded radius", "BEVEL")
        modifier.width = bevel
        modifier.segments = 6
    _weighted_normals(obj)
    return obj


def cylinder(name, location, radius, depth, mat, vertices=96, rotation=(math.pi / 2, 0, 0), bevel=0.035):
    bpy.ops.mesh.primitive_cylinder_add(
        vertices=vertices,
        radius=radius,
        depth=depth,
        location=location,
        rotation=rotation,
    )
    obj = bpy.context.object
    obj.name = name
    obj.data.materials.append(mat)
    if bevel:
        modifier = obj.modifiers.new("Machined edge radius", "BEVEL")
        modifier.width = bevel
        modifier.segments = 5
    _weighted_normals(obj)
    return _smooth(obj)
