"""Copy just the two runtime modules and the requested native platform into the staged application."""
from pathlib import Path
import argparse, json, shutil, hashlib

parser=argparse.ArgumentParser()
parser.add_argument('app',type=Path,help='staged resources/app folder')
parser.add_argument('modules',type=Path,help='node_modules created with npm ci --ignore-scripts')
parser.add_argument('target',choices=['win32','linux'])
args=parser.parse_args()
app=args.app.resolve()
dest=app/'node_modules'
if json.loads((app/'package.json').read_text())['name']!='glint-motion-lab':
    raise SystemExit('Use a staged Glint Motion Lab folder')
weight=app/'app/lib/vision-model/nanodet.onnx'
if hashlib.sha256(weight.read_bytes()).hexdigest()!='4b82da9944b88577175ee23a459dce2e26e6e4be573def65b1055dc2d9720186':
    raise SystemExit('Invalid or missing model')
for name in ['onnxruntime-common','onnxruntime-node']:
    src=args.modules/name
    dst=dest/name
    if json.loads((src/'package.json').read_text())['version']!='1.22.0':
        raise SystemExit('Use the pinned lockfile')
    if any(f.is_symlink() for f in src.rglob('*')) or dst.is_symlink() or any(f.is_symlink() for f in dst.rglob('*')):
        raise SystemExit('Unexpected symlink')
    shutil.copytree(src/'dist',dst/'dist',dirs_exist_ok=True)
    shutil.copy2(src/'package.json',dst/'package.json')
    if name.endswith('-node'):
        sub=Path('bin/napi-v6')/args.target/'x64'
        shutil.copytree(src/sub,dst/sub,dirs_exist_ok=True)
        if not (dst/sub/'onnxruntime_binding.node').is_file():
            raise SystemExit('Missing native vision binding')
print('Staged ONNX Runtime 1.22 for',args.target,'x64')
