const {app, BrowserWindow, Menu, session, dialog, screen, Tray, nativeImage, ipcMain} = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const {version:VERSION} = require('./package.json');
const mountFloating = require('./floating-renderer.cjs');

// Internationalization for native menus
const menuI18n = {
  zh: {
    appTitle: '上班鼓励器',
    floatingAlwaysTop: '悬浮窗始终置顶',
    alwaysTop: '始终置顶',
    returnToFull: '返回完整窗口',
    enterFloating: '进入悬浮窗',
    floatingStyle: '悬浮窗样式',
    capsule: '极简胶囊',
    transparent: '透明悬字',
    ring: '倒计时圆环',
    floatingTheme: '悬浮窗主题',
    followMain: '跟随主窗口',
    themeGlass: '玻璃',
    themeWidgets: '小组件',
    themeZhimo: '纸墨',
    themePixel: '像素',
    themeCyber: '赛博朋克',
    themeY2k: '千禧',
    themeClay: '黏土',
    themeLcd: '液晶',
    settings: '设置',
    opacity: '窗口透明度',
    hideToTray: '收起到托盘',
    closeToTray: '关闭窗口时收起到托盘',
    zoomIn: '放大',
    zoomOut: '缩小',
    resetZoom: '恢复原始大小',
    minimize: '最小化',
    quit: '退出',
    window: '窗口',
    help: '帮助',
    about: '关于上班鼓励器',
    aboutTitle: '关于上班鼓励器',
    aboutDetail: '实时收入估算 · 下班倒计时 · 悬浮窗 · 托盘与透明度\n\n按住窗口顶部或卡片外的空白处可移动窗口；悬浮窗按住即可拖动，右键或按 Esc 返回完整窗口。\n工资与作息数据仅保存在本机当前 Windows 账户，收入仅为估算。\n\n桌面交互参考 WizzenH/xindong（MIT）。\n保存位置：',
    ok: '知道了',
    showWindow: '显示窗口',
  },
  en: {
    appTitle: 'Work Cheer',
    floatingAlwaysTop: 'Widget Always on Top',
    alwaysTop: 'Always on Top',
    returnToFull: 'Return to Full Window',
    enterFloating: 'Enter Floating Widget',
    floatingStyle: 'Widget Style',
    capsule: 'Minimal Capsule',
    transparent: 'Transparent Text',
    ring: 'Countdown Ring',
    floatingTheme: 'Widget Theme',
    followMain: 'Follow Main Window',
    themeGlass: 'Glass',
    themeWidgets: 'Widgets',
    themeZhimo: 'Paper & Ink',
    themePixel: 'Pixel',
    themeCyber: 'Cyberpunk',
    themeY2k: 'Y2K',
    themeClay: 'Clay',
    themeLcd: 'LCD',
    settings: 'Settings',
    opacity: 'Window Opacity',
    hideToTray: 'Hide to Tray',
    closeToTray: 'Hide to Tray on Close',
    zoomIn: 'Zoom In',
    zoomOut: 'Zoom Out',
    resetZoom: 'Reset Zoom',
    minimize: 'Minimize',
    quit: 'Quit',
    window: 'Window',
    help: 'Help',
    about: 'About Work Cheer',
    aboutTitle: 'About Work Cheer',
    aboutDetail: 'Real-time earnings · Countdown · Floating widgets · Tray & opacity\n\nDrag the top bar or area outside cards to move; drag floating widgets directly. Right-click or press Esc to return.\nData saved locally in current Windows account; earnings are estimates only.\n\nDesktop features inspired by WizzenH/xindong (MIT).\nData location: ',
    ok: 'OK',
    showWindow: 'Show Window',
  },
};

let currentLang = 'zh';
const T = () => menuI18n[currentLang] || menuI18n.zh;

const floatingStylesBase = {
  capsule: { width: 360, height: 64 },
  transparent: { width: 280, height: 180 },
  ring: { width: 200, height: 200 },
};
const getFloatingStyles = () => ({
  capsule: { label: T().capsule, ...floatingStylesBase.capsule },
  transparent: { label: T().transparent, ...floatingStylesBase.transparent },
  ring: { label: T().ring, ...floatingStylesBase.ring },
});
const floatingStyles = getFloatingStyles();
const validStyle = value => Object.hasOwn(floatingStylesBase, value) ? value : 'capsule';

const getFloatingThemes = () => [
  ['glass', T().themeGlass], ['widgets', T().themeWidgets], ['zhimo', T().themeZhimo], ['pixel', T().themePixel],
  ['cyber', T().themeCyber], ['y2k', T().themeY2k], ['clay', T().themeClay], ['lcd', T().themeLcd],
];
const floatingThemes = getFloatingThemes();
const validTheme = value => floatingThemes.some(([id]) => id === value) ? value : '';
const smoke = process.argv.includes('--smoke-test');
const argument = (name, fallback) => process.argv.find(v => v.startsWith(name + '='))?.slice(name.length + 1) || fallback;
const reportPath = path.resolve(argument('--smoke-output', path.join(__dirname, 'smoke-report.json')));
const phase = argument('--smoke-phase', 'write');
app.setAppUserModelId('com.workcheer.app');
app.setName('上班鼓励器');
app.setPath('userData', smoke ? path.resolve(argument('--smoke-user-data', path.join(__dirname, 'smoke-user-data'))) : path.join(app.getPath('appData'), 'WorkCheer'));
if (smoke) app.disableHardwareAcceleration();
if (!smoke && !app.requestSingleInstanceLock()) app.exit(0);

const preferencePath = path.join(app.getPath('userData'), 'desktop-preferences.json');
const opacityChoices = [100, 90, 80, 65];
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
const report = {appVersion:VERSION, electronVersion:process.versions.electron, phase, entryPath:__dirname, mainExecutable:process.execPath, userData:app.getPath('userData'), errors:[], remoteRequests:[], contextMenuEvents:0, checks:{}};
function validBounds(value) {
  if (!value || !['x','y','width','height'].every(k => Number.isFinite(value[k]))) return null;
  if (value.width <= 0 || value.height <= 0 || value.width > 20000 || value.height > 20000 || Math.abs(value.x) > 100000 || Math.abs(value.y) > 100000) return null;
  return Object.fromEntries(['x','y','width','height'].map(k => [k, Math.round(value[k])]));
}
function loadPreferences() {
  let value = {};
  try {value = JSON.parse(fs.readFileSync(preferencePath,'utf8')) || {};} catch {}
  return {opacity:opacityChoices.includes(value.opacity)?value.opacity:100, alwaysOnTop:value.alwaysOnTop===true, closeToTray:value.closeToTray===true,
    floating:value.floating===true, floatingStyle:validStyle(value.floatingStyle), floatingTheme:validTheme(value.floatingTheme),
    fullBounds:validBounds(value.fullBounds), floatingBounds:validBounds(value.floatingBounds),
    floatingBoundsByStyle:Object.fromEntries(Object.keys(floatingStyles).map(id=>[id,validBounds(value.floatingBoundsByStyle?.[id])])),
    fullMaximized:value.fullMaximized===true};
}
let preferences = loadPreferences();
let mainWindow, tray, trayMenu, floatingMenu, windowMenu;
let isQuitting = false, switchingWindow = false, currentFloating = false, currentStyle = preferences.floatingStyle, currentTheme = preferences.floatingTheme, switchQueue = Promise.resolve();
let floatingDrag=null;
function logError(error) {
  try {fs.mkdirSync(app.getPath('userData'),{recursive:true});fs.appendFileSync(path.join(app.getPath('userData'),'startup-error.log'),new Date().toISOString()+' '+(error.stack||error)+'\n');} catch {}
}
function fail(error) {
  report.errors.push(String(error.stack||error));logError(error);
  if (smoke) {try {fs.mkdirSync(path.dirname(reportPath),{recursive:true});fs.writeFileSync(reportPath,JSON.stringify({...report,ok:false},null,2));} catch {}}
  destroyTray();app.exit(1);
}
process.on('uncaughtException',fail);
process.on('unhandledRejection',fail);
function savePreferences(change) {
  const next = {...preferences,...change};
  fs.mkdirSync(path.dirname(preferencePath),{recursive:true});
  fs.writeFileSync(preferencePath+'.tmp',JSON.stringify(next,null,2));
  fs.renameSync(preferencePath+'.tmp',preferencePath);preferences=next;
}
function fitBounds(floating, saved, style=currentStyle) {
  const valid = validBounds(saved);
  const area = (valid ? screen.getDisplayMatching(valid) : screen.getPrimaryDisplay()).workArea;
  const design = floatingStyles[validStyle(style)];
  const width = floating ? Math.min(design.width,area.width) : Math.min(Math.max(valid?.width||620,380),area.width);
  const height = floating ? Math.min(design.height,area.height) : Math.min(Math.max(valid?.height||1000,640),area.height);
  const initialX = valid?.x ?? (floating ? area.x+area.width-width-24 : area.x+Math.round((area.width-width)/2));
  const initialY = valid?.y ?? (floating ? area.y+40 : area.y+Math.round((area.height-height)/2));
  return {x:Math.round(Math.max(area.x,Math.min(initialX,area.x+area.width-width))),y:Math.round(Math.max(area.y,Math.min(initialY,area.y+area.height-height))),width,height};
}
// A resizable frameless window keeps an invisible thick frame whose size rounds differently at 125%
// scaling, so the full window is saved and restored by its content area; otherwise it grows on every rebuild.
const frameInsets=new WeakMap();
function placementOf(win, floating) {
  if (floating) return win.getNormalBounds();
  if (!win.isMaximized() && !win.isMinimized()) return win.getContentBounds();
  const normal=win.getNormalBounds(), inset=frameInsets.get(win)||{width:0,height:0};
  return {...normal,width:normal.width-inset.width,height:normal.height-inset.height};
}
function persistPlacement(win=mainWindow, floating=currentFloating, style=currentStyle) {
  if (!win || win.isDestroyed()) return;
  const bounds=fitBounds(floating,placementOf(win,floating),style);
  if (floating) savePreferences({floatingBounds:bounds,floatingBoundsByStyle:{...preferences.floatingBoundsByStyle,[style]:bounds}});
  else savePreferences({fullBounds:bounds,fullMaximized:win.isMaximized()});
}
ipcMain.on('work-cheer-floating-drag',(event,phase,point)=>{
  const win=BrowserWindow.fromWebContents(event.sender);
  if(!win||win!==mainWindow||!currentFloating||win.isDestroyed()||event.senderFrame!==win.webContents.mainFrame)return;
  if(!['start','move','end'].includes(phase)||!point||!Number.isFinite(point.x)||!Number.isFinite(point.y)||Math.abs(point.x)>100000||Math.abs(point.y)>100000)return;
  if(phase==='start'){
    floatingDrag={win,point,bounds:win.getBounds(),moved:false};report.dragStarts=(report.dragStarts||0)+1;return;
  }
  if(!floatingDrag||floatingDrag.win!==win)return;
  const dx=point.x-floatingDrag.point.x,dy=point.y-floatingDrag.point.y;
  if(floatingDrag.moved||Math.abs(dx)+Math.abs(dy)>=3){floatingDrag.moved=true;const size=floatingStyles[currentStyle];win.setBounds({x:Math.round(floatingDrag.bounds.x+dx),y:Math.round(floatingDrag.bounds.y+dy),width:size.width,height:size.height});report.dragMoves=(report.dragMoves||0)+1;}
  if(phase==='end'){
    floatingDrag=null;const actual=win.getBounds(),fit=fitBounds(true,actual);if(actual.x!==fit.x||actual.y!==fit.y)win.setBounds(fit);persistPlacement(win,true);report.dragEnds=(report.dragEnds||0)+1;
  }
});
// The full window draws its own title bar (see window-preload.cjs); only these fixed actions are accepted.
ipcMain.on('work-cheer-window',(event,action)=>{
  const win=BrowserWindow.fromWebContents(event.sender);
  if(!win||win!==mainWindow||currentFloating||win.isDestroyed()||event.senderFrame!==win.webContents.mainFrame)return;
  if(action==='minimize')win.minimize();
  else if(action==='toggle-maximize')win.isMaximized()?win.unmaximize():win.maximize();
  else if(action==='close')win.close();
  else if(action==='floating')switchMode(true,!smoke).catch(fail);
  else if(action==='menu'&&!smoke)windowMenu.popup({window:win});
});
// Language sync from renderer: update native menus when user changes language in settings.
ipcMain.on('work-cheer-language',(event,lang)=>{
  const win=BrowserWindow.fromWebContents(event.sender);
  if(!win||win!==mainWindow||win.isDestroyed()||event.senderFrame!==win.webContents.mainFrame)return;
  if(lang==='en'||lang==='zh'){currentLang=lang;refreshMenus();}
});
function showWindow() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  if (mainWindow.isMinimized()) mainWindow.restore();
  if(!mainWindow.isMaximized()) {
    const before=currentFloating?mainWindow.getBounds():mainWindow.getContentBounds(),fit=fitBounds(currentFloating,before);
    if(['x','y','width','height'].some(key=>before[key]!==fit[key]))currentFloating?mainWindow.setBounds(fit):mainWindow.setContentBounds(fit);
  }
  mainWindow.show();mainWindow.focus();refreshMenus();
}
function hideToTray() {if(mainWindow&&!mainWindow.isDestroyed()){tray&&!tray.isDestroyed()?mainWindow.hide():mainWindow.minimize();refreshMenus();}}
function updatePreference(change) {
  try {savePreferences(change);mainWindow.setOpacity(preferences.opacity/100);mainWindow.setAlwaysOnTop(currentFloating||preferences.alwaysOnTop);refreshMenus();} catch(error) {if(smoke)throw error;logError(error);}
}
async function openSettings() {
  await switchMode(false,!smoke);
  await mainWindow.webContents.executeJavaScript(`document.querySelector('.settings-button')?.click()`);
}
// Like picking a style: saved, then the widget is shown (rebuilt when it was already showing another theme).
function pickTheme(id){savePreferences({floatingTheme:validTheme(id)});return switchMode(true,!smoke);}
function quitApp(){isQuitting=true;app.quit();}
function destroyTray(){if(tray&&!tray.isDestroyed())tray.destroy();}
function refreshMenus() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  const t = T();
  const themes = getFloatingThemes();
  const styles = getFloatingStyles();
  const hasTray=Boolean(tray&&!tray.isDestroyed());
  const topItem=()=>({id:'always-top',label:currentFloating?t.floatingAlwaysTop:t.alwaysTop,type:'checkbox',checked:currentFloating||preferences.alwaysOnTop,enabled:!currentFloating,click:item=>updatePreference({alwaysOnTop:item.checked})});
  const modeItem=()=>({id:'floating-mode',label:currentFloating?t.returnToFull:t.enterFloating,click:()=>switchMode(!currentFloating,!smoke)});
  const styleItem=()=>({id:'floating-styles',label:t.floatingStyle,submenu:Object.entries(styles).map(([id,design])=>({id:'style-'+id,label:design.label,type:'radio',checked:preferences.floatingStyle===id,click:()=>switchMode(true,!smoke,id)}))});
  const themeRadio=([id,label])=>({id:'theme-'+(id||'follow'),label,type:'radio',checked:preferences.floatingTheme===id,click:()=>pickTheme(id)});
  const themeItem=()=>({id:'floating-themes',label:t.floatingTheme,submenu:[themeRadio(['',t.followMain]),{type:'separator'},...themes.map(themeRadio)]});
  const aboutItem={label:t.about,click:()=>dialog.showMessageBox(mainWindow,{type:'info',title:t.aboutTitle,message:t.appTitle+' '+VERSION,
    detail:t.aboutDetail+app.getPath('userData'),buttons:[t.ok]})};
  const windowItems=()=>[modeItem(),styleItem(),themeItem(),{id:'settings',label:t.settings,click:openSettings},topItem(),
    {label:t.opacity,submenu:opacityChoices.map(value=>({id:'opacity-'+value,label:value+'%',type:'radio',checked:preferences.opacity===value,click:()=>updatePreference({opacity:value})}))},
    {type:'separator'},{id:'hide-to-tray',label:t.hideToTray,enabled:hasTray,click:hideToTray},
    {id:'close-to-tray',label:t.closeToTray,type:'checkbox',checked:preferences.closeToTray,enabled:hasTray,click:item=>updatePreference({closeToTray:item.checked})},
    {type:'separator'},{label:t.zoomIn,role:'zoomIn',enabled:!currentFloating},{label:t.zoomOut,role:'zoomOut',enabled:!currentFloating},{label:t.resetZoom,role:'resetZoom',enabled:!currentFloating},
    {type:'separator'},{label:t.minimize,role:'minimize'},{id:'quit',label:t.quit,click:quitApp}];
  Menu.setApplicationMenu(Menu.buildFromTemplate([{label:t.window,submenu:windowItems()},{label:t.help,submenu:[aboutItem]}]));
  const items=windowItems();
  windowMenu=Menu.buildFromTemplate([...items.slice(0,-1),aboutItem,items.at(-1)]);
  mainWindow.setMenu(currentFloating?null:Menu.getApplicationMenu());
  floatingMenu=Menu.buildFromTemplate([styleItem(),themeItem(),{type:'separator'},{id:'float-full',label:t.returnToFull,accelerator:'Esc',click:()=>switchMode(false,!smoke)},
    {id:'float-settings',label:t.settings,click:openSettings},{id:'float-hide',label:t.hideToTray,enabled:hasTray,click:hideToTray},{type:'separator'},{id:'float-quit',label:t.quit,click:quitApp}]);
  if(hasTray){
    trayMenu=Menu.buildFromTemplate([{id:'tray-show',label:t.showWindow,click:showWindow},modeItem(),styleItem(),themeItem(),{id:'tray-hide',label:t.hideToTray,enabled:mainWindow.isVisible(),click:hideToTray},
      {id:'tray-settings',label:t.settings,click:openSettings},topItem(),{type:'separator'},{id:'tray-quit',label:t.quit,click:quitApp}]);
    tray.setContextMenu(trayMenu);
    tray.setToolTip(t.appTitle);
  }
}
async function createWindow(floating, shouldShow, style, theme='') {
  const savedFloating=preferences.floatingBoundsByStyle[style]||preferences.floatingBounds;
  const bounds=fitBounds(floating,floating?savedFloating:preferences.fullBounds,style);
  const win=new BrowserWindow({...bounds,title:'上班鼓励器',show:false,frame:false,useContentSize:!floating,transparent:floating,resizable:!floating,maximizable:!floating,
    skipTaskbar:floating,
    minWidth:floating?bounds.width:Math.min(380,bounds.width),minHeight:floating?bounds.height:Math.min(640,bounds.height),
    backgroundColor:floating?'#00000000':'#EEF0F6',icon:path.join(__dirname,'assets','icon.png'),opacity:preferences.opacity/100,alwaysOnTop:floating||preferences.alwaysOnTop,
    webPreferences:{contextIsolation:true,nodeIntegration:false,sandbox:true,webSecurity:true,backgroundThrottling:false,preload:path.join(__dirname,floating?'floating-preload.cjs':'window-preload.cjs')}});
  mainWindow=win;currentFloating=floating;currentStyle=style;currentTheme=theme;
  const wc=win.webContents;
  wc.setWindowOpenHandler(()=>({action:'deny'}));
  wc.on('will-navigate',event=>event.preventDefault());
  wc.on('console-message',details=>{if(smoke&&details.level==='error')report.errors.push(details.message);});
  wc.on('render-process-gone',(_event,details)=>fail(new Error('Renderer stopped: '+details.reason)));
  win.on('page-title-updated',event=>event.preventDefault());
  wc.on('context-menu',(_event,params)=>{if(win===mainWindow&&currentFloating){report.contextMenuEvents++;report.contextMenuPoint={x:params.x,y:params.y};if(!smoke)floatingMenu.popup({window:win});}});
  wc.on('before-input-event',(event,input)=>{if(currentFloating&&input.type==='keyDown'&&input.key==='Escape'){event.preventDefault();switchMode(false,!smoke).catch(fail);}});
  let placementTimer;
  const queuePlacement=()=>{clearTimeout(placementTimer);placementTimer=setTimeout(()=>{if(win===mainWindow&&!switchingWindow&&!isQuitting){try{persistPlacement(win,floating);}catch(error){logError(error);}}},200);};
  for(const event of ['move','resize','maximize','unmaximize'])win.on(event,queuePlacement);
  if(!floating)for(const [event,maximized] of [['maximize',true],['unmaximize',false]])win.on(event,()=>wc.send('work-cheer-window-maximized',maximized));
  win.on('close',event=>{if(switchingWindow||win!==mainWindow)return;persistPlacement(win,floating);if(!isQuitting&&preferences.closeToTray&&tray&&!tray.isDestroyed()){event.preventDefault();hideToTray();}});
  win.on('closed',()=>{clearTimeout(placementTimer);if(floatingDrag?.win===win)floatingDrag=null;});
  win.on('show',refreshMenus);win.on('hide',refreshMenus);
  if(floating)win.setBounds(bounds);
  else{win.setContentBounds(bounds);const outer=win.getBounds(),inner=win.getContentBounds();frameInsets.set(win,{width:outer.width-inner.width,height:outer.height-inner.height});}
  await win.loadFile(path.join(__dirname,'renderer.html'));
  if(smoke)await wc.executeJavaScript(`(() => {const RealDate=Date, anchor=new RealDate(2026,10,4,9,30).getTime(),start=performance.now();window.Date=class extends RealDate{constructor(...args){super(...(args.length?args:[anchor+performance.now()-start]));}static now(){return anchor+performance.now()-start;}};})()`);
  // Both window modes render the persisted language. Read it before showing the window and tray menus.
  for(let attempt=0;attempt<100;attempt++){
    const language=await wc.executeJavaScript(`document.querySelector('.page[data-lang]')?.dataset.lang`);
    if(language==='en'||language==='zh'){
      currentLang=language;
      break;
    }
    await delay(25);
  }
  if(floating){
    await wc.insertCSS(fs.readFileSync(path.join(__dirname,'floating.css'),'utf8'));
    await wc.executeJavaScript('('+mountFloating.toString()+')('+JSON.stringify(style)+','+JSON.stringify(theme)+')');
  }
  await wc.executeJavaScript(`document.fonts.ready.then(()=>true)`);
  if(floating)wc.setZoomFactor(1);
  refreshMenus();
  if(!floating&&preferences.fullMaximized)win.maximize();
  report.lastWindowReady={floating,style,theme,loadedBeforeShow:!win.isVisible(),bounds:win.getBounds()};
  if(shouldShow){win.show();win.focus();}
  return win;
}
function switchMode(floating,shouldShow=true,style) {
  switchQueue=switchQueue.then(async()=>{
    const selected=validStyle(style||preferences.floatingStyle),theme=preferences.floatingTheme;
    if(mainWindow&&!mainWindow.isDestroyed()&&currentFloating===floating&&(!floating||currentStyle===selected&&currentTheme===theme)){if(shouldShow)showWindow();return mainWindow;}
    switchingWindow=true;
    try {
      if(mainWindow&&!mainWindow.isDestroyed()){
        const previous=mainWindow;persistPlacement(previous,currentFloating);previous.hide();session.defaultSession.flushStorageData();mainWindow=null;previous.destroy();
      }
      savePreferences({floating,floatingStyle:selected});return await createWindow(floating,shouldShow,selected,theme);
    } finally {switchingWindow=false;}
  });
  return switchQueue;
}
function secondInstance(argv) {
  const style=argv.find(value=>value.startsWith('--floating-style='))?.split('=')[1];
  if(style)return switchMode(true,!smoke,validStyle(style));
  if(argv.includes('--floating'))return switchMode(true,!smoke);
  if(argv.includes('--full'))return switchMode(false,!smoke);
  return switchQueue.then(()=>{showWindow();return mainWindow;});
}
app.on('second-instance',(_event,argv)=>{secondInstance(argv).catch(fail);});
app.on('before-quit',()=>{isQuitting=true;try{persistPlacement();}catch(error){logError(error);}destroyTray();});
app.on('window-all-closed',()=>{if(!switchingWindow)app.quit();});
app.whenReady().then(async()=>{
  session.defaultSession.setPermissionRequestHandler((_wc,_permission,callback)=>callback(false));
  session.defaultSession.setPermissionCheckHandler(()=>false);
  session.defaultSession.webRequest.onBeforeRequest((details,callback)=>{const remote=/^https?:|^wss?:/i.test(details.url);if(remote)report.remoteRequests.push(details.url);callback({cancel:remote});});
  tray=new Tray(nativeImage.createFromPath(path.join(__dirname,'assets','icon.png')).resize({width:32,height:32}));
  tray.on('click',showWindow);tray.on('double-click',showWindow);
  const requestedStyle=argument('--floating-style',null);
  const initial=requestedStyle||process.argv.includes('--floating')?true:process.argv.includes('--full')?false:preferences.floating;
  await switchMode(initial,!smoke,requestedStyle||preferences.floatingStyle);
  if(smoke)await require('./smoke-floating.cjs')({app,session,Menu,screen,report,reportPath,phase,delay,getWindow:()=>mainWindow,getPreferences:()=>({...preferences}),getFloating:()=>currentFloating,
    getTrayMenu:()=>trayMenu,getFloatingMenu:()=>floatingMenu,switchMode,secondInstance,openSettings,savePreferences,persistPlacement,fitBounds,validBounds,destroyTray,quitApp,floatingStyles,floatingThemes});
}).catch(fail);
