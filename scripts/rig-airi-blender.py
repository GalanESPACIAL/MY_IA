"""MY_IA · Rig automático OPCIONAL para el cuerpo de Airi (Blender, headless).

El GLB actual (Cuerpo_Del_Chat_Airi/model.glb) es una malla única SIN esqueleto
ni animaciones (verificado: 1 mesh, 0 skins, 0 clips). Este script crea una
armadura procedural con huesos por zonas (piernas/cadera/columna/brazos/cabeza),
asigna pesos automáticos por cercanía, añade acciones Idle/Wave/Talk/Walk con
keyframes simples de huesos y exporta un GLB NUEVO (nunca sobrescribe el original).

Uso (Blender 5.3, sin GUI):
  blender.exe --background --python scripts/rig-airi-blender.py -- ^
      --input D:\My_AI\Cuerpo_Del_Chat_Airi\model.glb ^
      --output D:\My_AI\Proyectos\airi-rigged\model_rigged.glb

Notas honestas: es un rig automático sobre una malla escaneada; la calidad de
pesos puede requerir retoque manual en Blender. No se ejecuta automáticamente
desde la app: revísalo primero en Blender y, si te convence, sustituye el GLB
(el visor reproduce solo los clips Idle/Wave/Talk/Greet/Listen que encuentre).
"""
import bpy, sys, os

argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
args = dict(zip(argv[::2], argv[1::2]))
IN = args.get('--input', r'D:\My_AI\Cuerpo_Del_Chat_Airi\model.glb')
OUT = args.get('--output', r'D:\My_AI\Proyectos\airi-rigged\model_rigged.glb')

bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=IN)
mesh = next((o for o in bpy.context.scene.objects if o.type == 'MESH'), None)
if not mesh:
    raise SystemExit('Sin malla en el GLB de entrada')

# Armadura: huesos en cadena vertical + brazos (posiciones relativas a la altura total)
bb = mesh.bound_box
zs = [mesh.matrix_world @ __import__('mathutils').Vector(bb[i]) for i in range(8)]
zmin, zmax = min(v.z for v in zs), max(v.z for v in zs)
h = max(zmax - zmin, 0.001)
def at(frac): return (0.0, 0.0, zmin + h * frac)

arm = bpy.data.armatures.new('Rig')
obj = bpy.data.objects.new('Rig', arm)
bpy.context.collection.objects.link(obj)
bpy.context.view_layer.objects.active = obj
bpy.ops.object.mode_set(mode='EDIT')
bones = [
    ('hips', 0.52, 0.62, None), ('spine', 0.62, 0.78, 'hips'),
    ('head', 0.82, 0.98, 'spine'),
    ('upper_arm_L', 0.78, 0.62, 'spine'), ('upper_arm_R', 0.78, 0.62, 'spine'),
    ('leg_L', 0.50, 0.25, 'hips'), ('leg_R', 0.50, 0.25, 'hips'),
]
for name, f1, f2, parent in bones:
    b = arm.edit_bones.new(name)
    x = 0.0
    if name.endswith('_L'): x = -h * 0.14
    if name.endswith('_R'): x = h * 0.14
    b.head = (x if 'arm' in name else 0.0, 0.0, zmin + h * f1)
    b.tail = (x * 1.6 if 'arm' in name else 0.0, 0.0, zmin + h * f2)
    if parent: b.parent = arm.edit_bones[parent]
bpy.ops.object.mode_set(mode='OBJECT')

bpy.context.view_layer.objects.active = mesh
obj.select_set(True); mesh.select_set(True)
bpy.ops.object.parent_set(type='ARMATURE_AUTO')
bpy.ops.object.mode_set(mode='POSE')

def key_action(name, frames):
    act = bpy.data.actions.new(name)
    obj.animation_data_create()
    obj.animation_data.action = act
    for bone_name, f, rot in frames:
        pb = obj.pose.bones.get(bone_name)
        if not pb: continue
        pb.rotation_mode = 'XYZ'
        pb.rotation_euler = rot
        pb.keyframe_insert('rotation_euler', frame=f)
    obj.animation_data.action = None
    return act

spine = obj.pose.bones.get('spine')
key_action('Idle', [('spine', 1, (0, 0, 0)), ('spine', 60, (0.03, 0, 0.02)), ('spine', 120, (0, 0, 0))])
key_action('Wave', [('upper_arm_R', 1, (0, 0, 0)), ('upper_arm_R', 15, (-0.4, 0, -2.4)), ('upper_arm_R', 30, (-0.4, 0, -2.0)), ('upper_arm_R', 45, (-0.4, 0, -2.4)), ('upper_arm_R', 60, (0, 0, 0))])
key_action('Talk', [('head', 1, (0, 0, 0)), ('head', 20, (0.06, 0, 0.03)), ('head', 40, (0, 0, -0.03)), ('head', 60, (0, 0, 0))])
key_action('Walk', [('leg_L', 1, (0.3, 0, 0)), ('leg_L', 30, (-0.3, 0, 0)), ('leg_L', 60, (0.3, 0, 0)), ('leg_R', 1, (-0.3, 0, 0)), ('leg_R', 30, (0.3, 0, 0)), ('leg_R', 60, (-0.3, 0, 0))])

os.makedirs(os.path.dirname(OUT), exist_ok=True)
bpy.ops.object.mode_set(mode='OBJECT')
bpy.ops.export_scene.gltf(filepath=OUT, export_format='GLB', export_animations=True, export_nla_strips=False)
print('RIG EXPORTADO:', OUT)
