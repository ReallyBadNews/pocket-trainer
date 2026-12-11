"""Render the camera companion's turntable as a 6 x 4 sprite sheet.
blender -b assets/blender/pip.blend -P scripts/blender-pip-spin.py
"""
import math
import subprocess
import tempfile
from pathlib import Path

import bpy
from mathutils import Matrix

scene = bpy.context.scene
scene.render.resolution_x = scene.render.resolution_y = 288
scene.cycles.samples = 5
parts = [(o, o.matrix_world.copy()) for o in scene.objects if o.type == "MESH"]
atlas = Path(__file__).resolve().parents[1] / "assets/crafted/pip-spin.png"
with tempfile.TemporaryDirectory() as directory:
    for i in range(24):
        angle = i * math.tau / 24
        for part, transform in parts:
            pose = transform.copy()
            if part.name.startswith("Stabilizer"):
                pivot = Matrix.Translation((math.copysign(1.05, pose.translation.x), 0, .1))
                flap = math.copysign(.32, pose.translation.x) * math.sin(angle * 3)
                pose = pivot @ Matrix.Rotation(flap, 4, 'Y') @ pivot.inverted() @ pose
            part.matrix_world = Matrix.Rotation(angle, 4, 'Z') @ pose
        scene.render.filepath = str(Path(directory) / f"{i:02d}.png")
        bpy.ops.render.render(write_still=True)
    subprocess.run(["ffmpeg", "-loglevel", "error", "-y", "-i", directory + "/%02d.png",
                    "-vf", "tile=6x4", "-frames:v", "1", str(atlas)], check=True)
