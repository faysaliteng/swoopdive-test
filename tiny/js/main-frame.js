'use strict';
// Bind the trusted, top-level settings document to one specific native window.
// A renderer's URL or a caller-supplied top-frame flag alone is insufficient.
const settings=/^(?:ui:\/\/localhost|http:\/\/ui\.localhost)\/app\/ui\/index\.html(?:[?#][^\r\n]*)?$/;
function fromPage(contents,message){
  if(!contents?.mainFrame||typeof message?.url!=='string'||!settings.test(message.url)||
     !settings.test(contents.getURL())||!contents.frameKey||
     contents.frameKey!==message.frameKey)return {url:message?.url||''};
  contents.mainFrame.url=message.url;
  return contents.mainFrame;
}
function forkKind(name){
  if(name==='talk-worker.js')return 'mouth';
  if(name==='voice-worker.js')return 'ears';
  if(name==='vision-worker.js')return 'vision';
  throw Error('Unsupported native worker');
}
module.exports={fromPage,forkKind};
