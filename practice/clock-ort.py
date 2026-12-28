"""Optional CPU reproduction, separate from desktop dependencies.
From the project root use Python 3.13, numpy==2.5.5, onnxruntime==1.32.0 and Node 24.
Run python3 -B practice/clock-ort.py [--stress]. Requires no credentials or screen access.
"""
import hashlib, json, math, pathlib, subprocess as sp, sys, time
import numpy as np
import onnxruntime as ort

ort.disable_telemetry_events()
if ort.__version__ != '1.32.0' or np.__version__ != '2.5.5':
    raise SystemExit('Use the documented CPU fixture versions in an isolated environment.')
model = pathlib.Path('app/lib/vision-model/nanodet.onnx').read_bytes()
if hashlib.sha256(model).hexdigest() != '4b82da9944b88577175ee23a459dce2e26e6e4be573def65b1055dc2d9720186':
    raise ValueError('Unexpected model digest')
opts = ort.SessionOptions()
opts.intra_op_num_threads = 2
opts.inter_op_num_threads = 1
opts.log_severity_level = 3
net = ort.InferenceSession(model, sess_options=opts, providers=['CPUExecutionProvider'])
inp, = net.get_inputs()
expected = [[1, n, c] for c in (80, 32) for n in (2704, 676, 169)]
if net.get_providers() != ['CPUExecutionProvider'] or [o.shape for o in net.get_outputs()] != expected:
    raise ValueError('Unexpected execution provider or tensor geometry')
script = r"""
const fs=require('node:fs'),{normalize,decode}=require('./app/lib/local-vision');
const tensor=new Float32Array(3*416*416);
const sizes=[2704,676,169,2704,676,169],cols=[80,80,80,32,32,32];
const raw=Buffer.alloc(sizes.reduce((a,n,k)=>a+4*n*cols[k],0));
let start=0;
const outputs=sizes.map((n,k)=>{
 const len=n*cols[k],data=new Float32Array(raw.buffer,raw.byteOffset+start*4,len);
 start+=len;return {dims:[1,n,cols[k]],data};
});
function detect(frame){
 normalize(frame,tensor);
 const bytes=Buffer.from(tensor.buffer);
 for(let i=0;i<bytes.length;)i+=fs.writeSync(1,bytes,i,bytes.length-i);
 for(let i=0;i<raw.length;){const n=fs.readSync(0,raw,i,raw.length-i);if(!n)throw Error('short input');i+=n;}
 return decode(outputs);
}
require('./practice/clock-corpus.cjs').replay(detect,process.argv.includes('--stress')).then(r=>console.log(JSON.stringify(r)));
"""
extra = '--stress' in sys.argv
times = []
with sp.Popen(['node', '-e', script]+(['--','--stress'] if extra else []), stdin=sp.PIPE, stdout=sp.PIPE) as p:
    try:
        for i in range(-8, 400 if extra else 300):
            data = p.stdout.read(3*416*416*4)
            if len(data) != 3*416*416*4:
                raise EOFError('Incomplete input tensor')
            img = np.frombuffer(data, '<f4').reshape(1, 3, 416, 416)
            started = time.perf_counter_ns()
            outs = net.run(None, {inp.name: img})
            elapsed = (time.perf_counter_ns()-started)/1e6
            if i >= 0:
                times.append(elapsed)
            for o in outs:
                if o.dtype != np.float32 or not np.isfinite(o).all():
                    raise ValueError('Invalid detector output')
                p.stdin.write(o.tobytes())
            p.stdin.flush()
        report = json.loads(p.stdout.readline())
        if p.wait(timeout=5):
            raise RuntimeError('Node replay failed')
        report['ortMs'] = [sorted(times)[math.ceil(len(times)*q)-1] for q in (.5,.95,.99)]
        report['cpuOrt'] = ort.__version__
        print(json.dumps(report))
    finally:
        if p.poll() is None:
            p.kill()
