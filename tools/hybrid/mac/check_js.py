#!/usr/bin/env python3
"""Apple JavaScriptCore smoke. No host, DOM, provider or permission prompts."""
import ctypes as c
import hashlib
import json
from pathlib import Path
import sys
import time

P, S, B = c.c_void_p, c.c_size_t, c.c_char_p
def check(files):
    kit=c.CDLL('/System/Library/Frameworks/JavaScriptCore.framework/JavaScriptCore')
    def bind(name,result,*args):
        f=getattr(kit,name)
        f.argtypes=args
        f.restype=result
        return f
    ctx=bind('JSGlobalContextCreate',P,P)(None)
    if not ctx:
        raise RuntimeError('No JavaScriptCore context')
    make=bind('JSStringCreateWithUTF8CString',P,B)
    drop=bind('JSStringRelease',None,P)
    test=bind('JSCheckScriptSyntax',c.c_bool,P,P,P,c.c_int,c.POINTER(P))
    run=bind('JSEvaluateScript',P,P,P,P,P,c.c_int,c.POINTER(P))
    def string(v):
        x=bind('JSValueToStringCopy',P,P,P,P)(ctx,v,None)
        if not x: raise ValueError('Invalid JavaScript return')
        try:
            n=bind('JSStringGetMaximumUTF8CStringSize',S,P)(x)
            buf=c.create_string_buffer(n)
            bind('JSStringGetUTF8CString',S,P,P,S)(x,buf,n)
            return buf.value.decode()
        finally:
            drop(x)
    def evaluate(text,syntax=False):
        if '\x00' in text: raise ValueError('Unexpected NUL in JavaScript')
        source=make(text.encode())
        try:
            exc=P()
            if syntax:
                if not test(ctx,source,None,1,c.byref(exc)):
                    raise SyntaxError(string(exc.value))
                return
            result=run(ctx,source,None,None,1,c.byref(exc))
            if exc.value: raise RuntimeError(string(exc.value))
            return string(result)
        finally:
            drop(source)
    try:
        started=time.perf_counter()
        for name,code in files.items():
            try: evaluate(code,True)
            except SyntaxError as e: raise SyntaxError(name+': '+str(e)) from e
        parsed=time.perf_counter()
        evaluate(files['app/ui/vision-api.js'])
        result=json.loads(evaluate(CASE))
        if result['hiddenAims'] or result['reversal'] is None or result['aims']<140:
            raise AssertionError(result)
        result.update(checked=list(files),engineSHA256=hashlib.sha256(files['tiny/dist/engine.js'].encode()).hexdigest(),
                      syntaxWallMs=round(1000*(parsed-started),3),testWallMs=round(1000*(time.perf_counter()-parsed),3))
        return result
    finally:
        bind('JSGlobalContextRelease',None,P)(ctx)

CASE = r"""(()=>{
 const eye=GlintTiles.createTileEye(),decide=GlintDecision.createDecision(),guard=GlintTiles.createSceneGuard();
 const data=new Uint8ClampedArray(320*180*4);
 let aims=0,hiddenAims=0,holds=0,reversal=null,cuts=0,events=0,last;
 for(let i=0;i<180;i++){
   const x=55+2*Math.min(i,180-i), y=90, at=i*1000/60;
   const hidden=i>=41&&i<46;
   data.fill(0);
   if(!hidden)for(let b=y-7;b<y+7;b++)for(let a=x-7;a<x+7;a++)data.set([40,211,247,255],(320*b+a)*4);
   const frame={width:320,height:180,at,data};
   if(guard.observe(frame,1600,900,i/60))throw Error('Unexpected cut');
   const t=i===0?eye.lock(frame,x,y):eye.update(frame);
   const p=decide.update(t,frame,42);
   if(p.action==='aim'){
     aims++;if(hidden)hiddenAims++;
     if(i>90&&p.vx<0&&reversal===null)reversal=i-90;
     if(GlintDecision.eventFor(p,last,at+3)){last=p;events++;}
     if(GlintDecision.eventFor(p,null,at+121))throw Error('Stale event');
   }else holds++;
 }
 data.fill(255);
 if(guard.observe({width:320,height:180,at:3000,data},1600,900,3)==='scene cut')cuts++;
 if(cuts!==1||!events)throw Error('Scene detector or feed failed');
 return JSON.stringify({aims,holds,reversal,hiddenAims,events,cuts});
})()"""
NAMES=('tiny/dist/engine.js','app/ui/vision-api.js','app/ui/motion.js','app/ui/app.js','tiny/js/page.js')
if __name__=='__main__':
    if sys.platform!='darwin': raise SystemExit('Run on macOS')
    print(json.dumps(check({n:Path(n).read_text() for n in NAMES}),indent=2))
