"""Private fixed-frame CPU worker. No screen, microphone, network, or file output."""
import hashlib
import json
from pathlib import Path
import struct
import sys

import numpy as np
import onnxruntime as ort

SHA = '4b82da9944b88577175ee23a459dce2e26e6e4be573def65b1055dc2d9720186'
N = 320 * 180 * 4
SHAPES = [(1,n,c) for c in (80,32) for n in (2704,676,169)]

def load(model):
    if hashlib.sha256(model).hexdigest() != SHA:
        raise ValueError('Incorrect model')
    if ort.__version__ != '1.32.0' or np.__version__ != '2.5.5':
        raise ValueError('Unexpected CPU runtime')
    ort.disable_telemetry_events()
    options=ort.SessionOptions()
    options.intra_op_num_threads=2
    options.inter_op_num_threads=1
    options.log_severity_level=3
    session=ort.InferenceSession(model, sess_options=options, providers=['CPUExecutionProvider'])
    if session.get_providers()!=['CPUExecutionProvider'] or [tuple(o.shape) for o in session.get_outputs()]!=SHAPES:
        raise ValueError('Unexpected execution provider or outputs')
    inp,=session.get_inputs()
    if inp.shape != [1,3,416,416] or inp.type!='tensor(float)':
        raise ValueError('Incorrect model input')
    return session,inp.name

# Same center-aligned RGB transform and symmetric letterbox as local-vision.js.
def axis(n,limit):
    pos=np.maximum(0,(np.arange(n)+.5)/1.3-.5)
    base=pos.astype(np.intp)
    return base,np.minimum(limit-1,base+1),(pos-base)[:,None]

X,U,A=axis(416,320)
Y,V,B=axis(234,180)
M=np.array([103.53,116.28,123.675])
S=np.array([57.375,57.12,58.395])
def normalize(frame):
    rgba=np.frombuffer(frame,dtype=np.uint8).reshape(180,320,4)
    rgb=rgba[:,:,:3]
    lines=rgb[:,X,:]*(1-A)+rgb[:,U,:]*A
    image=lines[Y]*(1-B[:,None])+lines[V]*B[:,None]
    output=np.empty((1,3,416,416),dtype='<f4')
    output[0]=(-M/S)[:,None,None]
    output[0,:,91:325]=((image-M)/S).transpose(2,0,1)
    lines.fill(0)
    image.fill(0)
    return output

def decode(outputs):
    proposals=[]
    for band,stride in enumerate((8,16,32)):
        cls=outputs[band][0]
        scores=cls.max(axis=1)
        for i in np.flatnonzero(scores>.35):
            i=int(i)
            score=float(scores[i])
            if not 0.35<score<=1: continue
            label=int(cls[i].argmax())
            raw=outputs[band+3][0,i].astype(np.float64).reshape(4,8)
            e=np.exp(raw-raw.max(axis=1,keepdims=True))
            l,t,r,b=(e@np.arange(8)/e.sum(axis=1))*stride
            cx=(i%(416//stride)+.5)*stride-.5
            cy=(i//(416//stride)+.5)*stride-.5-91
            x,y=max(0.,(cx-l)/1.3),max(0.,(cy-t)/1.3)
            right,bottom=min(320.,(cx+r)/1.3),min(180.,(cy+b)/1.3)
            if right-x>1 and bottom-y>1:
                proposals.append((label,score,x,y,right,bottom))
    keep=[]
    for item in sorted(proposals,key=lambda m:-m[1]):
        k,score,x,y,r,b=item
        for c,_,u,v,right,bottom in keep:
            if c!=k: continue
            both=max(0,min(r,right)-max(u,x))*max(0,min(b,bottom)-max(v,y))
            if both>.5*((r-x)*(b-y)+(right-u)*(bottom-v)-both): break
        else:
            keep.append(item)
            if len(keep)==24: break
    return [[k,int(score*1000+.5)/1000,int(x+.5),int(y+.5),int(r-x+.5),int(b-y+.5)]
            for k,score,x,y,r,b in keep]

def infer(runtime,frame):
    session,name=runtime
    tensor=normalize(frame)
    try:
        return decode(session.run(None,{name:tensor}))
    finally:
        tensor.fill(0)

def serve(runtime,src,dst):
    frame=bytearray(N)
    empty=bytes(N)
    try:
        while True:
            view=memoryview(frame)
            while view:
                n=src.readinto(view)
                if not n:
                    if len(view)!=N: raise EOFError('Truncated input')
                    return
                view=view[n:]
            out=json.dumps(infer(runtime,frame),allow_nan=False,separators=(',',':')).encode('ascii')
            frame[:]=empty
            dst.write(struct.pack('<I',len(out))+out)
            dst.flush()
    finally:
        frame[:]=empty

if __name__=='__main__':
    serve(load(Path(sys.argv[1]).read_bytes()),sys.stdin.buffer,sys.stdout.buffer)
