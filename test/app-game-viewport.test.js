'use strict';
require('./helpers/seal');
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { createWinNative } = require('../src/native');
const { powershell } = require('../src/win-helper');
const source = path.resolve(__dirname, '../native/computer-helper-win/AkronWinHelper.cs');
const cs = fs.readFileSync(source,'utf8');

test('Windows eyes forwards a bounded sample, capture masks and pacing without calling hand', async () => {
  const calls=[];
  const native=createWinNative({helper:{call:async(cmd,args)=>{
    calls.push({cmd,args});
    return {ok:true,frame:17,saw:[null],gameWindow:'sample-window'};
  }}});
  const part={x:-1380,y:85,w:960,h:540,sampleW:300,sampleH:160};
  const q={game:true,pid:700,after:16,wait:10,old:8,ask:[{part}],mask:[{x:-600,y:512,w:10,h:12}]};
  const result=await native.eyes(q);
  const next={...q,gameWindow:result.gameWindow,after:17};
  await native.eyes(next);
  assert.deepEqual(calls,[{cmd:'eyes',args:{...q,rowPack:1}},{cmd:'eyes',args:{...next,rowPack:1}}]);
  await native.eyes({rowPack:1,ask:[{x:3,y:7}]});
  assert.equal(calls[2].args.rowPack,undefined);
  assert.deepEqual(result.saw,[null]);
});

test('Windows sampled regions use screen masks and a separate guarded path from legacy 20k pieces',()=>{
  const body=cs.slice(cs.indexOf('static bool EyeMasks('),cs.indexOf('static Rectangle Piece('));
  assert.match(body,/ContainsKey\("sampleW"\) \|\| g.ContainsKey\("sampleH"\)/);
  assert.match(body,/sw < 10 \|\| sw > 320 \|\| sh < 10 \|\| sh > 180 \|\| sw > w \|\| sh > h/);
  assert.match(body,/\(long\)x \+ w > \(long\)all.X \+ all.Width/);
  assert.match(body,/\(long\)y \+ h > \(long\)all.Y \+ all.Height/);
  assert.match(body,/new List<Rectangle>\(eyeHid\)/);
  assert.match(body,/!EyeMasks\(Get\(r, "mask"\), hid\)/);
  assert.doesNotMatch(body,/Rects\(Get\(r, "mask"\)/);
  assert.match(body,/!eyePart.Contains\(a\) \? null : ReadViewport\(eye.Px, all, piece, hid, compact\)/);
  assert.match(body,/Get\(r, "rowPack"\) is int && \(int\)r\["rowPack"\] == 1/);
  assert.match(body,/finally \{ Array.Clear\(eyeRows, 0, limit\); \}/);
  assert.match(body,/g.Width \* g.Height > 20000/);
  assert.ok(body.indexOf('mask.IntersectsWith(g)') < body.indexOf('byte* row = pixels'));
  assert.match(body,/finally \{ Array.Clear\(eyeRgb, 0, n\); \}/);
  assert.match(body,/part = GameRegion\(asks, all\);[\s\S]+else for[\s\S]+if \(Sampled\(piece\)\) throw/);
  assert.match(body,/game \? GameRequest\(r, false, 0, 0\)/);
  assert.match(body,/else if \(game \|\| next/);
  const grab=body.indexOf('if (!eye.Take(part))');
  const check='GameWindow(gamePid, gameWindow, false, 0, 0)';
  assert.ok(body.indexOf(check)>0 && body.indexOf(check)<grab && body.indexOf(check,grab)>grab);
  const prior=body.indexOf('client = GameClient(gameWindow, part, Rectangle.Empty)');
  const after=body.indexOf('GameClient(gameWindow, part, client)',grab);
  const sample=body.indexOf('ReadViewport(eye.Px');
  const final=body.lastIndexOf('GameClient(gameWindow, part, client)');
  assert.ok(prior>0 && prior<grab && grab<after && after<sample && sample<final);
  assert.match(cs,/DllImport\("user32\.dll"\)\] public static extern bool GetClientRect\(IntPtr h, out RECT r\)/);
  assert.match(cs,/void Lane\([^)]*\)\s*\{\s*Dpi\(\)/);
  assert.match(body,/result\["gameWindow"\] = GameToken\(GameWindow\(/);
});

// Compile the production C# source with an in-memory fixture inside its class.
// No Helper.Run, capture API, user input or desktop session is involved.
const fixture=String.raw`
  public static unsafe string VerifyViewport() {
    Rectangle all = new Rectangle(-500, 80, 350, 200);
    byte[] bgra = new byte[all.Width * all.Height * 4];
    for (int y = 0; y < all.Height; y++) for (int x = 0; x < all.Width; x++) {
      int k = (y * all.Width + x) * 4;
      bgra[k] = (byte)(x ^ y); bgra[k + 1] = (byte)y; bgra[k + 2] = (byte)x; bgra[k + 3] = 255;
    }
    List<Rectangle> hidden = new List<Rectangle>();
    Dictionary<string, object> part = D("x", -498, "y", 83, "w", 347, "h", 195, "sampleW", 300, "sampleH", 160);
    fixed (byte* px = bgra) {
      foreach (int[] size in new int[][] { new int[]{320,180}, new int[]{300,160}, new int[]{10,10} }) {
        int sw = size[0], sh = size[1]; part["sampleW"] = sw; part["sampleH"] = sh;
        Dictionary<string, object> result = (Dictionary<string, object>)ReadViewport(px, all, part, hidden);
        foreach (string key in part.Keys) if (!part[key].Equals(result[key])) throw new Exception(key);
        byte[] rgb = Convert.FromBase64String((string)result["rgb"]);
        if (rgb.Length != sw * sh * 3) throw new Exception("length");
        int n = 0;
        for (int y = 0; y < sh; y++) for (int x = 0; x < sw; x++) {
          int sx = 2 + (int)Math.Floor((x + .5) * 347 / sw);
          int sy = 3 + (int)Math.Floor((y + .5) * 195 / sh);
          if (rgb[n++] != (byte)sx || rgb[n++] != (byte)sy || rgb[n++] != (byte)(sx ^ sy)) throw new Exception("RGB");
        }
        foreach (byte b in eyeRgb) if (b != 0) throw new Exception("residue");
      }
      // The obscured corner lies between samples, still reject the whole image.
      hidden.Add(new Rectangle(-498,83,1,1));
      if (ReadViewport(px,all,part,hidden) != null) throw new Exception("hidden");
      hidden.Clear();
      if (!EyeMasks(new object[] {D("x",-152,"y",277,"w",1,"h",1)},hidden) ||
          ReadViewport(px,all,part,hidden) != null) throw new Exception("mask on secondary display");
      hidden.Clear();
      if (EyeMasks(new object[] {D("x", -498)},hidden)) throw new Exception("malformed mask");
      foreach (string key in part.Keys) {
        Dictionary<string, object> bad = new Dictionary<string, object>(part);
        bad.Remove(key);
        if (!Sampled(bad) || ReadViewport(px,all,bad,hidden) != null) throw new Exception("missing " + key);
        foreach (object v in new object[] { null, 1.5, true, "20", int.MaxValue, int.MinValue }) {
          bad[key] = v;
          if (ReadViewport(px,all,bad,hidden) != null) throw new Exception("invalid " + key);
        }
      }
      foreach (Dictionary<string,object> change in new Dictionary<string,object>[] {
        D("x",-501),D("y",79),D("x",-496),D("y",86),D("w",9),D("h",9),
        D("sampleW",9),D("sampleW",321),D("sampleH",9),D("sampleH",181)
      }) {
        Dictionary<string, object> bad = new Dictionary<string, object>(part);
        foreach (string key in change.Keys) bad[key] = change[key];
        if (ReadViewport(px,all,bad,hidden) != null) throw new Exception("bounds");
      }
    }
    // Compare the production sampler and production JS decoder over the
    // actual wire, including odd widths, a 128-pixel boundary and noise.
    foreach (int[] size in new int[][] { new int[]{10,10}, new int[]{128,73}, new int[]{129,59},
          new int[]{255,121}, new int[]{300,160}, new int[]{320,180} }) {
      int sw = size[0], sh = size[1];
      part = D("x", -500, "y", 80, "w", sw, "h", sh, "sampleW", sw, "sampleH", sh);
      for (int kind = 0; kind < 3; kind++) {
        for (int y = 0; y < sh; y++) for (int x = 0; x < sw; x++) {
          int p = (y * all.Width + x) * 4;
          int v = kind == 0 ? 13 : kind == 1 ? y / 7 : y;
          bgra[p] = (byte)(x ^ v);
          bgra[p + 1] = (byte)v;
          bgra[p + 2] = (byte)(x + v);
        }
        fixed (byte* px = bgra) {
          hidden.Clear(); hidden.Add(new Rectangle(-500, 80, 1, 1));
          if (ReadViewport(px, all, part, hidden, true) != null) throw new Exception("packed occlusion");
          hidden.Clear();
          Dictionary<string, object> wire = (Dictionary<string, object>)ReadViewport(px, all, part, hidden, true);
          string name = kind == 2 ? "rgb" : "rgbRows";
          if (!wire.ContainsKey(name) || wire.ContainsKey(kind == 2 ? "rgbRows" : "rgb")) throw new Exception("encoding");
          Console.WriteLine("WIRE " + sw + " " + sh + " " + kind + " " + name + " " + wire[name]);
          foreach (byte value in eyeRgb) if (value != 0) throw new Exception("RGB residue");
          foreach (byte value in eyeRows) if (value != 0) throw new Exception("packed residue");
        }
      }
    }
    return "viewport-ok";
  }
`;

function verifyWire(out){
  assert.match(out,/viewport-ok/);
  const {decodeGameRGB}=require('../src/game-pixels');
  const rows=out.split(/\r?\n/).filter(s=>s.startsWith('WIRE '));
  assert.equal(rows.length,18);
  let packed=0,original=0;
  for(const line of rows){
    const [,sw,sh,k,name,text]=line.trim().split(' '),w=Number(sw),h=Number(sh),kind=Number(k);
    assert.equal(name,kind===2?'rgb':'rgbRows');
    const expected=Buffer.alloc(3*w*h);
    let n=0;
    for(let y=0;y<h;y++)for(let x=0;x<w;x++){
      const v=kind===0?13:kind===1?Math.floor(y/7):y;
      expected[n++]=x+v;expected[n++]=v;expected[n++]=x^v;
    }
    assert.ok(decodeGameRGB({[name]:text},w,h).equals(expected),'Windows row mismatch '+sw+' '+sh+' '+k);
    packed+=text.length;original+=w*h*4;
  }
  assert.ok(packed<original);
  console.log('Windows synthetic wire verified',rows.length,'frames',packed,'of',original,'base64 characters');
}

test('Windows .NET helper downsamples a synthetic BGRA surface and rejects unsafe viewports',
  {skip:process.platform !== 'win32' && 'Windows PowerShell and .NET Framework required'},()=>{
    const script=[
      "$ErrorActionPreference = 'Stop'",
      'Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes, WindowsBase, System.Drawing, System.Windows.Forms, System.Web.Extensions',
      '$cp = New-Object System.CodeDom.Compiler.CompilerParameters',
      '$cp.GenerateInMemory = $true',
      "$cp.CompilerOptions = '/unsafe /optimize+'",
      "$names = 'System', 'System.Core', 'System.Drawing', 'System.Windows.Forms', 'System.Web.Extensions', 'UIAutomationClient', 'UIAutomationTypes', 'WindowsBase'",
      'foreach ($a in [AppDomain]::CurrentDomain.GetAssemblies()) { if ($names -contains $a.GetName().Name) { [void]$cp.ReferencedAssemblies.Add($a.Location) } }',
      '$src = [System.IO.File]::ReadAllText($env:SWOOPDIVE_VIEWPORT_SOURCE)',
      "$fixture = @'",fixture,"'@",
      "$head = 'public static class Helper {'",
      'Add-Type -TypeDefinition ($src.Replace($head, $head + $fixture)) -CompilerParameters $cp',
      '[AkronSwoopDive.Helper]::VerifyViewport()'
    ].join('\n');
    const out=execFileSync(powershell(),['-NoProfile','-NonInteractive','-EncodedCommand',
      Buffer.from(script,'utf16le').toString('base64')],{windowsHide:true,encoding:'utf8',timeout:45000,
      maxBuffer:4*1024*1024,env:{...process.env,SWOOPDIVE_VIEWPORT_SOURCE:source}});
    verifyWire(out);
  });

test('game actions keep the process guard and release can pass without a process',async()=>{
  const calls=[];
  const native=createWinNative({helper:{call:async(cmd,args)=>{calls.push({cmd,...args});return {ok:true};}}});
  const q={game:true,gameWindow:'sample-window',pid:700,do:'move',x:124,y:-88,never:'Delete'};
  await native.hand(q);
  await native.hand({do:'keyup',key:'left'});
  await native.hand({do:'off'});
  assert.deepEqual(calls,[{cmd:'hand',...q},{cmd:'hand',do:'keyup',key:'left'},{cmd:'hand',do:'off'}]);
  const body=cs.slice(cs.indexOf('static Dictionary<string, object> HandAction('),cs.indexOf('  // What moves: the AI'));
  assert.match(body,/what == "off".*HandOff\(\).*return/);
  assert.match(body,/what == "keyup".*KeyOff\(.*return/);
  assert.ok(body.indexOf('if (game)')>body.indexOf('what == "keyup"'));
  assert.ok(body.indexOf('GameRequest(r, point, x, y)')>body.indexOf('what == "keyup"'));
  assert.match(body,/GameWindow\(pid, gameWindow, true, px, py\); MoveTo\(px, py\)/);
  assert.match(cs,/catch \{ if \(game\) HandOff\(\); throw; \}/);
});

// Set SWOOPDIVE_TEST_PWSH to a local PowerShell 7 executable to exercise the
// platform-neutral parts on Linux. The actual window APIs are replaced here.
const pwsh=process.env.SWOOPDIVE_TEST_PWSH;
test('PowerShell 7 synthetic C# viewport and game guard with fake Win32 window state',
  {skip:!pwsh && 'Set SWOOPDIVE_TEST_PWSH for the isolated PowerShell 7 fixture'},()=>{
    const extract=(from,to)=>{
      const start=cs.indexOf(from),end=cs.indexOf(to,start);
      assert.ok(start>=0&&end>start);
      return cs.slice(start,end);
    };
    const code=[
      'using System; using System.Drawing; using System.Collections.Generic; public static class Helper {',
      extract('  static Dictionary<string, object> D(', '  static string Clip('),
      extract('  static bool EyeMasks(', '  /// ' + String.fromCharCode(96) + 'after'),
      extract('  static IntPtr GameWindow(', '  static Dictionary<string, object> HandAction('),
      fixture,
      'class HelperError : Exception { public HelperError(string code, string reason) : base(reason) {} }',
      'const string ASKS = "system question";',
      'static uint RealPid(IntPtr h) { return 42; }',
      'static IntPtr RootAt(int x, int y) { return x < 0 ? IntPtr.Zero : new IntPtr(4); }',
      'static bool Asks(IntPtr h) { return Native.prompt; }',
      extract('  static readonly HashSet<uint> owedButtons', '  static void CollectReleases()'),
      extract('  static bool Repay()', '  static IntPtr RootAt('),
      extract('  static void Lift()', '  /// Nothing stays pressed:'),
      'static readonly object hand = new object(), acting = new object();',
      'static readonly HashSet<int> owed = new HashSet<int>();',
      'static readonly List<int> released = new List<int>();',
      'static readonly Dictionary<string,List<int>> pressed = new Dictionary<string,List<int>>();',
      'static bool gripped; static uint gripUp; static bool blocked; static int failKey;',
      'static void Used() {} static void Mark() {} static void CollectReleases() {}',
      'static bool Shut() { return false; }',
      'static void Mouse(uint up,int x,int y,int data) { if (blocked) throw new HelperError("blocked","test"); released.Add(-(int)up); }',
      'static int KeyInput(int k,bool up) { if(!up) throw new Exception("down"); return k; }',
      'static void Press(int k) { if (k==failKey) throw new HelperError("blocked","test"); released.Add(k); }',
      'static void LetGo(int k) { Press(KeyInput(k,true)); }',
      'static double age; static double Ms() { return age; } static bool Called() { return false; }',
      extract('  static readonly object gameGate', '  /// Has that moment come?'),
      'static bool handKnown; static void Dpi() {}',
      'static class Native {',
      ' public struct POINT { public int X, Y; }',
      ' public struct RECT { public int L, T, R, B; }',
      ' public static RECT client=new RECT{L=0,T=0,R=480,B=240};',
      ' public static bool visible=true, rectOK=true;',
      ' public static int left=-1536, top=-180, scale=150, failCorner=0, lookups=0;',
      ' public static bool IsWindowVisible(IntPtr h) { return visible; }',
      ' public static bool GetClientRect(IntPtr h, out RECT r) { lookups++; r=client; return rectOK && h.ToInt64()==1; }',
      ' public static bool ClientToScreen(IntPtr h, ref POINT p) {',
      '   if (h.ToInt64()!=1 || failCorner==(p.X==client.L ? 1 : 2)) return false;',
      '   p.X=left+p.X*scale/100; p.Y=top+p.Y*scale/100; return true;',
      ' }',
      ' public static bool prompt=false, minimized=false;',
      ' public static int front=1, root=1;',
      ' public static IntPtr GetForegroundWindow() { return new IntPtr(front); }',
      ' public static bool IsIconic(IntPtr h) { return minimized; }',
      ' public static IntPtr GetAncestor(IntPtr h,int flag) { return new IntPtr(root); }',
      ' public static bool GetCursorPos(out POINT p) { p=new POINT{X=8,Y=9}; return true; }',
      '}',
      'static void Deny(Action action) { try { action(); } catch(HelperError) { return; } throw new Exception("unexpected game dispatch"); }',
      'public static string VerifyClient() {',
      ' IntPtr hwnd=new IntPtr(1); Rectangle all=new Rectangle(-1920,-400,1920,1080);',
      ' Rectangle full=new Rectangle(-1536,-180,720,360), inset=new Rectangle(-1500,-120,180,120);',
      ' var part=D("x",full.X,"y",full.Y,"w",720,"h",360,"sampleW",320,"sampleH",180);',
      ' var ask=D("part",part);',
      ' if (GameRegion(new object[]{ask}, all)!=full) throw new Exception("sample was clipped");',
      ' Deny(()=>GameRegion(new object[0],all));',
      ' Deny(()=>GameRegion(new object[]{null},all));',
      ' Deny(()=>GameRegion(new object[]{D("part",D("x",10,"y",0,"w",20,"h",40))},all));',
      ' Deny(()=>GameRegion(new object[]{ask,ask},all));',
      ' Deny(()=>GameRegion(new object[]{ask},inset));',
      ' var before=GameClient(hwnd,full,Rectangle.Empty);',
      ' if (before!=full || GameClient(hwnd,inset,before)!=full || Native.lookups!=2) throw new Exception("client transform or lookup count");',
      ' foreach (var d in new[]{new Point(-1,0),new Point(1,0),new Point(0,-1),new Point(0,1)}) {',
      '   var shifted=full; shifted.Offset(d); Deny(()=>GameClient(hwnd,shifted,Rectangle.Empty));',
      ' }',
      ' Deny(()=>GameClient(hwnd,new Rectangle(Int32.MaxValue-4,0,40,40),Rectangle.Empty));',
      ' Deny(()=>GameClient(hwnd,new Rectangle(-1500,Int32.MaxValue-4,40,40),Rectangle.Empty));',
      ' Deny(()=>GameClient(hwnd,Rectangle.Empty,Rectangle.Empty));',
      ' Deny(()=>GameClient(IntPtr.Zero,inset,before));',
      ' Deny(()=>GameClient(new IntPtr(2),inset,before));',
      ' Native.visible=false; Deny(()=>GameClient(hwnd,inset,before)); Native.visible=true;',
      ' Native.rectOK=false; Deny(()=>GameClient(hwnd,inset,before)); Native.rectOK=true;',
      ' Native.failCorner=1; Deny(()=>GameClient(hwnd,inset,before));',
      ' Native.failCorner=2; Deny(()=>GameClient(hwnd,inset,before)); Native.failCorner=0;',
      ' Native.left++; Deny(()=>GameClient(hwnd,inset,before)); Native.left--;',
      ' Native.top--; Deny(()=>GameClient(hwnd,inset,before)); Native.top++;',
      ' Native.client.R++; Deny(()=>GameClient(hwnd,inset,before)); Native.client.R--;',
      ' Native.client.B=0; Deny(()=>GameClient(hwnd,inset,Rectangle.Empty)); Native.client.B=240;',
      ' Native.scale=125; Deny(()=>GameClient(hwnd,inset,before));',
      ' if (GameClient(hwnd,inset,Rectangle.Empty).Width!=600) throw new Exception("new DPI");',
      ' Native.scale=100; Native.left=50; Native.top=90;',
      ' if (GameClient(hwnd,new Rectangle(50,90,480,240),Rectangle.Empty).X!=50) throw new Exception("positive origin");',
      ' return "client-ok";',
      '}',
      'public static string VerifyGame() {',
      ' IntPtr first=GameWindow(42, IntPtr.Zero, true, 8, 9, true);',
      ' string token=GameToken(GameRequest(D("game",true,"pid",42),false,0,0));',
      ' var request=D("game",true,"pid",42,"gameWindow",token);',
      ' if (token.Length<1 || GameRequest(request,true,8,9)!=first) throw new Exception("window token");',
      ' Deny(()=>GameRequest(D("pid",42),false,0,0));',
      ' Deny(()=>GameRequest(D("game",true),false,0,0));',
      ' Deny(()=>GameRequest(D("game",true,"pid","42"),false,0,0));',
      ' Deny(()=>GameRequest(D("game",true,"pid",42,"gameWindow",1),false,0,0));',
      ' Deny(()=>GameRequest(D("game",true,"pid",42,"gameWindow",""),false,0,0));',
      ' Native.front=2; Native.root=2;',
      ' Deny(()=>GameRequest(request,false,0,0));',
      ' Deny(()=>GameRequest(request,true,8,9));',
      ' Native.front=1; Native.root=1;',
      ' Deny(()=>GameWindow(0, first, true, 8, 9));',
      ' Deny(()=>GameWindow(35, first, false, 0, 0));',
      ' Deny(()=>GameWindow(42, first, true, -1, 9));',
      ' Deny(()=>GameWindow(42, first, true, 8, 10, true));',
      ' Native.front=0; Deny(()=>GameWindow(42, IntPtr.Zero, false, 0, 0));',
      ' Native.front=2; Deny(()=>GameWindow(42, first, false, 0, 0));',
      ' Native.front=1; Native.root=2; Deny(()=>GameWindow(42, first, true, 8, 9));',
      ' Native.root=1; Native.prompt=true; Deny(()=>GameWindow(42, first, true, 8, 9));',
      ' Native.prompt=false; Native.minimized=true; Deny(()=>GameWindow(42, first, false, 0, 0));',
      ' blocked=true; gripped=true; gripUp=16; Deny(Lift); Deny(ConfirmRelease);',
      ' if(gripped || !owedButtons.Contains(16) || released.Count!=0) throw new Exception("lost button");',
      ' blocked=false; failKey=66; owed.Add(65); owed.Add(66); Deny(ConfirmRelease);',
      ' failKey=0; ConfirmRelease(); ConfirmRelease(); Lift();',
      ' if(string.Join(",", released)!="-16,65,66") throw new Exception("release replay");',
      ' pressed["a"]=new List<int>{17,65}; pressed["b"]=new List<int>{17,66};',
      ' KeyOff("a"); KeyOff("a"); KeyOff("b");',
      ' if(string.Join(",", released)!="-16,65,66,65,66,17") throw new Exception("shared key");',
      ' Native.minimized=false; Native.left=0; Native.top=0; Native.scale=100;',
      ' var part=new Rectangle(4,4,80,40);',
      ' lastGame=new GameSample{Epoch=gameEpoch,Frame=7,At=0,Pid=42,Window=first,Part=part,Client=GameClient(first,part,Rectangle.Empty)};',
      ' Deny(()=>BindGame(request)); request["gameFrame"]=6; Deny(()=>BindGame(request));',
      ' request["gameFrame"]=7; BindGame(request); GameWindow(42,first,true,8,9);',
      ' Native.left=1; Deny(()=>GameWindow(42,first,true,8,9)); Native.left=0;',
      ' Native.client.R++; Deny(()=>GameWindow(42,first,false,0,0)); Native.client.R--;',
      ' Deny(()=>GameWindow(42,first,true,84,9)); age=121; Deny(()=>GameWindow(42,first,false,0,0));',
      ' age=120; GameWindow(42,first,false,0,0); age=120.01; Deny(()=>GameWindow(42,first,false,0,0));',
      ' heldGame=lastGame; age=0; if (NextCheck()!=40) throw new Exception("long focus check");',
      ' var renewal=D("after",7,"gameWindow",token);',
      ' var next=new GameSample{Epoch=gameEpoch,Frame=8,At=141,Pid=42,Window=first,Part=part,Client=heldGame.Client};',
      ' age=149.99; if (HoldExpired() || NextCheck()!=1 || !ContinuesHold(renewal,next)) throw new Exception("early hold expiry");',
      ' age=150; if (!HoldExpired() || ContinuesHold(renewal,next)) throw new Exception("late renewal");',
      ' age=149; next.Part.Offset(1,0); if (ContinuesHold(renewal,next)) throw new Exception("viewport changed"); next.Part=part;',
      ' next.Client.Offset(1,0); if (ContinuesHold(renewal,next)) throw new Exception("client changed"); next.Client=heldGame.Client;',
      ' next.Epoch=new object(); if (ContinuesHold(renewal,next)) throw new Exception("old program"); next.Epoch=gameEpoch;',
      ' next.Frame=7; if (ContinuesHold(renewal,next)) throw new Exception("duplicate frame"); next.Frame=8;',
      ' next.At=0; if (ContinuesHold(renewal,next)) throw new Exception("unchanged capture time");',
      ' age=-1; if (!HoldExpired() || FreshGame(lastGame)) throw new Exception("clock regression");',
      ' age=0; gameEpoch=new object(); Deny(()=>GameWindow(42,first,false,0,0)); actionGame=null;',
      ' heldGame=lastGame; gripped=true; gripUp=4; handKnown=true; pressed["a"]=new List<int>{65};',
      ' object owner=gameOwner=new object(); CheckHeld(owner); Native.front=2; CheckHeld(new object());',
      ' if(!gripped || gameFocusLost) throw new Exception("wrong watch");',
      ' CheckHeld(owner); CheckHeld(owner);',
      ' if(gripped || handKnown || !gameFocusLost || !string.Join(",",released).EndsWith(",-4,65")) throw new Exception("foreground release");',
      ' return "game-ok";',
      '} }'
    ].join('\n');
    // The complete C# fixture can exceed the Windows command-line limit.
    const script=["$ErrorActionPreference='Stop'","$src=[Console]::In.ReadToEnd()",
      "Add-Type -TypeDefinition $src -CompilerOptions '/unsafe','/optimize+'",
      '[Helper]::VerifyViewport()','[Helper]::VerifyClient()','[Helper]::VerifyGame()'].join('\n');
    const out=execFileSync(pwsh,['-NoProfile','-NonInteractive','-Command',script],
      {windowsHide:true,input:code,encoding:'utf8',timeout:45000,maxBuffer:4*1024*1024});
    verifyWire(out);
    assert.match(out,/client-ok/);
    assert.match(out,/game-ok/);
  });
