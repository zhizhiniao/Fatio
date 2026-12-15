const {states}=require('./notifications.cjs')
class LoginHealth{
  constructor(db,{probe,attention=()=>{},busy=()=>false,changed=()=>{},timeoutMs=20000,now=()=>Date.now()}={}){
    Object.assign(this,{db,probe,attention,busy,changed,timeoutMs,now,running:false,done:0,total:0,controller:null})
    db.exec('CREATE TABLE IF NOT EXISTS login_health(accountId TEXT PRIMARY KEY,status TEXT NOT NULL,checked INTEGER NOT NULL); CREATE TABLE IF NOT EXISTS login_health_runs(id INTEGER PRIMARY KEY,started INTEGER NOT NULL); CREATE TABLE IF NOT EXISTS login_health_settings(key TEXT PRIMARY KEY,value TEXT NOT NULL)')
    this.startupAttempted=false
  }
  startupEnabled(){return this.db.prepare("SELECT value FROM login_health_settings WHERE key='startup'").get()?.value!=='0'}
  saveStartup(on){if(typeof on!=='boolean')throw Error('启动体检开关无效');this.db.prepare("INSERT OR REPLACE INTO login_health_settings VALUES('startup',?)").run(on?'1':'0');return this.status()}
  startup(ids){if(this.startupAttempted)return this.status();this.startupAttempted=true;if(!this.startupEnabled() || !ids.length)return this.status();return this.start(ids,{silent:true})}
  status(){return {running:this.running,done:this.done,total:this.total,startupEnabled:this.startupEnabled(),lastRun:this.db.prepare('SELECT started FROM login_health_runs WHERE id=1').get()?.started || null,
    accounts:this.db.prepare("SELECT a.id,a.platform,a.name,COALESCE(h.status,'unchecked') AS status,h.checked FROM accounts a LEFT JOIN login_health h ON h.accountId=a.id WHERE a.archived=0 ORDER BY a.rowid").all()}}
  start(ids,{silent=false}={}){
    if(this.running)return this.status()
    if(!Array.isArray(ids) || ids.length>50 || ids.some(id=>typeof id!=='string'))throw Error('每次最多体检50个账号')
    const accounts=[...new Set(ids)].map(id=>this.db.prepare('SELECT * FROM accounts WHERE id=? AND archived=0').get(id))
    if(accounts.some(a=>!a))throw Error('体检账号不存在或已移除')
    this.running=true;this.done=0;this.total=accounts.length;this.controller=new AbortController()
    this.db.prepare('INSERT OR REPLACE INTO login_health_runs VALUES(1,?)').run(this.now())
    this.promise=this.run(accounts,this.controller.signal,!silent).catch(()=>{}).finally(()=>{this.running=false;this.changed()})
    this.changed()
    return this.status()
  }
  cancel(){this.controller?.abort()}
  async run(accounts,signal,notify=true){
    for(const a of accounts){
      if(signal.aborted)break
      if(!this.db.prepare('SELECT 1 FROM accounts WHERE id=? AND archived=0 AND identity=?').get(a.id,a.identity))continue
      let state='unavailable',timer
      const controller=new AbortController(),cancel=()=>controller.abort();signal.addEventListener('abort',cancel,{once:true})
      try{
        if(this.busy(a))state='busy'
        else state=await Promise.race([this.probe(a,{signal:controller.signal}),new Promise(resolve=>{timer=setTimeout(()=>{controller.abort();resolve('unavailable')},this.timeoutMs);controller.signal.addEventListener('abort',()=>resolve('unavailable'),{once:true})})])
      }catch{state='unavailable'}finally{clearTimeout(timer);signal.removeEventListener('abort',cancel)}
      if(signal.aborted)break
      if(!Object.hasOwn(states,state))state='unavailable'
      const previous=this.db.prepare('SELECT status FROM login_health WHERE accountId=?').get(a.id)?.status
      const checked=this.now()
      this.db.prepare('INSERT OR REPLACE INTO login_health VALUES(?,?,?)').run(a.id,state,checked)
      this.done++
      this.changed()
      if(notify && ['mismatch','login_required','unavailable'].includes(state) && previous!==state){try{this.attention(a,state,checked)}catch{}}
    }
  }
}
module.exports={LoginHealth}
