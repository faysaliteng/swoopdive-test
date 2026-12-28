'use strict';
// Only the opt-in Windows diagnostic command enters here. Load the packaged
// motion renderer with no bridge to the host, network, devices or desktop.
const {app,BrowserWindow,session}=require('electron');
const fs=require('node:fs'),path=require('node:path');
const profile=fs.mkdtempSync(path.join(app.getPath('temp'),'Glint-window-check-'));
app.setPath('userData',profile);
app.setPath('sessionData',profile);
app.setPath('crashDumps',profile);
let win;
setTimeout(()=>app.exit(42),25000);
app.whenReady().then(async()=>{
  const isolated=session.fromPartition('glint-local-check');
  isolated.setPermissionRequestHandler((_wc,_p,reply)=>reply(false));
  isolated.setPermissionCheckHandler(()=>false);
  isolated.setDisplayMediaRequestHandler((_req,reply)=>reply({}));
  isolated.webRequest.onBeforeRequest({urls:['http://*/*','https://*/*','ws://*/*','wss://*/*']},(_req,reply)=>reply({cancel:true}));
  win=new BrowserWindow({width:960,height:760,show:false,autoHideMenuBar:true,
    webPreferences:{session:isolated,sandbox:true,nodeIntegration:false,contextIsolation:true}});
  win.webContents.setWindowOpenHandler(()=>({action:'deny'}));
  win.webContents.on('will-navigate',e=>e.preventDefault());
  win.on('closed',()=>app.exit(43));
  win.webContents.on('render-process-gone',()=>app.exit(44));
  win.webContents.on('page-title-updated',(_,title)=>{
    if(title==='Glint practice failed') app.exit(45);
    if(title==='Glint practice passed') app.exit(0);
  });
  await win.loadFile(path.join(__dirname,'window-check.html'));
  win.show();
}).catch(()=>app.exit(46));
