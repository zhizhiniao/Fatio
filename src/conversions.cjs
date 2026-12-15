const {ExternalSync}=require('./external-sync.cjs'),data=require('./conversion-data.cjs')
function guard(next,previous){
 if(!previous)return
 if(next.source_id!==previous.source_id||next.mode!==previous.mode)throw Error('外部快照来源编号或测试模式改变，请明确配置新的来源')
 const products=new Map(next.products.map(p=>[p.id,p])),events=new Map(next.events.map(e=>[e.id,JSON.stringify(e)]))
 for(const p of previous.products){const n=products.get(p.id);if(!n||n.currency!==p.currency||n.currency_exponent!==p.currency_exponent)throw Error('外部快照历史产品或币种精度改变，未覆盖旧数据')}
 for(const e of previous.events)if(events.get(e.id)!==JSON.stringify(e))throw Error('外部快照历史事件被删除或改写，未覆盖旧数据')
}
function fromDb(db,options){
 if(!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='conversion_snapshot'").get())return data.report(null)
 const row=db.prepare('SELECT payload,error,fetched FROM conversion_snapshot WHERE id=1').get()
 if(!row?.payload)return {...data.report(null),sync_failed:!!row?.error}
 try{const snapshot=data.validate(JSON.parse(row.payload));return {...data.report(snapshot,options),fetched_at:row.fetched,sync_failed:!!row.error,stale:Date.now()-snapshot.manifest.exported_at>48*3600000}}
 catch(e){if(options)throw e;return {schema:1,state:'unavailable',message:'转化来源数据未通过核对，未显示成交或收入',products:[]}}
}
class Conversions{
 constructor(db,options={}){
  this.db=db;this.provider=new ExternalSync(db,{...options,table:'conversion_snapshot',validateSnapshot:data.validate,beforeCommit:guard})
  db.exec('CREATE TABLE IF NOT EXISTS conversion_receipts(snapshot_id TEXT PRIMARY KEY,source_id TEXT NOT NULL,exported INTEGER NOT NULL,fetched INTEGER NOT NULL,products INTEGER NOT NULL,events INTEGER NOT NULL)')
 }
 status(){return {source:this.provider.status(),report:fromDb(this.db)}}
 save(value){return this.provider.save(value)}
 async pull(){const out=await this.provider.pull(),s=this.provider.snapshot();this.db.prepare('INSERT OR IGNORE INTO conversion_receipts VALUES(?,?,?,?,?,?)').run(s.manifest.snapshot_id,s.source_id,s.manifest.exported_at,Date.now(),s.products.length,s.events.length);return out}
 async poll(){if(this.provider.config().enabled&&!this.provider.busy&&Date.now()>=this.provider.next)return this.pull()}
 report(options){return fromDb(this.db,options)}
 link(options){return data.campaignLink(this.provider.snapshot(),options)}
}
module.exports={Conversions,fromDb,guard}
