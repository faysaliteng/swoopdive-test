'use strict';
// A whole answer is required. Never turn a prefix, a partial stream or a
// group of lines into live input. Use the same typed game compiler as MCP.
const {compileIntent}=require('./game-reflex');

const MOTION_LINES = [
  'Only for a foreground practice game the user asks you to play, inspect the current picture. If you have no picture, write look first.',
  'To measure motion without input, give only the board rectangle, for example motion observe 30 55 350 235. This reports seven observations. Look again before acting.',
  'For movement, answer with just one line. This example catches three similar incoming disks with a cyan paddle.',
  'motion catch-x 30 55 350 235 motion cyan group',
  'Give the mode, left top right bottom of the visible playing area and target color. Use red orange gold yellow green cyan blue purple pink, or motion for a compact moving texture.',
  'follow moves the pointer without clicking. tap clicks once and needs an explicit target color. For catch-x, catch-y, dodge-x, dodge-y or jump, add the unique player color. x moves horizontally and y vertically. Add group only for similar incoming objects in catch or dodge.',
  'The local controller acts for up to 8 seconds by default. Optionally end with a duration like 3500ms, from 200ms to 30000ms. Write motion status to see a measurement, motion stop to stop. A successful command is not proof of winning.'
].join('\n');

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
module.exports={MOTION_LINES,readMotion,pictureId,motionStep};
