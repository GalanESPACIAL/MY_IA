"""MY_IA · Versión ligera del cuerpo de Airi (decimado) para que la app no consuma 100% CPU/GPU.

Lee Cuerpo_Del_Chat_Airi/model.glb (108 MB, sin rig), aplica Decimate (ratio 0.12)
y exporta Cuerpo_Del_Chat_Airi/model_ligero.glb. El original NO se modifica.
Uso: blender.exe --background --python scripts/optimizar-airi-blender.py
"""
import bpy, os

INP = r'D:\My_AI\Cuerpo_Del_Chat_Airi\model.glb'
OUT = r'D:\My_AI\Cuerpo_Del_Chat_Airi\model_ligero.glb'

bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=INP)
mesh = next((o for o in bpy.context.scene.objects if o.type == 'MESH'), None)
if not mesh:
    raise SystemExit('Sin malla en el GLB')
print('ANTES tris:', len(mesh.data.polygons), 'verts:', len(mesh.data.vertices))
mod = mesh.modifiers.new('Decimate', 'DECIMATE')
mod.decimate_type = 'COLLAPSE'
mod.ratio = 0.12
mod.use_collapse_triangulate = True
bpy.context.view_layer.objects.active = mesh
mesh.select_set(True)
bpy.ops.object.modifier_apply(modifier=mod.name)
print('DESPUES tris:', len(mesh.data.polygons), 'verts:', len(mesh.data.vertices))
bpy.ops.export_scene.gltf(filepath=OUT, export_format='GLB')
print('LIGERO OK:', OUT, round(os.path.getsize(OUT) / 1048576, 1), 'MB')
