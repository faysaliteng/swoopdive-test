"""Invoked by Blender for the OBJ fixture in independent_readers.py."""
import bpy
import json
from pathlib import Path
import sys

src, dst, report = sys.argv[sys.argv.index("--") + 1:]
result = []
for path in (src, dst):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.wm.obj_import(filepath=path, use_split_objects=True)
    meshes = [o for o in bpy.context.scene.objects if o.type == "MESH"]
    result.append({o.name: [len(o.data.polygons), round(sum(f.area for f in o.data.polygons), 6)]
                   for o in meshes})
Path(report).write_text(json.dumps(result))
