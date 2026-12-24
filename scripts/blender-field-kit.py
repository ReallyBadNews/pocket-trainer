"""blender -b --factory-startup -P scripts/blender-field-kit.py"""
import sys
from pathlib import Path

import bpy

sys.path.insert(0, str(Path(__file__).resolve().parent))
from blender_studio import OUT, SOURCE, cube, cylinder, material, setup, sphere


def studio():
    scene = setup(3.65)
    scene.render.engine = "CYCLES"
    scene.cycles.samples = 12
    scene.render.resolution_x = scene.render.resolution_y = 512
    scene.camera.location = (-3.2, -9, 2.9)
    scene.camera.rotation_euler = (-scene.camera.location).to_track_quat("-Z", "Y").to_euler()
    return scene


def finish(name):
    bpy.ops.wm.save_as_mainfile(filepath=str(SOURCE / (name + ".blend")), compress=True)
    scene.render.filepath = str(OUT / (name + ".png"))
    bpy.ops.render.render(write_still=True)


scene = studio()
red = material("Poppy enamel", (.82,.016,.038), coat=.55)
ink = material("Midnight glass", (.004,.012,.032), metal=.4, rough=.16)
ivory = material("Porcelain", (.93,.96,1))
gold = material("Honey", (1,.46,.008), metal=.24)
aqua = material("Ice LEDs", (.01,.58,1), emission=(0,.6,1), emission_strength=2)
sphere("Floating shell", (0,0,0), (1.13,.84,.97), red)
sphere("Face trim", (0,-.47,.03), (1,.49,.75), ivory)
sphere("Visor", (0,-.54,.03), (.95,.51,.69), ink)
for side in [-1,1]:
    x = side*.47
    sphere("Eye", (x,-.99,.13), (.082,.06,.19), aqua)
    for i in range(2):
        sphere("Blush", (x+side*(.08+i*.08),-.946+i*.037,-.085), (.021,.028,.053), gold)
    wing = sphere("Stabilizer", (side*1.25,0,.18), (.48,.28,.19), ivory)
    wing.rotation_euler.y = -side*.56
    sphere("Pivot", (side*1.055,0,.1), (.15,.33,.33), gold)
    sphere("Boot", (side*.53,0,-.8), (.28,.38,.24), ink)
    cube("Aerial", (side*.69,0,.95), (.12,.14,.56), ink,.055,(0,side*.49,0))
    sphere("Signal", (side*.82,0,1.19), (.16,.16,.16), gold)
for i in range(17):
    x = (i-8)*.019
    sphere("Smile", (x,-1.038,-.115+3*x*x), (.025,)*3, aqua, 16)
for label,y,r,m in [("Barrel",-.67,.27,ink),("Trim",-.75,.22,gold),("Optic",-.81,.16,ink),("Glow",-.86,.105,aqua)]:
    cylinder(label,(0,y,-.64),r,.15,m)
finish("pip")

scene = studio()
blue = material("Lagoon leather", (.014,.14,.43), micro=.5)
gold = material("Gilding", (1,.53,.043), metal=.58)
white = material("Pages", (.89,.95,1))
dark = material("Binding", (.01,.03,.08))
cube("Page block",(0,0,0),(1.88,.46,2.48),white,.065)
for y in [-.27,.27]:
    cube("Cover",(0,y,0),(2.04,.13,2.62),blue,.06)
cube("Spine",(-.94,0,0),(.32,.69,2.62),dark,.15)
for z in [-.88,.88]:
    cube("Band",(-.94,0,z),(.34,.71,.13),gold,.06)
for x in [-.66,.91]:
    cube("Foil rule",(x,-.34,0),(.022,.015,2.38),gold,.006)
for z in [-1.18,1.18]:
    cube("Foil rule",(.12,-.34,z),(1.58,.015,.022),gold,.006)
for i in range(3):
    cube("Page marker", (1,.04*i-.12,.82-.32*i), (.31,.032,.24), [gold,blue,dark][i],.014)
cylinder("Seal",(.12,-.36,0),.56,.072,gold)
cylinder("Inset",(.12,-.41,0),.46,.06,dark)
for a in [.785,-.785]:
    cube("Star",(.12,-.46,0),(.48,.055,.48),gold,.025,(0,a,0))
cube("Star rays",(.12,-.46,0),(.48,.055,.48),gold,.025)
sphere("Cabochon",(.12,-.5,0),(.19,.09,.19),blue)
finish("star-album")
