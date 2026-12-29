'use strict';
// A whole answer is required. Never turn a prefix, a partial stream or a
// group of lines into live input. Use the same typed game compiler as MCP.
const {compileIntent}=require('./game-reflex');

// Do not give the model invented screen coordinates. Smaller models can
// repeat a valid-looking worked example even when the picture is different.
function motionGrammar(board='LEFT TOP RIGHT BOTTOM'){
  return [
    'Select ONE line. Substitute the target color for TARGET and the player color for PLAYER. Omit optional words completely when unused.',
    ...['follow','tap','catch-x','catch-y','dodge-x','dodge-y','jump'].map(mode=>
      'motion '+mode+' '+board+' TARGET'+(mode==='follow'||mode==='tap'?'':' PLAYER')),
    'follow means pointer tracking. tap clicks once. catch intercepts, dodge avoids and jump uses Space. A horizontal paddle uses -x. A vertical paddle uses -y.',
    'For several matching incoming targets append the word group at the very end of a catch or dodge line. Omit group for a single target.',
    'Use red orange gold yellow green cyan blue purple pink. Use motion as TARGET for a moving texture without a distinct color, except for tap.'
  ].join('\n');
}
const MOTION_LINES = [
  'For an authorized foreground practice game only. If you have no picture, write look first.',
  'Replace LEFT TOP RIGHT BOTTOM with the four integer coordinates of the visible playing area in the current picture.',
  'For seven observations without input use motion observe LEFT TOP RIGHT BOTTOM. Look again before acting.',
  motionGrammar(),
  'A command runs up to 8 seconds by default. An optional final duration in ms must be 200–30000 followed by ms without a space. Use motion status for live measurements or motion stop to stop. Verify outcomes visually.'
].join('\n');

// An application with a fixed, authorized playfield can provide complete
// commands instead of blanks for a smaller model to fill. Every entry
// passes the same parser as the eventual reply. This does not grant input.
function motionMenu(area,targets,player) {
  if(!Array.isArray(area)||area.length!==4||!area.every(Number.isSafeInteger)||
     !Array.isArray(targets)||targets.length<1||targets.length>3||
     new Set(targets).size!==targets.length||
     [...targets,player].some(t=>typeof t!=='string'||!/^[a-z]{3,8}$/.test(t)))
    throw Error('Invalid motion menu');
  const list=[];
  for(const mode of ['follow','tap','catch-x','catch-y','dodge-x','dodge-y','jump']){
    const pointer=mode==='follow'||mode==='tap';
    for(const target of targets){
      if(mode==='tap'&&target==='motion')continue;
      const base='motion '+mode+' '+area.join(' ')+' '+target+(pointer?'':' '+player);
      list.push(base);
      if(!pointer&&mode!=='jump')list.push(base+' group');
    }
  }
  if(list.some(s=>!readMotion(s)))throw Error('Invalid motion menu');
  return list;
}

function readMotion(text) {
  if(typeof text!=='string'||text.length>140)return null;
  const line=text.trim().toLowerCase();
  if(/[\r\n]/.test(line))return null;
  if(line==='motion status'||line==='motion stop')
    return {action:'react',when:'program',[line==='motion stop'?'off':'goes']:true};
  const fields=line.split(/[ \t]+/);
  if(fields.shift()!=='motion')return null;
  const duration=/^(\d{3,5})ms$/.exec(fields.at(-1));
  if(duration)fields.pop();
  const group=fields.at(-1)==='group';
  if(group)fields.pop();
  const survey=fields[0]==='observe';
  if(survey ? fields.length!==5||group||duration : fields.length!==6&&fields.length!==7)return null;
  const [mode,...args]=fields;
  const coords=args.slice(0,4);
  if(!coords.every(c=>/^(?:0|[1-9]\d{0,6})$/.test(c)))return null;
  const intent=survey?{mode,area:coords.map(Number)}:{mode,area:coords.map(Number),target:args[4],...(args[5]?{player:args[5]}:{}),...(group?{incoming:true}:{})};
  const ms=survey?1000:duration?+duration[1]:8000;
  try { compileIntent(intent,ms); } catch {return null;}
  return {action:'react',when:'program',intent,ms};
}

function pictureId(tools,pic) {
  if(!tools.motion || !pic?.data)return null;
  const v=tools.view?.();
  return Number.isSafeInteger(v?.frameId) && v.frameId>0 && v.jpeg===pic.data ? v.frameId : null;
}

function motionStep(message,reader,{sees,tools,photo,canceled}) {
  if(canceled || message.motionComplete===false || !tools.motion || !sees || !reader.motionLine || reader.steps.length ||
      reader.end || reader.wild || message.calls?.length ||
      !['stop','end_turn','completed','stop_sequence'].includes(message.stop))return null;
  const goal=readMotion(message.text);
  if(!goal)return null;
  if(goal.intent && (!photo || tools.view?.()?.frameId!==photo))return null;
  return goal;
}
module.exports={MOTION_LINES,motionMenu,readMotion,pictureId,motionStep};
