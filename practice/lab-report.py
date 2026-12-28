"""Build the self-contained local demonstration and evidence report. No network."""
from pathlib import Path
from html import escape as e
import json
import re
import sys
import hashlib
import base64

here = Path(__file__).resolve().parent
root = here.parent
ui = root / 'app/ui'


def read(f):
    return f.read_text(encoding='utf-8')


def data(name):
    return json.loads(read(here / 'evidence' / (name + '.json')))


def table(labels, values):
    return ('<div class="wrap"><table><thead><tr>' + ''.join('<th>'+e(x)+'</th>' for x in labels) +
            '</tr></thead><tbody>' + ''.join('<tr>'+''.join('<td>'+e(str(a))+'</td>' for a in row)+'</tr>' for row in values) +
            '</tbody></table></div>')


def details(label, body):
    return '<details><summary>'+e(label)+'</summary>'+body+'</details>'


def percent(n, d):
    return f'{100*n/d:.1f}%'


def digest(script):
    return "'sha256-"+base64.b64encode(hashlib.sha256(script.encode()).digest()).decode()+"'"


def generate(out):
    lab = read(ui/'index.html').split('<section id="motion" hidden>',1)[1].split('</section>',1)[0]
    lab = lab.replace('<h1>Motion vision</h1>', '<h2>Try the tracker</h2>')
    lab = re.sub(r'<div class="eye-controls"><button type="button" id="eye-send".+?</div>', '<div hidden><button id="eye-send"></button><button id="eye-stream"></button></div>', lab)
    lab = re.sub(r'(<p id="eye-message" role="status">).+?</p>', r'\1This standalone page has no provider connection. Screen sharing depends on browser support. Stop with Escape or the Stop vision button.</p>', lab)
    motion = data('r3/motion')['cases']
    quick = data('quick')
    tests = data('r3/pursuit')['tests'] + data('r3/pursuit-irregular')['tests']
    results = data('r3/verification')
    unseen=table(['Motion','Delay','Previous hits','Revised hits','Change'],[
        [r['kind'],str(r['delayMs'])+' ms',r['before'],r['after'],f"{r['after']-r['before']:+}"] for r in data('novel-motion')['summary']])
    paired=table(['Voice model','Arena updates / s','Ticks missed','Video frames processed','Same track near label','Detector p95'],[
        [run['speech']['model'],round(run['arena']['hz'],1),run['arena']['missed'],str(run['vision']['completed'])+'/100',
        str(run['vision']['manualCheck']['within8pxWithFirstId'])+'/10',str(round(run['vision']['latencyMs']['p95'],1))+' ms']
        for run in (data('r3/integrated-quick'),data('r3/integrated-precise'))])
    arena=table(['Delay','Tags','Collisions','Pilot score','Idle score'],[
        [str(x['delayMs'])+' ms',x['pilot']['catches'],x['pilot']['crashes'],x['pilot']['score'],x['idle']['score']] for x in data('arena-pilot')['summary']])
    review=read(root/'docs/SUPERSKYDIVE-REVIEW.md')
    cards=re.findall(r'^\| \[([^]]+)\]\((https://github\.com/[^)]+)\) \| ([^|]+) \|$',review.split('## Appendix')[1],re.M)
    assert len(cards)==729
    catalog=''.join('<li><a rel="noopener noreferrer" target="_blank" href="'+e(url)+'">'+e(title)+'</a> · '+e(tags)+'</li>' for title,url,tags in cards)
    comparisons=[]
    for row in review.split('## Useful comparisons')[1].split('## Hypothesis')[0].splitlines():
        if not row.startswith('| ['): continue
        parts=[x.strip() for x in row.strip('|').split('|')]
        comparisons.append(details(parts[0].split(']')[0].strip('['),'<p>'+e(' '.join(parts[1:]))+'</p>'))
    comparisons=''.join(comparisons)
    game = table(['Path','Hz','Delay','Last position','Velocity','Adaptive','Held'],
                 [[x['kind'], x['hz'], str(x['delayMs'])+' ms', percent(x['latest'],x['frames']),percent(x['velocity'],x['frames']),
                   f"{x['adaptive']} / {x['frames']} · "+percent(x['adaptive'],x['frames']),x['held']] for x in tests])
    tracking = table(['Scene','Located','Same final ID','Warnings','Core p95'],
                     [[k,percent(x['located'],x['assessed']),str(x['endToEndSameId'])+'/8',
                       x['identityWarnings'],str(x['processingMs']['p95'])+' ms'] for k,x in motion.items()])
    voice = table(['Requested','Voice','Decoded','First partial','Final'],
                  [[x['text'],x['voice'],x['heard'],str(x['onsetToPartialMs'])+' ms',str(x['onsetToFinalMs'])+' ms'] for x in quick['cases']])
    packets = json.loads(read(here/'scenarios.json'))
    assert len(packets)==200 and len({p['id'] for p in packets})==200
    prompts = ''.join(details(p['id']+'  ·  '+p['scenario'], '<blockquote>'+e(p['prompt'])+'</blockquote><p>'+e(p['check'])+'</p><small>'+e(p['family'])+'</small>') for p in packets)
    briefs=read(here/'development-prompts.txt').strip().splitlines()
    assert len(briefs)==32
    ledger=[x.strip('|').split(' | ') for x in read(root/'docs/LIVE-UPGRADE.md').splitlines() if re.match(r'^\| \d{2} \|',x)]
    assert len(ledger)==16
    work=''.join(details(briefs[2*i],'<blockquote>'+e(briefs[2*i+1])+'</blockquote><h4>Implementation</h4><p>'+e(ledger[i][1])+'</p><h4>Open work</h4><p>'+e(ledger[i][2])+'</p>') for i in range(16))
    scripts=[read(ui/'vision-api.js'),read(ui/'motion.js'),"""
document.getElementById('repos').addEventListener('input',function(){
 const needle=this.value.toLowerCase().trim();
 let n=0;
 for (const li of document.querySelectorAll('#projects li')){
   li.hidden=!li.textContent.toLowerCase().includes(needle);
   if(!li.hidden)n++;
 }
 document.getElementById('repo-count').textContent=n+' projects';
});
const items=[...document.querySelectorAll('#prompts details')];
document.getElementById('filter').addEventListener('input',function(){
 const words=this.value.trim().toLowerCase().split(/ +/);
 let n=0;
 for(const item of items) {
   const text=item.textContent.toLowerCase();
   item.hidden=!words.every(word=>text.includes(word));
   if(!item.hidden)n++;
 }
 document.getElementById('found').textContent=n+' prompts';
});
"""]
    hashes=' '.join(digest(s) for s in scripts)
    js=''.join('<script>'+s+'</script>' for s in scripts)
    style="""
*{box-sizing:border-box}html{scroll-behavior:smooth}body{margin:0;background:#f1f5f4;color:#142d38;font:16px/1.6 system-ui,sans-serif;--good:#96f3d4;--bad:#ffb7a8;--soft:#bed3e0;--line:#345568}
main,header>div,nav{width:min(92%,960px);margin:auto}header{background:#092033;color:#e6fbff;padding:44px 0 30px}header p{color:#c6d7df;max-width:67ch}h1{font-size:clamp(2.5rem,7vw,4.6rem);letter-spacing:-.055em;line-height:1;margin:22px 0}h2{font-size:1.85rem;line-height:1.15;letter-spacing:-.04em;margin:.2em 0 .65em}h3{font-size:1.25em;line-height:1.2;margin:1.5em 0 .5em}h4{margin:16px 0 6px}p{margin:.6em 0 1em;max-width:82ch}h4+p{margin-top:0}a{color:#005f6a;text-underline-offset:.18em}
.kicker{color:#91f5cb;font:600 12px monospace;letter-spacing:.14em;display:flex;align-items:center;gap:12px}.kicker svg{width:43px}nav{display:flex;flex-wrap:wrap;gap:10px 25px;font-weight:650;padding:18px 0;font-size:.9em}nav a{text-decoration:none}
main>section{border:1px solid #d8e4e2;margin:0 auto 22px;padding:clamp(16px,4vw,38px);border-radius:20px;background:#fff}
#motion{background:#0e2b40;color:#eaf9fd;border:none}main #motion{max-width:none}
button,input{font:inherit}button{border:1px solid #588099;border-radius:9px;color:#e8faff;background:#183e52;cursor:pointer}button:disabled{opacity:.55;cursor:default}button:focus-visible,input:focus-visible,summary:focus-visible{outline:3px solid #e6ac41;outline-offset:3px}
.wrap{overflow:auto}table{width:100%;border-collapse:collapse;font-size:.9em;white-space:nowrap;text-align:left;font-variant-numeric:tabular-nums}th,td{border-bottom:1px solid #dbe6e6;padding:.62em .85em}th{background:#e9f4f2}td:first-child{font-weight:600}tr:hover{background:#f0f9f5}small{color:#516b76}details{padding:12px 0;border-top:1px solid #dce8e5}summary{cursor:pointer;font-weight:600}blockquote,.math{margin:12px 0;padding:14px 20px;background:#e5f5ef;border-left:3px solid #157f64;border-radius:0 7px 7px 0}.math{font:500 15px/1.8 monospace;overflow:auto}
#filter{border:1px solid #859eab;border-radius:9px;padding:10px;width:min(75%,32rem);margin-bottom:18px}#found{font-weight:600;margin-left:8px}li{margin:.5em 0}code{overflow-wrap:anywhere}#eye-details{border-top-color:#38627a}footer{padding:12px 0 60px;font-size:.9em;color:#365463}
@media print{nav,button,input,#eye-canvas,.eye-controls{display:none!important}body,header,#motion,header p{background:white;color:black}main>section{padding:10px;border:none}details,tr{break-inside:avoid}table{white-space:normal}}
""" + read(ui/'motion.css')
    html=f"""<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; connect-src 'none'; style-src 'unsafe-inline'; media-src blob:; script-src {hashes}">
<title>Glint Motion Lab · Desktop experiment 03</title><style>{style}</style></head>
<body><header><div><div class="kicker">{read(ui/'motion-logo.svg')}RESEARCH BUILD &nbsp; / &nbsp; 03</div>
<h1>Glint Motion Lab</h1><p>Choose “Play obstacle arena” to watch the white ring chase both discs and avoid every square. Inspect how the local controller reacts to sudden changes, then see the measured cost of running speech, video and the game at the same time.</p>
</div></header><nav><a href="#motion">Practice</a><a href="#results">Results</a><a href="#methods">Methods</a><a href="#voice">Voice</a><a href="#build">Desktop</a><a href="#comparison">Directory</a><a href="#work">16 briefs</a><a href="#library">200 prompts</a></nav>
<main><section id="motion">{lab}</section>
<section id="results"><h2>How well did it follow?</h2>
<p>At 60 simulated frames per second and 150 ms of delay, the irregular path improved from <strong>39 to 200 hits in 300 frames</strong>. At 70 ms it improved from 212 to 281. Development used this path, so it now serves as a regression test.</p>
<h3>Independent trials</h3><p>7,680 new frames. Eight seeds per family, 1,920 frames per row. Both controllers received identical pixel-derived observations. A nominal 70 ms rounds up to five ticks, or 83.3 ms. Every withheld prediction counts as a miss.</p>{unseen}
<p>The speed-only trial lost 20 hits at 150 ms. Independent random velocity changes defeated both predictors. Their uncertainty gates withheld every guess. The most effective mitigation is keeping the action delay short.</p>
<h3>Obstacle arena</h3><p>The white ring seeks two colored discs and avoids three moving hazards. Its controller scores 17 possible moves over six future steps of 30 ms each. Acceleration is capped at 2,450 preview pixels per second squared. Speed is capped at 290 pixels per second. Each row totals four eight-second trials at 60 Hz.</p>{arena}
<h3>Time spent per frame</h3><p>Across 2,000 alternating paired frames, median pixel tracking plus forecast fell from 1.301 ms to 0.849 ms. The 95th percentile fell from 2.468 to 1.419 ms. This test excludes capture, neural labels, display and desktop input.</p>
<h3>Development trajectories</h3>
<p>Each five-second trial starts cold. A point counts within 12 pixels of the true center. Every method gets the same eligible frames, including a shared uncertainty gate. Startup, missed frames and withheld forecasts count against the score. Each time step runs on a simulated clock. Actual screen FPS and motion-to-action latency remain unmeasured.</p>
{game}
<h3>What the timing means</h3><p>Hz gives simulated cadence. Held counts frames with no eligible proposal. These are correlated frames in individual trials. They do not estimate success across external games.</p>
<p>The renderer has its own trajectories and a delayed action queue. At 60 Hz the standard chase measured 99%, 89% and 84% coverage with 0, 70 and 150 ms settings. The corresponding sharp-turn scene measured 99%, 89% and 17%. The large fall at 150 ms remains an open problem.</p>
<h3>Moving pixels and identity</h3><p>3,456 generated 320 × 180 frames across six families and eight seeds. A location passes within five pixels on an assessable frame. Core p95 measures processing of a supplied buffer on this Linux host. It excludes capture, rendering, the model, networking and input. A low number here cannot establish zero delay.</p>
{tracking}
<p>Two visually identical targets can cross or reverse behind the same occlusion. When both hypotheses render identical pixels, their true identities are unobservable. In the reversal test all eight final IDs were wrong. The tracker flagged identity uncertainty on all eight sequences and the controller excludes those tracks.</p></section>
<section id="methods"><h2>How the eye works</h2>
<p>Motion detection stays local. The pixel path estimates background translation, collects changed regions, and associates candidate boxes by motion, size and appearance with a minimum-cost assignment. A global scene cut drops the old tracks. A merge, stale frame or doubtful identity suppresses control.</p>
<p>The desktop forecast estimates the time a command would take, using the delay setting, processing duration and the 90th percentile of recent frame intervals. Practice rounds its delay up to the next action tick. Both cap the result at 220 ms.</p>
<div class="math">H = clamp(delay + processing + Q₀.₉(frame intervals), 1, 220) ms<br>s = H / 1000<br>p₁ = p + vs &nbsp; · &nbsp; p₂ = p + vs + ½as²<br>Lᵢ ← 0.79 Lᵢ + 0.21 min(80, ‖pᵢ − observed‖₂)</div>
<p>Four candidates use the current position, velocity, filtered acceleration and two short consecutive intervals. A fifth candidate fits changing periodic motion to 21 resampled observations with 123 precomputed projections per axis. Boundary reflection is active only in the known practice arena.</p>
<div class="math">x(z) = c + dz + ez² + g cos(ωz + kz²) + h sin(ωz + kz²)</div><p>Here z is time normalized to the observation window. The linear and quadratic terms account for drift, while the phase sweep k allows the frequency to change.</p>
<p>Each forecast is scored when the deadline arrives. Long gaps are rejected unless an observation falls within 20 ms of the deadline. The lowest historical loss wins after confidence checks. A stable but wrong track can mislead the predictor. The radius is a heuristic measure of uncertainty.</p>
<p>The experiment combines published ideas and implementation choices. It establishes neither worldwide novelty nor equivalence to a human brain or a proprietary system. It relies on visible motion, so it cannot identify everything a person recognizes.</p>
<h3>Research behind the design</h3><ul>
<li><a href="https://arxiv.org/abs/2005.10420">Li, Wang and Ramanan, Towards Streaming Perception</a> motivates measuring predictions at the time they are used.</li>
<li><a href="https://arxiv.org/abs/2203.14360">Cao et al., Observation-Centric SORT</a> addresses accumulated motion errors around occlusion.</li>
<li><a href="https://arxiv.org/abs/2110.06864">Zhang et al., ByteTrack</a> discusses associations when detection confidence varies.</li>
<li><a href="https://research.tudelft.nl/en/publications/the-interacting-multiple-model-algorithm-for-systems-with-markovi/">Blom and Bar-Shalom, Interacting Multiple Model Algorithm</a> is background on changing motion models. Our deadline scoring uses a simpler empirical selection rule.</li></ul></section>
<section id="voice"><h2>Voice, video and gameplay together</h2><p>Two concurrent runs combined a wall-clock game loop targeting 60 updates per second, one local speech model and a separate NanoDet process. The detector received a 10 fps prerecorded clip from OpenCV. The speech source was generated at 48 kHz. The detector discards incoming frames when busy.</p>{paired}
<p>Ten manually estimated positions follow one walker at one-second intervals. A pass requires the same initial track number and a center within eight pixels. This small check cannot establish general detection accuracy. Video timing begins after decoding and includes motion processing and worker communication. Neither the screen refresh rate nor hardware response was measured.</p>
<h3>Voice and call checks</h3><p>Quick and Precise each transcribed 9 of 10 taps exactly after normalization and each dispatched the expected action in 13 of 13 controlled tests, including all five stop trials. Some speech was misheard. The practice-only grammar treats stop-like phrases conservatively, so the simulation may occasionally stop unexpectedly. Always keep the manual stop available.</p>
<p>With simultaneous video and gameplay, both models routed “speed up”, “tell me the score”, “slow down” and “stop the game” to the intended practice controls, and rejected an unrelated desktop command. Quick heard “Struck the game.” Precise heard “Stuck the game.” Those examples informed the guard and are regression checks. Recognition itself still made errors.</p>
<p>Supertonic 3 generated 44.1 kHz replies. Both recognition engines recovered all three sentences through the in-memory call transport. A separate cancellation check returned by its 20 ms checkpoint. No phone service, hardware echo cancellation or microphone was tested.</p>
<h3>Original speech baseline</h3>
<p>The native Quick speech decoder and Silero voice detector processed six FFmpeg Flite utterances paced in 32 ms blocks at 16 kHz. Startup took {quick['bootMs']} ms. Times below start at the voice detector’s onset. They exclude microphone hardware, assistant reasoning and reply playback.</p>
{voice}
<p>Five of six decoded exactly after normalization. In a separate replay through the command dispatcher, the one-word “Start” safely stopped the active job. A genuine standalone “start” is also treated as a stop in this context. Use a complete phrase such as “start the timer.” Keep a manual stop available.</p>
<p>Three additional scripted audio pipelines exercised 16, 44.1 and 48 kHz input, simulated interruption and device removal. Their 320 ms interruption points are measured on a scripted audio timeline. They do not describe physical microphone latency.</p></section>
<section id="build"><h2>What you can run</h2>
<p>{e(results['packages'])} The changed build uses a distinct name and profile to comply with the source project’s trademark guidance. The wake phrase stays compatible. Voice model files are a separate download.</p>
<ol><li>On x64 Windows, review the unsigned Glint Motion Lab Setup file. Run it as a regular user if permitted by your device policy. Open Glint Motion Lab from Start. Windows Settings can uninstall it. It keeps user settings and downloaded models.</li>
<li>Choose <strong>Job → Motion vision → Start practice</strong>. Try 70 ms, then 150 ms. To inspect a real window, use <strong>Choose window</strong> and confirm the source. Stop vision or leave the page when finished.</li>
<li>For voice, open Look and voice, set up Quick and start with Balanced. Test “wait” and the manual stop on a reversible local task before using external services.</li>
<li>In a compatible active realtime job, send one numeric observation or share for 30 seconds. The main app sends at most one automatic sample per second. The feed is bound to that job. A provider can retain the data. Other job features may separately send screenshots. The practice game issues no operating-system inputs.</li></ol>
<h3>Verification boundary</h3><p>{e(results['tests'])}</p><p>{e(results['blocked'])}</p>
<p>Six independent artifact checks covered Calc recalculation after an edit, visible Writer and Impress content, image pixels, timeline frames and audio samples, and Blender object import. Audio playback used a disk backend. The original files and rollback copies were checked.</p>
<p>Source baseline <code>faysaliteng/swoopdive@753187cc92010db3688a2e4e2fefda9c9dd91ddb</code>. Read <code>docs/RELEASE-R3.md</code> for the developer API, build commands and evidence files.</p></section>
<section id="comparison"><h2>SuperSkydive project review</h2><p>On 28 December 2026 the public directory listed 729 projects. The inventory below includes each repository and directory tags. A closer review covered documentation for 14 projects. <a href="https://superskydive.ai/projects" target="_blank" rel="noopener noreferrer">Open the directory</a>. No head-to-head execution or universal ranking was performed.</p>{comparisons}
<details><summary>Explore all 729 directory entries</summary><label>Search by name or platform <input type="search" id="repos"></label> <span id="repo-count">729 projects</span><ul id="projects">{catalog}</ul></details></section>
<section id="work"><h2>The 16 development briefs</h2><p>Expand a brief to read its prompt, implementation and remaining work. The release gate remains open.</p>{work}</section>
<section id="library"><h2>Practice prompt library</h2><p>200 scenario prompts from the project manifest. Wording is suggested. No claim is made that all 200 were shown verbatim in a promotion, independently verified, or successfully run. Review any external action before using it.</p>
<input type="search" id="filter" aria-label="Search scenarios" placeholder="Try “spreadsheet” or “moving”"> <span id="found" role="status">200 prompts</span>
<div id="prompts">{prompts}</div></section>
<footer>Glint Motion Lab · Independent development build · 28 December 2026</footer></main>{js}</body></html>"""
    out.write_text(html,encoding='utf-8',newline='\n')


if __name__ == '__main__':
    generate(Path(sys.argv[1]))
