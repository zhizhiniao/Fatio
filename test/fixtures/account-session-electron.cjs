const {app,BrowserWindow,session}=require('electron'),http=require('node:http')
const {accountSession}=require(process.env.FATIO_SESSION_GUARD_MODULE)
app.setPath('userData',process.env.FATIO_SESSION_PROFILE)
globalThis.permissionTest={requests:[],results:[],ready:false}
app.whenReady().then(async()=>{
 const server=http.createServer((req,res)=>{if(req.url==='/redirect'){res.writeHead(302,{location:'bytedance://permission-regression'});res.end();return}res.setHeader('content-type','text/html; charset=utf-8');res.end('<!doctype html><title>本地协议回归页</title><iframe name="target"></iframe><p>HTTP 页面正常</p>')});await new Promise(r=>server.listen(0,'127.0.0.1',r));const url='http://127.0.0.1:'+server.address().port
 const windows={}
 for(const kind of ['baseline','guarded']){
  const partition='persist:'+kind,profile=session.fromPartition(partition),observe=handler=>(wc,p,cb,details)=>handler(wc,p,allowed=>{globalThis.permissionTest.requests.push({kind,permission:p,allowed});cb(allowed)},details)
  if(kind==='guarded')accountSession({fromPartition:()=>({setPermissionRequestHandler:fn=>profile.setPermissionRequestHandler(observe(fn)),setPermissionCheckHandler:fn=>profile.setPermissionCheckHandler(fn)})},partition)
  else profile.setPermissionRequestHandler(observe((_wc,_p,cb)=>cb(false))) // Safety barrier: never dispatch to Windows, even for baseline.
  await profile.cookies.set({url,name:'preserved',value:kind});const w=new BrowserWindow({show:false,webPreferences:{session:profile,sandbox:true,nodeIntegration:false,contextIsolation:true}});w.webContents.setWindowOpenHandler(()=>({action:'deny'}));await w.loadURL(url);windows[kind]=w
 }
 globalThis.runProtocolCase=async(kind,route)=>{const w=windows[kind],target=route==='redirect'?url+'/redirect':'bytedance://permission-regression';await w.webContents.executeJavaScript(route==='frame'?`(()=>{const a=document.createElement('a');a.href=${JSON.stringify(target)};a.target='target';document.body.append(a);a.click()})()`:`location.href=${JSON.stringify(target)}`,true);return true}
 globalThis.finishProtocolTest=async()=>{const result={requests:globalThis.permissionTest.requests,cookies:{},webPages:{}};for(const kind of ['baseline','guarded']){const w=windows[kind];await w.loadURL(url+'/ok');result.webPages[kind]=await w.webContents.executeJavaScript('document.body.innerText.includes("HTTP 页面正常")');result.cookies[kind]=(await w.webContents.session.cookies.get({url})).find(c=>c.name==='preserved')?.value}result.accountIsolation=(await session.fromPartition('persist:other').cookies.get({url})).length===0;return result}
 globalThis.permissionTest.ready=true;app.once('before-quit',()=>server.close())
}).catch(e=>{console.error(e);app.exit(1)})
