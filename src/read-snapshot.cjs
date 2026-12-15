const {createHash}=require('node:crypto')
const {platforms}=require('./catalog.cjs')
const MAX=8*1024*1024,fields=['views','likes','comments','shares','collects']
const number=v=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=0?v:null
const text=(v,n=160)=>typeof v==='string'?v.replace(/[\u0000-\u001f]/g,' ').slice(0,n):''
const title=v=>text(String(v||'').split(/\r?\n/)[0],100)
function publicUrl(raw,platform){
  try{const u=new URL(raw);if(u.protocol!=='https:'||u.username||u.password||u.port||!platforms[platform]?.domains.some(d=>u.hostname===d||u.hostname.endsWith('.'+d)))return null
    for(const k of [...u.searchParams.keys()])if(!['v','__biz','mid','idx','sn','objectId'].includes(k))u.searchParams.delete(k)
    u.hash='';return u.href
  }catch{return null}
}
function projection(raw,now=Date.now()){
  const arr=(v,n=100000)=>{if(!Array.isArray(v)||v.length>n)throw Error('快照列表格式或条数无效');return v}
  const stamp=v=>{if(v==null)return null;if(number(v)===null||v>now+60000)throw Error('快照时间无效');return v}
  const counts=v=>Object.fromEntries(fields.map(k=>[k,v?.[k]==null?null:(number(v[k])??(()=>{throw Error('指标必须是精确非负整数或null')})())]))
  const observed=v=>Object.fromEntries(fields.map(k=>[k,stamp(v?.[k])]))
  const quality=v=>Array.isArray(v)?v.filter(k=>['stale','zero_then_jump','suspect_floor'].includes(k)):[]
  const accounts=arr(raw.accounts,10000).map(a=>({id:text(a.id,256),platform:text(a.platform,40),display_name:text(a.display_name,80),archived:a.archived===true,
    followers:a.followers==null?null:number(a.followers),followers_checked_at:stamp(a.followers_checked_at)}))
  const works=arr(raw.works).map(w=>({id:text(w.id,256),account_id:text(w.account_id,256),platform:text(w.platform,40),item_id:text(w.item_id,256),title:title(w.title),url:publicUrl(w.url,w.platform),
    visibility:text(w.visibility,40),posted_at:number(w.posted_at)!==null&&w.posted_at<=now?stamp(w.posted_at):null,views_meaning:text(w.views_meaning,12),last_sample_at:stamp(w.last_sample_at),
    latest:w.latest?counts(w.latest):null,latest_observed_at:observed(w.latest_observed_at),quality:quality(w.quality)}))
  const metrics=arr(raw.metrics).map(m=>({work_id:text(m.work_id,256),t:stamp(m.t),...counts(m),observed_at:observed(m.observed_at),quality:quality(m.quality)}))
  const jobs=arr(raw.jobs).map(j=>({id:text(j.id,256),account_id:text(j.account_id,256),kind:j.kind==='video'?'video':'article',status:text(j.status,32),due:number(j.due),created:stamp(j.created)}))
  const followers={samples:arr(raw.followers?.samples).map(r=>({account_id:text(r.account_id,256),t:stamp(r.t),followers:number(r.followers)})),
    daily:arr(raw.followers?.daily).map(r=>{if(!/^\d{4}-\d\d-\d\d$/.test(r.day)||!Number.isSafeInteger(r.change))throw Error('粉丝日报格式无效');return {account_id:text(r.account_id,256),day:r.day,change:r.change}})}
  const unique=(rows,key)=>{const ids=rows.map(r=>r[key]);if(ids.some(id=>!id)||new Set(ids).size!==ids.length)throw Error('快照编号缺失或重复');return new Set(ids)}
  const aIds=unique(accounts,'id'),wIds=unique(works,'id');unique(jobs,'id')
  for(const r of [...works,...jobs,...followers.samples,...followers.daily])if(!aIds.has(r.account_id))throw Error('快照账号关联缺失')
  for(const r of metrics)if(!wIds.has(r.work_id))throw Error('快照作品关联缺失')
  return {accounts,works,metrics,followers,jobs}
}
function packageSnapshot(raw,now=Date.now()){
  const data=projection(raw,now),counts={accounts:data.accounts.length,works:data.works.length,metrics:data.metrics.length,follower_samples:data.followers.samples.length,follower_daily:data.followers.daily.length,jobs:data.jobs.length}
  const snapshot_id=createHash('sha256').update(JSON.stringify({exported_at:now,...data})).digest('hex')
  return {manifest:{schema:1,app:'发条 Fatio',exported_at:now,snapshot_id,counts},...data}
}
function validate(raw,now=Date.now()){
  if(raw?.manifest?.schema!==1||number(raw.manifest.exported_at)===null||raw.manifest.exported_at>now+60000)throw Error('只接受schema=1的完整snapshot.json，且导出时间不能在未来')
  const clean=packageSnapshot(raw,raw.manifest.exported_at)
  if(clean.manifest.snapshot_id!==raw.manifest.snapshot_id||Object.entries(clean.manifest.counts).some(([k,v])=>raw.manifest.counts?.[k]!==v))throw Error('快照摘要或条数不一致，未采用混合或不完整数据')
  if(Buffer.byteLength(JSON.stringify(clean))>MAX)throw Error('快照超过8MB')
  return clean
}
function sum(values){const known=values.filter(v=>number(v)!==null),value=known.reduce((a,b)=>a+b,0);return {value:known.length&&Number.isSafeInteger(value)?value:null,known:known.length,total:values.length}}
function board(snapshot,now=Date.now()){
  const active=snapshot.accounts.filter(a=>!a.archived),ids=new Set(active.map(a=>a.id)),works=snapshot.works.filter(w=>ids.has(w.account_id))
  const rows=active.map(a=>{
    const samples=snapshot.followers.samples.filter(s=>s.account_id===a.id&&s.followers!=null).sort((a,b)=>a.t-b.t),last=samples.at(-1)
    const base=last&&samples.filter(s=>s.t<=last.t-7*86400000&&s.t>=last.t-8*86400000).at(-1)
    const latest=works.filter(w=>w.account_id===a.id).sort((a,b)=>(b.posted_at||0)-(a.posted_at||0)).slice(0,12)
    return {...a,weekly_change:last&&base?last.followers-base.followers:null,works:latest}
  })
  const states={};for(const j of snapshot.jobs)if(ids.has(j.account_id))states[j.status]=(states[j.status]||0)+1
  const latestMetricAt=works.reduce((max,w)=>Object.values(w.latest_observed_at).reduce((n,v)=>v==null?n:Math.max(n||0,v),max),null)
  return {schema:1,snapshot_id:snapshot.manifest.snapshot_id,exported_at:snapshot.manifest.exported_at,served_at:now,latest_metric_at:latestMetricAt,
    stale:now-snapshot.manifest.exported_at>48*3600000,metrics_stale:latestMetricAt==null||now-latestMetricAt>48*3600000,
    summary:{accounts:active.length,works:works.length,followers:sum(active.map(a=>a.followers)),jobs:states},accounts:rows}
}
function widget(snapshot,now=Date.now()){
  const b=board(snapshot,now)
  return {schema:1,exported_at:b.exported_at,latest_metric_at:b.latest_metric_at,served_at:now,stale:b.stale,metrics_stale:b.metrics_stale,
    accounts:b.summary.accounts,works:b.summary.works,followers:b.summary.followers,pending:Object.entries(b.summary.jobs).filter(([k])=>['queued','waiting','uncertain'].includes(k)).reduce((n,[,v])=>n+v,0)}
}
module.exports={MAX,fields,projection,packageSnapshot,validate,publicUrl,board,widget}
