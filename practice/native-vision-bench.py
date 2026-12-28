#!/usr/bin/env python3
"""Run the shipping CPU detector and JS tracker on drawn clocks through two pipes."""
import io, json, math, os, runpy, subprocess, time
from pathlib import Path

root=Path(__file__).resolve().parents[1]
os.chdir(root)
env=runpy.run_path('tiny/src/vision_cpu.py')
runtime=env['load'](Path('app/lib/vision-model/nanodet.onnx').read_bytes())
js=r"""'use strict';
const fs=require('node:fs');
const {decodeRows}=require('./app/lib/native-vision');
const {replay}=require('./practice/clock-corpus.cjs');
const request=(raw)=>{
 for(let i=0;i<raw.length;){const n=fs.writeSync(1,raw,i,raw.length-i);if(!n)throw Error('Incomplete send');i+=n;}
 const read=len=>{
  const out=Buffer.alloc(len);
  for(let i=0;i<len;){const n=fs.readSync(0,out,i,len-i);if(!n)throw Error('Incomplete CPU response');i+=n;}
  return out;
 };
 const size=read(4).readUInt32LE();
 if(size<2||size>65536)throw Error('Invalid payload');
 return decodeRows(JSON.parse(read(size).toString()));
};
replay(frame=>request(Buffer.from(frame.buffer,frame.byteOffset,frame.byteLength)),process.argv.includes('--stress')).then(r=>console.log(JSON.stringify(r)));"""
def bench(stress):
 times=[]
 with subprocess.Popen(['node','-e',js]+(['--','--stress'] if stress else []),stdin=subprocess.PIPE,stdout=subprocess.PIPE) as proc:
  try:
   for i in range(-8,400 if stress else 300):
    frame=proc.stdout.read(env['N'])
    if len(frame)!=env['N']:raise EOFError('Incorrect frame length')
    start=time.perf_counter_ns()
    env['serve'](runtime,io.BytesIO(frame),proc.stdin)
    if i>=0:times.append((time.perf_counter_ns()-start)/1e6)
   answer=json.loads(proc.stdout.readline())
   if proc.wait(timeout=5)!=0: raise RuntimeError('Tracker failed')
   answer['serverMs']=[sorted(times)[math.ceil(len(times)*q)-1] for q in (.5,.95,.99)]
   return answer
  finally:
   if proc.poll() is None:proc.kill()
print(json.dumps([bench(False),bench(True)]))
