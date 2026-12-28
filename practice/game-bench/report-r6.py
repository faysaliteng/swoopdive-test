"""Render the saved r6 evidence as a single offline report."""
import html,json,sys
from pathlib import Path
root=Path(__file__).resolve().parents[1]/'evidence'
data=json.loads((root/'game-profiles-r6.json').read_text())
study=json.loads((root/'game-learning-r6.json').read_text())
release=data['release']
assert all([r['id'] for r in data[key]]==list(range(1,66)) for key in ['initial','retest','release'])
def outcome(r):
    if not r['commands']:return 'No input'
    return 'Won' if r['win'] else 'Partial' if r['progress'] else 'No progress'
def number(r):
    return f"{r['progress']:.0%}" if r['commands'] else '—'
def coverage(rows):return sum(bool(r['commands']) for r in rows)
def wins(rows):return sum(bool(r['win']) for r in rows)
def summary(rows):
    return ''.join(f'<div><b>{sum(outcome(r)==label for r in rows)}</b>{label}</div>' for label in ['Won','Partial','No progress','No input'])
def record(i):
    r,a,b=(data[k][i] for k in ('release','initial','retest'))
    g=study['records'][i]
    assert r['id']==g['id'] and r['name']==g['name']
    kind='3D' if g['three'] else '2D'
    label=outcome(r)
    notes='No positive training examples' if r['reason'].startswith('no positive') else 'Withheld all suggestions' if not r['commands'] else 'Reached win condition' if r['win'] else 'Time limit'
    return f'''<tr data-status="{label}" data-kind="{kind}"><td>{i+1:02d}</td><td>{html.escape(r['name'])}<small>{kind} · {g['limit']} s limit</small></td><td>{number(a)}</td><td>{number(b)}</td><td><strong>{number(r)}</strong></td><td><span>{label}</span><small>{notes}</small></td><td>{r['steps']:,}</td><td>{r['suggestions']:,}</td><td>{r['tentative']:,}</td><td>{r['commands']:,}</td></tr>'''
first,again=data['initial'],data['retest']
doc='''<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>SwoopDive · r6 game evidence</title><style>
*{box-sizing:border-box}body{margin:0;background:#f0f3f7;color:#172f41;font:16px/1.55 system-ui,Segoe UI,sans-serif}main{max-width:1200px;padding:26px;margin:auto}header,section,details{padding:26px;border-radius:16px;margin-bottom:16px;background:#fff;border:1px solid #d9e1eb}header{background:#0d2639;color:#e7f3f6}header b{font-size:12px;letter-spacing:.13em;color:#8bdfc1}h1,h2{line-height:1.15;letter-spacing:-.035em;margin:10px 0 16px}h1{font-size:clamp(28px,5vw,48px)}h2{font-size:24px}p{max-width:90ch;margin:10px 0}header p{color:#d5e8f5}.stats{display:grid;grid-template-columns:repeat(4,1fr);gap:12px;margin:16px 0}.stats div{padding:15px;background:#f4f7fb;border-radius:10px}.stats div:first-child{background:#e0f7ec;color:#006148}.stats div:last-child{background:#fff4e0;color:#895213}.stats b{display:block;font-size:32px;line-height:1.1}small{display:block;color:#61768b}.scroll{overflow:auto}table{border-collapse:collapse;width:100%;font-size:14px;font-variant-numeric:tabular-nums}td,th{text-align:right;white-space:nowrap;padding:12px 9px;border-bottom:1px solid #e3eaf1}td:nth-child(2),th:nth-child(2),td:nth-child(6),th:nth-child(6){text-align:left}th{color:#546577}tr[data-status="Won"]{background:#e0f7ec}tr[data-status="No input"]{color:#6d7880}td span{font-weight:bold}input,select,button{font:inherit;color:inherit;border:1px solid #adc0cf;border-radius:7px;background:white;padding:7px 10px;max-width:100%}button,summary,select{cursor:pointer}summary{font-weight:bold}.filters{display:flex;gap:9px;align-items:center;flex-wrap:wrap;margin:19px 0}.filters button{margin-left:auto;color:white;background:#026450}.note{padding:12px 16px;border-left:4px solid #e7af5b;background:#fff3db}pre{padding:16px;border-radius:10px;background:#102c3d;color:white;white-space:pre-wrap;overflow-wrap:anywhere}
@media(max-width:680px){main{padding:10px}header,section,details{padding:16px}.stats{grid-template-columns:1fr 1fr}}
@media print{.filters{display:none}.scroll{overflow:visible}table{font-size:8px}td,th{padding:3px}section,main{padding:4px}header,header b,header p{background:white;color:#123}tr{break-inside:avoid}}
</style></head><body><main>
<header><b>SWOOPDIVE &nbsp; / &nbsp; GLINT MOTION LAB R6</b><h1>Game performance on rendered screens</h1>
<p>65 game environments · 15 in 3D · Local machine learning · Linux x64</p>
<p><strong>0 Windows trials. 0 live desktop provider sessions.</strong> The model took input from game pixels. Controls went to the local simulator, never to a physical mouse or keyboard.</p></header>'''
doc+=f'''<section><h2>Fresh evaluation · seed 9107</h2><div class="stats">{summary(release)}</div>
<p>The shipped local advisers took actions in <b>{coverage(release)} of 65</b> games. They won {wins(release)}. Across the 15 3D environments they acted in {coverage(release[50:])} and won {wins(release[50:])}.</p>
<p class="note">No input means the adviser had no positive training examples or declined to suggest an action. The game clock alone can advance some scores. These rows receive no credit. On Windows the connected main AI would have to decide what to try next.</p>
<p>One earlier test used seed 8301 to investigate abstentions. After adding a fallback based on nearby positive examples, coverage on that same layout changed from {coverage(first)} to {coverage(again)} games. Wins changed from {wins(first)} to {wins(again)}. The fresh evaluation above uses a different seed.</p></section>'''
doc+='''<section><h2>Focused 3D trials</h2>
<p><b>Free Kick</b> · On four additional test seeds the learned action values won 4/4 trials. With the same control options and no learned weights, the comparison won 0/4. This game has a small set of recurring views.</p>
<p><b>Air Hockey</b> · A six-weight controller using puck position and velocity won 3/3 held-out trials. Its first unoptimized candidate also won 3/3. Mean completion time was 56.4 simulated seconds with the selected weights and 75.3 with the initial candidate. This small sample shows no win-rate gain.</p>
<p><b>Fruit Storm</b> · A color classifier and learned drag endpoints won 4/4 separate holdouts. The integrated trial on seed 8301 reached 98% and timed out. Splitting fruit, bombs and fragments remains error-prone.</p>
<p>The focused trials above ran outside the desktop loop and are excluded from the 65-game totals. Different seeds can produce similar or identical scenes.</p></section>
<section><h2>Game-by-game evidence</h2>
<p>Initial and retest both use seed 8301. Fresh uses 9107. Progress is the game’s own estimate at the end of the run. Frames count model observations. Tentative is the subset of suggestions that relied on the fallback. Inputs include pointer changes and button events. Each game has its own progress scale.</p>
<div class="filters"><input id="query" aria-label="Game name" placeholder="Find a game"><select id="kind" aria-label="Dimensions"><option>All games</option><option>3D</option><option>2D</option></select><select id="status" aria-label="Result"><option>All results</option><option>Won</option><option>Partial</option><option>No progress</option><option>No input</option></select><output id="count">65 shown</output><button id="export">Export CSV</button></div>
<div class="scroll"><table><thead><tr><th>#</th><th>Game</th><th>Initial</th><th>Retest</th><th>Fresh</th><th>Fresh result</th><th>Frames</th><th>Suggestions</th><th>Tentative</th><th>Inputs</th></tr></thead><tbody>'''
doc+=''.join(map(record,range(65)))
doc+='''</tbody></table></div></section>
<details open><summary>What the tests measured</summary>
<p>In each environment a pinned copy of the game rendered RGB frames. The actual gameView code decoded the samples, calculated motion and queried the local model. The harness supplied input events directly and advanced time using 120 Hz game physics. Rendering, inference and network costs did not consume simulated time. No provider replies were supplied. This is a component test without a Windows GUI or live desktop agent.</p>
<p>Training used visible game instructions, manually calibrated sets of allowed moves, and rewards for progress with penalties for mistakes. The model used only image features and frozen weights for action values during evaluation. Some profiles have no positive examples. Their cold-start problem remains open. Fruit Storm and Air Hockey use specialized models.</p>
<p>The harness now reads the active WebGL surface after the game reduces resolution, then maps it back to the original input dimensions. Earlier affected trials were discarded. No game code, scorekeeping rules or win conditions were modified. No results were submitted to a leaderboard.</p></details>
<details><summary>Running the separate live Windows check</summary>
<p>Read practice/game-bench/WINDOWS-LIVE.md in the source. Use an isolated, interactive Windows desktop with an authorized local board and a configured provider account. Live runs use API quota, transmit screen images and can operate the keyboard and mouse. Review each game and approve its window separately.</p>
<pre>node practice/game-bench/windows-live.cjs --provider openai --game all</pre>
<p>Use gemini for the other supported provider. Recorded operator outcomes and provider activity are separate from this page. The launcher refuses to start on Linux. Installation alone does not execute any games.</p></details>
</main><script>
const get=id=>document.getElementById(id),rows=Array.from(document.querySelectorAll('tbody tr'));
function filter(){let n=0;const q=get('query').value.trim().toLowerCase(),kind=get('kind').value,s=get('status').value;
for(const r of rows){r.hidden=!(r.textContent.toLowerCase().includes(q)&&(kind==='All games'||kind===r.dataset.kind)&&(s==='All results'||s===r.dataset.status));if(!r.hidden)n++}get('count').textContent=n+' shown'}
get('query').oninput=filter;get('kind').onchange=filter;get('status').onchange=filter;
function csv(){const all=[['ID','Game','Mode','Initial','Retest','Fresh','Result','Frames','Suggestions','Tentative','Inputs']];
for(const r of rows.filter(r=>!r.hidden)){const c=Array.from(r.querySelectorAll('td'));all.push([c[0].textContent,c[1].firstChild.textContent,r.dataset.kind,...c.slice(2,5).map(t=>t.textContent),r.dataset.status,...c.slice(6).map(t=>t.textContent.replace(/,/g,''))])}
return all.map(row=>row.map(x=>'"'+x.replace(/"/g,'""')+'"').join(',')).join('\r\n')}
get('export').onclick=()=>{const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([csv()],{type:'text/csv;charset=utf-8'}));a.download='r6-visible-rows.csv';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1200)};
</script></body></html>'''
Path(sys.argv[1]).write_text(doc.replace("join('\r\n')",r"join('\r\n')"),encoding='utf8')
