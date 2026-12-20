# MY_IA · Generador 3D local con Blender (sin conexión, geometría real)
# Uso: blender -b --factory-startup --python gen3d_blender.py -- <mode> <out.glb> <out.blend> <out.obj> <out.fbx> <source.glb|-> <imagen|-> <prompt...>
#   mode: generate | edit   (edit sin instrucción reconocible = convertir/reexportar)
import bpy, sys, os, math, unicodedata
from mathutils import Vector, Euler

argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
mode = argv[0] if len(argv) > 0 else 'generate'
out_glb, out_blend, out_obj, out_fbx = argv[1], argv[2], argv[3], argv[4]
source = argv[5] if len(argv) > 5 and argv[5] != '-' else ''
image = argv[6] if len(argv) > 6 and argv[6] != '-' else ''
prompt = ' '.join(argv[7:]) if len(argv) > 7 else ''
low = prompt.lower()
low_normalized = ''.join(c for c in unicodedata.normalize('NFD', low) if unicodedata.category(c) != 'Mn')

# Limpiar escena (factory-startup trae cubo/cámara/luz por defecto)
bpy.ops.object.select_all(action='SELECT')
bpy.ops.object.delete()
for coll in (bpy.data.meshes, bpy.data.curves, bpy.data.armatures, bpy.data.materials, bpy.data.cameras, bpy.data.lights):
    for item in list(coll):
        if item.users == 0:
            coll.remove(item)

COLORS = {
    'negro': (0.03, 0.03, 0.035), 'negra': (0.03, 0.03, 0.035), 'blanco': (0.92, 0.92, 0.9), 'blanca': (0.92, 0.92, 0.9),
    'gris': (0.45, 0.47, 0.5), 'marrón': (0.35, 0.2, 0.1), 'marron': (0.35, 0.2, 0.1), 'naranja': (0.9, 0.45, 0.12),
    'rojo': (0.8, 0.08, 0.08), 'roja': (0.8, 0.08, 0.08), 'azul': (0.08, 0.25, 0.9), 'verde': (0.08, 0.65, 0.25),
    'rosa': (0.95, 0.5, 0.7), 'morado': (0.45, 0.15, 0.75), 'púrpura': (0.45, 0.15, 0.75), 'dorado': (0.9, 0.65, 0.15),
    'plateado': (0.75, 0.78, 0.82), 'turquesa': (0.05, 0.8, 0.75), 'amarillo': (0.95, 0.8, 0.15),
}
def find_color(text, default):
    best, bestpos = None, 10 ** 9
    for w, c in COLORS.items():
        p = text.find(w)
        if p >= 0 and p < bestpos:
            bestpos, best = p, c
    return best if best is not None else default

def color_near(words, default):
    """Color mencionado justo despues de una palabra objetivo (p. ej. 'pelo negro', 'camiseta azul')."""
    best, bestpos = None, 10 ** 9
    for w in words:
        idx = low.find(w)
        if idx < 0:
            continue
        seg = low[idx:idx + 45]
        for cw, c in COLORS.items():
            p = seg.find(cw)
            if p >= 0 and p < bestpos:
                bestpos, best = p, c
    return best if best is not None else default

_mats = {}
def mat(name, rgb, rough=0.85, metal=0.0):
    if name in _mats:
        return _mats[name]
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    bsdf = m.node_tree.nodes.get('Principled BSDF')
    bsdf.inputs['Base Color'].default_value = (rgb[0], rgb[1], rgb[2], 1.0)
    bsdf.inputs['Roughness'].default_value = rough
    bsdf.inputs['Metallic'].default_value = metal
    if name == 'Skin':
        try:
            bsdf.inputs['Subsurface Weight'].default_value = 0.35
        except Exception:
            pass
    if rough >= 0.6 and metal < 0.5:
        # Variación procedural (color ±13% + relieve) para piel/pelaje/ropa: superficie menos plana
        nodes = m.node_tree.nodes; links = m.node_tree.links
        noise = nodes.new('ShaderNodeTexNoise')
        noise.inputs['Scale'].default_value = 7.0
        noise.inputs['Detail'].default_value = 4.0
        noise.inputs['Roughness'].default_value = 0.7
        bump = nodes.new('ShaderNodeBump')
        bump.inputs['Strength'].default_value = 0.22
        bump.inputs['Distance'].default_value = 0.02
        links.new(noise.outputs['Fac'], bump.inputs['Height'])
        links.new(bump.outputs['Normal'], bsdf.inputs['Normal'])
    _mats[name] = m
    return m

def finish(obj, material=None, smooth=True):
    if material:
        obj.data.materials.append(material)
    bpy.context.view_layer.objects.active = obj
    try:
        bpy.ops.object.shade_smooth()
    except Exception:
        pass
    if smooth:
        # Superficie subdividida: silueta orgánica suave en vez de primitiva facetada
        try:
            mod = obj.modifiers.new('Subdiv', 'SUBSURF')
            mod.levels = 1; mod.render_levels = 1
        except Exception:
            pass
    return obj

def sphere(name, loc, scale, material):
    bpy.ops.mesh.primitive_uv_sphere_add(radius=1.0, segments=20, ring_count=12, location=loc)
    o = bpy.context.active_object; o.name = name; o.scale = scale
    return finish(o, material)

def box(name, loc, scale, material, rot=(0, 0, 0)):
    bpy.ops.mesh.primitive_cube_add(size=1.0, location=loc)
    o = bpy.context.active_object; o.name = name; o.scale = scale; o.rotation_euler = rot
    return finish(o, material, smooth=False)

def cyl_between(name, p1, p2, r, material):
    a, b = Vector(p1), Vector(p2)
    d = b - a; length = d.length
    bpy.ops.mesh.primitive_cylinder_add(radius=r, depth=length, vertices=14, location=(a + b) / 2)
    o = bpy.context.active_object; o.name = name
    o.rotation_mode = 'QUATERNION'
    o.rotation_quaternion = Vector((0, 0, 1)).rotation_difference(d.normalized())
    return finish(o, material)

def cone(name, loc, r1, r2, depth, material, rot=(0, 0, 0)):
    bpy.ops.mesh.primitive_cone_add(radius1=r1, radius2=r2, depth=depth, vertices=18, location=loc)
    o = bpy.context.active_object; o.name = name; o.rotation_euler = rot
    return finish(o, material)

def mat_glow(name, rgb, emission, strength=2.4, rough=0.4, metal=0.0):
    """Material con emisión (circuitos neón, ojos cibernéticos, líquidos brillantes)."""
    if name in _mats:
        return _mats[name]
    m = bpy.data.materials.new(name); m.use_nodes = True
    bsdf = m.node_tree.nodes.get('Principled BSDF')
    bsdf.inputs['Base Color'].default_value = (rgb[0], rgb[1], rgb[2], 1.0)
    bsdf.inputs['Roughness'].default_value = rough
    bsdf.inputs['Metallic'].default_value = metal
    try:
        bsdf.inputs['Emission Color'].default_value = (emission[0], emission[1], emission[2], 1.0)
        bsdf.inputs['Emission Strength'].default_value = strength
    except Exception:
        pass
    _mats[name] = m
    return m

def mat_glass(name, rgb, alpha=0.35):
    m = mat(name, rgb, 0.15, 0.0)
    try:
        m.node_tree.nodes.get('Principled BSDF').inputs['Alpha'].default_value = alpha
    except Exception:
        pass
    return m

def ref_dominant_color(path):
    try:
        img = bpy.data.images.load(path)
        px = img.pixels[:]
        step = 401
        r = g = b = n = 0.0
        for i in range(0, len(px) - 3, step * 4):
            if px[i + 3] < 0.4:
                continue
            r += px[i]; g += px[i + 1]; b += px[i + 2]; n += 1
        if n > 0:
            print(f'REF_COLOR {r/n:.3f} {g/n:.3f} {b/n:.3f}')
            return (r / n, g / n, b / n)
    except Exception as e:
        print(f'REF_COLOR_FAIL {e}')
    return None

def add_rig(parts):
    """parts: lista (obj, bone_name). Crea armature humanoide y skin rígido por pieza."""
    arm_data = bpy.data.armatures.new('Armature')
    arm = bpy.data.objects.new('Armature', arm_data)
    bpy.context.collection.objects.link(arm)
    bones = [
        ('hips', None, (0, 0, 0.92), (0, 0, 1.12)),
        ('spine', 'hips', (0, 0, 1.12), (0, 0, 1.34)),
        ('chest', 'spine', (0, 0, 1.34), (0, 0, 1.56)),
        ('neck', 'chest', (0, 0, 1.56), (0, 0, 1.68)),
        ('head', 'neck', (0, 0, 1.68), (0, 0, 1.92)),
        ('upper_arm.L', 'chest', (-0.22, 0, 1.52), (-0.44, 0, 1.3)),
        ('forearm.L', 'upper_arm.L', (-0.44, 0, 1.3), (-0.52, 0, 1.1)),
        ('upper_arm.R', 'chest', (0.22, 0, 1.52), (0.44, 0, 1.3)),
        ('forearm.R', 'upper_arm.R', (0.44, 0, 1.3), (0.52, 0, 1.1)),
        ('thigh.L', 'hips', (-0.11, 0, 0.92), (-0.13, 0, 0.5)),
        ('shin.L', 'thigh.L', (-0.13, 0, 0.5), (-0.14, 0, 0.09)),
        ('thigh.R', 'hips', (0.11, 0, 0.92), (0.13, 0, 0.5)),
        ('shin.R', 'thigh.R', (0.13, 0, 0.5), (0.14, 0, 0.09)),
    ]
    bpy.context.view_layer.objects.active = arm
    bpy.ops.object.mode_set(mode='EDIT')
    eb = arm_data.edit_bones
    for name, parent, head, tail in bones:
        b = eb.new(name); b.head = head; b.tail = tail
        if parent:
            b.parent = eb[parent]
    bpy.ops.object.mode_set(mode='OBJECT')
    for obj, bone in parts:
        if obj is None or bone not in arm_data.bones:
            continue
        vg = obj.vertex_groups.new(name=bone)
        vg.add(list(range(len(obj.data.vertices))), 1.0, 'REPLACE')
        mod = obj.modifiers.new('Armature', 'ARMATURE')
        mod.object = arm
        obj.parent = arm
    return arm

def build_humanoid(robot=False, fantasy=False):
    skin_c = color_near(['piel'], (0.85, 0.62, 0.42)) if not robot else (0.72, 0.76, 0.8)
    hair_c = color_near(['pelo', 'cabello'], (0.16, 0.1, 0.06))
    shirt_c = ref_color if (ref_color and ('imagen' in low or 'referencia' in low or 'foto' in low)) else color_near(['camiseta', 'camisa', 'ropa', 'vestido'], (0.1, 0.35, 0.8))
    pants_c = color_near(['pantalón', 'pantalon', 'pantalones'], (0.12, 0.14, 0.2))
    if len(ref_colors) >= 2:
        # Fusión local por paleta: tono de piel de la 1ª referencia, pelo de la 2ª, ropa de la 3ª (o última)
        def _mix(a, b, f):
            return tuple(a[i] * f + b[i] * (1 - f) for i in range(3))
        if 'piel' not in low:
            skin_c = _mix(ref_colors[0], (0.85, 0.62, 0.42), 0.45)
        hair_c = tuple(c * 0.65 for c in ref_colors[1])
        shirt_c = ref_colors[2] if len(ref_colors) > 2 else ref_colors[-1]
    skin = mat('Skin', skin_c, 0.55, 0.85 if robot else 0.0)
    shirt = mat('Shirt', shirt_c, 0.4 if robot else 0.85, 0.8 if robot else 0.0)
    pants = mat('Pants', pants_c, 0.4 if robot else 0.9, 0.7 if robot else 0.0)
    hairm = mat('Hair', hair_c, 0.7)
    dark = mat('Dark', (0.05, 0.05, 0.06), 0.35)
    eye = mat('Eye', (0.0, 0.75, 0.85) if robot else (0.04, 0.03, 0.03), 0.25)
    parts = []
    def P(obj, bone):
        parts.append((obj, bone)); return obj
    P(sphere('Pelvis', (0, 0, 1.0), (0.21, 0.15, 0.15), pants), 'hips')
    P(cone('Torso', (0, 0, 1.31), 0.21, 0.17, 0.62, shirt), 'chest')
    P(sphere('ShoulderL', (-0.21, 0, 1.55), (0.09, 0.09, 0.09), shirt), 'chest')
    P(sphere('ShoulderR', (0.21, 0, 1.55), (0.09, 0.09, 0.09), shirt), 'chest')
    P(cyl_between('Neck', (0, 0, 1.58), (0, 0, 1.72), 0.055, skin), 'neck')
    P(sphere('Head', (0, 0, 1.82), (0.155, 0.165, 0.185), skin), 'head')
    if robot:
        P(cyl_between('Antenna', (0, 0, 1.98), (0, 0, 2.12), 0.015, dark), 'head')
        P(sphere('AntennaTip', (0, 0, 2.16), (0.045, 0.045, 0.045), eye), 'head')
    else:
        P(sphere('Hair', (0, 0.035, 1.93), (0.17, 0.18, 0.145), hairm), 'head')
    P(sphere('EyeL', (-0.055, -0.148, 1.85), (0.018, 0.014, 0.024), eye), 'head')
    P(sphere('EyeR', (0.055, -0.148, 1.85), (0.018, 0.014, 0.024), eye), 'head')
    P(cone('Nose', (0, -0.165, 1.79), 0.022, 0.004, 0.05, skin, rot=(math.radians(-100), 0, 0)), 'head')
    for s, sx in (('L', -1), ('R', 1)):
        P(cyl_between(f'UpperArm{s}', (sx * 0.24, 0, 1.52), (sx * 0.44, 0, 1.3), 0.056, shirt), f'upper_arm.{s}')
        P(cyl_between(f'Forearm{s}', (sx * 0.44, 0, 1.3), (sx * 0.52, 0, 1.1), 0.046, skin), f'forearm.{s}')
        P(sphere(f'Hand{s}', (sx * 0.54, 0, 1.04), (0.05, 0.055, 0.085), skin), f'forearm.{s}')
        P(cyl_between(f'Thigh{s}', (sx * 0.11, 0, 0.95), (sx * 0.13, 0, 0.5), 0.078, pants), f'thigh.{s}')
        P(cyl_between(f'Shin{s}', (sx * 0.13, 0, 0.5), (sx * 0.14, 0, 0.1), 0.06, pants), f'shin.{s}')
        P(box(f'Foot{s}', (sx * 0.14, -0.05, 0.04), (0.055, 0.11, 0.04), dark), f'shin.{s}')
    if fantasy and ('mago' in low or 'magia' in low or 'brujo' in low):
        P(cone('WizardHat', (0, 0, 2.18), 0.19, 0.02, 0.42, mat('Hat', (0.3, 0.12, 0.55), 0.8), rot=(0.25, 0, 0.15)), 'head')
        P(cyl_between('Staff', (0.42, -0.05, 0.25), (0.44, -0.05, 1.7), 0.022, mat('Wood', (0.35, 0.2, 0.1))), 'forearm.R')
        P(sphere('StaffOrb', (0.44, -0.05, 1.78), (0.06, 0.06, 0.06), eye), 'forearm.R')
    if fantasy and ('elfo' in low or 'hada' in low):
        for sx in (-1, 1):
            P(cone('ElfEar', (sx * 0.17, 0, 1.9), 0.035, 0.005, 0.16, skin, rot=(0, 0, math.radians(sx * -65))), 'head')
    if 'chun' in low:
        # Traje Chun-Li (referencia): moños dobles con cintas blancas, vestido azul brillante, cinturón negro/dorado, perlas
        gold = mat('Gold', (0.9, 0.65, 0.15), 0.35, 1.0)
        white = mat('RibbonWhite', (0.95, 0.96, 1.0), 0.6)
        pearl = mat('Pearl', (0.98, 0.98, 0.95), 0.25)
        belt = mat('BeltBlack', (0.04, 0.04, 0.05), 0.5)
        set_mat_color(shirt, (0.05, 0.3, 0.9), rough=0.25)
        set_mat_color(pants, (0.05, 0.3, 0.85), rough=0.3)
        set_mat_color(eye, (0.35, 0.18, 0.08), rough=0.25)
        for o in bpy.data.objects:
            if o.type != 'MESH':
                continue
            if o.name.startswith('Shin') and o.data.materials:
                o.data.materials[0] = skin
            if o.name.startswith('UpperArm') and o.data.materials:
                o.data.materials[0] = skin
            if o.name.startswith('Eye'):
                o.scale = (o.scale.x * 1.5, o.scale.y * 1.5, o.scale.z * 1.5)
            if o.name == 'Pelvis':
                o.scale = (0.24, 0.17, 0.16)
        for sx in (-1, 1):
            P(sphere('HairBun', (sx * 0.17, 0.01, 2.03), (0.105, 0.105, 0.105), hairm), 'head')
            bpy.ops.mesh.primitive_torus_add(major_radius=0.082, minor_radius=0.013, major_segments=20, minor_segments=8, location=(sx * 0.17, 0.01, 2.03))
            ring = finish(bpy.context.active_object, gold); ring.name = 'BunRing'; ring.rotation_euler = (math.radians(70), 0, 0)
            P(ring, 'head')
            P(box('HairRibbon', (sx * 0.195, 0.02, 1.74), (0.05, 0.016, 0.3), white), 'head')
            P(sphere('HairBow', (sx * 0.185, 0.02, 1.99), (0.065, 0.04, 0.05), white), 'head')
            P(sphere('Earring', (sx * 0.16, -0.02, 1.71), (0.022, 0.022, 0.022), pearl), 'head')
        P(cone('Belt', (0, 0, 1.09), 0.235, 0.225, 0.17, belt), 'hips')
        bpy.ops.mesh.primitive_torus_add(major_radius=0.235, minor_radius=0.018, major_segments=32, minor_segments=8, location=(0, 0, 1.175))
        trim = finish(bpy.context.active_object, gold); trim.name = 'BeltTrim'
        P(trim, 'hips')
        P(box('BeltClasp', (0, -0.225, 1.09), (0.07, 0.02, 0.05), gold), 'hips')
        bpy.ops.mesh.primitive_torus_add(major_radius=0.09, minor_radius=0.015, major_segments=24, minor_segments=8, location=(0, 0, 1.6))
        collar = finish(bpy.context.active_object, gold); collar.name = 'CollarGold'
        P(collar, 'chest')
    if 'd.va' in low or 'dva' in low:
        # Traje D.Va (referencia): pelo largo con flequillo, headset rosa con micrófono,
        # marcas rosas en las mejillas y armadura azul/blanco/rosa.
        pink = mat('DvaPink', (0.98, 0.15, 0.55), 0.35)
        white = mat('ArmorWhite', (0.94, 0.96, 0.98), 0.35)
        darkm = mat('HeadsetDark', (0.09, 0.1, 0.13), 0.4, 0.6)
        silver = mat('CollarSilver', (0.72, 0.76, 0.82), 0.3, 1.0)
        set_mat_color(shirt, (0.05, 0.25, 0.85), rough=0.3)
        set_mat_color(eye, (0.35, 0.18, 0.08), rough=0.25)
        P(box('HairBack', (0, 0.1, 1.66), (0.165, 0.055, 0.3), hairm), 'head')
        P(box('HairFringe', (0, -0.135, 1.98), (0.135, 0.03, 0.065), hairm), 'head')
        bpy.ops.mesh.primitive_torus_add(major_radius=0.185, minor_radius=0.024, major_segments=28, minor_segments=8, location=(0, 0, 1.84))
        band = finish(bpy.context.active_object, darkm); band.name = 'HeadsetBand'; band.rotation_euler = (math.pi / 2, 0, 0)
        P(band, 'head')
        for sx in (-1, 1):
            P(sphere('EarCup', (sx * 0.19, 0, 1.84), (0.05, 0.075, 0.095), darkm), 'head')
            P(cone('HeadsetFin', (sx * 0.2, 0, 2.03), 0.038, 0.004, 0.19, pink, rot=(0, 0, math.radians(sx * -18))), 'head')
            P(sphere('CupLight', (sx * 0.205, -0.055, 1.82), (0.018, 0.018, 0.03), mat('CupGreen', (0.1, 0.95, 0.45), 0.3)), 'head')
            for i, (dx, dz) in enumerate(((0.085, 0.0), (0.105, -0.035), (0.09, -0.07))):
                P(box('CheekMark', (sx * dx, -0.152, 1.79 + dz), (0.03, 0.007, 0.011), pink, rot=(0, 0, math.radians(sx * (18 - i * 14)))), 'head')
        P(cyl_between('MicArm', (0.2, -0.04, 1.76), (0.125, -0.165, 1.69), 0.011, darkm), 'head')
        P(sphere('MicTip', (0.12, -0.18, 1.68), (0.032, 0.028, 0.038), pink), 'head')
        P(sphere('ArmorChest', (0, -0.1, 1.38), (0.2, 0.11, 0.25), white), 'chest')
        for sx in (-1, 1):
            P(sphere('ShoulderPad', (sx * 0.24, 0, 1.56), (0.11, 0.11, 0.1), white), 'chest')
        P(cone('WaistTrim', (0, 0, 1.12), 0.225, 0.235, 0.07, pink), 'hips')
        P(cyl_between('Collar', (0, 0, 1.56), (0, 0, 1.68), 0.095, silver), 'neck')
        P(cone('CollarGem', (0, -0.1, 1.62), 0.032, 0.005, 0.05, pink, rot=(math.radians(-90), 0, 0)), 'neck')
    if 'picapiedra' in low or 'flintstone' in low:
        # Pedro Picapiedra: túnica naranja con manchas negras, corbata azul, pelo negro corto, nariz grande, pies descalzos
        set_mat_color(shirt, (0.92, 0.45, 0.08), rough=0.9)
        set_mat_color(pants, skin_c, rough=0.6)
        set_mat_color(hairm, (0.05, 0.04, 0.04), rough=0.7)
        black = mat('SpotBlack', (0.05, 0.05, 0.05), 0.8)
        blue = mat('TieBlue', (0.08, 0.3, 0.85), 0.5)
        for o in bpy.data.objects:
            if o.type == 'MESH' and o.name == 'Pelvis' and o.data.materials:
                o.data.materials[0] = shirt
        for (x, z, s) in ((-0.1, 1.45, 0.045), (0.09, 1.32, 0.055), (-0.05, 1.18, 0.04), (0.12, 1.5, 0.035)):
            P(sphere('TunicSpot', (x, -0.175, z), (s, s * 0.35, s * 0.8), black), 'chest')
        P(sphere('TieKnot', (0, -0.155, 1.62), (0.045, 0.03, 0.04), blue), 'neck')
        P(cone('Tie', (0, -0.17, 1.42), 0.012, 0.055, 0.34, blue), 'chest')
        P(sphere('BigNose', (0, -0.185, 1.79), (0.045, 0.05, 0.04), skin), 'head')
    if any(w in low for w in ('atlét', 'atlet', 'muscul', 'deportista', 'fitness', 'fisicocultur', 'bodybuilder', 'gimnasio')):
        # Complexión atlética (ejemplo: hombre en forma, A-pose): hombros/brazos/piernas más gruesos y pectorales definidos
        for o in bpy.data.objects:
            if o.type != 'MESH':
                continue
            if o.name.startswith(('UpperArm', 'Forearm')):
                o.scale = (o.scale.x * 1.55, o.scale.y * 1.55, o.scale.z)
            elif o.name.startswith(('Thigh', 'Shin')):
                o.scale = (o.scale.x * 1.5, o.scale.y * 1.5, o.scale.z)
            elif o.name.startswith('Shoulder'):
                o.scale = (o.scale.x * 1.45, o.scale.y * 1.45, o.scale.z * 1.3)
            elif o.name == 'Torso':
                o.scale = (o.scale.x * 1.22, o.scale.y, o.scale.z)
            elif o.name == 'Hair':
                o.scale = (o.scale.x * 1.18, o.scale.y * 1.18, o.scale.z * 1.12)
        for sx in (-1, 1):
            P(sphere('Pec', (sx * 0.11, -0.14, 1.44), (0.12, 0.08, 0.11), skin), 'chest')
        if any(w in low for w in ('ropa interior', 'calzoncillos', 'underwear', 'boxer', 'bóxer', 'en ropa interior')):
            set_mat_color(pants, skin_c, rough=0.6)
            for o in bpy.data.objects:
                if o.type == 'MESH' and o.name.startswith('UpperArm') and o.data.materials:
                    o.data.materials[0] = skin
            briefs = mat('Briefs', (0.92, 0.92, 0.94), 0.85)
            for o in bpy.data.objects:
                if o.type == 'MESH' and o.name == 'Pelvis' and o.data.materials:
                    o.data.materials[0] = briefs
                    o.scale = (0.2, 0.14, 0.13)
                if o.type == 'MESH' and o.name == 'Torso' and o.data.materials:
                    o.data.materials[0] = skin
    if 'perro' in low and 'rap' in low:
        # Perro rapeo (referencia): hocico y nariz, orejas caídas, gorra hacia atrás, auriculares con micrófono,
        # cadena dorada, sudadera oscura con capucha, pantalón y zapatillas blancas, cola.
        tan = mat('DogTan', (0.78, 0.58, 0.38), 0.9)
        darkfur = mat('DogDark', (0.3, 0.2, 0.12), 0.9)
        hoodie = mat('Hoodie', (0.13, 0.13, 0.16), 0.95)
        jeans = mat('Jeans', (0.11, 0.13, 0.2), 0.9)
        white = mat('SneakerWhite', (0.93, 0.93, 0.95), 0.6)
        gold = mat('Gold', (0.9, 0.65, 0.15), 0.35, 1.0)
        pinkm = mat('TonguePink', (0.92, 0.45, 0.55), 0.6)
        set_mat_color(shirt, (0.13, 0.13, 0.16), rough=0.95)
        set_mat_color(pants, (0.11, 0.13, 0.2), rough=0.9)
        set_mat_color(hairm, (0.3, 0.2, 0.12), rough=0.9)
        for o in bpy.data.objects:
            if o.type == 'MESH' and o.name.startswith('Foot') and o.data.materials:
                o.data.materials[0] = white
        P(sphere('Snout', (0, -0.21, 1.76), (0.11, 0.14, 0.09), tan), 'head')
        P(sphere('DogNose', (0, -0.32, 1.8), (0.04, 0.035, 0.03), dark), 'head')
        P(sphere('Tongue', (0, -0.27, 1.68), (0.05, 0.06, 0.018), pinkm), 'head')
        for sx in (-1, 1):
            P(sphere('FloppyEar', (sx * 0.17, 0.02, 1.88), (0.055, 0.09, 0.15), darkfur), 'head')
        P(sphere('Cap', (0, 0.03, 2.0), (0.17, 0.17, 0.11), hoodie), 'head')
        P(box('CapBrim', (0, 0.19, 1.97), (0.11, 0.1, 0.015), hoodie), 'head')
        bpy.ops.mesh.primitive_torus_add(major_radius=0.19, minor_radius=0.022, major_segments=24, minor_segments=8, location=(0, 0, 1.86))
        hp = finish(bpy.context.active_object, dark); hp.name = 'HeadphoneBand'; hp.rotation_euler = (math.pi / 2, 0, 0)
        P(hp, 'head')
        for sx in (-1, 1):
            P(sphere('EarCup', (sx * 0.195, 0, 1.84), (0.045, 0.07, 0.09), dark), 'head')
        P(cyl_between('MicBoom', (0.2, -0.05, 1.76), (0.1, -0.24, 1.7), 0.011, dark), 'head')
        P(sphere('MicTip', (0.09, -0.25, 1.7), (0.032, 0.032, 0.032), dark), 'head')
        bpy.ops.mesh.primitive_torus_add(major_radius=0.1, minor_radius=0.016, major_segments=24, minor_segments=8, location=(0, -0.12, 1.52))
        chain = finish(bpy.context.active_object, gold); chain.name = 'GoldChain'; chain.rotation_euler = (0.5, 0, 0)
        P(chain, 'chest')
        P(cyl_between('Tail1', (0, 0.16, 0.95), (0, 0.3, 1.08), 0.035, tan), 'hips')
        P(sphere('TailTip', (0, 0.31, 1.1), (0.04, 0.04, 0.045), tan), 'hips')
    if any(w in low for w in ('cyberpunk', 'alquimista', 'gabardina')) or ('villano' in low and ('frasco' in low or 'vial' in low or 'neon' in low or 'neón' in low)):
        # Villano Cyberpunk (Alquimista): gabardina negra larga, armadura gris oscuro con circuitos
        # neón verde #22c55e y morado #a855f7, ojo cibernético morado, brazo izquierdo mecánico
        # plateado y frasco con líquido brillante verde/morado en la mano derecha.
        coat = mat('CoatBlack', (0.045, 0.045, 0.06), 0.55, 0.25)
        armor = mat('ArmorDark', (0.16, 0.17, 0.2), 0.35, 0.85)
        silver = mat('CyberSilver', (0.62, 0.66, 0.72), 0.28, 1.0)
        neonG = mat_glow('NeonGreen', (0.05, 0.35, 0.16), (0.13, 0.77, 0.37), 2.6)
        neonP = mat_glow('NeonPurple', (0.3, 0.12, 0.45), (0.66, 0.33, 0.97), 2.6)
        set_mat_color(shirt, (0.16, 0.17, 0.2), rough=0.35)
        set_mat_color(pants, (0.1, 0.11, 0.14), rough=0.5)
        set_mat_color(hairm, (0.1, 0.1, 0.12), rough=0.45)
        for o in bpy.data.objects:
            if o.type != 'MESH' or not o.data.materials:
                continue
            if o.name.startswith('UpperArmL') or o.name.startswith('ForearmL') or o.name == 'HandL':
                o.data.materials[0] = silver
            if o.name == 'HandR':
                o.data.materials[0] = coat
            if o.name == 'EyeL':
                o.data.materials[0] = neonP
            if o.name.startswith('Foot'):
                o.data.materials[0] = coat
        # Armadura de pecho segmentada + núcleo y circuitos neón
        P(sphere('ChestArmor', (0, -0.1, 1.4), (0.2, 0.11, 0.25), armor), 'chest')
        for i, z in enumerate((1.08, 1.19, 1.3)):
            P(box(f'AbsPlate{i}', (0, -0.165, z), (0.15, 0.03, 0.045), armor), 'chest')
        P(cyl_between('ChestCore', (0, -0.22, 1.44), (0, -0.16, 1.44), 0.042, neonP), 'chest')
        P(box('CircuitV', (0, -0.21, 1.22), (0.014, 0.008, 0.34), neonP), 'chest')
        P(box('CircuitG1', (-0.12, -0.19, 1.34), (0.1, 0.008, 0.014), neonG, rot=(0, 0, 0.5)), 'chest')
        P(box('CircuitG2', (0.12, -0.19, 1.34), (0.1, 0.008, 0.014), neonG, rot=(0, 0, -0.5)), 'chest')
        # Hombreras (izquierda robótica, mayor, con disco morado)
        P(sphere('PauldronR', (0.25, 0, 1.57), (0.115, 0.115, 0.105), armor), 'chest')
        P(sphere('PauldronL', (-0.26, 0, 1.58), (0.135, 0.135, 0.12), silver), 'chest')
        P(cyl_between('PauldronDiscL', (-0.34, -0.02, 1.6), (-0.29, -0.02, 1.6), 0.038, neonP), 'chest')
        P(cyl_between('PauldronDiscR', (0.31, -0.02, 1.58), (0.26, -0.02, 1.58), 0.028, neonG), 'chest')
        # Brazo izquierdo mecánico: anillo en el codo y garras
        bpy.ops.mesh.primitive_torus_add(major_radius=0.062, minor_radius=0.014, major_segments=18, minor_segments=8, location=(-0.44, 0, 1.3))
        elbow = finish(bpy.context.active_object, neonP); elbow.name = 'ElbowRing'
        P(elbow, 'forearm.L')
        for i, dx in enumerate((-1, 0, 1)):
            P(cone(f'Claw{i}', (-0.56 + dx * 0.035, -0.02, 0.93), 0.013, 0.002, 0.1, silver, rot=(0.35, 0, dx * 0.3)), 'forearm.L')
        # Circuitos en brazos y piernas
        P(cyl_between('ArmCircuitL', (-0.3, -0.055, 1.46), (-0.48, -0.05, 1.24), 0.009, neonP), 'upper_arm.L')
        P(cyl_between('ArmCircuitR', (0.3, -0.055, 1.46), (0.48, -0.05, 1.24), 0.009, neonG), 'upper_arm.R')
        for sfx, sx in (('L', -1), ('R', 1)):
            P(box('ThighCircuit', (sx * 0.12, -0.075, 0.72), (0.016, 0.01, 0.3), neonP if sx < 0 else neonG), f'thigh.{sfx}')
            P(box('ShinArmor', (sx * 0.135, -0.065, 0.3), (0.055, 0.025, 0.3), armor), f'shin.{sfx}')
            P(box('BootSole', (sx * 0.14, -0.06, 0.015), (0.13, 0.26, 0.03), dark), f'shin.{sfx}')
        # Cinturón con hebilla y luz verde
        P(cone('VillainBelt', (0, 0, 1.06), 0.235, 0.225, 0.13, dark), 'hips')
        P(box('BeltBuckle', (0, -0.225, 1.06), (0.09, 0.02, 0.055), silver), 'hips')
        P(box('BeltGlow', (0, -0.24, 1.06), (0.045, 0.01, 0.02), neonG), 'hips')
        # Ojo cibernético morado, placa metálica lateral y mechón gris
        P(sphere('CyberEye', (-0.06, -0.155, 1.86), (0.032, 0.02, 0.032), neonP), 'head')
        P(box('EyePlate', (-0.1, -0.12, 1.89), (0.085, 0.028, 0.1), silver, rot=(0, 0, 0.35)), 'head')
        P(box('HairStreak', (0.05, -0.1, 2.02), (0.07, 0.1, 0.05), mat('HairGrey', (0.55, 0.56, 0.6), 0.5)), 'head')
        # Gabardina negra larga: panel trasero, laterales, solapas delanteras abiertas, cuello alto
        P(box('CoatBack', (0, 0.17, 0.98), (0.38, 0.035, 1.1), coat, rot=(0.06, 0, 0)), 'hips')
        for sx in (-1, 1):
            P(box('CoatSide', (sx * 0.2, 0.06, 0.9), (0.05, 0.3, 1.0), coat, rot=(0, 0, math.radians(sx * 4))), 'hips')
            P(box('CoatFlap', (sx * 0.15, -0.13, 1.08), (0.26, 0.03, 0.85), coat, rot=(0, 0, math.radians(sx * -5))), 'hips')
            P(box('CoatTrim', (sx * 0.21, -0.05, 0.9), (0.015, 0.02, 0.9), neonP if sx < 0 else neonG), 'hips')
        P(box('CoatMantle', (0, 0.15, 1.52), (0.4, 0.04, 0.34), coat, rot=(0.1, 0, 0)), 'chest')
        P(cone('CoatCollar', (0, 0.03, 1.66), 0.165, 0.115, 0.2, coat, rot=(0.22, 0, 0)), 'neck')
        # Frasco brillante en la mano derecha: vidrio, líquido verde, capa morada y tapa metálica
        glass = mat_glass('VialGlass', (0.75, 0.9, 0.85), 0.3)
        P(cyl_between('VialGlass', (0.56, -0.08, 1.1), (0.56, -0.08, 1.27), 0.046, glass), 'forearm.R')
        P(cyl_between('VialLiquid', (0.56, -0.08, 1.11), (0.56, -0.08, 1.21), 0.039, neonG), 'forearm.R')
        P(cyl_between('VialLayer', (0.56, -0.08, 1.11), (0.56, -0.08, 1.15), 0.04, neonP), 'forearm.R')
        P(cyl_between('VialLid', (0.56, -0.08, 1.27), (0.56, -0.08, 1.305), 0.05, silver), 'forearm.R')
        P(sphere('VialGlow', (0.56, -0.08, 1.24), (0.02, 0.02, 0.02), neonP), 'forearm.R')
    add_rig(parts)

def build_cat():
    fur_c = ref_color if (ref_color and ('imagen' in low or 'referencia' in low or 'foto' in low)) else find_color(low, (0.9, 0.52, 0.2))
    fur = mat('Fur', fur_c, 0.95)
    light = mat('FurLight', tuple(min(1.0, c * 1.5 + 0.18) for c in fur_c), 0.95)
    pink = mat('NosePink', (0.9, 0.45, 0.55), 0.6)
    eye = mat('Eye', (0.1, 0.7, 0.3), 0.25)
    dark = mat('Dark', (0.05, 0.04, 0.04), 0.4)
    sphere('Body', (0, 0, 0.42), (0.26, 0.38, 0.24), fur)
    sphere('Belly', (0, -0.08, 0.34), (0.2, 0.28, 0.17), light)
    sphere('Head', (0, -0.44, 0.64), (0.21, 0.2, 0.19), fur)
    sphere('Muzzle', (0, -0.6, 0.58), (0.12, 0.1, 0.09), light)
    cone('Nose', (0, -0.69, 0.62), 0.028, 0.006, 0.04, pink, rot=(math.radians(-90), 0, 0))
    sphere('EyeL', (-0.09, -0.59, 0.7), (0.03, 0.02, 0.036), eye)
    sphere('EyeR', (0.09, -0.59, 0.7), (0.03, 0.02, 0.036), eye)
    for sx in (-1, 1):
        cone('Ear', (sx * 0.13, -0.42, 0.85), 0.095, 0.01, 0.17, fur, rot=(0, 0, math.radians(sx * -18)))
        cone('EarInner', (sx * 0.13, -0.47, 0.84), 0.05, 0.005, 0.1, pink, rot=(0, 0, math.radians(sx * -18)))
        for i, dz in enumerate((-0.03, 0.0, 0.03)):
            cyl_between('Whisker', (sx * 0.08, -0.62, 0.6 + dz), (sx * 0.3, -0.72, 0.6 + dz * 2), 0.004, light)
        for fy in (-0.24, 0.24):
            cyl_between('Leg', (sx * 0.15, fy, 0.32), (sx * 0.15, fy, 0.07), 0.052, fur)
            sphere('Paw', (sx * 0.15, fy - 0.03, 0.05), (0.065, 0.09, 0.045), light)
    cyl_between('Tail1', (0, 0.34, 0.48), (0, 0.52, 0.72), 0.038, fur)
    cyl_between('Tail2', (0, 0.52, 0.72), (0, 0.46, 0.98), 0.032, fur)
    sphere('TailTip', (0, 0.46, 1.0), (0.045, 0.045, 0.06), light)

def build_creature():
    body_c = find_color(low, (0.2, 0.55, 0.4))
    body = mat('Body', body_c, 0.8)
    belly = mat('Belly', tuple(min(1.0, c * 1.5 + 0.15) for c in body_c), 0.85)
    dark = mat('Dark', (0.06, 0.06, 0.07), 0.5)
    eye = mat('Eye', (0.95, 0.8, 0.2), 0.3)
    sphere('Body', (0, 0.05, 0.62), (0.34, 0.48, 0.36), body)
    sphere('Belly', (0, -0.18, 0.52), (0.26, 0.3, 0.26), belly)
    sphere('Head', (0, -0.5, 0.95), (0.24, 0.26, 0.22), body)
    sphere('Snout', (0, -0.72, 0.88), (0.13, 0.14, 0.1), belly)
    cone('Nose', (0, -0.85, 0.92), 0.04, 0.008, 0.06, dark, rot=(math.radians(-90), 0, 0))
    sphere('EyeL', (-0.11, -0.68, 1.02), (0.035, 0.025, 0.04), eye)
    sphere('EyeR', (0.11, -0.68, 1.02), (0.035, 0.025, 0.04), eye)
    for sx in (-1, 1):
        cone('Horn', (sx * 0.14, -0.42, 1.18), 0.05, 0.005, 0.24, dark, rot=(math.radians(35), 0, math.radians(sx * -20)))
        cone('Ear', (sx * 0.22, -0.48, 1.05), 0.07, 0.01, 0.14, body, rot=(0, 0, math.radians(sx * -30)))
        wing = sphere('Wing', (sx * 0.45, 0.15, 0.95), (0.5, 0.22, 0.06), belly)
        wing.rotation_euler = (0.3, 0, math.radians(sx * -25))
        for fy in (-0.28, 0.3):
            cyl_between('Leg', (sx * 0.2, fy, 0.42), (sx * 0.2, fy, 0.08), 0.07, body)
            sphere('Paw', (sx * 0.2, fy - 0.04, 0.06), (0.09, 0.12, 0.05), dark)
    for i, z in enumerate((0.95, 0.82, 0.68)):
        cone('Spike', (0, -0.1 + i * 0.22, z + 0.18), 0.05, 0.005, 0.16, dark)
    cyl_between('Tail1', (0, 0.5, 0.6), (0, 0.78, 0.4), 0.06, body)
    cyl_between('Tail2', (0, 0.78, 0.4), (0, 0.95, 0.65), 0.045, body)

def build_structure():
    stone = mat('Stone', find_color(low, (0.45, 0.55, 0.65)), 0.9)
    roof = mat('Roof', (0.1, 0.7, 0.65), 0.7)
    dark = mat('Dark', (0.08, 0.08, 0.1), 0.6)
    glow = mat('WindowGlow', (0.4, 0.95, 1.0), 0.3)
    box('Base', (0, 0, 0.5), (0.85, 0.65, 0.5), stone)
    for sx, sy in ((-1, -1), (1, -1), (-1, 1), (1, 1)):
        bpy.ops.mesh.primitive_cylinder_add(radius=0.24, depth=1.7, vertices=14, location=(sx * 0.75, sy * 0.55, 0.85))
        o = finish(bpy.context.active_object, stone); o.name = 'Tower'
        cone('TowerRoof', (sx * 0.75, sy * 0.55, 1.95), 0.34, 0.02, 0.55, roof)
    box('RoofMain', (0, 0, 1.22), (0.95, 0.75, 0.14), roof)
    box('Door', (0, -0.67, 0.32), (0.16, 0.03, 0.32), dark)
    for x in (-0.5, 0.5):
        box('Window', (x, -0.66, 0.65), (0.11, 0.03, 0.14), glow)

def build_generic():
    c = find_color(low, (0.2, 0.65, 0.7))
    body = mat('Body', c, 0.85)
    light = mat('Belly', tuple(min(1.0, x * 1.4 + 0.2) for x in c), 0.85)
    eye = mat('Eye', (0.05, 0.05, 0.06), 0.3)
    sphere('Body', (0, 0, 0.55), (0.34, 0.34, 0.42), body)
    sphere('Head', (0, -0.08, 1.12), (0.26, 0.26, 0.27), body)
    sphere('Belly', (0, -0.22, 0.5), (0.2, 0.14, 0.26), light)
    sphere('EyeL', (-0.1, -0.3, 1.16), (0.035, 0.025, 0.045), eye)
    sphere('EyeR', (0.1, -0.3, 1.16), (0.035, 0.025, 0.045), eye)
    for sx in (-1, 1):
        cyl_between('Arm', (sx * 0.3, 0, 0.78), (sx * 0.42, -0.05, 0.42), 0.06, body)
        cyl_between('Leg', (sx * 0.16, 0, 0.28), (sx * 0.18, 0, 0.06), 0.07, body)
        sphere('Foot', (sx * 0.18, -0.05, 0.045), (0.09, 0.12, 0.045), light)

ref_colors = [ref_dominant_color(p) for p in image.split(';') if p] if image else []
ref_colors = [c for c in ref_colors if c]
ref_color = ref_colors[0] if ref_colors else None

def set_mat_color(m, rgb, metal=None, rough=None):
    if not m.use_nodes:
        m.use_nodes = True
    bsdf = m.node_tree.nodes.get('Principled BSDF')
    if bsdf:
        bsdf.inputs['Base Color'].default_value = (rgb[0], rgb[1], rgb[2], 1.0)
        if metal is not None:
            bsdf.inputs['Metallic'].default_value = metal
        if rough is not None:
            bsdf.inputs['Roughness'].default_value = rough

def mats_for_target(target_words):
    out = []
    for m in bpy.data.materials:
        names = m.name.lower()
        objnames = ' '.join(o.name.lower() for o in bpy.data.objects if o.type == 'MESH' and m in [s.material for s in o.material_slots])
        if any(w in names or w in objnames for w in target_words):
            out.append(m)
    return out

def obj_name(o):
    return o.name

def do_edit():
    bpy.ops.import_scene.gltf(filepath=source)
    # Normales consistentes tras importar (las split-normals importadas + subdiv dejaban el difuso negro en el visor)
    for o in bpy.data.objects:
        if o.type != 'MESH':
            continue
        try:
            o.data.normals_split_custom_clear()
        except Exception:
            pass
        bpy.context.view_layer.objects.active = o
        bpy.ops.object.select_all(action='DESELECT')
        o.select_set(True)
        try:
            bpy.ops.object.mode_set(mode='EDIT')
            bpy.ops.mesh.select_all(action='SELECT')
            bpy.ops.mesh.normals_make_consistent(inside=False)
            bpy.ops.object.mode_set(mode='OBJECT')
        except Exception:
            pass
    changed = []
    color = None
    for w, c in COLORS.items():
        if w in low:
            color = c; break
    targets = [
        (['pelo', 'cabello', 'hair'], 'pelo'),
        (['piel'], 'piel'),
        (['pantalón', 'pantalon', 'pantalones'], 'pantalón'),
        (['ropa', 'camiseta', 'camisa', 'vestido', 'armadura', 'armor', 'shirt', 'clothes'], 'ropa'),
        (['pelaje', 'piel del gato', 'gato'], 'pelaje'),
    ]
    if 'armadura' in low:
        for m in mats_for_target(['shirt', 'clothes', 'ropa', 'armadura', 'armor', 'body']):
            set_mat_color(m, color or (0.72, 0.76, 0.82), metal=1.0, rough=0.35); changed.append(m.name)
    for words, label in targets:
        if any(w in low for w in words) and color:
            for m in mats_for_target(words):
                set_mat_color(m, color); changed.append(m.name)
    if ('ojos' in low or 'eye' in low) and ('agranda' in low or 'grandes' in low or 'más grandes' in low or 'mas grandes' in low):
        for o in bpy.data.objects:
            if o.type == 'MESH' and ('eye' in o.name.lower() or 'ojo' in o.name.lower()):
                o.scale = (o.scale.x * 1.7, o.scale.y * 1.7, o.scale.z * 1.7); changed.append(o.name)
    elif 'ojos' in low and color:
        for m in mats_for_target(['eye', 'ojo']):
            set_mat_color(m, color); changed.append(m.name)
    if 'subdiv' in low:
        for o in bpy.data.objects:
            if o.type == 'MESH' and not any(m.type == 'SUBSURF' for m in o.modifiers):
                mod = o.modifiers.new('Subdivision', 'SUBSURF'); mod.levels = 2; mod.render_levels = 2; changed.append(obj_name(o) + ':Subdiv')
    if 'espejo' in low or 'mirror' in low:
        for o in bpy.data.objects:
            if o.type == 'MESH' and not any(m.type == 'MIRROR' for m in o.modifiers):
                mod = o.modifiers.new('Mirror', 'MIRROR'); mod.use_axis[0] = True; changed.append(obj_name(o) + ':Mirror')
    if 'ondas' in low or 'onda' in low or 'wave modifier' in low:
        for o in bpy.data.objects:
            if o.type == 'MESH':
                mod = o.modifiers.new('Wave', 'WAVE'); mod.height = 0.04; mod.width = 1.2; mod.speed = 0.35; changed.append(obj_name(o) + ':Wave')
    if any(w in low_normalized for w in ('mejora los brazos', 'mejora sus brazos', 'mejorar brazos', 'define los brazos')):
        for o in bpy.data.objects:
            if o.type == 'MESH' and any(w in o.name.lower().replace('_', '') for w in ('upperarm', 'forearm', 'hand')):
                o.scale.x *= 1.12
                o.scale.y *= 1.12
                changed.append(obj_name(o) + ':refine-arms')
    if any(w in low_normalized for w in ('mejora las piernas', 'mejora sus piernas', 'mejorar piernas', 'define las piernas')):
        for o in bpy.data.objects:
            if o.type == 'MESH' and any(w in o.name.lower().replace('_', '') for w in ('thigh', 'shin', 'calf', 'foot')):
                o.scale.x *= 1.12
                o.scale.y *= 1.12
                changed.append(obj_name(o) + ':refine-legs')
    if any(w in low_normalized for w in ('mejora el rostro', 'mejora su rostro', 'mejorar rostro', 'mejora la cara', 'mejora su cara', 'mejora los detalles de su rostro', 'mejora detalles del rostro')):
        for o in bpy.data.objects:
            if o.type == 'MESH' and any(w in o.name.lower() for w in ('head', 'eye', 'ojo', 'nose', 'nose', 'nariz')):
                factor = 1.08 if any(w in o.name.lower() for w in ('head', 'cabeza')) else 1.12
                o.scale.x *= factor
                o.scale.y *= factor
                o.scale.z *= factor
                changed.append(obj_name(o) + ':refine-face')
    if any(w in low_normalized for w in ('agrega las piernas', 'agrega dos piernas', 'agregale las piernas', 'agregale las dos piernas', 'anade las piernas', 'anade dos piernas', 'anadele las piernas', 'anadele las dos piernas', 'completa las piernas')):
        named_parts = [o for o in bpy.data.objects if o.type == 'MESH' and any(w in o.name.lower().replace('_', '') for w in ('thigh', 'shin', 'calf', 'foot', 'leg'))]
        sides = {
            side for side in ('l', 'r')
            if any(
                o.name.lower().replace('_', '').endswith(side)
                or o.name.lower().replace('_', '').endswith('left' if side == 'l' else 'right')
                for o in named_parts
            )
        }
        missing_sides = [side for side in ('l', 'r') if side not in sides]
        if named_parts and missing_sides:
            body_parts = [o for o in bpy.data.objects if o.type == 'MESH' and any(w in o.name.lower() for w in ('pelvis', 'torso', 'body', 'chest'))]
            if not body_parts:
                raise RuntimeError('No se añadieron piernas: no pude localizar una pelvis o torso estructurado para colocarlas con seguridad.')
            points = [o.matrix_world @ Vector(corner) for o in body_parts for corner in o.bound_box]
            min_z = min(p.z for p in points)
            max_z = max(p.z for p in points)
            min_x = min(p.x for p in points)
            max_x = max(p.x for p in points)
            center_x = (min_x + max_x) / 2
            height = max(max_z - min_z, 0.3)
            separation = max((max_x - min_x) * 0.18, 0.08)
            hip_z = min_z + height * 0.15
            knee_z = min_z - height * 0.38
            ankle_z = min_z - height * 0.82
            depth = sum(p.y for p in points) / len(points)
            radius = max((max_x - min_x) * 0.08, 0.035)
            source_material = next((slot.material for o in body_parts for slot in o.material_slots if slot.material), None)
            arm = next((o for o in bpy.data.objects if o.type == 'ARMATURE'), None)
            for side in missing_sides:
                sx = -1 if side == 'l' else 1
                x = center_x + sx * separation
                upper = cyl_between('AddedThigh' + side.upper(), (x, depth, hip_z), (x, depth, knee_z), radius, source_material)
                lower = cyl_between('AddedShin' + side.upper(), (x, depth, knee_z), (x, depth, ankle_z), radius * 0.78, source_material)
                foot = box('AddedFoot' + side.upper(), (x, depth - radius, ankle_z - radius * 0.45), (radius * 1.25, radius * 2.2, radius), source_material)
                if arm:
                    for obj, bone_name in ((upper, 'thigh.' + side.upper()), (lower, 'shin.' + side.upper()), (foot, 'shin.' + side.upper())):
                        bone = arm.data.bones.get(bone_name)
                        if not bone:
                            continue
                        group = obj.vertex_groups.new(name=bone_name)
                        group.add(list(range(len(obj.data.vertices))), 1.0, 'REPLACE')
                        modifier = obj.modifiers.new('Armature', 'ARMATURE')
                        modifier.object = arm
                        world = obj.matrix_world.copy()
                        obj.parent = arm
                        obj.matrix_world = world
                changed.extend((upper.name, lower.name, foot.name))
        elif named_parts:
            raise RuntimeError('No añadí geometría: el modelo ya tiene piernas a ambos lados; no las dupliqué.')
        else:
            raise RuntimeError('No añadí piernas: esta malla no tiene partes anatómicas identificables. La geometría está preservada; se necesita un modelo estructurado para colocarlas con seguridad.')
    print('EDIT_CHANGED ' + ','.join(changed))
    return bool(changed)

def cleanup_ground_plane():
    """Quita planos-base/losas de suelo que algunos motores 3D añaden alrededor del personaje:
    separa partes sueltas, elimina las de espesor casi nulo y gran huella, y une el resto."""
    meshes = [o for o in bpy.data.objects if o.type == 'MESH']
    if not meshes:
        print('CLEANUP_SKIP sin mallas'); return False
    bpy.ops.object.select_all(action='DESELECT')
    for o in meshes:
        o.select_set(True)
    bpy.context.view_layer.objects.active = meshes[0]
    try:
        bpy.ops.object.mode_set(mode='EDIT')
        bpy.ops.mesh.select_all(action='SELECT')
        bpy.ops.mesh.separate(type='LOOSE')
        bpy.ops.object.mode_set(mode='OBJECT')
    except Exception as e:
        print(f'CLEANUP_SEPARATE_FAIL {e}')
    parts = [o for o in bpy.data.objects if o.type == 'MESH']
    overall = max((max(o.dimensions) for o in parts), default=1.0)
    removed = 0
    for o in list(parts):
        d = sorted(o.dimensions)
        if d[0] <= 0.03 * max(d[2], 1e-6) and d[2] >= 0.45 * overall:
            bpy.data.objects.remove(o, do_unlink=True); removed += 1
    kept = [o for o in bpy.data.objects if o.type == 'MESH']
    if not kept:
        print('CLEANUP_SKIP todo era plano'); return False
    if len(kept) > 1 or removed:
        bpy.ops.object.select_all(action='DESELECT')
        for o in kept:
            o.select_set(True)
        bpy.context.view_layer.objects.active = kept[0]
        bpy.ops.object.join()
    print(f'CLEANUP_OK removed={removed} kept={len(kept)}')
    return removed > 0

def auto_rig_humanoid():
    """Autorrig simple para GLBs externos SIN esqueleto y con proporciones humanas:
    armature de 13 huesos por fracciones del bbox + pesos duros al hueso más cercano.
    Si ya hay armature o la malla no es humanoide, no toca nada (conversión intacta)."""
    if any(o.type == 'ARMATURE' for o in bpy.data.objects):
        print('AUTORIG_SKIP ya hay armature'); return False
    meshes = [o for o in bpy.data.objects if o.type == 'MESH']
    if not meshes:
        print('AUTORIG_SKIP sin mallas'); return False
    pts = []
    for o in meshes:
        mw = o.matrix_world
        for v in o.data.vertices:
            pts.append(mw @ v.co)
    if not pts:
        print('AUTORIG_SKIP sin vertices'); return False
    x0 = min(p.x for p in pts); x1 = max(p.x for p in pts)
    y0 = min(p.y for p in pts); y1 = max(p.y for p in pts)
    z0 = min(p.z for p in pts); z1 = max(p.z for p in pts)
    w = x1 - x0; d = y1 - y0; h = z1 - z0
    if h < 1.15 * max(w, d) or h < 0.5:
        print(f'AUTORIG_SKIP no humanoide w={w:.2f} h={h:.2f} d={d:.2f}'); return False
    cx = (x0 + x1) / 2; cy = (y0 + y1) / 2
    def Z(f): return z0 + f * h
    def X(f): return x0 + f * w
    bones = [
        ('hips', None, (cx, cy, Z(0.47)), (cx, cy, Z(0.58))),
        ('spine', 'hips', (cx, cy, Z(0.58)), (cx, cy, Z(0.70))),
        ('chest', 'spine', (cx, cy, Z(0.70)), (cx, cy, Z(0.80))),
        ('neck', 'chest', (cx, cy, Z(0.80)), (cx, cy, Z(0.86))),
        ('head', 'neck', (cx, cy, Z(0.86)), (cx, cy, Z(0.99))),
        ('upper_arm.L', 'chest', (X(0.30), cy, Z(0.79)), (X(0.06), cy, Z(0.65))),
        ('forearm.L', 'upper_arm.L', (X(0.06), cy, Z(0.65)), (X(0.015), cy, Z(0.52))),
        ('upper_arm.R', 'chest', (X(0.70), cy, Z(0.79)), (X(0.94), cy, Z(0.65))),
        ('forearm.R', 'upper_arm.R', (X(0.94), cy, Z(0.65)), (X(0.985), cy, Z(0.52))),
        ('thigh.L', 'hips', (X(0.40), cy, Z(0.47)), (X(0.38), cy, Z(0.25))),
        ('shin.L', 'thigh.L', (X(0.38), cy, Z(0.25)), (X(0.39), cy, Z(0.03))),
        ('thigh.R', 'hips', (X(0.60), cy, Z(0.47)), (X(0.62), cy, Z(0.25))),
        ('shin.R', 'thigh.R', (X(0.62), cy, Z(0.25)), (X(0.61), cy, Z(0.03))),
    ]
    arm_data = bpy.data.armatures.new('Armature')
    arm = bpy.data.objects.new('Armature', arm_data)
    bpy.context.collection.objects.link(arm)
    bpy.context.view_layer.objects.active = arm
    bpy.ops.object.mode_set(mode='EDIT')
    eb = arm_data.edit_bones
    for name, parent, head, tail in bones:
        b = eb.new(name); b.head = head; b.tail = tail
        if parent:
            b.parent = eb[parent]
    bpy.ops.object.mode_set(mode='OBJECT')
    segments = [(name, Vector(head), Vector(tail)) for name, _p, head, tail in bones]
    def seg_dist(p, a, b):
        ab = b - a
        t = 0.0 if ab.length_squared == 0 else max(0.0, min(1.0, (p - a).dot(ab) / ab.length_squared))
        return (p - (a + ab * t)).length
    for o in meshes:
        groups = {name: o.vertex_groups.new(name=name) for name, _a, _b in segments}
        buckets = {name: [] for name in groups}
        mw = o.matrix_world
        for i, v in enumerate(o.data.vertices):
            wp = mw @ v.co
            best = min(segments, key=lambda s: seg_dist(wp, s[1], s[2]))
            buckets[best[0]].append(i)
        for name, idxs in buckets.items():
            if idxs:
                groups[name].add(idxs, 1.0, 'REPLACE')
        mod = o.modifiers.new('Armature', 'ARMATURE')
        mod.object = arm
        o.parent = arm
        o.matrix_parent_inverse = arm.matrix_world.inverted()
    print('AUTORIG_OK huesos=13')
    return True

def make_animation(kind):
    arm = next((o for o in bpy.data.objects if o.type == 'ARMATURE'), None)
    if not arm:
        print('ANIM_NO_ARMATURE'); return False
    action = bpy.data.actions.new(name='Rap_Beat_Loop' if kind == 'rap' else 'Villain_Presentation' if kind == 'villain' else 'Walk' if kind == 'walk' else 'Wave')
    arm.animation_data_create()
    arm.animation_data.action = action
    def bone_rot(name, euler, frame):
        pb = arm.pose.bones.get(name)
        if not pb:
            return
        pb.rotation_mode = 'QUATERNION'
        pb.rotation_quaternion = Euler(euler).to_quaternion()
        pb.keyframe_insert(data_path='rotation_quaternion', frame=frame)
    if kind == 'villain':
        # Presentación del frasco: antebrazo derecho alzado con el vial, brazo robótico
        # izquierdo en tensión, cabeza inclinada con mirada hacia el frasco y respiración.
        for f in range(1, 26, 2):
            t = (f - 1) / 24 * 2 * math.pi
            s = math.sin(t)
            pb = arm.pose.bones.get('hips')
            if pb:
                pb.rotation_mode = 'QUATERNION'
                pb.location = (0, 0, 0.012 * (0.5 + 0.5 * s))
                pb.keyframe_insert(data_path='location', frame=f)
            bone_rot('forearm.R', (-0.95 + 0.08 * s, 0, -0.15), f)
            bone_rot('upper_arm.R', (-0.4, 0, -0.25), f)
            bone_rot('forearm.L', (-0.35 + 0.12 * s, 0, 0.3), f)
            bone_rot('upper_arm.L', (-0.12, 0, 0.32), f)
            bone_rot('head', (0.1 + 0.05 * s, -0.12, 0.08), f)
            bone_rot('chest', (0.04 * s, 0, 0.05 * s), f)
        print('ANIM_CREATED villain')
        return True
    if kind == 'rap':
        for f in range(1, 26, 2):
            t = (f - 1) / 24 * 2 * math.pi
            bounce = abs(math.sin(t * 2))
            pb = arm.pose.bones.get('hips')
            if pb:
                pb.rotation_mode = 'QUATERNION'
                pb.location = (0, 0, 0.05 * bounce)
                pb.keyframe_insert(data_path='location', frame=f)
            bone_rot('head', (0.32 * bounce, 0, 0.18 * math.sin(t * 2)), f)
            bone_rot('chest', (0.12 * bounce, 0, 0.15 * math.sin(t * 2)), f)
            bone_rot('upper_arm.L', (-0.7 + 0.45 * math.sin(t * 2), 0, 0.35), f)
            bone_rot('upper_arm.R', (-0.7 - 0.45 * math.sin(t * 2), 0, -0.35), f)
            bone_rot('forearm.L', (-0.8 + 0.4 * math.sin(t * 2 + 0.7), 0, 0), f)
            bone_rot('forearm.R', (-0.8 - 0.4 * math.sin(t * 2 + 0.7), 0, 0), f)
            bone_rot('thigh.L', (-0.18 * bounce, 0, 0.06), f)
            bone_rot('thigh.R', (-0.18 * bounce, 0, -0.06), f)
        print('ANIM_CREATED rap')
        return True
    for f in range(1, 26, 4):
        t = (f - 1) / 24 * 2 * math.pi
        s = math.sin(t)
        if kind == 'walk':
            bone_rot('upper_arm.L', (0.55 * s, 0, 0.08), f)
            bone_rot('upper_arm.R', (-0.55 * s, 0, -0.08), f)
            bone_rot('forearm.L', (0.3 * math.sin(t - 0.6), 0, 0), f)
            bone_rot('forearm.R', (-0.3 * math.sin(t - 0.6), 0, 0), f)
            bone_rot('thigh.L', (-0.5 * s, 0, 0), f)
            bone_rot('thigh.R', (0.5 * s, 0, 0), f)
            bone_rot('shin.L', (0.35 * max(0.0, -s), 0, 0), f)
            bone_rot('shin.R', (0.35 * max(0.0, s), 0, 0), f)
        else:
            bone_rot('upper_arm.R', (0, 0, -2.1), f)
            bone_rot('forearm.R', (0, 0, 0.55 * math.sin(t * 2)), f)
            bone_rot('upper_arm.L', (0.12 * s, 0, 0.1), f)
    print('ANIM_CREATED ' + kind)
    return True

def save_and_export():
    # Sin atributos de color residuales (en re-exportaciones GLB->Blender->GLB multiplicaban el difuso a negro)
    for o in bpy.data.objects:
        if o.type == 'MESH':
            for ca in list(o.data.color_attributes):
                o.data.color_attributes.remove(ca)
    for p in (out_glb, out_blend, out_obj, out_fbx):
        d = os.path.dirname(os.path.abspath(p))
        if d:
            os.makedirs(d, exist_ok=True)
    bpy.ops.wm.save_as_mainfile(filepath=os.path.abspath(out_blend))
    try:
        bpy.ops.export_scene.gltf(filepath=os.path.abspath(out_glb), export_format='GLB', export_apply=True, export_yup=True, export_animations=True)
    except TypeError:
        bpy.ops.export_scene.gltf(filepath=os.path.abspath(out_glb), export_format='GLB', export_apply=True, export_yup=True)
    try:
        bpy.ops.wm.obj_export(filepath=os.path.abspath(out_obj))
    except Exception as e:
        print(f'OBJ_FAIL {e}')
    try:
        bpy.ops.export_scene.fbx(filepath=os.path.abspath(out_fbx), use_selection=False, apply_unit_scale=True)
    except Exception as e:
        print(f'FBX_FAIL {e}')
    print('GEN3D_OK ' + out_glb)

if mode == 'edit':
    # do_edit importa el GLB origen primero; el autorrig va después, sobre la escena ya importada.
    edit_changed = False
    edit_error = None
    try:
        edit_changed = bool(do_edit())
    except RuntimeError as e:
        edit_error = e
    if 'limpia' in low_normalized and ('suelo' in low_normalized or 'plano' in low_normalized):
        try:
            cleanup_ground_plane()
        except Exception as e:
            print(f'CLEANUP_FAIL {e}')
    if 'autorig' in low_normalized:
        try:
            if auto_rig_humanoid():
                edit_changed = True
        except Exception as e:
            print(f'AUTORIG_FAIL {e}')
        # La conversión con autorig es válida aunque se omita (no humanoide / ya rigueado)
        edit_changed = True
        edit_error = None
        print('AUTORIG_CHANGED True')
    animation_created = False
    if any(w in low_normalized for w in ('cyberpunk', 'alquimista', 'gabardina')):
        animation_created = make_animation('villain')
    elif 'rap' in low_normalized:
        animation_created = make_animation('rap')
    elif any(w in low_normalized for w in ('camina', 'caminando', 'camine', 'caminar', 'corre', 'correr', 'corra', 'walking', 'running')):
        animation_created = make_animation('walk')
    elif any(w in low_normalized for w in ('mueve los brazos', 'mueva los brazos', 'mover los brazos', 'mueva el brazo', 'mueve el brazo', 'levanta el brazo', 'saluda', 'saludar', 'anima', 'animar', 'wave')):
        animation_created = make_animation('wave')
    if not edit_changed and not animation_created:
        if edit_error:
            raise edit_error
        raise RuntimeError('La instrucción no coincide con una edición disponible para las partes estructuradas de este modelo; no se exportó una versión sin cambios.')
else:
    if any(w in low for w in ('gato', 'gatito', 'minino')):
        build_cat()
    elif any(w in low for w in ('dragón', 'dragon', 'monstruo', 'criatura', 'bestia')):
        build_creature()
    elif any(w in low for w in ('castillo', 'edificio', 'estructura', 'torre', 'casa', 'fortaleza')):
        build_structure()
    elif 'perro' in low and 'rap' in low:
        build_humanoid(robot=False, fantasy=False)
        make_animation('rap')
    elif any(w in low for w in ('cyberpunk', 'alquimista', 'gabardina')):
        build_humanoid(robot=False, fantasy=False)
        make_animation('villain')
    elif any(w in low for w in ('humano', 'personaje', 'persona', 'cuerpo', 'hombre', 'mujer', 'chico', 'chica', 'robot', 'guerrero', 'mago', 'hada', 'elfo', 'héroe', 'heroe', 'picapiedra', 'flintstone', 'pedro')):
        build_humanoid(robot=('robot' in low), fantasy=any(w in low for w in ('mago', 'hada', 'elfo', 'guerrero', 'fantasía', 'fantasia')))
    else:
        build_generic()
save_and_export()
