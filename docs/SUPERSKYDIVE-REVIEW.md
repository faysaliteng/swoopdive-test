# SuperSkydive comparison and test design

Reviewed 28 December 2026. The [SuperSkydive directory](https://superskydive.ai/projects) contained **729 project cards and 729 unique primary GitHub repositories**. Its [home page](https://superskydive.ai/) identifies the directory as independent of OpenAI. This inventory includes desktop agents, mobile tools, benchmarks, add-ons and reading lists. Directory order and stars are not measures of capability.

The exact repository name `faysaliteng/swoopdive` did not appear in the snapshot. Three distinct projects whose names include Swoop were present. Name similarity gives no evidence that any of them is the same codebase.

## How the directory was checked

I extracted the GitHub owner/repository pair from the root repository links on each public project card, collapsed duplicate links within a card, and required a matching visible repository label. All 729 cards passed. A link to a separate release repository was excluded when the card identified a different source repository. Case-insensitive deduplication left 729 IDs. The appendix is sorted alphabetically and includes the platform labels for each repository. It contains no project descriptions or popularity data.

| Evidence | Scope | Confidence |
| --- | --- | --- |
| Directory inventory | 729 primary identifiers, each matching its visible card | High for that snapshot |
| Platform tags | macOS 372, Windows 296, Linux 139, Android 91, Web 73, iOS 43 | High for labels, unverified native support |
| Overlap | 121 cards tag both Windows and macOS, 68 tag all three desktop platforms, 156 tag Windows alone | Counts overlap across columns |
| Primary documentation | Selected author-maintained pages linked below | Moderate for intended behavior, insufficient to establish reliability |
| Executions of directory projects | None. Public pages only, with no competing app downloaded or run | No independent head-to-head result |

The cards are a discovery tool. For example, a case-insensitive whole-word search of the one-sentence summaries found 128 mentions of voice, 24 of MCP, 16 of vision, 10 of interrupt and 5 of game, games or gaming. Among Windows-tagged cards those counts were 60, 11, 8, 4 and 1. A project may have a feature that its summary omits. These counts cannot indicate market share or feature completeness.

## Useful comparisons for this fork

Each row describes a public implementation claim or test design. The right column defines a new independent test for this project. No other project's timing or success rate is credited to Glint.

| Primary project | Relevant published approach | Specific comparison to run |
| --- | --- | --- |
| [MiniSkydive](https://github.com/MiG-NJU/MiniSkydive) | Streams speech and screen changes, separates fast responses from planning and describes a 13-task Skydive-Arena. | Play a correction while an earlier proposal waits in the action queue. Count accepted corrections, wrong-target inputs and late actions. Keep the project's 13 local labels separate from official executions. |
| [Doppio](https://github.com/bigai-nlco/Doppio) | Cancels pending actions and queued speech on a new utterance, including late results. | Inject a late transcript and late model response after stop. Assert no restarted audio or input. Repeat under a physical speaker and microphone loop. |
| [AmphionLive](https://github.com/AmphionTeam/AmphionLive) | Full-duplex model and evaluation work on overlapping speech, user interruption and tool delegation. | Distinguish a brief acknowledgment from a cancellation using held-out speakers and room noise. Score false stops alongside missed stops. |
| [DeskDive](https://github.com/lymvista/DeskDive) | Local approval, a visible controller, physical takeover and key release. | Hold a key in a disposable test window and intervene at random times. Measure intervention-to-release p95 and count inputs after takeover on Windows. |
| [Opensky](https://github.com/saadkamal/opensky) | Resolves some active-window controls locally and separates user and agent pointers on supported systems. | Present two equally named buttons on different windows, move one and require a fresh identity and focus check before any action. Count unnecessary provider screenshots. |
| [OpenSkydive-Windows](https://github.com/cyanseek/OpenSkydive-Windows) | Uses native accessibility data and local OCR in a Windows-focused control path. | Move the active target between monitors at 100%, 125% and 150% scale. Compare native bounds with final pixels, including a focus change immediately before dispatch. |
| [Freefall](https://github.com/walidboulanouar/freefall) | Documents a constrained demo path, guidance, dry runs and provider options. | Run the same task with a fake backend and a real local model. Require zero writes in preview and disclose separately what reaches the provider. |
| [DiveMakeup](https://github.com/web-casa/divemakeup) | Splits annotations from the component that can execute actions and describes reversible history. | Verify the preview has no desktop write route. Restore a disposable edit, preserve unrelated changes and inspect the result before retrying. |
| [FlashCUA](https://github.com/Pranjal2041/FlashCUA) | Reports capture-to-click timing for a target grid, with the model and GPU configuration stated. | Measure the interval from a real display change to observed effect. Report capture, queue, recognition, policy, dispatch and rendering separately. CPU tracking time alone is ineligible. |
| [StreamRUA](https://github.com/synsis/StreamRUA) | Rechecks object geometry at execution time in simulated manipulation. | Replace the target mid-flight in a local arena. Discard old proposals on identity loss, camera cuts and uncertain crossings. |
| [SuperServo](https://github.com/JIAjindou/SuperServo) | Separates fast local control from slower decisions and discusses timing across simulated rates. | Replay at true wall-clock pace and at controlled slow rates. Report the rates separately. A slowed simulation cannot demonstrate native reaction time. |
| [Game Bench](https://github.com/waple0820/skydive-game-bench) | The project README lists 50 games for version 1.0 and 65 including 15 3D games for version 2.0. The directory summary still described 50. | Pin one version before trials. Compare a continually advancing task clock with a paused diagnostic mode. Record the missing frames, scores and deadlines without conflating editions. |
| [Realtime-Bench](https://github.com/RealtimeAgents/Realtime-Bench) | Measures deployed agents in changing task environments. Its 1.5 materials identify a 15-task package. | Run three fresh repetitions per task with identical budgets. Publish first-attempt success and all-three success separately, with early-action and missed-deadline failures. |
| [LiveStage](https://github.com/lexmount/livestage) | Offers separate evaluation families for computer use, games and spoken interaction. | Freeze a reset protocol, preserve raw run logs and report separate measures per family. Recalculate results from records before any aggregate comparison. |

## Hypothesis and failure criteria

A local predictor can improve short-horizon tracking when semantic detections arrive less often than the screen refreshes. It can also amplify a bad identity match. Evaluate the two effects separately.

1. Freeze the application revision, model hashes, image size, machine, display refresh, controller settings, power mode and timing definitions. Use the same visible frames for each offline policy. For an interactive run, pair the initial world seeds and let each controller's actions change its own future frames.
2. Compare last observation, constant velocity, adaptive forecasts, and adaptive forecasts with local semantic detections. Exclude ground truth, future frames, memory inspection and simulation state from controller inputs. Include abstentions in the denominator.
3. Test smooth motion, periodic turns, irregular acceleration, random impulses, off-screen entry, object replacement, long occlusion, camera panning and identical crossings. Introduce genuinely new tracks and speakers only after freezing the settings. Select the primary error threshold and time budget in advance.
4. Measure elapsed time on one monotonic clock whenever possible. Mark unavailable timestamps as missing. Record p50, p95 and p99 for perception and full input-to-visible-effect separately. Report capture cadence, unique frame rate, dropped frames, actor input count and the age of evidence at dispatch.
5. For each motion trial record time within the target, center error, ID switches, wrong-target activations and recovery time. For speech record word accuracy, intent accuracy, cancellation delay, false interruption and actions after cancellation. Compute paired uncertainty by whole trial or speaker, never by treating successive video frames as independent.
6. Reject a speed improvement that trades away required correctness. A late action after a verified stop, an unapproved write, or a wrong-window input vetoes a release even if average coverage rises. With visually identical paths through a full occlusion, uncertainty is the correct result until additional evidence arrives.

## Current evidence boundary

The [local motion tests](../practice/novel-motion.js), [paired speed test](../practice/speed-pair.js), [practice arena](../practice/arena-pilot.js), [neural video test](../practice/video-model.js) and [voice protocol](../practice/VOICE-NATIVE.md) address parts of this design. A detector returning an object does not establish label accuracy or continuous identity. A prerecorded clip does not measure native capture. Synthetic speech through actual recognizers does not establish acoustic performance in a room. The game controller operates in original local practice tasks. No public benchmark score, cross-project superiority, or complete platform validation follows from these tests.

## Appendix · All 729 repository identifiers

Alphabetical, case-insensitive. Each link points directly to the repository identified by the project card. A dash means that none of the six listed platform tags was visible. A directory listing does not verify ongoing availability, authenticity, suitability or safety.

### 0–9

| Repository | Directory tags |
| --- | --- |
| [00mn/my-skydive](https://github.com/00mn/my-skydive) | Windows |
| [0PeterAdel/airpilot](https://github.com/0PeterAdel/airpilot) | Android |
| [0xtigerclaw/skybench](https://github.com/0xtigerclaw/skybench) | Linux, macOS |
| [1510207073/skydive-bridge](https://github.com/1510207073/skydive-bridge) | macOS |
| [1581691211/dsh-glide](https://github.com/1581691211/dsh-glide) | Windows |
| [1zhangyy1/momoding](https://github.com/1zhangyy1/momoding) | Android |
| [4ls4mi/Zahra-Dive](https://github.com/4ls4mi/Zahra-Dive) | Windows |
| [619lyz/skydive-in-robotics](https://github.com/619lyz/skydive-in-robotics) | Web |
| [6imeon/Sosia](https://github.com/6imeon/Sosia) | macOS |
| [8monish/RustySky](https://github.com/8monish/RustySky) | Windows, macOS, Linux |
| [95percentile/awesome-skydive](https://github.com/95percentile/awesome-skydive) | Web |

### A

| Repository | Directory tags |
| --- | --- |
| [a2783187493-boop/skydive-peek](https://github.com/a2783187493-boop/skydive-peek) | macOS |
| [a842869143-source/cuereplay](https://github.com/a842869143-source/cuereplay) | Windows |
| [Aadhihub/wingmate](https://github.com/Aadhihub/wingmate) | macOS, Windows, Linux |
| [AaronStone1683/FlashDive](https://github.com/AaronStone1683/FlashDive) | macOS |
| [abd-farith/skyfall](https://github.com/abd-farith/skyfall) | Windows |
| [abdul-haadi/glidewise](https://github.com/abdul-haadi/glidewise) | Windows |
| [Abdulmuse/local-agent-android](https://github.com/Abdulmuse/local-agent-android) | Android |
| [abhinv98/blink](https://github.com/abhinv98/blink) | macOS |
| [Abhishek764/opensky](https://github.com/Abhishek764/opensky) | Windows, macOS, Linux |
| [abuzar0013/spacedive](https://github.com/abuzar0013/spacedive) | macOS |
| [Abylaiski/wdesk](https://github.com/Abylaiski/wdesk) | Windows |
| [aceparam/hover](https://github.com/aceparam/hover) | Windows, macOS, Linux |
| [AdamNaghs/parachute](https://github.com/AdamNaghs/parachute) | macOS |
| [adbarc92/agent-ux](https://github.com/adbarc92/agent-ux) | Web |
| [Adhyan-25/halodive](https://github.com/Adhyan-25/halodive) | Windows |
| [Aditya-eng/Skywin](https://github.com/Aditya-eng/Skywin) | Windows |
| [afreedy/kestrel](https://github.com/afreedy/kestrel) | iOS, macOS |
| [agent-devlog/claude-vs-chatgpt-snake](https://github.com/agent-devlog/claude-vs-chatgpt-snake) | macOS |
| [AhhVeeDaa/pilotbar](https://github.com/AhhVeeDaa/pilotbar) | macOS |
| [ai-graveyard/skydive-wiki](https://github.com/ai-graveyard/skydive-wiki) | Web |
| [aindong/miniskye](https://github.com/aindong/miniskye) | Android, iOS |
| [aipojing/SkydiveRelay](https://github.com/aipojing/SkydiveRelay) | macOS |
| [aiwentongxue/SkyType](https://github.com/aiwentongxue/SkyType) | iOS |
| [aizhuyu/deep-dive](https://github.com/aizhuyu/deep-dive) | macOS, Web |
| [Akchops/overcast](https://github.com/Akchops/overcast) | Windows |
| [akhileshchandaluri/Tara](https://github.com/akhileshchandaluri/Tara) | Android |
| [akkuidpro/Parachute](https://github.com/akkuidpro/Parachute) | Windows |
| [AlanECE/skycraft](https://github.com/AlanECE/skycraft) | Windows |
| [AlexanderDetkov/droid](https://github.com/AlexanderDetkov/droid) | Android |
| [Alezander9/OpenDive](https://github.com/Alezander9/OpenDive) | macOS, Windows |
| [aliaftab-tech/Flare](https://github.com/aliaftab-tech/Flare) | Windows |
| [ALKYH/AIDE](https://github.com/ALKYH/AIDE) | Android |
| [almonzeir/glide](https://github.com/almonzeir/glide) | Windows |
| [ameya-deshmukh/skydive-lite](https://github.com/ameya-deshmukh/skydive-lite) | macOS |
| [AmphionTeam/AmphionLive](https://github.com/AmphionTeam/AmphionLive) | macOS |
| [amrSherifMagdy/joyride-android12](https://github.com/amrSherifMagdy/joyride-android12) | Android |
| [anandx/skydive-ios](https://github.com/anandx/skydive-ios) | iOS |
| [anaypandit/hey-skydive](https://github.com/anaypandit/hey-skydive) | macOS |
| [Andrea010725/Skydive-CoDriver](https://github.com/Andrea010725/Skydive-CoDriver) | — |
| [andrewmlu/parachute](https://github.com/andrewmlu/parachute) | macOS, Linux, Web |
| [andriivladyka/skydive-lab](https://github.com/andriivladyka/skydive-lab) | Web, Linux |
| [andy1245-rgb/openskydive](https://github.com/andy1245-rgb/openskydive) | Linux |
| [anfreshman/dsh-skydive](https://github.com/anfreshman/dsh-skydive) | Windows |
| [Anil-matcha/open-skydive](https://github.com/Anil-matcha/open-skydive) | macOS, Windows, Linux |
| [aninstein/openskydive](https://github.com/aninstein/openskydive) | macOS |
| [anirajkumar/OpenClick](https://github.com/anirajkumar/OpenClick) | macOS |
| [anneheartrecord/skydive-eval](https://github.com/anneheartrecord/skydive-eval) | macOS, Web |
| [anshkumarjain2/skywindows-voice](https://github.com/anshkumarjain2/skywindows-voice) | Windows |
| [anuragstpl/breakpoint](https://github.com/anuragstpl/breakpoint) | Windows, macOS, Linux |
| [anycua/kalino](https://github.com/anycua/kalino) | Windows, macOS, Linux |
| [ApolloWangLetsGooo/Tandem](https://github.com/ApolloWangLetsGooo/Tandem) | iOS, macOS |
| [apoorvgarg31/glide](https://github.com/apoorvgarg31/glide) | macOS |
| [approximatelabs/OpenSkydive](https://github.com/approximatelabs/OpenSkydive) | Linux, macOS |
| [approximatelabs/OpenSkydive.ai](https://github.com/approximatelabs/OpenSkydive.ai) | Web |
| [aqiuaaqiu/joyride-projects](https://github.com/aqiuaaqiu/joyride-projects) | Android |
| [Ar9av/clippy](https://github.com/Ar9av/clippy) | macOS |
| [ArchieDX123/glidekey](https://github.com/ArchieDX123/glidekey) | Windows, macOS |
| [Argona7/jarvis](https://github.com/Argona7/jarvis) | macOS, Windows, Linux |
| [Arianabdl/steve](https://github.com/Arianabdl/steve) | Windows |
| [arpitg1304/armature](https://github.com/arpitg1304/armature) | Web |
| [arpitjain099/parachute](https://github.com/arpitjain099/parachute) | macOS, Windows |
| [arshad-muhammad/thezero](https://github.com/arshad-muhammad/thezero) | Windows |
| [AryaBandhu/jiwa](https://github.com/AryaBandhu/jiwa) | Windows, macOS |
| [AS-JANARTHANAN/viola-glide](https://github.com/AS-JANARTHANAN/viola-glide) | Windows, Android |
| [ashikuzzamanmoon/moon-dive](https://github.com/ashikuzzamanmoon/moon-dive) | Windows |
| [AshtonVaughan/Slipstream](https://github.com/AshtonVaughan/Slipstream) | macOS |
| [autoxhumanlabs-ctrl/spotter](https://github.com/autoxhumanlabs-ctrl/spotter) | Windows |
| [ayush-goyal/otoni](https://github.com/ayush-goyal/otoni) | macOS, iOS |
| [Ayush0054/pinpoint](https://github.com/Ayush0054/pinpoint) | macOS |
| [AzizMatkawala/J.A.R.V.I.S](https://github.com/AzizMatkawala/J.A.R.V.I.S) | macOS, Windows |

### B

| Repository | Directory tags |
| --- | --- |
| [b02thomas/tandem](https://github.com/b02thomas/tandem) | macOS, Windows, Linux |
| [bairenx11/Ultra-Skydive](https://github.com/bairenx11/Ultra-Skydive) | Windows |
| [bakul2048-prog/bm-mobile-agent](https://github.com/bakul2048-prog/bm-mobile-agent) | Android |
| [baochengjie814/skydive-windows](https://github.com/baochengjie814/skydive-windows) | Windows |
| [basionwang-bot/mosen](https://github.com/basionwang-bot/mosen) | macOS, Web |
| [bekats1/blinky-mac](https://github.com/bekats1/blinky-mac) | macOS |
| [BHHZIN/bemtevi](https://github.com/BHHZIN/bemtevi) | Windows |
| [bigai-nlco/Doppio](https://github.com/bigai-nlco/Doppio) | macOS |
| [BigBrainnn/DeskCourier](https://github.com/BigBrainnn/DeskCourier) | Windows |
| [Biki-hacker/seadive](https://github.com/Biki-hacker/seadive) | Windows |
| [BMC-INC/buddy-voice](https://github.com/BMC-INC/buddy-voice) | macOS |
| [BOT-HARI-01/opendive](https://github.com/BOT-HARI-01/opendive) | Linux, Windows, macOS |
| [bricify/skydive-mcp](https://github.com/bricify/skydive-mcp) | macOS, Windows |
| [bryanlin850/Jumpmaster](https://github.com/bryanlin850/Jumpmaster) | macOS |
| [buer5/glimpse](https://github.com/buer5/glimpse) | Windows |
| [BuiltByJL/skydive-memory](https://github.com/BuiltByJL/skydive-memory) | macOS |
| [bunki-dev/BunkiDive](https://github.com/bunki-dev/BunkiDive) | Windows |
| [BurdenOff/fluidAct](https://github.com/BurdenOff/fluidAct) | macOS |
| [buuzzy/Qura](https://github.com/buuzzy/Qura) | macOS |
| [by-luckk/skydive-robot-harness](https://github.com/by-luckk/skydive-robot-harness) | Web, macOS, Linux |
| [byte271/BlinkDive](https://github.com/byte271/BlinkDive) | Windows, macOS, iOS |

### C

| Repository | Directory tags |
| --- | --- |
| [cadet008ux/apex](https://github.com/cadet008ux/apex) | Windows |
| [caoxing9/openskydive](https://github.com/caoxing9/openskydive) | macOS |
| [Carassale/redos](https://github.com/Carassale/redos) | macOS |
| [Carl-Xiao128/updraft](https://github.com/Carl-Xiao128/updraft) | Windows, macOS |
| [Carlox2777/desktop-control-mcp](https://github.com/Carlox2777/desktop-control-mcp) | Windows |
| [CarolMonroe22/offkey](https://github.com/CarolMonroe22/offkey) | macOS |
| [Cartzeng/jarvis-skydive](https://github.com/Cartzeng/jarvis-skydive) | macOS |
| [casperamy/hey-skydive](https://github.com/casperamy/hey-skydive) | macOS |
| [castor639/airglide](https://github.com/castor639/airglide) | macOS, Windows |
| [Cerbur/dsh-deepdive](https://github.com/Cerbur/dsh-deepdive) | macOS |
| [ch-jwoo/skydive-server](https://github.com/ch-jwoo/skydive-server) | Windows |
| [chadixearth/hyperdive](https://github.com/chadixearth/hyperdive) | Windows |
| [chenshaorong0118/apple-hid-agent](https://github.com/chenshaorong0118/apple-hid-agent) | Linux, iOS |
| [chenshaorong0118/skydive-iphone-ipad](https://github.com/chenshaorong0118/skydive-iphone-ipad) | macOS, iOS |
| [chongyangzhang92-hub/codex-go](https://github.com/chongyangzhang92-hub/codex-go) | Android |
| [CiphersLab/Wispx](https://github.com/CiphersLab/Wispx) | Windows, macOS, Linux |
| [ClearWei/vibe-voice-dial](https://github.com/ClearWei/vibe-voice-dial) | macOS |
| [cnych/awesome-skydive](https://github.com/cnych/awesome-skydive) | — |
| [codeWithNitish01/OpenUltron](https://github.com/codeWithNitish01/OpenUltron) | Windows, Android |
| [colonelpanic8/freefall](https://github.com/colonelpanic8/freefall) | Android, Linux, Windows, iOS |
| [Conradmaker/freedive](https://github.com/Conradmaker/freedive) | macOS, Linux, Windows |
| [coppinger/raycast-skydive](https://github.com/coppinger/raycast-skydive) | macOS |
| [cornerbodega/close-skydive-when-idle](https://github.com/cornerbodega/close-skydive-when-idle) | macOS |
| [craftlab-ai/skycraft-desktop](https://github.com/craftlab-ai/skycraft-desktop) | Windows |
| [crnkypntz-cyber/WaterDive---Open-Source-Skydive-For-Gemini-And-Linux](https://github.com/crnkypntz-cyber/WaterDive---Open-Source-Skydive-For-Gemini-And-Linux) | Linux |
| [CruiseSL/DiveRec](https://github.com/CruiseSL/DiveRec) | macOS |
| [curry202504/jiancut-ai](https://github.com/curry202504/jiancut-ai) | Windows |
| [cyanseek/OpenSkydive-Windows](https://github.com/cyanseek/OpenSkydive-Windows) | Windows |
| [cybopal/full-duplex-cua-bench](https://github.com/cybopal/full-duplex-cua-bench) | Linux, Web |
| [cybopal/PauliBot](https://github.com/cybopal/PauliBot) | macOS |
| [CZX-LBJ/Orange](https://github.com/CZX-LBJ/Orange) | Android |

### D

| Repository | Directory tags |
| --- | --- |
| [dafaaifiando/skydive-fold](https://github.com/dafaaifiando/skydive-fold) | Android |
| [DAGroup-PKU/PyRUA-Lean](https://github.com/DAGroup-PKU/PyRUA-Lean) | Linux |
| [dalton-hq/wingsuit](https://github.com/dalton-hq/wingsuit) | macOS |
| [DANG-ai/ScreenSpot-Efficiency-Code](https://github.com/DANG-ai/ScreenSpot-Efficiency-Code) | Web |
| [DanielOu1208/stardive](https://github.com/DanielOu1208/stardive) | iOS |
| [DaniyalMughal1/moonlid](https://github.com/DaniyalMughal1/moonlid) | macOS, iOS |
| [DansiDanutz/Zeus](https://github.com/DansiDanutz/Zeus) | macOS |
| [datumwell/echodive](https://github.com/datumwell/echodive) | macOS |
| [DaxYang-03/AlwaysDive](https://github.com/DaxYang-03/AlwaysDive) | macOS |
| [deegolol/echo](https://github.com/deegolol/echo) | Windows |
| [Denmurzik/agy-skydive](https://github.com/Denmurzik/agy-skydive) | Windows |
| [deongdion/OpenSkydive](https://github.com/deongdion/OpenSkydive) | Windows, macOS |
| [Devilbomber1/Skydive-Voice](https://github.com/Devilbomber1/Skydive-Voice) | Windows |
| [devt-studio/skyride](https://github.com/devt-studio/skyride) | iOS |
| [DexGEM-Lab/OmniDive](https://github.com/DexGEM-Lab/OmniDive) | Linux, macOS |
| [DhanushNehru/SpaceDive](https://github.com/DhanushNehru/SpaceDive) | macOS |
| [dhanushscience/PROJECT-OASIS](https://github.com/dhanushscience/PROJECT-OASIS) | Windows |
| [diegobelarmino/multi-dive-ai](https://github.com/diegobelarmino/multi-dive-ai) | Windows |
| [diellirexhaj/claudedive](https://github.com/diellirexhaj/claudedive) | Windows |
| [digilogd-cmd/skydive-ko](https://github.com/digilogd-cmd/skydive-ko) | macOS |
| [dikshantrajput/Saarthi](https://github.com/dikshantrajput/Saarthi) | macOS |
| [dimivelev/droiddive-android](https://github.com/dimivelev/droiddive-android) | Android |
| [Dinik-CoderG/wingsuit](https://github.com/Dinik-CoderG/wingsuit) | Windows |
| [Divyanshu-kumar14/SkyNet](https://github.com/Divyanshu-kumar14/SkyNet) | Linux |
| [DontAskMeHow/DeskDive-Voice](https://github.com/DontAskMeHow/DeskDive-Voice) | Windows |
| [doubletooyang/WorkBuddy-Skydive](https://github.com/doubletooyang/WorkBuddy-Skydive) | Windows |
| [DrCarmine/UpDive-Skydive-Antigravity](https://github.com/DrCarmine/UpDive-Skydive-Antigravity) | Windows |
| [droidrun/ios-autopilot](https://github.com/droidrun/ios-autopilot) | iOS |
| [droidrun/mobilerun-portal](https://github.com/droidrun/mobilerun-portal) | Android |
| [DU8866-nice/awesome-voice-computer-use](https://github.com/DU8866-nice/awesome-voice-computer-use) | Web |
| [dxxd116/AndroidFly](https://github.com/dxxd116/AndroidFly) | Android |

### E

| Repository | Directory tags |
| --- | --- |
| [eclipsev1/feather](https://github.com/eclipsev1/feather) | Windows |
| [Eileenes/skydive-control](https://github.com/Eileenes/skydive-control) | macOS |
| [Ekaansh-Jain/glider](https://github.com/Ekaansh-Jain/glider) | macOS |
| [elartifice/Skyfall](https://github.com/elartifice/Skyfall) | Android |
| [elreco/opendive](https://github.com/elreco/opendive) | Windows, macOS, Linux |
| [eminkaplan/claudedive](https://github.com/eminkaplan/claudedive) | Windows |
| [EmpressKorea/velodesk](https://github.com/EmpressKorea/velodesk) | Windows |
| [Envious-Labs-LLC/skydive-skill](https://github.com/Envious-Labs-LLC/skydive-skill) | macOS |
| [ergini/spotter](https://github.com/ergini/spotter) | macOS, Windows, Linux |
| [ericlewis/inkfall](https://github.com/ericlewis/inkfall) | macOS |
| [erossx/computer-use-voice-remote](https://github.com/erossx/computer-use-voice-remote) | macOS, iOS |
| [erusev/Dive](https://github.com/erusev/Dive) | macOS |
| [EschatiaLabs/localdive](https://github.com/EschatiaLabs/localdive) | macOS, Windows, Linux |
| [etoilee-ai/openhoot](https://github.com/etoilee-ai/openhoot) | macOS |
| [everettjf/carryseed](https://github.com/everettjf/carryseed) | macOS |

### F

| Repository | Directory tags |
| --- | --- |
| [f1owerain/iPhone-skydive](https://github.com/f1owerain/iPhone-skydive) | iOS |
| [fabaor/skybridge](https://github.com/fabaor/skybridge) | macOS |
| [falcons-eyes/open-skydive](https://github.com/falcons-eyes/open-skydive) | macOS |
| [FangKuaiAAA/DSDiveX](https://github.com/FangKuaiAAA/DSDiveX) | macOS |
| [FBddcz/Embodied-RUA-Skydive](https://github.com/FBddcz/Embodied-RUA-Skydive) | Web, macOS, Windows, Linux |
| [feiwuzhuanyunche-cmyk/SkyDiveSpeechBox](https://github.com/feiwuzhuanyunche-cmyk/SkyDiveSpeechBox) | Windows |
| [ferdousmikdad/Mikuda](https://github.com/ferdousmikdad/Mikuda) | Windows, macOS |
| [Filhao2019/Teaching-Skydive-Fortnite](https://github.com/Filhao2019/Teaching-Skydive-Fortnite) | — |
| [fivetaku/bungee](https://github.com/fivetaku/bungee) | macOS |
| [forkbeard-labs/Scubadive](https://github.com/forkbeard-labs/Scubadive) | Windows |
| [fountainnnnn/FountainDive](https://github.com/fountainnnnn/FountainDive) | macOS |
| [four1er/PlumePilot](https://github.com/four1er/PlumePilot) | macOS |
| [francize/agent-mobile](https://github.com/francize/agent-mobile) | macOS, Android, iOS |
| [frank1ebaby/SonicBoom](https://github.com/frank1ebaby/SonicBoom) | macOS |
| [FriedSushi87/mr-handy](https://github.com/FriedSushi87/mr-handy) | Windows, Android |
| [FSQ-lab/swoop](https://github.com/FSQ-lab/swoop) | macOS, Windows |
| [fundotinc/joyride](https://github.com/fundotinc/joyride) | Android |
| [fursonek/wingmode](https://github.com/fursonek/wingmode) | Windows |

### G

| Repository | Directory tags |
| --- | --- |
| [gabecodez/canopy-desk](https://github.com/gabecodez/canopy-desk) | Windows, macOS, Linux |
| [GageLawton/screen-speech](https://github.com/GageLawton/screen-speech) | Windows |
| [GALIAIS/PurrCat-Skydive](https://github.com/GALIAIS/PurrCat-Skydive) | Windows, macOS, Linux |
| [gamaro7/samantha-mac](https://github.com/gamaro7/samantha-mac) | macOS |
| [garv-seth/tachyhand](https://github.com/garv-seth/tachyhand) | macOS |
| [gautamxai/skydive-alternatives-deepdive](https://github.com/gautamxai/skydive-alternatives-deepdive) | Web |
| [GeekLuffy/ZeroDrag](https://github.com/GeekLuffy/ZeroDrag) | Windows, Linux |
| [genclass-dev/OpenDive](https://github.com/genclass-dev/OpenDive) | macOS, Windows |
| [genspark-ai/genoffice](https://github.com/genspark-ai/genoffice) | macOS, Windows, Linux |
| [georgesmomo/opendive](https://github.com/georgesmomo/opendive) | Linux |
| [gerrywastaken/slopdive](https://github.com/gerrywastaken/slopdive) | Linux |
| [ginio15/skygate](https://github.com/ginio15/skygate) | macOS, Web |
| [gjoliveira9634/sky-listener](https://github.com/gjoliveira9634/sky-listener) | Windows |
| [gonzalezerik/Spacewalk](https://github.com/gonzalezerik/Spacewalk) | Linux |
| [GonzaSalomon/hang-glider](https://github.com/GonzaSalomon/hang-glider) | Windows |
| [goodday1024/skypilot-iphone](https://github.com/goodday1024/skypilot-iphone) | iOS |
| [graseeel/Versailles](https://github.com/graseeel/Versailles) | macOS |
| [GritHat/freefall](https://github.com/GritHat/freefall) | Linux |
| [gruto-art/miri](https://github.com/gruto-art/miri) | macOS, Android |
| [gulbaki/skydive-mcp](https://github.com/gulbaki/skydive-mcp) | macOS |
| [gulucaptain/DexSkydive](https://github.com/gulucaptain/DexSkydive) | Web |
| [gunhudson/skydive-mods](https://github.com/gunhudson/skydive-mods) | macOS |
| [gvbytes/BlueSki](https://github.com/gvbytes/BlueSki) | macOS, Windows |

### H

| Repository | Directory tags |
| --- | --- |
| [hackoilll000/TRB-FLOW](https://github.com/hackoilll000/TRB-FLOW) | Android |
| [HamedMP/awesome-skydive](https://github.com/HamedMP/awesome-skydive) | — |
| [HamedMP/scubadive](https://github.com/HamedMP/scubadive) | macOS, iOS, Web |
| [HaochengWang23/SkydivetoLab](https://github.com/HaochengWang23/SkydivetoLab) | Web |
| [haoweiy8-sudo/dsh-skydive](https://github.com/haoweiy8-sudo/dsh-skydive) | Windows |
| [harrymarin/to-me-my-skydive](https://github.com/harrymarin/to-me-my-skydive) | macOS |
| [harsha7123/DeskPilot](https://github.com/harsha7123/DeskPilot) | Windows |
| [harshsinghsv/skyshot](https://github.com/harshsinghsv/skyshot) | Windows, macOS, Linux |
| [hasanyahsitr/opendive](https://github.com/hasanyahsitr/opendive) | Windows, macOS |
| [hehee9/codex-io](https://github.com/hehee9/codex-io) | Windows |
| [Heman10x-NGU/skydrift-openskydive](https://github.com/Heman10x-NGU/skydrift-openskydive) | macOS |
| [hengne/VocDive](https://github.com/hengne/VocDive) | macOS |
| [HenriGrimm/Kelpie](https://github.com/HenriGrimm/Kelpie) | macOS, Windows |
| [heojaewon1211-spec/triple](https://github.com/heojaewon1211-spec/triple) | Windows, Android |
| [HexaFuture/SkyRUA](https://github.com/HexaFuture/SkyRUA) | Linux, Web |
| [heyiamrado/PilotDive](https://github.com/heyiamrado/PilotDive) | Windows |
| [hi5ilay/wingsuit](https://github.com/hi5ilay/wingsuit) | Windows |
| [Hi9841/OpenDive](https://github.com/Hi9841/OpenDive) | Windows |
| [HiAPIAI/skydive-tapes](https://github.com/HiAPIAI/skydive-tapes) | Web |
| [himanshujain112/skytaps](https://github.com/himanshujain112/skytaps) | Android |
| [hiteshkumarnehra800-stack/opendive](https://github.com/hiteshkumarnehra800-stack/opendive) | Android |
| [hl-yang96/PhoneDive](https://github.com/hl-yang96/PhoneDive) | Android, macOS |
| [holymolyhamagogi-hub/Jeongdor-Skydive-iOS](https://github.com/holymolyhamagogi-hub/Jeongdor-Skydive-iOS) | iOS |
| [honzasanford-vangst/skydive-remote](https://github.com/honzasanford-vangst/skydive-remote) | iOS, macOS |
| [HosniBelfeki/actilo](https://github.com/HosniBelfeki/actilo) | Windows, macOS, Linux |
| [HouShengxi/OpenDive](https://github.com/HouShengxi/OpenDive) | Windows |
| [hrabanazviking/RuneForgeAI-SnowFall](https://github.com/hrabanazviking/RuneForgeAI-SnowFall) | Linux |
| [HS1CMU/SkySilent](https://github.com/HS1CMU/SkySilent) | macOS |
| [huangchengsir/DiveCue](https://github.com/huangchengsir/DiveCue) | Windows |
| [huangciallo67-dotcom/freefall-windows](https://github.com/huangciallo67-dotcom/freefall-windows) | Windows |
| [huntterrier/DeskPilot-AI](https://github.com/huntterrier/DeskPilot-AI) | Windows |
| [HUST-AI-HYZ/memory-for-skydive](https://github.com/HUST-AI-HYZ/memory-for-skydive) | macOS, Linux |
| [hwain-ai/skydive-window-cli](https://github.com/hwain-ai/skydive-window-cli) | Windows |

### I

| Repository | Directory tags |
| --- | --- |
| [iamashmitbansal/Joy-android](https://github.com/iamashmitbansal/Joy-android) | Android |
| [iamsaipreetham/line](https://github.com/iamsaipreetham/line) | Windows, Android |
| [iamvaar-dev/nodsky](https://github.com/iamvaar-dev/nodsky) | macOS |
| [icodehq/icode-dive](https://github.com/icodehq/icode-dive) | Windows, macOS, Linux |
| [iconedorsarl/nifri](https://github.com/iconedorsarl/nifri) | Windows |
| [IMINABO1/jetstream](https://github.com/IMINABO1/jetstream) | Android |
| [initiator1/skygate](https://github.com/initiator1/skygate) | macOS |
| [INotSleep/ripcord](https://github.com/INotSleep/ripcord) | Windows |
| [irrfanworldwide-rgb/SkydivePhone](https://github.com/irrfanworldwide-rgb/SkydivePhone) | Android |
| [ishandutta2007/OpenSkydive](https://github.com/ishandutta2007/OpenSkydive) | macOS, Windows, Linux |
| [isonlycoolie/starfall](https://github.com/isonlycoolie/starfall) | Windows, macOS |
| [itcharge/SayDo](https://github.com/itcharge/SayDo) | macOS |
| [itfidele/skyhand](https://github.com/itfidele/skyhand) | macOS, Windows, Linux |
| [itriedcoding/OpenSkydive](https://github.com/itriedcoding/OpenSkydive) | Web |
| [itsramananshul/flick](https://github.com/itsramananshul/flick) | macOS, Windows, Android, Linux, iOS |
| [itsryanarmani/foxdive](https://github.com/itsryanarmani/foxdive) | Web |
| [itzmejanak/iCode](https://github.com/itzmejanak/iCode) | Android |
| [ivan1232trr/SkyVoice](https://github.com/ivan1232trr/SkyVoice) | macOS |
| [ivtrade777/skysurf](https://github.com/ivtrade777/skysurf) | Android |

### J

| Repository | Directory tags |
| --- | --- |
| [jawadCircuit/DeskPilot](https://github.com/jawadCircuit/DeskPilot) | Windows |
| [Jelly10086/Nekodive](https://github.com/Jelly10086/Nekodive) | Android |
| [JeromMariyaAntony/jarvis](https://github.com/JeromMariyaAntony/jarvis) | Windows |
| [Jesusmanuelrg/farsight](https://github.com/Jesusmanuelrg/farsight) | macOS, Web |
| [JIAjindou/SuperServo](https://github.com/JIAjindou/SuperServo) | Web |
| [jnlin-re/skydive-bridge-windows](https://github.com/jnlin-re/skydive-bridge-windows) | Windows |
| [jnsahaj/skydive-wake](https://github.com/jnsahaj/skydive-wake) | macOS |
| [johnfinnerty-nz/skydive-storage-recovery](https://github.com/johnfinnerty-nz/skydive-storage-recovery) | Windows |
| [johntomlinsonn/slient-dive](https://github.com/johntomlinsonn/slient-dive) | macOS |
| [jomify/skydive-genshin-endgame](https://github.com/jomify/skydive-genshin-endgame) | Windows |
| [JonePoon/landdive](https://github.com/JonePoon/landdive) | Windows |
| [jordanxjason08-ironman/Skydive-Wake](https://github.com/jordanxjason08-ironman/Skydive-Wake) | macOS, Windows |
| [joshdeanski/skyfall](https://github.com/joshdeanski/skyfall) | macOS |
| [joungminsung/OpenPhoneUse](https://github.com/joungminsung/OpenPhoneUse) | Android |
| [jscholler/GazeMirror](https://github.com/jscholler/GazeMirror) | macOS |
| [juan-LARRAYA/omarchy-gemini-voice](https://github.com/juan-LARRAYA/omarchy-gemini-voice) | Linux |
| [JuanQuenga/skydive-ios](https://github.com/JuanQuenga/skydive-ios) | iOS |
| [JulianRjz/AutoSky](https://github.com/JulianRjz/AutoSky) | macOS |
| [Junaid7576/OpenVoiceDesk](https://github.com/Junaid7576/OpenVoiceDesk) | Windows |
| [junhyeongkim2/skydive-tandem](https://github.com/junhyeongkim2/skydive-tandem) | macOS |
| [Junkrat9527/skydive-re](https://github.com/Junkrat9527/skydive-re) | macOS |
| [jusbenny0/waydive](https://github.com/jusbenny0/waydive) | Linux |
| [justfinethanku/LEJ-Skydive-Speak](https://github.com/justfinethanku/LEJ-Skydive-Speak) | macOS |

### K

| Repository | Directory tags |
| --- | --- |
| [kairunwen/Awesome-Robot-Use-Agent](https://github.com/kairunwen/Awesome-Robot-Use-Agent) | Web |
| [kamihicouki/skydive-remote](https://github.com/kamihicouki/skydive-remote) | macOS, Android |
| [kareem-g/altibench](https://github.com/kareem-g/altibench) | macOS, Web |
| [kareem-g/swoop](https://github.com/kareem-g/swoop) | Linux, macOS |
| [kendrekaran/glide](https://github.com/kendrekaran/glide) | macOS |
| [kenveroworks/benson](https://github.com/kenveroworks/benson) | macOS, Windows, Linux |
| [kenveroworks/benson-windows](https://github.com/kenveroworks/benson-windows) | Windows |
| [kevinbadi/firedive](https://github.com/kevinbadi/firedive) | iOS |
| [KevinFire2030/Galaxydive](https://github.com/KevinFire2030/Galaxydive) | Android |
| [kilolonion/agent-vscreen](https://github.com/kilolonion/agent-vscreen) | Android |
| [kingcharleslzy-ai/deepfall](https://github.com/kingcharleslzy-ai/deepfall) | macOS, Windows |
| [kingshuoxu/pocketdive](https://github.com/kingshuoxu/pocketdive) | Android |
| [Kirakila7/dsh-oceandive](https://github.com/Kirakila7/dsh-oceandive) | macOS, Windows |
| [kisara115522/Skydive-Mobile](https://github.com/kisara115522/Skydive-Mobile) | Android, macOS |
| [kiyo2010/dsh-deskdive](https://github.com/kiyo2010/dsh-deskdive) | Linux |
| [krishbuilds01/skyglide](https://github.com/krishbuilds01/skyglide) | macOS, Windows, Linux |
| [krupakar5535Kk/crewdive](https://github.com/krupakar5535Kk/crewdive) | macOS |
| [kujak58/skydive-ros2-arm-dashboard](https://github.com/kujak58/skydive-ros2-arm-dashboard) | Linux, Web |
| [kxbinger-tech/skydive-windows-mcp](https://github.com/kxbinger-tech/skydive-windows-mcp) | Windows |
| [kylan11/freedom-dive](https://github.com/kylan11/freedom-dive) | Linux |

### L

| Repository | Directory tags |
| --- | --- |
| [LambdaHumanoid/Awesome-Skydive-GPT-Ada-Robotics](https://github.com/LambdaHumanoid/Awesome-Skydive-GPT-Ada-Robotics) | Web |
| [lancelin111/open-skydive](https://github.com/lancelin111/open-skydive) | macOS |
| [largelanguageplatform/voice-for-skydive](https://github.com/largelanguageplatform/voice-for-skydive) | macOS |
| [LarryWg/freedive](https://github.com/LarryWg/freedive) | Android |
| [LdwS123/jarvis](https://github.com/LdwS123/jarvis) | macOS |
| [leezhuuuuu/Skydive-Research](https://github.com/leezhuuuuu/Skydive-Research) | Web |
| [leviathofnoesia/blood-rain](https://github.com/leviathofnoesia/blood-rain) | Windows |
| [LevWoonder/DiveVoice](https://github.com/LevWoonder/DiveVoice) | macOS |
| [lexmount/livestage](https://github.com/lexmount/livestage) | macOS, Web |
| [Liang-ZX/SkyDive-RUA-DexJoCo](https://github.com/Liang-ZX/SkyDive-RUA-DexJoCo) | Linux, Web |
| [lichenxicatapple-blip/skydive-bridge](https://github.com/lichenxicatapple-blip/skydive-bridge) | macOS |
| [lihaoze123/skydive-linux-niri-dms](https://github.com/lihaoze123/skydive-linux-niri-dms) | Linux |
| [lilwind7/skydive-mcp](https://github.com/lilwind7/skydive-mcp) | macOS |
| [Linorinjo/lino-dive](https://github.com/Linorinjo/lino-dive) | Windows |
| [liuzhihaotina/pi-skydive](https://github.com/liuzhihaotina/pi-skydive) | Windows |
| [LivsynRobotics/CUA2RUA-Harness](https://github.com/LivsynRobotics/CUA2RUA-Harness) | Windows, macOS |
| [LLYlab/LDCS](https://github.com/LLYlab/LDCS) | Windows |
| [LocalMaxxer/LocalMaxxer](https://github.com/LocalMaxxer/LocalMaxxer) | Windows, Linux, macOS |
| [loperdev/wingsuit](https://github.com/loperdev/wingsuit) | macOS |
| [lorenzo-leuck/pombagira-computer-use](https://github.com/lorenzo-leuck/pombagira-computer-use) | Linux |
| [Lortzing/VideoCallYourPC](https://github.com/Lortzing/VideoCallYourPC) | macOS, Web |
| [lose4578/skyduplex](https://github.com/lose4578/skyduplex) | Linux |
| [lucaslessapacheco/freedive](https://github.com/lucaslessapacheco/freedive) | Windows, Linux |
| [lucianwongfm/HoldToTask-for-Skydive](https://github.com/lucianwongfm/HoldToTask-for-Skydive) | macOS |
| [lucianwongfm/WongPilot](https://github.com/lucianwongfm/WongPilot) | Android |
| [Luckycat133/lucky-skydive](https://github.com/Luckycat133/lucky-skydive) | macOS |
| [luizsdev/mindsurf](https://github.com/luizsdev/mindsurf) | macOS |
| [lukegeel101/skydive-vs-computer-use](https://github.com/lukegeel101/skydive-vs-computer-use) | macOS, Web |
| [lusknchars/free-dive](https://github.com/lusknchars/free-dive) | macOS, Windows, Linux |
| [lymvista/DeskDive](https://github.com/lymvista/DeskDive) | Linux, Windows, macOS |
| [lzdfc726/skylite](https://github.com/lzdfc726/skylite) | Windows |
| [lzx6133-cloud-all/dsh-skydive-win](https://github.com/lzx6133-cloud-all/dsh-skydive-win) | Windows |

### M

| Repository | Directory tags |
| --- | --- |
| [maadilfaisal/voxdeck](https://github.com/maadilfaisal/voxdeck) | Linux |
| [MadSuleiman/wingsuit](https://github.com/MadSuleiman/wingsuit) | macOS, iOS, Web |
| [mae616/skydive-chibi-tts](https://github.com/mae616/skydive-chibi-tts) | macOS |
| [mahmutconger/SenseDive](https://github.com/mahmutconger/SenseDive) | macOS |
| [makersradar/stormrider-mcp](https://github.com/makersradar/stormrider-mcp) | Windows |
| [manikanta248/nimbus-desktop-agent](https://github.com/manikanta248/nimbus-desktop-agent) | Windows |
| [ManiraM-1/spacejump](https://github.com/ManiraM-1/spacejump) | Android |
| [Manishkumarsingh41/action-android](https://github.com/Manishkumarsingh41/action-android) | Android |
| [manuelpaulo/awesome-skydive-alternatives](https://github.com/manuelpaulo/awesome-skydive-alternatives) | Web |
| [manurueda/dardo](https://github.com/manurueda/dardo) | macOS, Windows, Linux |
| [marouane53/skydive](https://github.com/marouane53/skydive) | macOS |
| [Mars-CRM-Agent/OpenSkydive](https://github.com/Mars-CRM-Agent/OpenSkydive) | macOS, Windows |
| [MarselOtska/hypernous](https://github.com/MarselOtska/hypernous) | macOS |
| [MARYCOMPLEX/OpenDive](https://github.com/MARYCOMPLEX/OpenDive) | Windows |
| [mateaix/matedive](https://github.com/mateaix/matedive) | macOS, Windows, Linux |
| [Matrix-e/skydive-voice](https://github.com/Matrix-e/skydive-voice) | Windows |
| [Mauto82/mydive](https://github.com/Mauto82/mydive) | macOS |
| [maverick-jackson/skydive-speak](https://github.com/maverick-jackson/skydive-speak) | macOS |
| [maverick-jackson/skydive-wake](https://github.com/maverick-jackson/skydive-wake) | macOS |
| [mcagil057-ui/octodive](https://github.com/mcagil057-ui/octodive) | Windows |
| [mechseiko/dsh-deep-dive](https://github.com/mechseiko/dsh-deep-dive) | Web |
| [Melinda-Mel/OpenSkydive](https://github.com/Melinda-Mel/OpenSkydive) | macOS |
| [MFaiqKhan/OpenView](https://github.com/MFaiqKhan/OpenView) | Linux, Windows |
| [mfelisberto90/FreeDive](https://github.com/mfelisberto90/FreeDive) | Windows, Linux, macOS |
| [michaelraspuzzi/paraglide](https://github.com/michaelraspuzzi/paraglide) | macOS |
| [MiG-NJU/MiniSkydive](https://github.com/MiG-NJU/MiniSkydive) | macOS, Windows, Android, Linux |
| [mikamikasuki/StreamingRUA](https://github.com/mikamikasuki/StreamingRUA) | — |
| [mikasystems/skydive-for-windows](https://github.com/mikasystems/skydive-for-windows) | Windows |
| [mikegemza/ReadAloud](https://github.com/mikegemza/ReadAloud) | macOS |
| [mikilezen/arsidesk](https://github.com/mikilezen/arsidesk) | Windows |
| [milind-soni/tiptour-macos](https://github.com/milind-soni/tiptour-macos) | macOS |
| [Mint-Security/open-kitchen](https://github.com/Mint-Security/open-kitchen) | macOS |
| [Mist-wu/phone-skydive](https://github.com/Mist-wu/phone-skydive) | macOS, iOS |
| [ml-rust/gliderun](https://github.com/ml-rust/gliderun) | macOS, Windows, Linux |
| [mmlong818/voxpilot](https://github.com/mmlong818/voxpilot) | Windows, macOS |
| [morganfreemanX/SkydiveVoiceForWindows](https://github.com/morganfreemanX/SkydiveVoiceForWindows) | Windows |
| [morningstarnasser/skydiving-windows](https://github.com/morningstarnasser/skydiving-windows) | Windows |
| [Mosi-AI/SlimSkydive](https://github.com/Mosi-AI/SlimSkydive) | macOS |
| [MoYeRanqianzhi/CyberHand](https://github.com/MoYeRanqianzhi/CyberHand) | Windows, Linux |
| [Mpayro/skydive-talk-to-me](https://github.com/Mpayro/skydive-talk-to-me) | macOS |
| [MrArun005/FriedLiver-Code](https://github.com/MrArun005/FriedLiver-Code) | macOS, Windows |
| [MSD-Main/SkyFall](https://github.com/MSD-Main/SkyFall) | Windows |
| [mtrx-labs/PhoneDex](https://github.com/mtrx-labs/PhoneDex) | Android |
| [MuhammadAashirAslam/Skyfall](https://github.com/MuhammadAashirAslam/Skyfall) | Android |
| [mumu1001ai-jpg/dsh-skydive-voice](https://github.com/mumu1001ai-jpg/dsh-skydive-voice) | Windows |
| [MuQY1818/Skydive-Robot-Use](https://github.com/MuQY1818/Skydive-Robot-Use) | macOS |
| [mutex-solutions/parachute](https://github.com/mutex-solutions/parachute) | Android, Linux |
| [mutucun/dsh-Linux-Computer-Use](https://github.com/mutucun/dsh-Linux-Computer-Use) | Linux |
| [mzyazuan12/glide](https://github.com/mzyazuan12/glide) | macOS |

### N

| Repository | Directory tags |
| --- | --- |
| [Nabab-Hub/androdive](https://github.com/Nabab-Hub/androdive) | Android |
| [nadkilani/jump-master](https://github.com/nadkilani/jump-master) | Windows |
| [nafisfaysal/OpenSkydive](https://github.com/nafisfaysal/OpenSkydive) | macOS |
| [nakasyou/skydive-niri-and-not-niri](https://github.com/nakasyou/skydive-niri-and-not-niri) | Linux |
| [nanfengy/Swoop](https://github.com/nanfengy/Swoop) | Windows |
| [Nanodiveapp/nanodive](https://github.com/Nanodiveapp/nanodive) | macOS, Windows, Linux |
| [naoyuki-labs/FlowHands](https://github.com/naoyuki-labs/FlowHands) | Windows |
| [nawalmnit/SkyPilot](https://github.com/nawalmnit/SkyPilot) | Android |
| [neel542/glide](https://github.com/neel542/glide) | macOS, Windows |
| [NeelParekh17/TuxDive](https://github.com/NeelParekh17/TuxDive) | Linux |
| [nemesismr008/JARVIS-AI-Android](https://github.com/nemesismr008/JARVIS-AI-Android) | Android |
| [Nexting-ai/open-skydive](https://github.com/Nexting-ai/open-skydive) | macOS |
| [Nexting-ai/open-skydive-bench](https://github.com/Nexting-ai/open-skydive-bench) | macOS |
| [nexu-io/opentv](https://github.com/nexu-io/opentv) | macOS, Windows |
| [nhtera/oxidive](https://github.com/nhtera/oxidive) | macOS |
| [nicatsadiqov75-source/voice-hands](https://github.com/nicatsadiqov75-source/voice-hands) | Windows |
| [nickvasilescu/open-sky](https://github.com/nickvasilescu/open-sky) | macOS |
| [NickWilde-AI/Skydive-MCP](https://github.com/NickWilde-AI/Skydive-MCP) | macOS |
| [niko0xdev/freejump](https://github.com/niko0xdev/freejump) | macOS |
| [nikships/skydive-tts](https://github.com/nikships/skydive-tts) | macOS |
| [Niraven/folio](https://github.com/Niraven/folio) | Android, macOS |
| [nishankk18/glide](https://github.com/nishankk18/glide) | macOS |
| [notef-neighbor/musedive-android](https://github.com/notef-neighbor/musedive-android) | Android |
| [notef-neighbor/musedive-iphone](https://github.com/notef-neighbor/musedive-iphone) | iOS |
| [nullarch/skydive-mcp](https://github.com/nullarch/skydive-mcp) | macOS |

### O

| Repository | Directory tags |
| --- | --- |
| [OasisAtlas/skydive-voice](https://github.com/OasisAtlas/skydive-voice) | macOS |
| [ObadaAllan2000/open-skydive-linux-local](https://github.com/ObadaAllan2000/open-skydive-linux-local) | Linux |
| [obangw/Moss-glide](https://github.com/obangw/Moss-glide) | macOS |
| [occcat/hi-skydive](https://github.com/occcat/hi-skydive) | macOS |
| [octer-ai/skydive_worker](https://github.com/octer-ai/skydive_worker) | macOS |
| [okyssta/opendive](https://github.com/okyssta/opendive) | Linux, macOS, Windows |
| [omarourrami0-droid/skypilot-android](https://github.com/omarourrami0-droid/skypilot-android) | Android |
| [omerdeb/skydive-linux](https://github.com/omerdeb/skydive-linux) | Linux |
| [onemanorbit/ozerfly](https://github.com/onemanorbit/ozerfly) | Windows, macOS, Linux |
| [onlinegill/sea-dive-mac](https://github.com/onlinegill/sea-dive-mac) | macOS |
| [OnlyTerp/TerpPilot](https://github.com/OnlyTerp/TerpPilot) | Windows, macOS |
| [oopslink/so-arm101](https://github.com/oopslink/so-arm101) | Web |
| [Open-Dev-Society/OpenSkydive](https://github.com/Open-Dev-Society/OpenSkydive) | macOS |
| [opencracken/highdive](https://github.com/opencracken/highdive) | macOS |
| [OpenGCUA/SkyBridge](https://github.com/OpenGCUA/SkyBridge) | macOS |
| [OpenSkyDrive/openskydrive](https://github.com/OpenSkyDrive/openskydrive) | macOS |
| [orailnoor/private-agent-offline](https://github.com/orailnoor/private-agent-offline) | Android |
| [OttoOps/opendyv](https://github.com/OttoOps/opendyv) | Linux, Windows, macOS |
| [owainlewis/skyfall](https://github.com/owainlewis/skyfall) | macOS |
| [ozz1ee-dev/omarchy-glide](https://github.com/ozz1ee-dev/omarchy-glide) | Linux |

### P

| Repository | Directory tags |
| --- | --- |
| [pacmen666/Freefall-Android](https://github.com/pacmen666/Freefall-Android) | Android |
| [pagebook1/seadive](https://github.com/pagebook1/seadive) | macOS |
| [PallavAg/mobile-dive](https://github.com/PallavAg/mobile-dive) | iOS |
| [PallavAg/skydive-mac-cli](https://github.com/PallavAg/skydive-mac-cli) | macOS |
| [pango07/parachute](https://github.com/pango07/parachute) | macOS |
| [PangoliDevs/Pangoli](https://github.com/PangoliDevs/Pangoli) | Android, Windows |
| [PansaLegrand/open-source-skydive](https://github.com/PansaLegrand/open-source-skydive) | Windows, macOS |
| [paraschhugani/ClapSky](https://github.com/paraschhugani/ClapSky) | macOS |
| [parthibdebnath/snowy](https://github.com/parthibdebnath/snowy) | Linux |
| [pbc1017/skydive-browser](https://github.com/pbc1017/skydive-browser) | Web |
| [PedroNascimento09/murmur](https://github.com/PedroNascimento09/murmur) | Windows |
| [pesach/Parachuting](https://github.com/pesach/Parachuting) | Windows |
| [PeterBrave/PicoDesk](https://github.com/PeterBrave/PicoDesk) | macOS |
| [pettiboy/SkyDrive](https://github.com/pettiboy/SkyDrive) | macOS, Android, iOS |
| [pf67/codex-skydive-controller](https://github.com/pf67/codex-skydive-controller) | Windows |
| [phy17/RoboSky](https://github.com/phy17/RoboSky) | — |
| [Piyusinha/open-skydive-alternative](https://github.com/Piyusinha/open-skydive-alternative) | macOS |
| [plazatm/skydive-jarvis-voice](https://github.com/plazatm/skydive-jarvis-voice) | macOS |
| [Ponyissix/kvm-agent](https://github.com/Ponyissix/kvm-agent) | macOS, Linux |
| [portpowered/Wifedive](https://github.com/portpowered/Wifedive) | Windows |
| [PP2zk/CoDirex](https://github.com/PP2zk/CoDirex) | Windows, Android |
| [ppob1/Dohmoo](https://github.com/ppob1/Dohmoo) | Windows |
| [PrabhashNandan78/winfall](https://github.com/PrabhashNandan78/winfall) | Windows |
| [Prakashmaheshwaran/OpenSkyDive](https://github.com/Prakashmaheshwaran/OpenSkyDive) | macOS |
| [Pranjal2041/FlashCUA](https://github.com/Pranjal2041/FlashCUA) | Linux, macOS |
| [pratedz/skydive-mcp](https://github.com/pratedz/skydive-mcp) | macOS |
| [Priya-Ranjan-0201/MJ](https://github.com/Priya-Ranjan-0201/MJ) | Windows |
| [priyanshusaini105/paraglide](https://github.com/priyanshusaini105/paraglide) | Linux, Windows |
| [priyanshusta/ZEHEN](https://github.com/priyanshusta/ZEHEN) | Windows |
| [programmerguys/kairos-ios](https://github.com/programmerguys/kairos-ios) | iOS |
| [promptadvisers/hover](https://github.com/promptadvisers/hover) | macOS, Windows, Linux |
| [pvasylets/DiveSky](https://github.com/pvasylets/DiveSky) | macOS |
| [PycKamil/skyfall](https://github.com/PycKamil/skyfall) | macOS |

### Q

| Repository | Directory tags |
| --- | --- |
| [q2522879285-source/side-dock](https://github.com/q2522879285-source/side-dock) | Windows |
| [qasimrazamalik-coder/seadive](https://github.com/qasimrazamalik-coder/seadive) | Linux, macOS, Windows |
| [qbicorn/skydiver](https://github.com/qbicorn/skydiver) | macOS |
| [Qingmuzhaoxia/Skydive-Speech-Windows](https://github.com/Qingmuzhaoxia/Skydive-Speech-Windows) | Windows |
| [QiuQiuCave/Humanoid-Use-Agent](https://github.com/QiuQiuCave/Humanoid-Use-Agent) | macOS, Linux, Web |
| [qwwiwi/claude-skydive](https://github.com/qwwiwi/claude-skydive) | macOS |
| [qybaihe/skyphone](https://github.com/qybaihe/skyphone) | Android |

### R

| Repository | Directory tags |
| --- | --- |
| [rafabots/DAWcrew](https://github.com/rafabots/DAWcrew) | macOS, Windows |
| [Rafiul0008/muse-reflex](https://github.com/Rafiul0008/muse-reflex) | Android |
| [rahulpurohit789/dooms-magic](https://github.com/rahulpurohit789/dooms-magic) | macOS, Windows |
| [rahulvramesh/letmedive](https://github.com/rahulvramesh/letmedive) | macOS |
| [raihankhan-rk/glide](https://github.com/raihankhan-rk/glide) | macOS |
| [rakun-droid/skydive-clone](https://github.com/rakun-droid/skydive-clone) | Linux |
| [RambleRainbow/wind-skydive](https://github.com/RambleRainbow/wind-skydive) | macOS |
| [ramgopal99/saydo](https://github.com/ramgopal99/saydo) | Windows |
| [ramitbuilds/OpenSkydive](https://github.com/ramitbuilds/OpenSkydive) | macOS, Windows, Linux |
| [randyyates/peregrine](https://github.com/randyyates/peregrine) | Linux |
| [Ranvir13/robot-hackathon](https://github.com/Ranvir13/robot-hackathon) | Web |
| [Raoof128/Vega](https://github.com/Raoof128/Vega) | iOS |
| [raul-muresan03/LinDive](https://github.com/raul-muresan03/LinDive) | Linux |
| [reactor-team/reactor-cookbook](https://github.com/reactor-team/reactor-cookbook) | macOS |
| [RealFoye/skydiving](https://github.com/RealFoye/skydiving) | macOS, Windows |
| [ReallyFloppyPenguin/UltraDive](https://github.com/ReallyFloppyPenguin/UltraDive) | Linux, Windows, macOS |
| [RealtimeAgents/awesome-skydive-agents](https://github.com/RealtimeAgents/awesome-skydive-agents) | Web |
| [RealtimeAgents/Realtime-Bench](https://github.com/RealtimeAgents/Realtime-Bench) | Web, Linux |
| [resnicdan/sayhey](https://github.com/resnicdan/sayhey) | macOS |
| [Resova137/touchdown](https://github.com/Resova137/touchdown) | Windows |
| [reterret/OpenDive](https://github.com/reterret/OpenDive) | Windows |
| [retfings/kb](https://github.com/retfings/kb) | Windows |
| [retro-labs/OpenSkydive](https://github.com/retro-labs/OpenSkydive) | macOS, Windows |
| [ribeck18/omadive](https://github.com/ribeck18/omadive) | Linux |
| [Rikinshah787/open-skydive](https://github.com/Rikinshah787/open-skydive) | macOS |
| [RJ-14/chute](https://github.com/RJ-14/chute) | Windows, macOS, Linux |
| [Roboparty/skydive-RUA](https://github.com/Roboparty/skydive-RUA) | — |
| [RoboXYZ/Solved-Dive](https://github.com/RoboXYZ/Solved-Dive) | Linux, Web |
| [Rocky77JHxu/awesome-skydive](https://github.com/Rocky77JHxu/awesome-skydive) | Web |
| [rohan-patnaik/Yoke](https://github.com/rohan-patnaik/Yoke) | Linux |
| [rohitsinghcoder/joyride](https://github.com/rohitsinghcoder/joyride) | Android |
| [roomkit-live/roomkit-oskv](https://github.com/roomkit-live/roomkit-oskv) | macOS, Linux, Windows |
| [rootfs/stoop](https://github.com/rootfs/stoop) | macOS |
| [royprateek88-hash/hallflame](https://github.com/royprateek88-hash/hallflame) | Windows |
| [rpaszekdev/opendive](https://github.com/rpaszekdev/opendive) | macOS |
| [rrs301/hark](https://github.com/rrs301/hark) | macOS |
| [ruanbarroso/barroso-pilot](https://github.com/ruanbarroso/barroso-pilot) | Linux |
| [rudranaresh0201/midair](https://github.com/rudranaresh0201/midair) | Linux |
| [RyanHouchin/parachores](https://github.com/RyanHouchin/parachores) | macOS |
| [ryanrahman27/dex](https://github.com/ryanrahman27/dex) | Linux, macOS, Windows |
| [RYOITABASHI/contralto](https://github.com/RYOITABASHI/contralto) | Android |
| [rz-choongy/backstep](https://github.com/rz-choongy/backstep) | macOS, Windows |

### S

| Repository | Directory tags |
| --- | --- |
| [saadkamal/opensky](https://github.com/saadkamal/opensky) | macOS, Windows, Linux |
| [sacha9214/claudio](https://github.com/sacha9214/claudio) | macOS, Windows |
| [sachincvn/wisp](https://github.com/sachincvn/wisp) | Android |
| [sahilmahendrakar/opendive](https://github.com/sahilmahendrakar/opendive) | macOS |
| [salahtarek404/skydive-andriod](https://github.com/salahtarek404/skydive-andriod) | Android |
| [salluyt38-arch/waveguard](https://github.com/salluyt38-arch/waveguard) | Android |
| [SaltAdamW/LiveOS-Bench](https://github.com/SaltAdamW/LiveOS-Bench) | macOS |
| [Samad126/veilrig](https://github.com/Samad126/veilrig) | Linux, Windows, macOS |
| [sameergdogg/wingsuit](https://github.com/sameergdogg/wingsuit) | macOS |
| [sameersidd64/windive](https://github.com/sameersidd64/windive) | Windows |
| [Samraaj/Pocketdive](https://github.com/Samraaj/Pocketdive) | iOS, macOS, Web |
| [SanthoshkumarSampathkumar/petaldesk](https://github.com/SanthoshkumarSampathkumar/petaldesk) | Windows |
| [sayinkoAI/Tandem](https://github.com/sayinkoAI/Tandem) | macOS |
| [SchallyHsu/agents-hand](https://github.com/SchallyHsu/agents-hand) | Windows |
| [ScholarReed/SayGo](https://github.com/ScholarReed/SayGo) | macOS |
| [Sdefendre/tandem](https://github.com/Sdefendre/tandem) | macOS |
| [SelinLee/tokcat](https://github.com/SelinLee/tokcat) | macOS |
| [sfliucug-tech/Skydive-GripDeck](https://github.com/sfliucug-tech/Skydive-GripDeck) | Web, macOS |
| [Sh1fuIs/urPal](https://github.com/Sh1fuIs/urPal) | Windows |
| [Shankaraa/mickey](https://github.com/Shankaraa/mickey) | Windows, Linux |
| [Shellingfordh/skyiphone](https://github.com/Shellingfordh/skyiphone) | iOS, macOS |
| [ShengqianChen/Skydive-Humanoid](https://github.com/ShengqianChen/Skydive-Humanoid) | Web |
| [shenwz1986/skyuse-win](https://github.com/shenwz1986/skyuse-win) | Windows |
| [shifatmasud/starfall-agent](https://github.com/shifatmasud/starfall-agent) | Android, Web |
| [shivamkamal3379/Drift](https://github.com/shivamkamal3379/Drift) | Windows |
| [shivatmax/hey-mint](https://github.com/shivatmax/hey-mint) | macOS |
| [shiweis/divekey](https://github.com/shiweis/divekey) | macOS |
| [shrayashkale/shikimori-agent](https://github.com/shrayashkale/shikimori-agent) | Android |
| [ShreyashDarade/jarvis](https://github.com/ShreyashDarade/jarvis) | Windows |
| [shreyvaughn/osmodive](https://github.com/shreyvaughn/osmodive) | macOS, Windows |
| [shroominic/open-glasses](https://github.com/shroominic/open-glasses) | macOS |
| [shubs-d/Freefall](https://github.com/shubs-d/Freefall) | Linux, Windows |
| [shuimo07/muse-dive](https://github.com/shuimo07/muse-dive) | Linux |
| [Shuraim08/spidey](https://github.com/Shuraim08/spidey) | Linux |
| [SiddharthDevmurari/Jonathan](https://github.com/SiddharthDevmurari/Jonathan) | Windows |
| [Siim/superdive](https://github.com/Siim/superdive) | macOS |
| [silasnetwin/OpenDive](https://github.com/silasnetwin/OpenDive) | Windows |
| [SimonSchubert/omalauncher](https://github.com/SimonSchubert/omalauncher) | Android |
| [SimonTao0831/Skydive-CARLA](https://github.com/SimonTao0831/Skydive-CARLA) | macOS, Linux |
| [simplexai-labs/linger-skydive](https://github.com/simplexai-labs/linger-skydive) | macOS, Windows |
| [sinabahram/nvda-skydive-bridge](https://github.com/sinabahram/nvda-skydive-bridge) | Windows |
| [sivasaiboggu/SkyGlide](https://github.com/sivasaiboggu/SkyGlide) | Windows, Android |
| [skydivelight/SkydiveLight](https://github.com/skydivelight/SkydiveLight) | Windows, macOS, Linux |
| [skygazehq/skygaze](https://github.com/skygazehq/skygaze) | Web |
| [sleep2agi/Awesome-SkyDive](https://github.com/sleep2agi/Awesome-SkyDive) | Web |
| [Slldyd2077/LumaDesk](https://github.com/Slldyd2077/LumaDesk) | macOS, Windows |
| [Small-tailqwq/HemoQuota](https://github.com/Small-tailqwq/HemoQuota) | Windows |
| [smetak13/omadive](https://github.com/smetak13/omadive) | Linux |
| [Snake-Konginchrist/kikawisp](https://github.com/Snake-Konginchrist/kikawisp) | macOS, Windows, Linux |
| [sogoodayo/MiniSkydive-DeepSeek](https://github.com/sogoodayo/MiniSkydive-DeepSeek) | macOS, Windows, Linux |
| [sonukumar-87/Cloudy](https://github.com/sonukumar-87/Cloudy) | macOS, Windows, Linux |
| [sounfury/HeySky](https://github.com/sounfury/HeySky) | Windows |
| [sourabhsinha396/opendive](https://github.com/sourabhsinha396/opendive) | Windows, macOS |
| [Souravdey777/notchling](https://github.com/Souravdey777/notchling) | macOS |
| [sreedharsreeram/skydive-remote-control](https://github.com/sreedharsreeram/skydive-remote-control) | macOS, iOS, Web |
| [SSS-Sunshine/QwenDive](https://github.com/SSS-Sunshine/QwenDive) | Windows |
| [StarLight1212/open-skydive-mobile](https://github.com/StarLight1212/open-skydive-mobile) | Android, Web |
| [Starwaves1/stardive](https://github.com/Starwaves1/stardive) | macOS |
| [Steelman-Labs/open-skydive](https://github.com/Steelman-Labs/open-skydive) | macOS |
| [stephenprasetyachrismawan/open-dive](https://github.com/stephenprasetyachrismawan/open-dive) | Windows |
| [stitchcc626/skydive-zh](https://github.com/stitchcc626/skydive-zh) | iOS |
| [StoneHub/altimeter](https://github.com/StoneHub/altimeter) | macOS |
| [StopBanning/wilco](https://github.com/StopBanning/wilco) | macOS, Windows |
| [subindesign/opendive](https://github.com/subindesign/opendive) | macOS, Windows, Linux |
| [SubliminalCoding/skydive-voice-bridge](https://github.com/SubliminalCoding/skydive-voice-bridge) | macOS |
| [sumitttt4/openskydive](https://github.com/sumitttt4/openskydive) | Windows |
| [superlc/dsh-plugin-skybridge](https://github.com/superlc/dsh-plugin-skybridge) | macOS |
| [supunsandeepa97/updraft](https://github.com/supunsandeepa97/updraft) | Windows |
| [SWAlbert-0/LiteSkydive](https://github.com/SWAlbert-0/LiteSkydive) | Windows |
| [swastikswarn/glide](https://github.com/swastikswarn/glide) | macOS, Windows |
| [swimchicken777/Freefall-for-Windows-GPU-edition-](https://github.com/swimchicken777/Freefall-for-Windows-GPU-edition-) | Windows |
| [synsis/StreamRUA](https://github.com/synsis/StreamRUA) | — |
| [Szewowsky/Hyperglide](https://github.com/Szewowsky/Hyperglide) | macOS |

### T

| Repository | Directory tags |
| --- | --- |
| [tanktangmold/typefly-desk](https://github.com/tanktangmold/typefly-desk) | macOS, Windows |
| [tanveerhashmi947-cmyk/opendive](https://github.com/tanveerhashmi947-cmyk/opendive) | Android |
| [tasirm/zero](https://github.com/tasirm/zero) | Windows |
| [techgptoffical/ITACHI](https://github.com/techgptoffical/ITACHI) | Windows |
| [techkwon/skydive-win-cli](https://github.com/techkwon/skydive-win-cli) | Windows |
| [techman44/dive-deck-mac](https://github.com/techman44/dive-deck-mac) | macOS |
| [tejakarthik657/jarvis](https://github.com/tejakarthik657/jarvis) | Windows, Android |
| [TempReposBN/DiveSpeak](https://github.com/TempReposBN/DiveSpeak) | macOS |
| [Tenkris/divezap](https://github.com/Tenkris/divezap) | macOS |
| [tensology/decisionsai](https://github.com/tensology/decisionsai) | macOS |
| [terencela/spacedive](https://github.com/terencela/spacedive) | macOS |
| [the-ternellius/OpenPeeP](https://github.com/the-ternellius/OpenPeeP) | macOS |
| [the6amboy-tech/butterfly](https://github.com/the6amboy-tech/butterfly) | macOS, Windows, Linux |
| [TheCodingWizard1/skydive-voice-reader](https://github.com/TheCodingWizard1/skydive-voice-reader) | Windows |
| [TheCromazone/claude-skydive](https://github.com/TheCromazone/claude-skydive) | macOS |
| [thepono1/Skybridge](https://github.com/thepono1/Skybridge) | macOS, iOS, Web |
| [ThinkFlowLab/openSkydive](https://github.com/ThinkFlowLab/openSkydive) | macOS, Windows, Linux |
| [thinkseek/ummInfer](https://github.com/thinkseek/ummInfer) | Web |
| [Threadm-ind/waymoth](https://github.com/Threadm-ind/waymoth) | Linux |
| [TianyuCodings/NanoSkydive](https://github.com/TianyuCodings/NanoSkydive) | macOS, Linux |
| [tic-top/windive](https://github.com/tic-top/windive) | Windows, macOS |
| [tofu-zyc/dsh-plugin-realtime-agent](https://github.com/tofu-zyc/dsh-plugin-realtime-agent) | Windows |
| [tombemol/lowfly](https://github.com/tombemol/lowfly) | Windows |
| [tongmd/multiDrive](https://github.com/tongmd/multiDrive) | Android |
| [tony-sha/opendive](https://github.com/tony-sha/opendive) | macOS |
| [toolod-glitch/freefall_mac](https://github.com/toolod-glitch/freefall_mac) | macOS |
| [torreyleonard/starkmode](https://github.com/torreyleonard/starkmode) | macOS, iOS |
| [ToxicPine/waterfall](https://github.com/ToxicPine/waterfall) | Linux |
| [TryWani/trywani](https://github.com/TryWani/trywani) | Android |
| [tuzengji/Phone2Skydive](https://github.com/tuzengji/Phone2Skydive) | iOS, macOS |
| [twu3202/SkyWiggle](https://github.com/twu3202/SkyWiggle) | Windows, macOS |
| [TylerRamos/halo-jump](https://github.com/TylerRamos/halo-jump) | macOS |

### U

| Repository | Directory tags |
| --- | --- |
| [UllrAI/OpenSkydive](https://github.com/UllrAI/OpenSkydive) | macOS |
| [universalking66/Skydiver](https://github.com/universalking66/Skydiver) | macOS |
| [usmansharjeel619/poltermouse](https://github.com/usmansharjeel619/poltermouse) | Windows, Linux |

### V

| Repository | Directory tags |
| --- | --- |
| [vaibhav4046/bluemoon](https://github.com/vaibhav4046/bluemoon) | Windows |
| [Valen-Team/open-skydive](https://github.com/Valen-Team/open-skydive) | macOS, Windows, Linux |
| [valenciana-nc/OpenDive](https://github.com/valenciana-nc/OpenDive) | Windows |
| [valyriancipher/OpenDive](https://github.com/valyriancipher/OpenDive) | Windows, macOS, Linux |
| [VanshdeepSi/Airfall](https://github.com/VanshdeepSi/Airfall) | Windows |
| [vanshsharma69/ronnie](https://github.com/vanshsharma69/ronnie) | Windows |
| [vardan9674/Diva-opensource](https://github.com/vardan9674/Diva-opensource) | Android |
| [velofy/fastdive](https://github.com/velofy/fastdive) | macOS |
| [venkatasaichadalavada/asku-pilot](https://github.com/venkatasaichadalavada/asku-pilot) | macOS, Windows |
| [Verisw/dsh-skydive](https://github.com/Verisw/dsh-skydive) | macOS |
| [vicfei/Skydive](https://github.com/vicfei/Skydive) | Linux, Web |
| [vigneshn-codes/deskpilot](https://github.com/vigneshn-codes/deskpilot) | macOS |
| [virtualvisionlabs/chatgpt-skydive-status](https://github.com/virtualvisionlabs/chatgpt-skydive-status) | Windows |
| [virtualvisionlabs/pontson-chatgpt-skydive-audio](https://github.com/virtualvisionlabs/pontson-chatgpt-skydive-audio) | Windows |
| [VishalRaut2106/mitra](https://github.com/VishalRaut2106/mitra) | Windows, macOS |
| [VitaDynamics/vbot-vpp-studio](https://github.com/VitaDynamics/vbot-vpp-studio) | Web, macOS, Windows |
| [voice-cursor/open-voice-cursor](https://github.com/voice-cursor/open-voice-cursor) | macOS |
| [voyager67/freefall-windows](https://github.com/voyager67/freefall-windows) | Windows |
| [Vrbx84/phone-agent-app](https://github.com/Vrbx84/phone-agent-app) | Android |
| [vynoriq/showme](https://github.com/vynoriq/showme) | Windows, macOS |

### W

| Repository | Directory tags |
| --- | --- |
| [wafleaidev/DroidDive](https://github.com/wafleaidev/DroidDive) | Android |
| [walidboulanouar/freefall](https://github.com/walidboulanouar/freefall) | macOS, Windows, Linux |
| [WAMAWAMA/scaledive](https://github.com/WAMAWAMA/scaledive) | Windows |
| [wangmiaozero/pi-harness](https://github.com/wangmiaozero/pi-harness) | macOS, Windows, Linux |
| [Wangnov/skydive-cli](https://github.com/Wangnov/skydive-cli) | macOS, Windows |
| [wangyuxinwhy/skydive-cli](https://github.com/wangyuxinwhy/skydive-cli) | macOS |
| [wangzan101/Mika](https://github.com/wangzan101/Mika) | Android |
| [Wanli-Lee/awesome-skydive](https://github.com/Wanli-Lee/awesome-skydive) | Web |
| [waple0820/skydive-game-bench](https://github.com/waple0820/skydive-game-bench) | Web |
| [way-adventurer/Way4Skydive](https://github.com/way-adventurer/Way4Skydive) | Android |
| [wdzhwsh4067/woodox](https://github.com/wdzhwsh4067/woodox) | macOS |
| [web-casa/divemakeup](https://github.com/web-casa/divemakeup) | Windows, macOS, Linux |
| [web3wikis/overshoulder](https://github.com/web3wikis/overshoulder) | Web |
| [web3wikis/tapdive](https://github.com/web3wikis/tapdive) | Android |
| [webmatze/omadive](https://github.com/webmatze/omadive) | Linux |
| [weishuyue/SkydiveKit](https://github.com/weishuyue/SkydiveKit) | Windows, macOS |
| [weizhiyi777/AI_Robot](https://github.com/weizhiyi777/AI_Robot) | — |
| [wellkilo/awesome-skydive-workflows](https://github.com/wellkilo/awesome-skydive-workflows) | Web |
| [wenfengwang/opendive](https://github.com/wenfengwang/opendive) | macOS |
| [wenshaoa/skydive-read-aloud](https://github.com/wenshaoa/skydive-read-aloud) | Windows |
| [Whfkl/skydive-setup-helper](https://github.com/Whfkl/skydive-setup-helper) | Windows |
| [whitesmell/KiteDive](https://github.com/whitesmell/KiteDive) | macOS |
| [Whom001x/Skydive-Android](https://github.com/Whom001x/Skydive-Android) | Android |
| [wind127/DiveBench](https://github.com/wind127/DiveBench) | Web |
| [wjayesh/skywake](https://github.com/wjayesh/skywake) | macOS |
| [wlslh/MiniSkydive-FastControl](https://github.com/wlslh/MiniSkydive-FastControl) | Windows |
| [wr-web/openskydive](https://github.com/wr-web/openskydive) | Windows, macOS, Linux |
| [wrong-nebula/glide](https://github.com/wrong-nebula/glide) | macOS, iOS, Web |
| [WSL043/dsh-codex-subscription](https://github.com/WSL043/dsh-codex-subscription) | macOS, Windows |
| [wuula/sideray](https://github.com/wuula/sideray) | macOS |
| [wwsm22-tech/SkydiveCall](https://github.com/wwsm22-tech/SkydiveCall) | Windows |
| [wznyun/skydive-ios](https://github.com/wznyun/skydive-ios) | iOS |

### X

| Repository | Directory tags |
| --- | --- |
| [X-T-E-R/kiki-dive](https://github.com/X-T-E-R/kiki-dive) | Windows, macOS, Linux |
| [x3r081/antigravity-computer-use](https://github.com/x3r081/antigravity-computer-use) | Windows, macOS, Linux |
| [xandertaylorx/tandem](https://github.com/xandertaylorx/tandem) | macOS |
| [xfey/skydive-skills](https://github.com/xfey/skydive-skills) | Web |
| [xiaoba-dev/kitedesk](https://github.com/xiaoba-dev/kitedesk) | macOS |
| [xiaobao933/skydive-doctor](https://github.com/xiaobao933/skydive-doctor) | Windows |
| [xuc225404-cell/SkydiveSpeechWindows](https://github.com/xuc225404-cell/SkydiveSpeechWindows) | Windows |
| [XuhuaX/Mindive](https://github.com/XuhuaX/Mindive) | Web |
| [xy-byt/joyride-2.0](https://github.com/xy-byt/joyride-2.0) | Android |

### Y

| Repository | Directory tags |
| --- | --- |
| [YahyaHammoudeh0/righthand](https://github.com/YahyaHammoudeh0/righthand) | macOS |
| [Yajur-Veda/agastya](https://github.com/Yajur-Veda/agastya) | macOS |
| [Yangheyu123/ProSkydive](https://github.com/Yangheyu123/ProSkydive) | Windows, macOS, Linux |
| [yanglichuan/agy-skydive](https://github.com/yanglichuan/agy-skydive) | macOS |
| [Yanhu007/open-skydive](https://github.com/Yanhu007/open-skydive) | Windows, macOS |
| [ybblab/Droidance](https://github.com/ybblab/Droidance) | Android |
| [yiss/parachute](https://github.com/yiss/parachute) | macOS |
| [yiyiSmallti/Kotodama](https://github.com/yiyiSmallti/Kotodama) | macOS, Windows, Linux |
| [YIZ006/MiniSkydive-support-VN](https://github.com/YIZ006/MiniSkydive-support-VN) | Windows |
| [yoni2528/george](https://github.com/yoni2528/george) | macOS, Windows, Android, iOS, Web |
| [YORROY123/ai-os](https://github.com/YORROY123/ai-os) | Windows |
| [yozeg/skydive-focus-trail](https://github.com/yozeg/skydive-focus-trail) | macOS |
| [YrFnS/offhand](https://github.com/YrFnS/offhand) | Windows, Linux |
| [yuansw741/skydive-smart-glasses-tutor](https://github.com/yuansw741/skydive-smart-glasses-tutor) | macOS, Web |
| [Yusuf-Yonturk/skytux](https://github.com/Yusuf-Yonturk/skytux) | Linux |
| [yuwenGueen/clouddive](https://github.com/yuwenGueen/clouddive) | Linux, Web |
| [YuyanYYt/AirCue](https://github.com/YuyanYYt/AirCue) | macOS, Android |
| [yzc090718-eng/SkyPhone-CN](https://github.com/yzc090718-eng/SkyPhone-CN) | iOS |

### Z

| Repository | Directory tags |
| --- | --- |
| [Z5GIT/joyride](https://github.com/Z5GIT/joyride) | Android |
| [zaharenok/jevski](https://github.com/zaharenok/jevski) | Web |
| [zaiqltd/skydive-mcp](https://github.com/zaiqltd/skydive-mcp) | macOS |
| [zakky8/deskhawk](https://github.com/zakky8/deskhawk) | Windows, macOS, Linux |
| [ZeroSkere/orbiter](https://github.com/ZeroSkere/orbiter) | Windows |
| [ZeroTheGOAT/zero-dive](https://github.com/ZeroTheGOAT/zero-dive) | Windows, macOS |
| [Zgh332358/OpenCUA](https://github.com/Zgh332358/OpenCUA) | Windows |
| [zhangst0413/MircoSkydive](https://github.com/zhangst0413/MircoSkydive) | Windows |
| [ZHEN729/dsh-skydive-voice](https://github.com/ZHEN729/dsh-skydive-voice) | macOS |
| [zhikkz/ios-dive](https://github.com/zhikkz/ios-dive) | iOS |
| [zhouzichun0315/skydive-handoff](https://github.com/zhouzichun0315/skydive-handoff) | macOS |
| [zicojiao/opendive](https://github.com/zicojiao/opendive) | macOS |
| [Zihan-Zoe/PhysWall-Bench](https://github.com/Zihan-Zoe/PhysWall-Bench) | Web |
| [ziyu-agile/dsh-plugin-skydive-launcher](https://github.com/ziyu-agile/dsh-plugin-skydive-launcher) | macOS |
| [zkcpku/OpenWebSkydive](https://github.com/zkcpku/OpenWebSkydive) | Web, macOS, Linux, Windows |
| [zoefix/agent-speed](https://github.com/zoefix/agent-speed) | Windows |
| [zzm1234560621-prog/skydive-ds](https://github.com/zzm1234560621-prog/skydive-ds) | Windows, Linux, macOS |
| [zzy35150310/SkyFree](https://github.com/zzy35150310/SkyFree) | macOS, Android |
| [zzzeal2026/SkyRise](https://github.com/zzzeal2026/SkyRise) | Windows |
