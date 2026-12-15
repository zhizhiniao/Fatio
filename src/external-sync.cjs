const fs=require('node:fs/promises'),{validate,MAX}=require('./read-snapshot.cjs')
function endpoint(raw){
  let u;try{u=new URL(raw)}catch{throw Error('请输入完整数据接口地址')}
  const local=u.hostname==='localhost'||u.hostname==='127.0.0.1'||require('node:net').isIP(u.hostname)===4&&/^10\.|^192\.168\.|^172\.(?:1[6-9]|2\d|3[01])\./.test(u.hostname)
  if(u.username||u.password||u.search||u.hash||u.protocol!=='https:'&&!(u.protocol==='http:'&&local))throw Error('接口需HTTPS或明确的局域网HTTP地址；口令只能放请求头')
  return u.href
}
class ExternalSync{
 constructor(db,{crypto,request=(...args)=>fetch(...args),now=()=>Date.now(),table='external_snapshot',validateSnapshot=validate,beforeCommit=()=>{}}={}){
  if(!['external_snapshot','conversion_snapshot'].includes(table))throw Error('快照存储类型无效')
  Object.assign(this,{db,crypto,request,now,table,validate:validateSnapshot,beforeCommit,busy:false,next:0})
  db.exec(`CREATE TABLE IF NOT EXISTS ${table}(id INTEGER PRIMARY KEY,config TEXT NOT NULL,credentials TEXT,payload TEXT,fetched INTEGER,error TEXT)`)
 }
 row(){return this.db.prepare(`SELECT * FROM ${this.table} WHERE id=1`).get()}
 config(){return JSON.parse(this.row()?.config || '{"enabled":false,"kind":"file","name":"外部快照"}')}
 status(){const r=this.row(),c=this.config();let snapshot=null;try{snapshot=r?.payload?this.validate(JSON.parse(r.payload),this.now()):null}catch{}
  return {config:c,configured:!!r?.credentials,busy:this.busy,fetched_at:r?.fetched || null,error:r?.error || null,exported_at:snapshot?.manifest.exported_at || null,snapshot_id:snapshot?.manifest.snapshot_id || null}
 }
 async save(value){
  if(this.busy)throw Error('正在读取外部快照，请稍后修改来源')
  const old=this.row(),prev=this.config(),kind=value.kind==='url'?'url':'file',location=String(value.location || '').trim()
  if(!location)throw Error('请先选择快照文件或填写数据接口')
  if(kind==='url')endpoint(location)
  const c={enabled:value.enabled===true,kind,location,name:String(value.name || '外部快照').trim().slice(0,80)}
  let credentials=old?.credentials || null
  if(value.clearCredentials || prev.location!==location||prev.kind!==kind)credentials=null
  if(value.token){if(!/^[\w-]{32,256}$/.test(value.token))throw Error('只读口令格式无效');if(!await this.crypto?.available())throw Error('本机凭据加密不可用');credentials=await this.crypto.encrypt(value.token)}
  const same=prev.location===location&&prev.kind===kind
  this.db.prepare(`INSERT OR REPLACE INTO ${this.table} VALUES(1,?,?,?,?,?)`).run(JSON.stringify(c),credentials,same?old?.payload ?? null:null,same?old?.fetched ?? null:null,null)
  this.next=this.now()+300000;return this.status()
 }
 snapshot(){try{return this.row()?.payload?this.validate(JSON.parse(this.row().payload),this.now()):null}catch{return null}}
 async pull(){
  if(this.busy)throw Error('外部快照读取中，请勿重复请求')
  const c=this.config();if(!c.location)throw Error('尚未配置外部快照')
  this.busy=true
  try{
   let bytes
   if(c.kind==='file'){
    const h=await fs.open(c.location,'r');try{const s=await h.stat();if(!s.isFile()||s.size>MAX)throw Error('快照文件无效或超过8MB');bytes=await h.readFile();if(bytes.length>MAX)throw Error('快照超过8MB')}finally{await h.close()}
   }else{
    const headers={Accept:'application/json'},r=this.row()
    if(r.credentials)headers.Authorization='Bearer '+await this.crypto.decrypt(r.credentials)
    const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),8000)
    try{
     const response=await this.request(endpoint(c.location),{method:'GET',headers,redirect:'error',cache:'no-store',signal:controller.signal})
     if(!response.ok)throw Error('数据接口返回HTTP '+response.status)
     if(!/application\/(?:[\w.-]+\+)?json/i.test(response.headers.get('content-type') || ''))throw Error('数据接口未返回JSON')
     if(Number(response.headers.get('content-length'))>MAX)throw Error('快照超过8MB')
     const chunks=[];let size=0
     for await(const chunk of response.body){size+=chunk.length;if(size>MAX){controller.abort();throw Error('快照超过8MB')}chunks.push(chunk)}
     bytes=Buffer.concat(chunks)
    }finally{clearTimeout(timer)}
   }
   let raw;try{raw=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes))}catch{throw Error('快照不是有效UTF-8 JSON')}
   const clean=this.validate(raw,this.now()),previous=this.snapshot();this.beforeCommit(clean,previous)
   if(previous&&(clean.manifest.exported_at<previous.manifest.exported_at || clean.manifest.exported_at===previous.manifest.exported_at&&clean.manifest.snapshot_id!==previous.manifest.snapshot_id))throw Error('外部快照版本倒退或同一时间内容冲突，保留此前数据')
   this.db.prepare(`UPDATE ${this.table} SET payload=?,fetched=?,error=NULL WHERE id=1`).run(JSON.stringify(clean),this.now())
   return this.status()
  }catch(e){
   const message=/^(快照|外部快照|数据接口)/.test(e.message)?e.message:'外部快照读取失败，请检查文件、网络或只读口令；保留此前数据'
   this.db.prepare(`UPDATE ${this.table} SET error=? WHERE id=1`).run(message);throw Error(message)
  }finally{this.busy=false;this.next=this.now()+300000}
 }
 async poll(){if(this.config().enabled&&!this.busy&&this.now()>=this.next)return this.pull()}
}
module.exports={ExternalSync,endpoint}
