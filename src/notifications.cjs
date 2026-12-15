const {createHash,createHmac,randomUUID}=require('node:crypto')
const {platforms}=require('./catalog.cjs')
const kinds={ready:'待本人核对并最终提交',failed:'任务失败，请在发条查看',uncertain:'发布结果未知，请先核对',published:'平台已回读发表记录',recorded:'本人已登记，尚非平台核验',login:'登录体检需要关注',reminder:'仍有任务待本人处理',test:'通知测试'}
const states={verified:'身份已核对',mismatch:'当前账号与绑定账号不符',login_required:'需要重新登录',unavailable:'网络或权限未确认',unsupported:'请在后台手动核对',busy:'账号正在使用，已跳过'}
const defaults={enabled:false,desktop:false,feishu:false,autoHealth:false,reminders:false,intervalSeconds:60,maxPerHour:10}
function webhook(value){
  let u;try{u=new URL(value)}catch{throw Error('飞书机器人地址无效')}
  if(u.protocol!=='https:' || u.hostname!=='open.feishu.cn' || u.port || u.username || u.password || u.search || u.hash || !/^\/open-apis\/bot\/v2\/hook\/[a-zA-Z0-9-]{20,80}$/.test(u.pathname))throw Error('请使用飞书官方自定义机器人Webhook地址')
  return u.href
}
function cleanEvent(value){
  if(!Object.hasOwn(kinds,value.kind))throw Error('通知类型无效')
  const event={kind:value.kind,platform:Object.hasOwn(platforms,value.platform)?value.platform:'',accountId:String(value.accountId || '').slice(0,100),jobId:String(value.jobId || '').slice(0,100),
    expectedStatus:String(value.expectedStatus || ''),phase:value.phase==='ready'?'ready':'',healthStatus:Object.hasOwn(states,value.healthStatus)?value.healthStatus:''}
  return event
}
function lines(events){return events.map(e=>[platforms[e.platform]?.label || '发条',e.accountId?'账号 '+e.accountId.slice(0,8):'',e.jobId?'任务 '+e.jobId.slice(0,8):'',kinds[e.kind],e.healthStatus?states[e.healthStatus]:''].filter(Boolean).join(' · '))}
function card(events,now=Date.now()){
  return {msg_type:'interactive',card:{schema:'2.0',header:{template:events.some(e=>['failed','uncertain','login'].includes(e.kind))?'orange':'blue',title:{tag:'plain_text',content:'发条 Fatio · 任务与登录提醒'}},
    body:{elements:[{tag:'markdown',content:lines(events).join('\n\n')},{tag:'markdown',content:'请回到发条核对。卡片不代替最终发布；未包含稿件正文、登录凭据或原始错误。\nUTC '+new Date(now).toISOString()}]}}}
}
function signed(body,secret,now=Date.now()){
  if(!secret)return body
  const timestamp=String(Math.floor(now/1000)),sign=createHmac('sha256',timestamp+'\n'+secret).update('').digest('base64')
  return {...body,timestamp,sign}
}
class Notifications{
  constructor(db,{crypto,request=(...a)=>fetch(...a),desktop=async()=>{},isCurrent=()=>true,now=()=>Date.now(),timeoutMs=8000}={}){
    Object.assign(this,{db,crypto,request,desktop,isCurrent,now,timeoutMs,busy:false})
    db.exec(`CREATE TABLE IF NOT EXISTS notice_settings(id INTEGER PRIMARY KEY,settings TEXT NOT NULL,credentials TEXT);
      CREATE TABLE IF NOT EXISTS notice_events(id TEXT PRIMARY KEY,payload TEXT NOT NULL,created INTEGER NOT NULL,desktop TEXT NOT NULL,feishu TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS notice_attempts(id TEXT PRIMARY KEY,channel TEXT NOT NULL,time INTEGER NOT NULL,status TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS notice_jobs(id TEXT PRIMARY KEY,state TEXT NOT NULL,version INTEGER NOT NULL,reminded INTEGER NOT NULL)`)
    db.prepare("UPDATE notice_attempts SET status='unknown' WHERE status='sending'").run()
    db.exec("UPDATE notice_events SET desktop='unknown' WHERE desktop='sending'; UPDATE notice_events SET feishu='unknown' WHERE feishu='sending'")
  }
  config(){const row=this.db.prepare('SELECT * FROM notice_settings WHERE id=1').get();return {...defaults,...JSON.parse(row?.settings || '{}')}}
  status(){const row=this.db.prepare('SELECT credentials FROM notice_settings WHERE id=1').get();return {settings:this.config(),configured:!!row?.credentials,
    recent:this.db.prepare('SELECT channel,time,status FROM notice_attempts ORDER BY time DESC,rowid DESC LIMIT 10').all(),queued:this.db.prepare("SELECT count(*) n FROM notice_events WHERE desktop='queued' OR feishu='queued'").get().n}}
  async save(input){
    const previous=this.config(),next={...previous}
    for(const key of ['enabled','desktop','feishu','autoHealth','reminders'])if(typeof input[key]==='boolean')next[key]=input[key]
    if(input.intervalSeconds!==undefined){if(![60,300,900].includes(input.intervalSeconds))throw Error('通知间隔无效');next.intervalSeconds=input.intervalSeconds}
    let credentials=this.db.prepare('SELECT credentials FROM notice_settings WHERE id=1').get()?.credentials || null
    if(input.clearCredentials){credentials=null;next.feishu=false}
    if(input.webhook){
      const url=webhook(input.webhook),secret=input.signingSecret || ''
      if(typeof secret!=='string' || secret.length>256)throw Error('签名密钥无效')
      if(!this.crypto || !(await this.crypto.available()))throw Error('Windows凭据加密不可用，未保存Webhook')
      credentials=await this.crypto.encrypt(JSON.stringify({webhook:url,signingSecret:secret}))
    }else if(input.signingSecret)throw Error('更换签名密钥时请同时填写Webhook地址')
    if(next.feishu && !credentials)throw Error('请先配置飞书机器人')
    if(next.enabled && !previous.enabled)next.enabledSince=this.now()
    this.db.prepare('INSERT OR REPLACE INTO notice_settings VALUES(1,?,?)').run(JSON.stringify(next),credentials)
    // Turning a channel off cancels its pending messages; re-enabling never replays old backlog.
    for(const channel of ['desktop','feishu'])if(!next.enabled || !next[channel])this.db.prepare(`UPDATE notice_events SET ${channel}='cancelled' WHERE ${channel}='queued'`).run()
    return this.status()
  }
  enqueue(value,key){
    const c=this.config();if(!c.enabled || (!c.desktop && !c.feishu))return false
    const event=cleanEvent(value),id=createHash('sha256').update(String(key)).digest('hex')
    return !!this.db.prepare('INSERT OR IGNORE INTO notice_events VALUES(?,?,?,?,?)').run(id,JSON.stringify(event),this.now(),c.desktop?'queued':'skipped',c.feishu?'queued':'skipped').changes
  }
  watchJobs(jobs,progress={}){
    for(const j of jobs){
      const phase=progress[j.id]?.phase || '',state=JSON.stringify([j.status,phase]),old=this.db.prepare('SELECT * FROM notice_jobs WHERE id=?').get(j.id)
      const version=old?old.version+(old.state!==state?1:0):0
      let reminded=old?.reminded || this.now()
      if(old && old.state!==state || !old && j.created>=this.config().enabledSince){
        let kind=j.status==='waiting' && (!j.videoId || phase==='ready')?'ready':['failed','uncertain','published','recorded'].includes(j.status)?j.status:null
        if(kind)this.enqueue({kind,platform:j.platform,accountId:j.accountId,jobId:j.id,expectedStatus:j.status,phase:phase==='ready'?'ready':''},'job:'+j.id+':'+version)
        reminded=this.now()
      }
      if(old && this.config().reminders && j.status==='waiting' && (!j.videoId || phase==='ready') && this.now()-reminded>=3600000){
        this.enqueue({kind:'reminder',platform:j.platform,accountId:j.accountId,jobId:j.id,expectedStatus:'waiting',phase:phase==='ready'?'ready':''},'reminder:'+j.id+':'+Math.floor(this.now()/3600000));reminded=this.now()
      }
      if(!old || old.state!==state || old.reminded!==reminded)this.db.prepare('INSERT OR REPLACE INTO notice_jobs VALUES(?,?,?,?)').run(j.id,state,version,reminded)
    }
  }
  async flush(){
    if(this.busy)return
    this.busy=true
    try{
      for(const channel of ['desktop','feishu']){
        const config=this.config();if(!config.enabled || !config[channel])continue
        const now=this.now(),last=this.db.prepare('SELECT MAX(time) AS t,count(*) AS n FROM notice_attempts WHERE channel=? AND time>?').get(channel,now-3600000)
        if(last.n>=config.maxPerHour || last.t!=null && now-last.t<config.intervalSeconds*1000)continue
        const pending=this.db.prepare(`SELECT id,payload,created FROM notice_events WHERE ${channel}='queued' ORDER BY created,rowid LIMIT 100`).all()
        const selected=[]
        for(const row of pending){
          const event=JSON.parse(row.payload)
          if(now-row.created>1800000 || !this.isCurrent(event))this.db.prepare(`UPDATE notice_events SET ${channel}='stale' WHERE id=?`).run(row.id)
          else if(selected.length<10)selected.push({...row,event})
        }
        if(!selected.length)continue
        const attempt=randomUUID()
        this.db.exec('SAVEPOINT notice_send')
        try{this.db.prepare('INSERT INTO notice_attempts VALUES(?,?,?,?)').run(attempt,channel,now,'sending')
          for(const r of selected)this.db.prepare(`UPDATE notice_events SET ${channel}='sending' WHERE id=?`).run(r.id)
          this.db.exec('RELEASE notice_send')
        }catch(e){this.db.exec('ROLLBACK TO notice_send; RELEASE notice_send');throw e}
        let status='unknown',timer
        const controller=new AbortController()
        try{
          const body=card(selected.map(r=>r.event),now)
          const deliver=async()=>{
          if(channel==='desktop'){await this.desktop({title:'发条 Fatio',body:lines(selected.map(r=>r.event)).join('\n')});return 'sent'}
          else{
            const encrypted=this.db.prepare('SELECT credentials FROM notice_settings WHERE id=1').get()?.credentials
            const credential=JSON.parse(await this.crypto.decrypt(encrypted)),url=webhook(credential.webhook)
            if(controller.signal.aborted)throw Error('cancelled')
            if(!this.config().enabled || !this.config().feishu || this.db.prepare('SELECT credentials FROM notice_settings WHERE id=1').get()?.credentials!==encrypted)return 'cancelled'
            const response=await this.request(url,{method:'POST',headers:{'Content-Type':'application/json'},redirect:'error',signal:controller.signal,body:JSON.stringify(signed(body,credential.signingSecret,now))})
            if(!response.ok)return 'rejected'
            const data=await response.json();return data.code===0?'sent':'rejected'
          }
          }
          status=await Promise.race([deliver(),new Promise((_,reject)=>{timer=setTimeout(()=>{controller.abort();reject(Error('timeout'))},this.timeoutMs)})])
        }catch{status='unknown'}finally{clearTimeout(timer)}
        this.db.prepare('UPDATE notice_attempts SET status=? WHERE id=?').run(status,attempt)
        for(const row of selected)this.db.prepare(`UPDATE notice_events SET ${channel}=? WHERE id=?`).run(status,row.id)
      }
    }finally{this.busy=false}
  }
}
module.exports={Notifications,card,signed,webhook,cleanEvent,states,kinds,defaults}
