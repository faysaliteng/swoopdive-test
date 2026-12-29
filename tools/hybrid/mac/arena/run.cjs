'use strict';
const path=require('node:path');
const {runRange,modes}=require('../../../../app/lib/motion-range');
const [binary,selected,level='1',seed='21478',ms='10000',lead='4',option='']=process.argv.slice(2);
if(!binary||!selected||!['','--incoming','--pattern','--pattern-incoming'].includes(option))throw Error('Provide the private local Range executable, mode, difficulty, seed, duration in ms and lead in ms.');
const file=path.resolve(binary);
(async()=>{
  for(const mode of selected==='all'?modes:selected.split(',')) {
    const row=await runRange({file,mode,pattern:option==='--pattern'||option==='--pattern-incoming',incoming:option==='--incoming'||option==='--pattern-incoming',level:Number(level),seed:Number(seed),ms:Number(ms),leadMs:Number(lead)});
    console.log(JSON.stringify(row));
    if(!row.ok||row.stale||row.expired||!row.released)process.exitCode=1;
  }
})().catch(err=>{console.error(err.message);process.exitCode=1;});
