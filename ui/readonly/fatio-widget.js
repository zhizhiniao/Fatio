// 发条 Fatio · Scriptable 只读小组件。首次在App内运行，填写服务地址和“小组件口令”。
// 口令存Keychain，不放URL或脚本源码；本脚本不加载或执行远程代码。
const key='fatio.readonly.',fm=FileManager.local();let base=Keychain.contains(key+'base')?Keychain.get(key+'base'):'',token=Keychain.contains(key+'widget')?Keychain.get(key+'widget'):''
if(config.runsInApp){const a=new Alert();a.title='连接发条只读汇总';a.message='填写桌面端生成的地址和小组件口令。同一可信局域网可用HTTP；公网地址请使用HTTPS。';a.addTextField('服务地址',base);a.addSecureTextField('小组件口令',token);a.addAction('保存');a.addCancelAction('取消');if(await a.presentAlert()===0){base=a.textFieldValue(0).trim().replace(/\/$/,'');token=a.textFieldValue(1).trim();if(!/^https:\/\/[^/?#@]+$|^http:\/\/(?:127\.0\.0\.1|10\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+|172\.(?:1[6-9]|2\d|3[01])\.\d+\.\d+)(?::\d+)?$/.test(base)||!/^[-\w]{43}$/.test(token))throw Error('地址或口令格式无效');Keychain.set(key+'base',base);Keychain.set(key+'widget',token)}}
const cache=fm.joinPath(fm.cacheDirectory(),'fatio-summary-'+encodeURIComponent(base)+'.json');let data=null,offline=false,unauthorized=false
if(base&&token){let r;try{r=new Request(base+'/api/widget');r.headers={Authorization:'Bearer '+token};r.onRedirect=()=>null;r.allowInsecureRequest=base.startsWith('http://');r.timeoutInterval=8;data=await r.loadJSON();if(r.response.statusCode!==200||data.schema!==1||!data.followers)throw Error('invalid summary');fm.writeString(cache,JSON.stringify(data))}catch{if([401,403].includes(r?.response?.statusCode)){unauthorized=true;Keychain.remove(key+'widget');if(fm.fileExists(cache))fm.remove(cache);data=null}else{offline=true;try{data=JSON.parse(fm.readString(cache))}catch{data=null}}}}
const w=new ListWidget();w.backgroundColor=new Color('#f7f2e8');w.setPadding(16,16,16,16)
const add=(text,size,color='#2b2a26')=>{const n=w.addText(text);n.font=Font.systemFont(size);n.textColor=new Color(color);return n}
const fmt=n=>n==null?'—':n.toLocaleString('zh-CN')
add('◉ 发条 · 只读',13,'#d95529');w.addSpacer(9)
if(data){add('粉丝合计 '+fmt(data.followers.value),21);add(data.followers.known+'/'+data.followers.total+'账号已知 · 非去重',10,'#766d60');w.addSpacer(8);add('作品 '+data.works+'  /  待处理 '+data.pending,12)
 add((offline?'离线缓存 · ':'')+(data.stale||data.metrics_stale?'数据时间待核对':'已读取快照'),10,'#d95529');add('快照 '+new Date(data.exported_at).toLocaleString('zh-CN'),9,'#766d60')
}else add(unauthorized?'口令已失效，请在App内重新连接':base?'暂时读不到数据':'请先在Scriptable中配置',12)
w.url=base || undefined;w.refreshAfterDate=new Date(Date.now()+15*60000);Script.setWidget(w);if(config.runsInApp)await w.presentMedium();Script.complete()
