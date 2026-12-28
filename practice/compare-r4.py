"""Build the offline R4 reading copy from recorded evidence. No network or model calls."""
from html import escape
from pathlib import Path
from statistics import median
import json

HERE = Path(__file__).resolve().parent
DATA = HERE / 'evidence'
OUTPUT = HERE.parent.parent / 'Glint-Motion-Lab-r4-comparison.html'


def read(name):
    return json.loads((DATA / (name + '.json')).read_text(encoding='utf-8'))


def e(x):
    return escape(str(x), quote=True)


def num(x, places=0):
    return '—' if x is None else f'{x:,.{places}f}'


def table(headers, rows):
    return ('<div class="scroll" tabindex="0"><table><thead><tr>' +
            ''.join('<th scope="col">' + e(h) + '</th>' for h in headers) +
            '</tr></thead><tbody>' +
            ''.join('<tr><th scope="row">' + e(r[0]) + '</th>' +
                    ''.join('<td>' + e(c) + '</td>' for c in r[1:]) + '</tr>' for r in rows) +
            '</tbody></table></div>')


def metric(value, label):
    return f'<div><b>{e(value)}</b>{e(label)}</div>'


public = read('skydive-public-r4')
motion = read('r4-motion-speed')
total = public['total']
try:
    runs = read('game-diagnostics-r4')
except FileNotFoundError:
    runs = []
by_id = {int(r['id']): r for r in runs}
assert len(runs) == len(by_id) and set(by_id) <= {g[0] for g in public['games']}
completed = [r for r in runs if not r.get('error')]
wins = sum(bool(r.get('win')) for r in completed)
games = len(public['games'])
categories = {n: g['category'] for g in public['groups'] for n in range(g['first'], g['last'] + 1)}
comparisons = [
    ('Starting a task', 'Open Skydive from ChatGPT desktop and type or speak a goal. Access depends on the account and platform.', 'A desktop bar starts jobs. Local practice has its own limited vocabulary. General work needs a configured route.'),
    ('Voice input', 'The microphone is optional. Work can begin while the user is still talking.', 'The desktop sends local transcripts. Quick and Precise use downloaded speech models. The practice router waits for final words.'),
    ('Changing course', 'Give a correction while a task is running.', 'Supported running jobs can pause for a correction and accept a follow-up. Availability depends on the job type.'),
    ('Spoken replies', 'The cited pages describe voice input. They do not establish continuous spoken replies.', 'Supertonic can read replies locally. The interface also has a system speech fallback. Voices depend on installed resources.'),
    ('Interruptions', 'A visible Stop control ends work. Direct interaction can pause some work while other actions can continue.', 'Local speech can request a stop and silence playback. A short word can be misheard. Keep the manual Stop control within reach.'),
    ('Calling', 'The cited pages do not establish a built-in phone line or call agent.', 'Call helpers handle listening and playback. The dedicated virtual microphone installer supports macOS only. Windows duplex calling remains unverified.'),
    ('Screen access', 'Uses the visible desktop with screen and control permissions.', 'A live job can send JPEG frames with geometry and masks. Check the job’s capture scope before opening sensitive material.'),
    ('Moving video', 'OpenAI says the model receives continuous desktop video while acting. The cited pages give no guaranteed tracking rate.', 'Motion processes sampled frames and predicts positions. A selected window limits that feed. A separate running job may still capture the whole desktop.'),
    ('Sharing motion', 'The official pages do not specify a separate object-coordinate feed.', 'An eligible live job can receive an explicitly shared observation, or up to one per second for 30 seconds. Neither option streams every tracking frame.'),
    ('On-screen guidance', 'Can point, write and draw on screen. Users can edit annotations.', 'A floating bar shows progress and approvals. This review did not establish equivalent editable on-screen drawing tools.'),
    ('Learning a tool', 'Can show where a control is or explain a chart in context.', 'Ask a vision-capable job to describe a visible control. Quality depends on provider, frame age and image detail. No teaching trial was scored.'),
    ('Desktop actions', 'Can operate visible software through pointer and keyboard actions.', 'A job can propose desktop actions through the execution layer. Practice commands stay separate from general actions.'),
    ('Gameplay', 'A community submission records game attempts. The official pages do not promise a particular score.', 'Local arena controls and desktop play routines exist. The diagnostic below runs a separate controller against the game engine.'),
    ('Teach a workflow', 'Skydive can point to controls and explain edits as you work.', 'SwoopDive can draw annotations and store learned marks. That requires a working model and computer input route.'),
    ('Camera', 'The cited desktop pages describe screen access. A separate live camera workflow is unconfirmed.', 'A compatible vision provider can receive a camera picture on request. The local tracker here processes a selected window.'),
    ('Documents and slides', 'OpenAI describes editing chart types and positioning legends in a slide.', 'A visual provider can use the mouse and keyboard in an editor. No R4 PowerPoint or spreadsheet task was timed on Windows.'),
    ('Editing photos and video', 'OpenAI illustrates explaining layer masks and marking controls.', 'Existing visual tools, guides and annotations can help in editors. Tracking pixels does not guarantee a correct edit or export.'),
    ('Plans and repeated work', 'Desktop instructions can be customized. We did not establish unattended scheduling in this product.', 'The upstream scheduled jobs, skills and away mode remain. Check permissions before enabling automatic actions.'),
    ('Connecting other apps', 'These sources describe the desktop interface within ChatGPT.', 'The upstream SDK and MCP server remain available for integration. Their access is separate from this preview.'),
    ('AI choice', 'Runs inside ChatGPT. The cited pages do not advertise a bring-your-own model interface.', 'OpenAI Realtime and Gemini Live routes are present. Compatible chat endpoints can include local servers. Vision, tools and latency vary by model.'),
    ('Speed', 'The action-speed setting changes execution pace. Model response time is a separate factor.', 'Local practice can change pace. The CPU measurements below exclude remote response, display and input delays.'),
    ('Permissions and risk', 'Users grant desktop permissions and can stop a task. Review sensitive steps before allowing control.', 'Approvals and capture masks exist. Verify the chosen provider and window, use a test account and supervise consequential actions.'),
]
speech_rows = []
loopbacks = []
for mode in ['quick', 'precise']:
    old = read(f'speech-r4-{mode}-baseline')
    new = read(f'speech-r4-{mode}')
    assert old['corpus'] == new['corpus']
    def accepted(d):
        return [c['finalMs'] for t in d['trials'] if t['practice'] for c in t['cases']
                if c['expected'] != 'unknown']
    actual = [c for t in new['trials'] for c in t['cases']]
    heard = [c for c in actual if c['mode'] != 'echo']
    hush = [num(c['hushFromFeedMs']) for c in actual if c['mode'] == 'interrupt']
    speech_rows.append((mode.title(), f"{new['correct']}/{new['total']}",
                        f"{sum(bool(c['exact']) for c in heard)}/{len(heard)}",
                        num(median(accepted(old)), 1), num(median(accepted(new)), 1), ' / '.join(hush)))
    calls = read('call-' + mode)['cases']
    loopbacks.append(f"{mode.title()} {sum(c['exact'] for c in calls)}/{len(calls)}")
motion_rows = []
for k, title in [('video', 'Video'), ('dense', 'Dense texture'), ('simple', 'Square')]:
    d = motion[k]
    motion_rows.append((f"{title} · {d['hz']} Hz", *[num(d[t][p], 3) for p in ('p50','p95','p99')
                                                 for t in ('beforeMs', 'afterMs')],
                        f"{d['beforeEligible']} → {d['afterEligible']}"))
a, b = motion['cadence']['before'], motion['cadence']['after']
public_status = {'pass':'Passed', 'giveup':'Gave up', 'timeout':'Timed out', 'unplayed':'Unplayed'}
status = {'win':'Won', 'unfinished':'Unfinished', 'error':'Error', 'pending':'Pending'}
records = []
for i, title, state, pts, seconds in public['games']:
    r = by_id.get(i, {})
    result = 'pending' if not r else 'error' if r.get('error') else 'win' if r.get('win') else 'unfinished'
    group = categories[i]
    sim = r.get('simulatedMs')
    notes = []
    if result == 'error':
        notes.append(str(r['error'])[:400])
    elif r:
        notes = [f"{k} {num(r.get(v), n)}" for k, v, n in (
            ('Seen', 'seen',0),('Eligible','eligible',0),('Cues','cues',0),('Changes','changes',0),('Invalid','invalid',0),
            ('Progress','progress',3),('Median ms','p50',3),('Elapsed ms','elapsedMs',1))]
    detail = (f'<details><summary>{status[result]}</summary><small>{e(" · ".join(notes))}</small></details>'
              if notes else status[result])
    records.append(f'''<tr data-pub="{e(state)}" data-run="{result}" data-group="{e(group)}"
 data-find="{e(str(i)+' '+title+' '+group)}"><td>{i:02}</td><th scope="row">{e(title)}<small>{e(group)}</small></th>
 <td class="pub">{public_status[state]}</td><td>{pts:.2f}</td><td>{seconds:.1f}</td>
 <td class="local">{detail}</td><td>{num(r.get('frames'))}</td><td>{num(r.get('inputs'))}</td>
 <td>{num(r.get('misses'))}</td><td>{num(sim/1000 if sim is not None else None,2)}</td>
 <td>{num(r.get('p95'),3)}</td></tr>''')
local_summary = ('No local run file was present when this copy was generated. Pending rows carry no result.'
                 if not runs else f'''The diagnostic returned {len(runs)} records. Of these, {len(completed)} finished without a harness error,
 {wins} registered a win and {len(completed)-wins} ended without one. {len(runs)-len(completed)} had an error.
 Runs without a harness error covered {sum(r.get("frames",0) for r in completed):,} observations across
 {sum(r.get("simulatedMs",0) for r in completed)/1000:,.2f} simulated seconds.
 Pending rows have no local record.''')


def options(pairs):
    return ''.join(f'<option value="{e(k)}">{e(v)}</option>' for k,v in pairs)


style = """
*{box-sizing:border-box}body{margin:0;color:#172a35;background:#eef1ef;font:16px/1.56 system-ui,sans-serif}
main{max-width:1240px;margin:auto;background:#fffefa;padding:clamp(17px,5vw,68px)}
header{border-top:5px solid #174846}header>div,nav,.filters,.line{display:flex;gap:1em;flex-wrap:wrap;align-items:center}
header>div,.line{justify-content:space-between}.kicker,h3,nav,.line{font-size:.78rem;letter-spacing:.09em;text-transform:uppercase;font-weight:700;color:#1d645e}
header>div{padding:17px 0;border-bottom:1px solid #bed2cd}h1,h2,.metrics b{font-family:Georgia,serif;font-weight:400;letter-spacing:-.037em;line-height:1.07;text-wrap:balance}
h1{font-size:clamp(2.55rem,6.2vw,5.1rem);max-width:20ch;margin:.52em 0 .28em}h2{font-size:clamp(1.95rem,4vw,3.1rem);margin:.2em 0 .65em}
h3{margin-top:2em}p,li{max-width:82ch}.lead{font:1.34em/1.47 Georgia,serif;max-width:66ch;color:#385360}
a{color:#105b5c;text-underline-offset:3px;overflow-wrap:anywhere}nav{padding-top:1em}
section,footer{margin-top:3em;padding-top:1.4em;border-top:1px solid #789b96}aside{border-left:4px solid #b4632b;background:#fbf0df;padding:1em 1.3em;margin:1.5em 0}
.metrics{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(195px,100%),1fr));gap:1px;background:#c7d9d4;margin:1.4em 0}
.metrics div{background:#e8f3ef;color:#204e4c;font-size:.88em;padding:1.3em}.metrics b{display:block;font-size:2.2rem;margin-bottom:.24em}
.scroll{overflow:auto;margin:1.3em 0}table{border-collapse:collapse;width:100%;font-size:.89rem;line-height:1.4;text-align:left;font-variant-numeric:tabular-nums}
th,td{vertical-align:top;padding:.82em;border-bottom:1px solid #d2ddda}thead th{background:#233e4a;color:white;font-weight:600}
tbody tr:nth-child(even){background:#f2f6f4}tbody tr:hover{background:#e4f1ed}
#cap th:first-child{width:19%}#cap th:nth-child(2){width:37%}#cap table{min-width:620px}
small,.note{display:block;color:#506670;font-size:.87em}.note{max-width:96ch}small{margin-top:.3em;font-weight:400}
code{overflow-wrap:anywhere;font-size:.95em}li{margin-bottom:.6em}label{display:grid;gap:.3em;font-size:.84em;font-weight:650}
input,select,button{font:inherit;background:white;color:inherit;padding:.55em;border-radius:5px;border:1px solid #839e99;max-width:100%}
button{cursor:pointer;font-size:.87rem;background:#174846;color:white}.filters{align-items:flex-end;gap:.8em}output{display:block;margin-top:1em;font-size:.88em}
#games table{font-size:.82rem;min-width:930px}#games td,#games th{padding:.66em .5em}
#games td{text-align:right}#games .pub,#games .local{text-align:left;border-left:1px solid #b5c9c4}
#games .publicHead{background:#4c5178}#games .localHead{background:#18615c}
tr[data-pub=pass] .pub{color:#474d85;font-weight:bold}tr[data-run=win] .local{color:#006453;font-weight:bold}
summary{cursor:pointer;text-decoration:underline;text-underline-offset:3px}details small{max-width:13em;overflow-wrap:anywhere}
@media screen and (max-width:680px){.filters{display:grid;grid-template-columns:1fr 1fr}.filters label{min-width:0}
#cap table,#cap tbody,#cap tr,#cap td,#cap th{display:block;min-width:0;width:100%!important}
#cap thead{display:none}#cap td:before{content:'Skydive  /  ';font-weight:bold;color:#4c5178}
#cap td:last-child:before{content:'SwoopDive  /  ';color:#18615c}#cap tbody th{background:#233e4a;color:white}
section{margin-top:2em}}
@page{size:A4;margin:14mm}
@media print{body,main{background:white;margin:0;padding:0;font-size:10pt}h1{font-size:36pt}h2{font-size:24pt}
section{break-before:page;margin-top:0}footer,h2,h3,tr,aside,.metrics{break-inside:avoid}h2,h3{break-after:avoid}
nav,.filters,output,details small,.screen{display:none!important}#games tr[hidden]{display:table-row!important}
table,#games table,#cap table{min-width:0;font-size:8.3pt}#games table{font-size:7pt}.scroll{overflow:visible}
thead{display:table-header-group}thead th,#games thead th{color:#172a35;background:white!important;border-bottom:2px solid #175755}
.metrics{display:flex;background:white}.metrics div{flex:1;padding:.7em}.metrics b{font-size:19pt}
summary{list-style:none;text-decoration:none}a{color:inherit}footer a:after{content:'  ' attr(href);font-size:7.4pt;word-break:break-all}}
"""
script = """
const form=document.querySelector('form'), rows=Array.from(document.querySelectorAll('tr[data-pub]'));
function filter(){
 const q=form.elements.query.value.trim().toLowerCase();
 let count=0;
 for(const row of rows){
   row.hidden=!row.dataset.find.toLowerCase().includes(q)||
     ['group','pub','run'].some(k=>form.elements[k].value && form.elements[k].value!==row.dataset[k]);
   if(!row.hidden)count++;
 }
 document.querySelector('output').textContent=count+' of '+rows.length+' games shown';
}
form.addEventListener('input',filter);
form.addEventListener('reset',()=>setTimeout(filter,0));
form.addEventListener('submit',ev=>ev.preventDefault());
filter();
"""
combined_rows=[]
for k in ('quick','precise'):
    result=read('combined-r4-'+k)
    arena,vision=result['arena'],result['vision']
    latency=vision['latencyMs']
    combined_rows.append([k.title(),num(arena['hz'],2),arena['catches'],arena['crashes'],str(vision['completed'])+'/100',
                          num(latency['p50'],2),num(latency['p95'],2)])
tasks=json.loads((HERE/'scenarios.json').read_text(encoding='utf-8'))
assert len(tasks)==200 and all(t['link'].startswith('https://') for t in tasks)
task_rows=[f"""<tr class="idea"><th scope="row">{e(t['id'])} · {e(t['family'])}</th><td>{e(t['prompt'])}</td>
<td>{e(t['check'])} <a href="{e(t['link'])}">Reference</a></td></tr>""" for t in tasks]
script+="""
document.querySelector('#searchTask').addEventListener('input',e=>{
  let count=0;
  for(const row of document.querySelectorAll('.idea')){
    row.hidden=!row.textContent.toLowerCase().includes(e.target.value.toLowerCase().trim());
    if(!row.hidden)count++;
  }
  document.querySelector('#taskCount').textContent=count+' of 200 tasks shown';
});
"""
style+="""
#ideas input{padding:9px 14px;margin:8px;max-width:100%}#ideas th{width:20%}
#ideas td{width:40%}#ideas tbody tr:nth-child(even){background:#f1f5f3}
@media print{#ideas tr[hidden]{display:table-row!important}}
"""
study=read("tile-study-r4")
cell_rows=[]
for r in study['results']:
    cell_rows.append((r["mode"],r["actualLeadMs"],r["total"],*(str(r[k]["allHitPct"])+"%" for k in ["still","original","linear","fused"]),r["fused"]["held"],r["timeMs"]["combined"]["p95"]))
boxes=read('box-decisions-r4')
tiles=(HERE.parent/'src/tile-eye.js').read_text()
decision=(HERE.parent/'src/visual-decision.js').read_text()
figure=(HERE/'figure-r4.js').read_text()
style+="""
.lab{border-radius:14px;padding:16px;max-width:860px;background:#092331;color:white;margin:16px 0 14px}
.lab canvas{width:100%;display:block;border:1px solid #21414c;border-radius:10px}
.lab .line{color:#d2e5ee;justify-content:flex-start;letter-spacing:.01em;text-transform:none;font-size:.96em;margin:12px 0}
.lab .line:last-child{margin-bottom:0}.lab button{padding:8px 18px;border:0;border-radius:6px;background:#68edd0;color:#0c3034;font:inherit}
.lab input{accent-color:#68edd0;vertical-align:middle}.lab input[type=range]{width:118px}
"""
page = f'''<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>SwoopDive and ChatGPT Skydive | Glint Motion Lab R4</title><style>{style}</style></head>
<body><main>
<header><div class="kicker"><span>Glint Motion Lab &nbsp; / &nbsp; R4</span><span>Field report &nbsp; · &nbsp; 28 December 2026</span></div>
<h1>SwoopDive and ChatGPT Skydive</h1>
<p class="lead">How the two desktop assistants handle instructions, changing screens and games. What can a Linux test tell us about a Windows experience?</p>
<p><strong>R4 finalized short practice commands sooner and reduced processing time on the three motion clips.</strong>
 Skydive has stronger evidence for general live desktop use and complex games. SwoopDive offers model choice and inspectable local tracking. Its new target loop can act inside practice while the main AI is occupied. There is no measured head-to-head win.</p>
<aside><strong>Windows remains unverified.</strong> These measurements came from Linux. They cannot establish installer behavior, hardware microphone quality, screen capture speed, real calls or gameplay on a Windows PC. No paired live Skydive session was run.</aside>
<nav aria-label="Contents"><a href="#tile">Try the tracker</a><a href="#cap">01 Capabilities</a><a href="#speech">02 Speech</a>
<a href="#motion">03 Motion</a><a href="#games">04 Game records</a><a href="#ideas">05 Task library</a><a href="#sources">06 Sources</a></nav></header>

<section id="tile"><div class="kicker">Live figure &nbsp; / &nbsp; Local vision</div>
<h2>Where will the target be when the action lands?</h2>
<p>Select <strong>Run lab</strong>. The mint disk moves. The yellow dot marks the next prediction.
 The white ring shows the position chosen several frames ago. Increase delay to see how turns change the result.
 This figure runs the actual tile tracker and decision code on generated pixels. It has no screen, microphone or provider access.</p>
<div class="lab screen">
<canvas id="lab-image" width="960" height="540" aria-label="A moving disk with a predicted position and a delayed ring"></canvas>
<div class="line"><button id="lab-play" type="button">Run lab</button><button id="lab-reset" type="button">Reset</button>
<label>Delay <input type="range" min="0" max="180" step="5" value="70" id="lab-delay"> <span id="lab-ms">70 ms</span></label>
<label><input type="checkbox" id="lab-turns" checked> Sharp turns</label><label><input type="checkbox" id="lab-grid" checked> Grid</label></div>
<div class="line"><span>Hits &nbsp; <b id="lab-score">—</b></span><span>Tiles with evidence &nbsp; <b id="lab-active">—</b></span><span>Local compute &nbsp; <b id="lab-time">—</b></span></div></div>
<p class="note">The demo advances one simulated 60 Hz frame per step. Hits include warmup and held decisions. Changing settings resets the trial.
 Compute shows a rolling mean in this browser. Avoid comparing machines by this number alone.</p>
<h3>What changed inside SwoopDive</h3>
<ol><li><strong>Choose one target.</strong> In Job → Motion vision, select Try 100 tiles. To follow a real object, choose a window and click the target in the preview. For a label from NanoDet, enable Select a blue AI box instead and click an unambiguous box.</li>
<li><strong>Look locally.</strong> A small appearance model scores pixels in a 10 × 10 grid. Regions join across tile edges. The blue-box option follows a selected local neural detection on its own update schedule. Both routes can hold when evidence weakens.</li>
<li><strong>Choose a position.</strong> Five motion hypotheses compete at the action deadline. Their recent errors determine their weight. The system looks for one point within range of as many weighted predictions as possible. Only the practice ring acts on this preview. In an ordinary live job the AI can separately use a new local <code>intercept()</code> calculation on tracks from its play program.</li>
<li><strong>Share changes.</strong> Only the sharing button connects a preview to an eligible running job. Turns and periodic updates can send numbers for up to 30 seconds, with a 30-event budget. A busy link skips intermediate observations. The provider is never asked to respond to each update. The desktop job has its own screenshot permissions.</li></ol>
<h3>Detector and decision time</h3>
<p>In 1,800 random-turn deadlines at a 70 ms setting, the tile path scored 1,533 hits. The general tracker scored 841. A constant-velocity forecast using the same selected target scored 1,540.
 The main gain came from selecting the target. The five-hypothesis method did not consistently beat simple velocity.
 The tile path took 0.193 ms at the median and 0.316 ms at p95 on this workload after warmup. Network, screen capture, training, neural detection, rendering and actuation add separate time.</p>
{table(['Scene','Lead ms','Frames','Last position','General','Velocity','Tile decision','Holds','Tile p95 ms'],cell_rows)}
<p class="note">A hit lands within 12 pixels of the true center. All frames count. The 30, 70 and 150 ms settings round up to 2, 5 and 9 simulation ticks. Curves and straight paths reuse known development trajectories.
 Random turns use five unseen seeds with matching visible and occluded variants. A total of 120 hidden observations per delay in the gaps condition produced no aim commands. These clips contain a single high-contrast disk and known reflective boundaries.</p>
<h3>What changes with a real neural detector?</h3>
<p>In a separate replay of a 10 Hz pedestrian video, a simulated click selected one NanoDet track.
 On {boxes['frames']} frames there were {boxes['eligible']} predictions and {boxes['holds']} holds, including {boxes['skipped']} frames dropped while the detector was busy.
 {boxes['futureBoxes']['hit']} predictions landed on time within the tolerance of the next detector center. These predictions are scored against the detector’s own output, which can be wrong.
 At nine independently marked future positions, {boxes['manual']['outcomes']['hit']} were within eight pixels and {boxes['manual']['outcomes']['no aim']} had no aim. Detector time was {boxes['ageMs']['p50']} ms median and {boxes['ageMs']['p95']} ms at p95.
 {boxes['sent']} updates reached a simulated local receiver. No live external provider was tested.</p>
<aside><strong>The open problem is coverage.</strong> The neural path still loses weak detections, and a target can turn after the last visible frame.
 No causal algorithm can know an unpredictable future turn before it becomes observable. The aim is useful decisions before deadlines with measured misses.</aside></section>
<section id="cap"><div class="kicker">01 &nbsp; / &nbsp; Product review</div><h2>What you can ask each app to do</h2>
<p>The Skydive column summarizes <a href="#sources">OpenAI’s product and help pages</a>, with game evidence separately identified.
 The SwoopDive column describes code paths in this source release. A route’s presence alone cannot establish its reliability.</p>
{table(['Task','ChatGPT Skydive · documented','SwoopDive · code reviewed'],comparisons)}
<p><strong>Example.</strong> “Show my score” is a local practice command. “Move the green circle to the center” goes through a general job.
 The voice test checks that the latter instruction reaches the right route. It stops before any desktop action.</p></section>

<section id="speech"><div class="kicker">02 &nbsp; / &nbsp; Paced speech replay</div><h2>When does a command become final?</h2>
<p>Six accepted practice phrases were replayed from identical audio for each baseline and R4 pair.
 A faster end-of-speech decision applies when the local practice vocabulary matches. Partial words do not launch a practice action.</p>
{table(['Decoder','Correct routing','Exact text','Baseline median ms','R4 median ms','R4 hush ms'],speech_rows)}
<p class="note">Medians run from speech detection through final transcription, including the remaining utterance.
 Hush times run from the start of the generated clip after leading padding to the playback-stop signal, one value per interruption.
 The timing origins differ. Neither measurement includes waiting for a remote reply.</p>
<h3>What the test exercised</h3>
<p>Supertonic 3 synthesized English commands with eight speaker settings. Some clips included seeded noise. A 48 kHz mono stream fed the desktop microphone worklet in paced 32 ms blocks.
 Silero detected speech. Sherpa ONNX ran Parakeet TDT 0.6B v3 for Quick and Rumble 2 Flash for Precise on CPU.</p>
<p>Each decoder faced six accepted commands, one out-of-scope practice request, four general inputs, two interruptions and one echo check.
 Correct routing includes rejecting the out-of-scope request and staying silent during echo. Exact text excludes the echo case and ignores case and punctuation.
 Quick rendered “center” as “centre”. Playback state was simulated and actions were recorded without executing them.</p>
<aside><strong>Keep a manual stop available.</strong> Earlier short-word trials confused “stop” with “start” or “tart”.
 This small replay does not measure recognition across actual speakers, accents, rooms or laptop microphones.</aside>
<h3>Call audio</h3>
<p>In a separate in-memory loopback, exact transcripts were {e(' and '.join(loopbacks))}.
 Synthetic replies passed through the call speaker code, 44.1 kHz line conversion, resampling and recognition.
 A simulated audio clock replaced the physical line. Conference echo suppression, simultaneous human speech and device setup remain open tests.</p>
<p class="note">Evidence files include <code>speech-r4-quick.json</code>, <code>speech-r4-precise.json</code>, their paired baseline files and <code>call-quick.json</code> and <code>call-precise.json</code>.</p></section>

<section id="motion"><div class="kicker">03 &nbsp; / &nbsp; Motion processing</div><h2>Processing a frame and predicting a position</h2>
<p>Each pair below uses the same 320 × 180 RGBA frames. Times in milliseconds cover the local motion detector and forecast logic.
 The median describes a typical sample. The 95th and 99th percentiles expose slower samples. Smaller values are faster.</p>
{table(['Source','R3 median','R4 median','R3 p95','R4 p95','R3 p99','R4 p99','Eligible boxes R3 → R4'],motion_rows)}
<p class="note">The video uses 100 frames starting five seconds into OpenCV’s <code>vtest.avi</code>. The dense clip scrolls a seeded 167 × 115 texture.
 The simple clip moves a 16 × 16 square. Input frequency describes the source. It is independent of the display refresh rate.</p>
<h3>What changed at slower frame rates?</h3>
<div class="metrics">{metric(str(a['hits'])+' / '+str(a['frames']),'R3 forecasts within 3 pixels')}
{metric(str(b['hits'])+' / '+str(b['frames']),'R4 forecasts within 3 pixels')}
{metric(b['frames']-b['eligible'],'R4 frames with no eligible forecast')}</div>
<p>Four 12-frame sequences used intervals of 100, 100, 125 and 150 ms. A hit required a valid prediction within three pixels of the target at its deadline.
 Startup frames count. In the video timing trial, {motion['video']['eyeDiffs']} detector outputs and {motion['video']['packetDiffs']} downstream packets differed.
 The additional eligible boxes on real footage have no ground-truth labels. Their count cannot establish identification accuracy.</p>
<h3>What the new purple ring means</h3>
<p>In a shared window, r4 highlights the strongest cluster of sudden pixel changes. It compares adjacent frames, aggregates samples in 8 × 8 tiles and drops broad changes such as scene cuts.
 A ring can indicate an object appearing or disappearing. It fades after 125 ms of video without new evidence. Green boxes follow moving candidates. Gold dots indicate forecasts.
 The purple cue stays local, never clicks and does not identify an object. In the obstacle arena, a separate planner compares 17 candidate inputs to collect targets and avoid squares.</p>
<h3>Recognition running alongside practice</h3>
<p>We paced a ten-second recorded pedestrian clip at 10 frames per second through NanoDet in one process.
 In parallel, a different loop played the software arena while generated English speech went through each recognizer. Commands changed the practice delay and stopped the session.
 One request outside the vocabulary produced no action.</p>
{table(['Speech','Game Hz','Tags','Collisions','Video frames analyzed','Median neural ms','Neural p95 ms'],combined_rows)}
<p class="note">Each row is a separate run. Neither collision count ranks the recognizers. The game played its own scene, not the pedestrian footage.
 Neural timing includes the worker round trip and excludes video decoding and display. The processing rate of a loop cannot tell us how quickly a person sees an action on a physical device.</p>
<h3>Measurement boundary</h3>
<p>One 100-frame pass checked outputs and warmed each path. Three repeats alternated execution order.
 Host load can affect timings on this {e(motion['cpu'])} Linux host running Node {e(motion['node'])}.
 The benchmark excludes video decoding, screen capture, neural inference, network delay, rendering and input delivery.</p>
<p class="note">Evidence file &nbsp; <code>r4-motion-speed.json</code></p></section>

<section id="games"><div class="kicker">04 &nbsp; / &nbsp; Game records</div><h2>Two different tests across {games} games</h2>
<aside><strong>Read each column group independently.</strong> A public desktop-app submission and a local test controller used different interfaces, clocks and instructions.
 The results cannot establish a winner, a speed ratio or an official SwoopDive score.</aside>
<h3>Public record &nbsp; / &nbsp; {e(public["benchmark"])}</h3>
<div class="metrics">{metric(str(total['passed'])+' / '+str(total['games']),'Games marked passed')}{metric(total['gaveUp'],'Marked gave up')}
{metric(total['timedOut'],'Timed out')}{metric(str(public['publishedScore'])+' / '+str(total['max']),'Published points, rounded')}</div>
<p>{e(public['submittedBy'])} submitted the <a href="#sources">community result</a> dated {e(public['reportedOn'])}, seed {public['seed']}.
 Games 1–50 used Chinese instructions on 23 December and 51–65 used English on 27 December 2026.
 The record lacks the model ID, version, setup details and a supporting evidence URL.
 Passes earned two points each. Other outcomes earned up to one point for progress. The unrounded sum was {total['points']}.</p>
<h3>Local diagnostic &nbsp; / &nbsp; Linux software rendering</h3>
<p>{e(local_summary)}</p>
<p>Each 2D game received up to 60 simulated seconds and each 3D game up to 30. Mole Patrol and Fruit Slicer reached their win condition.
 Another 18 games showed partial progress. The remaining 45 showed none at cutoff. This diagnostic uses the general tracker and sudden-change cue.
 It does not evaluate the single-click target mode, the production intercept tool or a remote planning model.</p>
<p>The upstream engine ran at 120 physics ticks per simulated second. Software rendering produced 300 × 160 views of 2D and 3D scenes.
 A generic local controller used English task instructions and observed pixels 20 times per simulated second.
 The engine advanced six ticks between the observation and its input. The controller chose keys, clicks and drags from rules and motion cues.
 This harness used no external model, app browser interface, speaker or music. It bypassed the ordinary desktop input and capture path.</p>
<p class="note">Public seconds come from the submitted record. Local seconds are simulated game time.
 Local p95 is the 95th percentile of controller time in milliseconds. It excludes rendering and engine updates.
 “Seen” counts frames containing a visible track. “Eligible” counts frames with a usable track. Neither verifies target identity.
 “Changes” counts differences in sampled pixels between frames. Elapsed time measures the full local loop.
 A dash indicates an unavailable value. Filters only affect the table.</p>
<form class="filters" role="search"><label>Find a game<input type="search" name="query" placeholder="Name or number"></label>
<label>Category<select name="group"><option value="">All categories</option>{options((g['category'],g['category']) for g in public['groups'])}</select></label>
<label>Public result<select name="pub"><option value="">All results</option>{options(public_status.items())}</select></label>
<label>Local result<select name="run"><option value="">All results</option>{options(status.items())}</select></label>
<button type="reset">Reset</button></form><output aria-live="polite">{games} of {games} games shown</output>
<p class="screen note">Scroll across on narrow screens. Expand a recorded local outcome to see additional measurements. Printing restores all rows.</p>
<div class="scroll" tabindex="0" role="region" aria-label="Individual game records"><table>
<thead><tr><th colspan="2" scope="colgroup">Game</th><th class="publicHead" colspan="3" scope="colgroup">Community · Skydive</th>
<th class="localHead" colspan="6" scope="colgroup">Local diagnostic · separate protocol</th></tr>
<tr>{''.join('<th scope="col">'+h+'</th>' for h in ('#','Title','Result','Points','Sec','Result','Frames','Inputs','Misses','Sim s','p95 ms'))}</tr></thead>
<tbody>{''.join(records)}</tbody></table></div>
<p class="note">Source files &nbsp; <code>skydive-public-r4.json</code> and, when present, <code>game-diagnostics-r4.json</code>.</p></section>

<section id="ideas"><div class="kicker">05 &nbsp; / &nbsp; Task library</div><h2>200 instructions to try</h2>
<p>These are suggested test requests from earlier research. Each has a proposed check and a reference to a demonstration or gallery.
 The wording is original. References have not all been reverified, and inclusion does not show either app passed the task.
 Try them in a test account with disposable files. Keep sending, publishing, buying and deleting under manual review.</p>
<label class="screen">Filter by topic, prompt or number <input type="search" id="searchTask" placeholder="Try chart or video"></label>
<output id="taskCount" aria-live="polite">200 tasks</output>
<div class="scroll" tabindex="0"><table><thead><tr><th>Task</th><th>Suggested instruction</th><th>What to check</th></tr></thead>
<tbody>{''.join(task_rows)}</tbody></table></div></section>
<footer id="sources"><div class="kicker">06 &nbsp; / &nbsp; Verification</div><h2>Sources and next tests</h2>
<ol><li>OpenAI, <a href="https://openai.com/index/meet-skydive/">Meet Skydive</a>. Product description and examples.</li>
<li>OpenAI Help Center, <a href="https://help.openai.com/en/articles/20001745-using-skydive-on-mac-and-windows">Using Skydive on Mac and Windows</a>. Controls, setup and permissions.</li>
<li><a href="https://github.com/waple0820/skydive-game-bench">Skydive Game Bench repository</a>.
 <a href="{e(public['source'])}">Submitted results</a> and <a href="{e(public['engine'])}">engine source</a> at revision <code>{e(public['commit'][:12])}</code>.</li></ol>
<h3>Build checks</h3>
<p>2,171 offline checks passed, 94 were skipped and zero failed in the final Linux suite. Six test files were excluded because they cover connected services or unavailable fixtures. The build checker verified 14 Windows x64 PE import tables and compared 784 extracted installer payloads with the staging directory. The Windows installer is unsigned. None of these checks executed it on Windows.</p>
<h3>Prior work and limits</h3>
<p>The design draws on existing tracking, timing and control ideas. See <a href="https://arxiv.org/abs/2005.10420">Towards Streaming Perception</a>, <a href="https://openaccess.thecvf.com/content_cvpr_2016/papers/Bertinetto_Staple_Complementary_Learners_CVPR_2016_paper.pdf">Staple</a> and <a href="https://arxiv.org/abs/1904.08405">Event-based Vision</a>.
 The grid here operates on ordinary frames. No quantum hardware or scientific novelty claim is involved. The finite candidate argument and formulas appear in <code>docs/DECISION-R4.md</code> inside the source archive.</p>
<h3>Where to inspect SwoopDive</h3>
<p>Follow speech from <code>app/ui/mic-worklet.js</code> into <code>app/lib/voice-worker.js</code>, <code>ears.js</code> and <code>voice.js</code>.
 Check <code>mouth.js</code>, <code>call-voice.js</code> and <code>call-mic.js</code> in the same directory for replies and routing.</p>
<p>Review <code>app/lib/service.js</code> for steering and motion sharing. See <code>src/live-loop.js</code> for live frames,
 <code>src/chat-driver.js</code> for compatible chat endpoints and <code>src/plays.js</code> for desktop play routines.</p>
<h3>Before a Windows performance claim</h3>
<p>Install on a clean Windows machine. Confirm mic permissions, interrupt a spoken reply using several voices and verify manual Stop.
 Place an identifiable test pattern outside the selected window and inspect which frames each job receives.
 For a matched game trial, hold hardware, game revision, language, seed, time limits and display scale constant. Log model versions, capture timestamps,
 visible input effects and repeated outcomes from both desktop apps. Report failed trials alongside successes.</p>
<div class="line"><span>Glint Motion Lab &nbsp; / &nbsp; R4</span><span>Offline reading copy</span></div></footer>
</main><script>{script}</script><script>{tiles}\n{decision}\n{figure}</script></body></html>'''
OUTPUT.write_text(page, encoding='utf-8')
print(f'{OUTPUT} · {games} games · {len(runs)} local records')
