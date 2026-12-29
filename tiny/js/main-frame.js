'use strict';
// Bind the top-level settings and floating documents to their own native
// windows. The bar's frame can never stand in for the settings document.
// A renderer's URL or a caller-supplied top-frame flag alone is insufficient.
const localPage=/^(?:ui:\/\/localhost|http:\/\/ui\.localhost)\/app\/ui\/(index|box)\.html(?:[?#][^\r\n]*)?$/;
function fromPage(contents,message){
  const page=typeof message?.url==='string' && localPage.exec(message.url);
  if(!contents?.mainFrame||!page||page[1]!==localPage.exec(contents.getURL())?.[1]||!contents.frameKey||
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
