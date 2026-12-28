"""Generate an offline results page from the recorded runs."""
from pathlib import Path
import html, json, sys
from statistics import median
data = json.loads((Path(__file__).resolve().parents[1] / 'evidence/game-agent-r5.json').read_text())
rows = data['final']
esc = html.escape
assert [r['id'] for r in rows] == list(range(1,66))
assert sum(r['win'] for r in rows)==4 and sum(0<r['progress']<1 for r in rows)==14
assert sum(bool(r['stopped']) for r in rows)==12
def pct(r):
    return f"{r['progress']:.0%}"
def row(r):
    n = r['id']
    first=data['initial'][n-1]
    cat = 'win' if r['win'] else 'partial' if r['progress'] else 'zero'
    status={'win':'Won','partial':'Partial','zero':'No progress'}[cat]
    extra=[r]+[a for a in data['extraSeeds'] if a['id']==n]
    label=' · '.join(f"Seed {a['seed']} · {pct(a)}" for a in extra)
    note='Stopped on an unchanged screen.' if r['stopped'] else ('Game reported a win.' if r['win'] else 'Reached the trial time limit.')
    mode='3D' if r['three'] else '2D'
    p=r['processingMs']
    return f'''<tbody data-id="{n}" data-category="{cat}" data-name="{esc(r['name'])}" data-mode="{mode}" data-stop="{int(bool(r['stopped']))}">
<tr><td>{n:02}</td><td><button class="name" aria-expanded="false" aria-controls="d{n}">{esc(r['name'])}</button><small>{mode} · {esc(r['group'])}</small></td>
<td><span class="{cat} pill">{status}</span><small>{'Unchanged' if r['stopped'] else ''}</small></td>
<td>{pct(first)}</td><td><b>{pct(r)}</b><progress value="{r['progress']}" max="1"></progress></td>
<td>{r['frames']:,}</td><td>{r['aimFrames']:,}</td><td>{r['inputs']:,}</td>
<td><select class="record" aria-label="Windows result for {esc(r['name'])}"><option>Untested</option><option>Won</option><option>Partial</option><option>Lost</option><option>Blocked</option></select></td></tr>
<tr hidden class="detail" id="d{n}"><td></td><td colspan="8"><strong>{note}</strong> {r['simulatedMs']/1000:g} simulated seconds · {r['tools']} tool requests · {r['handCommands']} hand commands · {r['misses']} misses · {r['invalid']} invalid actions<br>{label}<br>Local processing median {p['p50']:.2f} ms · p95 {p['p95']:.2f} ms
<p class="prompt"></p><button class="copy">Copy test prompt</button></td></tr></tbody>'''
page = r'''<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>SwoopDive · Game trials · r5</title><style>
*{box-sizing:border-box}body{margin:0;background:#f1f4f6;color:#122b3a;font:16px/1.5 system-ui,Segoe UI,sans-serif}
main{max-width:1150px;margin:auto;padding:24px 3vw 50px}header{background:#102b39;color:white;padding:clamp(20px,4vw,44px);border-radius:18px}
h1{font-size:clamp(30px,5vw,50px);line-height:1.08;letter-spacing:-.04em;margin:18px 0}h2{letter-spacing:-.025em;margin:0 0 12px}
header p{max-width:780px;color:#d5e6ed}header strong{color:#87e1d6}label,button,select,input{font:inherit}button,input,select{border:1px solid #c3d1da;border-radius:7px;background:white;padding:8px 12px;color:inherit}button,select{cursor:pointer}button:hover{color:#006756;background:#e8f6f4}button:focus-visible,input:focus-visible,select:focus-visible{outline:3px solid #019a96}
.stats{display:grid;grid-template-columns:repeat(4,1fr);gap:12px;margin:15px 0}.stats div,section,details{padding:20px;border:1px solid #d8e1e6;border-radius:14px;background:white}.stats b{display:block;font-size:36px;line-height:1.25}.stats div:first-child b{color:#007363}.stats div:last-child{background:#fff7e7}
section,details{margin:14px 0}p{max-width:86ch;margin:9px 0 14px}summary{font-weight:bold;cursor:pointer}.strap{font-size:12px;letter-spacing:.13em;font-weight:750;color:#8fe4d2;text-transform:uppercase}
.filters{display:flex;flex-wrap:wrap;align-items:center;gap:9px;margin:16px 0}input{min-width:85px;max-width:100%}.scroll{overflow:auto}table{border-collapse:collapse;font-size:14px;width:100%;font-variant-numeric:tabular-nums}td,th{padding:12px 7px;border-top:1px solid #e0e7ec;text-align:right;white-space:nowrap}th{color:#4c6470;font-weight:600}td:nth-child(2),th:nth-child(2),td:nth-child(3),th:nth-child(3){text-align:left}
.name{font-weight:700;border:none;text-align:left;padding:0;white-space:normal;max-width:180px;text-decoration:underline;text-decoration-color:#86a5b4;text-underline-offset:3px}.name[aria-expanded=true]{color:#00675d}.record{font-size:13px;padding:6px}
small{display:block;font-size:12px;color:#587180;margin-top:4px}.pill{font-size:12px;font-weight:650;padding:4px 8px;border-radius:15px}.win{color:#006657;background:#d6f6ed}.partial{background:#e5effd;color:#275482}.zero{background:#edf1f3;color:#415362}
progress{width:54px;display:block;margin:4px 0 0 auto;height:7px;accent-color:#048479}.detail td{white-space:normal;background:#f2f8fa;padding:17px 10px;line-height:1.7}.prompt{max-width:75ch;border-left:3px solid #20897c;padding-left:14px}pre{white-space:pre-wrap;word-break:break-word;background:#102b39;color:#e7fffb;padding:15px;border-radius:8px}li{margin:7px 0}a{color:#006760}
@media(max-width:680px){.stats{grid-template-columns:1fr 1fr}main{padding:12px}section{padding:14px}.stats div{padding:14px}}
@media print{.filters,.copy,select{display:none}main,section{padding:0}.scroll{overflow:visible}table{font-size:9px}td,th{padding:4px}tbody{break-inside:avoid}header,header p,header strong,.strap{color:#123;background:white}header{padding:0}}
</style></head><body><main>
<header><div class="strap">Glint Motion Lab &nbsp; / &nbsp; SwoopDive r5</div>
<h1>What the agent could play</h1>
<p>On the first layout, four games reached their own win condition. The other 61 stayed unsolved within the trial budget. No 3D game was won.</p>
<strong>Offline Linux replay · 0 native Windows trials · 0 live model trials</strong></header>
<div class="stats"><div><b>4 / 65</b>Game wins</div><div><b>14</b>Partial progress</div><div><b>47</b>No progress</div><div><b>12</b>Stalled, included in 47</div></div>
<section><h2>What changed after the first run</h2>
<p>Four timing bands let the program press multiple keys from a single frame in <b>Falling Notes</b>. In <b>Table Tennis</b>, a color range isolates the small ball and the program offsets the paddle to change its return angle. Both games went from zero progress to a win. Both also passed three additional starting layouts.</p>
<p><b>Mole Patrol</b> passed 4 of 4 trials. <b>Fruit Slicer</b> passed 3 of 8. A shorter swipe reduced input traffic but still confused objects. <b>Brick Breaker</b> reached 53–72% across four trials. <b>Dusk Runner</b> reached only 3–44%. These variations matter when judging one successful replay.</p>
<p>The local programs saw <b>@FRAMES@ frames</b>. A tile forecast was available on @AIMS@ frames in 28 games. Most decisions used motion, color regions, visual changes or timing. A moving-object forecast alone cannot identify a safe route, solve a board or plan a multi-stage task.</p></section>
<details><summary>How to read these measurements</summary>
<p>The harness ran the pinned <a href="https://github.com/waple0820/skydive-game-bench/tree/@REV@">Game Bench source</a> on Linux. It rendered 300 × 160 pictures and advanced the game clock six physics steps per observation, equivalent to 20 observations per simulated second. It allowed up to 60 seconds per 2D task or 30 per 3D task. It stopped early for a win or repeated unchanged screens.</p>
<p>The actual SwoopDive live loop received scripted tool calls. Its play interpreter processed the frames and generated actions. Model replies, approvals, the Windows watcher, input transport and time were simulated. Programs used the task description and visible pixels, with some positions and colors calibrated on practice screens. This is a development run on familiar games. No official score was submitted.</p>
<p>Initial and final progress use the game's progress calculation on seed 1. Percentages are rounded. Each game has its own scale. Aim counts frames with at least one eligible 100-tile forecast. Inputs are game-facing events including releases and pointer changes. Local timings cover decoding and vision on an already sampled image, excluding capture, game rendering, provider delay and input delivery. They cannot predict Windows reaction time.</p></details>
<details><summary>Run a separate supervised Windows trial</summary>
<ol><li>Use a standard account on x64 Windows with the r5 development build. Keep security settings intact. Check the SHA-256 digest before running the unsigned installer. Run the local checks in ordinary PowerShell.</li></ol>
<pre>$Check = Join-Path $env:LOCALAPPDATA 'Programs\GlintMotionLab-r5\resources\app\practice\verify-windows.ps1'
&amp; $Check -Launch -VisualDecision -CompileHelper</pre>
<p>Those diagnostics use simulated motion. For a real trial, connect a supported live model in the app and use a private practice board that permits automation. Keep personal information out of the capture. Confirm the visible game and app permission, start a new round and send the prompt for that row. Stay present and stop immediately if the pointer leaves the board. Check pause, focus loss and resume separately. Do not submit practice runs to a leaderboard.</p>
<p>Record the real outcome only after inspecting the end screen. The worksheet starts empty. Save the CSV before closing this page. Entries stay in this tab only. The page sends no requests and cannot operate your computer.</p>
</details>
<section><h2>All 65 game trials</h2><p>Select a game name for trial details and a prompt for a fresh desktop test. The Windows column is a separate manual worksheet.</p>
<div class="filters"><input aria-label="Search games" id="query" placeholder="Find a game"><select id="filter" aria-label="Filter offline result"><option value="all">All outcomes</option><option value="win">Won</option><option value="partial">Partial</option><option value="zero">No progress</option><option value="stalled">Stalled</option><option value="3D">3D games</option></select><span id="shown" aria-live="polite">65 shown</span><button id="export">Save all 65 rows as CSV</button></div>
<div class="scroll"><table><thead><tr><th>#</th><th>Game</th><th>Offline</th><th>Initial</th><th>Final</th><th>Frames</th><th>Aim</th><th>Inputs</th><th>Windows</th></tr></thead>@TABLE@</table></div></section>
</main><script>
const get=id=>document.getElementById(id),rows=Array.from(document.querySelectorAll('tbody'));
const hints={1:'Use sudden changes only after checking that a target appeared.',2:'Use short swipes through isolated colored fruit and avoid bombs.',3:'Locate each lane above the timing line and sample all four regions together. Trigger once per crossing.',5:'Locate the runner and use separate probes for crates and missing ground.',12:'Track the ball and predict where it will reach the paddle.',13:'Isolate the ball by color and follow its vertical position with the right paddle.'};
function filterRows(){
 const f=get('filter').value; const q=get('query').value.toLowerCase().trim();let n=0;
 for(const row of rows){const d=row.dataset;
 row.hidden=!(d.name.toLowerCase().includes(q)&&(f==='all'||f===d.category||f===d.mode||(f==='stalled'&&d.stop==='1')));if(!row.hidden)n++;}
 get('shown').textContent=n+' shown';
}
get('query').oninput=filterRows;get('filter').onchange=filterRows;
for(const row of rows){
 const select=s=>row.querySelector(s),d=row.dataset,b=select('.name'),detail=select('.detail'),p=select('.prompt'),copy=select('.copy');
 b.onclick=()=>{detail.hidden=!detail.hidden;b.setAttribute('aria-expanded',String(!detail.hidden))};
 p.textContent='Play one permitted practice round of '+d.name+' in the active game window. Read its rules and controls from the screen. Use a short gameView program on the visible board. '+(hints[d.id]||'Choose targets and hazards from the current picture. Recheck the board after each short attempt.')+' Stay inside the game. Release controls and stop if the window changes, the position is uncertain or the round ends. Report the visible result. Do not submit a score.';
 copy.onclick=async()=>{try{await navigator.clipboard.writeText(p.textContent);copy.textContent='Copied'}catch(e){copy.textContent='Select the prompt above to copy it'}};
}
function csv(){
 const items=[['game','offline result','initial %','final %','frames','aim frames','inputs','Windows manual result']];
 for(const row of rows){const cells=Array.from(row.querySelectorAll('tr:first-child td'));items.push([row.dataset.name,row.dataset.category,...cells.slice(3,8).map(c=>c.textContent.replace(/,/g,'')),row.querySelector('.record').value]);}
 return items.map(line=>line.map(value=>'"'+String(value).replace(/"/g,'""')+'"').join(',')).join('\r\n');
}
get('export').onclick=()=>{const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([csv()],{type:'text/csv'}));a.download='SwoopDive-r5-worksheet.csv';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1500)};
</script></body></html>'''
page = (page.replace('@TABLE@','\n'.join(map(row,rows))).replace('@REV@',data['revision'])
        .replace('@FRAMES@',f"{sum(a['frames'] for a in rows):,}").replace('@AIMS@',f"{sum(a['aimFrames'] for a in rows):,}"))
Path(sys.argv[1]).write_text(page,encoding='utf8')
