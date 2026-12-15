const http=require('node:http'),fs=require('node:fs'),path=require('node:path'),os=require('node:os')
const {randomBytes,timingSafeEqual}=require('node:crypto')
const {packageSnapshot,board,widget,MAX}=require('./read-snapshot.cjs')
const nas=require('./nas-export.cjs')
class ReadOnlyHub{
 constructor(db,{crypto,external,conversions,allowEphemeral=false,assetRoot=path.join(__dirname,'../ui/readonly')}={}){
  Object.assign(this,{db,crypto,external,conversions,allowEphemeral,assetRoot,server:null,keys:null,error:null,busy:false,cache:null,rates:new Map()})
  db.exec('CREATE TABLE IF NOT EXISTS readonly_hub(id INTEGER PRIMARY KEY,config TEXT NOT NULL,credentials TEXT)')
 }
 row(){return this.db.prepare('SELECT * FROM readonly_hub WHERE id=1').get()}
 config(){return JSON.parse(this.row()?.config || '{"enabled":false,"lan":false,"port":47831}')}
 addresses(){const port=this.server?.address()?.port;if(!port)return []
  const ips=this.config().lan?Object.values(os.networkInterfaces()).flat().filter(n=>n.family==='IPv4'&&!n.internal).map(n=>n.address):[]
  return [...new Set(['127.0.0.1',...ips])].map(ip=>'http://'+ip+':'+port)
 }
 status(){return {config:this.config(),running:!!this.server?.listening,addresses:this.addresses(),error:this.error}}
 async ensureKeys(){
  if(this.keys)return
  if(!await this.crypto?.available())throw Error('本机凭据加密不可用，未开启只读服务')
  const r=this.row()
  if(r?.credentials){this.keys=JSON.parse(await this.crypto.decrypt(r.credentials));if(['board','widget','sync'].some(k=>!/^[\w-]{43}$/.test(this.keys[k] || ''))){this.keys=null;throw Error('只读凭据损坏，请重新生成')}}
  else{this.keys=Object.fromEntries(['board','widget','sync'].map(k=>[k,randomBytes(32).toString('base64url')]));await this.storeKeys()}
 }
 async storeKeys(){const encrypted=await this.crypto.encrypt(JSON.stringify(this.keys));this.db.prepare('INSERT INTO readonly_hub VALUES(1,?,?) ON CONFLICT(id) DO UPDATE SET credentials=excluded.credentials').run(JSON.stringify(this.config()),encrypted)}
 async rotate(){if(this.busy)throw Error('正在保存只读服务设置');this.busy=true;try{await this.ensureKeys();const old=this.keys;this.keys=Object.fromEntries(['board','widget','sync'].map(k=>[k,randomBytes(32).toString('base64url')]));try{await this.storeKeys()}catch(e){this.keys=old;throw e}return this.status()}finally{this.busy=false}}
 async access(scope,base){
  if(!['board','widget','sync'].includes(scope))throw Error('只读权限无效')
  if(!this.server?.listening||!this.addresses().includes(base))throw Error('请选择已启动的本机服务地址')
  await this.ensureKeys();return {scope,base,token:this.keys[scope],url:scope==='board'?base+'/#'+this.keys.board:scope==='sync'?base+'/api/snapshot':base+'/api/widget'}
 }
 snapshot(){
  if(this.cache&&Date.now()-this.cache.at<5000)return this.cache.data
  const data=packageSnapshot(nas.collect(this.db),Date.now());this.cache={at:Date.now(),data};return data
 }
 invalidate(){this.cache=null}
 async restore(){if(this.config().enabled){this.busy=true;try{await this.start()}catch{this.error='只读服务未能启动，请检查端口和本机凭据加密'}finally{this.busy=false}}}
 async save(value){
  if(this.busy)throw Error('正在保存只读服务设置')
  const port=Number(value.port)
  if(!Number.isInteger(port)||!(port>=1024&&port<=65535 || this.allowEphemeral&&port===0))throw Error('端口应为1024—65535')
  this.busy=true
  try{await this.close();this.db.prepare('INSERT INTO readonly_hub VALUES(1,?,NULL) ON CONFLICT(id) DO UPDATE SET config=excluded.config').run(JSON.stringify({enabled:value.enabled===true,lan:value.lan===true,port}))
    this.error=null;if(value.enabled)await this.start();return this.status()
  }catch(e){this.error='只读服务未启动，请检查端口、网络及本机凭据加密';throw Error(this.error)}finally{this.busy=false}
 }
 async start(){
  await this.ensureKeys();if(this.server)return
  const server=http.createServer({maxHeaderSize:8192},(req,res)=>{try{this.handle(req,res)}catch{this.send(res,503,{error:'数据暂不可用，请在桌面端检查'})}})
  server.requestTimeout=10000;server.headersTimeout=5000;server.on('clientError',(_e,socket)=>socket.destroy())
  await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(this.config().port,this.config().lan?'0.0.0.0':'127.0.0.1',resolve)})
  this.server=server;server.on('error',()=>{this.error='只读服务连接异常'})
 }
 async close(){const server=this.server;this.server=null;if(server){server.closeAllConnections();await new Promise(resolve=>server.close(resolve))}}
 send(res,status,data,type='application/json; charset=utf-8'){
  const body=typeof data==='string'?data:JSON.stringify(data)
  if(Buffer.byteLength(body)>MAX){res.writeHead(503,{'Cache-Control':'no-store'});res.end('data too large');return}
  res.writeHead(status,{'Content-Type':type,'Cache-Control':'no-store','Pragma':'no-cache','Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff',
    'Content-Security-Policy':"default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; img-src 'self' data:; base-uri 'none'; frame-ancestors 'none'; form-action 'none'"})
  res.end(body)
 }
 handle(req,res){
  const bases=this.addresses(),hosts=new Set(bases.map(b=>new URL(b).host))
  if(!hosts.has(req.headers.host))return this.send(res,403,{error:'host denied'})
  const base='http://'+req.headers.host
  if(req.headers.origin&&req.headers.origin!==base)return this.send(res,403,{error:'origin denied'})
  if(req.method!=='GET')return this.send(res,405,{error:'read only'})
  const ip=req.socket.remoteAddress,now=Date.now(),rate=this.rates.get(ip)
  if(!rate||now-rate.at>60000){if(this.rates.size>1024)this.rates.clear();this.rates.set(ip,{at:now,n:1})}else if(++rate.n>120)return this.send(res,429,{error:'too many requests'})
  const u=new URL(req.url,base)
  if(u.search)return this.send(res,400,{error:'query credentials are not accepted'})
  const assets={'/conversion-view.js':['../conversion-view.js','text/javascript; charset=utf-8'],'/conversion.css':['../conversion.css','text/css; charset=utf-8'],'/':['index.html','text/html; charset=utf-8'],'/board.js':['board.js','text/javascript; charset=utf-8'],'/board.css':['board.css','text/css; charset=utf-8'],'/fatio-widget.js':['fatio-widget.js','text/javascript; charset=utf-8']}
  if(assets[u.pathname]){const [file,mime]=assets[u.pathname];return this.send(res,200,fs.readFileSync(path.join(this.assetRoot,file),'utf8'),mime)}
  const scope={'/api/board':'board','/api/widget':'widget','/api/snapshot':'sync','/api/conversion':'sync'}[u.pathname]
  if(!scope)return this.send(res,404,{error:'not found'})
  const supplied=String(req.headers.authorization || '').replace(/^Bearer /,'')
  const a=Buffer.from(supplied),b=Buffer.from(this.keys?.[scope] || '')
  if(!b.length||a.length!==b.length||!timingSafeEqual(a,b))return this.send(res,401,{error:'unauthorized'})
  if(u.pathname==='/api/conversion')return this.send(res,200,this.conversions?.report() || require('./conversion-data.cjs').report(null))
  const snapshot=this.snapshot()
  if(scope==='sync')return this.send(res,200,snapshot)
  if(scope==='widget')return this.send(res,200,widget(snapshot))
  const external=this.external?.snapshot(),status=this.external?.status()
  return this.send(res,200,{local:board(snapshot),external:external?{name:status.config.name,...board(external),sync_failed:!!status.error}:null,external_error:!!status?.error,conversion:this.conversions?.report() || null})
 }
}
module.exports={ReadOnlyHub}
