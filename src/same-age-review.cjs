const fs=require('node:fs/promises')
const {createHash,randomUUID}=require('node:crypto')
const {platforms}=require('./catalog.cjs')
const H=3600000,ages={1:.25,24:6,72:12,168:24,720:72}
const fields=['views','likes','comments','shares','collects']
const published=new Set(['已发布','已发表','已有平台回执','仅自己可见','仅好友可见','平台已有记录','报表导入'])
function options(raw={}){
  const ageHours=raw.ageHours ?? 24,toleranceHours=raw.toleranceHours ?? ages[ageHours]
  if(!Object.hasOwn(ages,ageHours) || typeof ageHours!=='number' || !Number.isFinite(toleranceHours) || toleranceHours<0 || toleranceHours>Math.min(72,ageHours) || !Number.isSafeInteger(toleranceHours*H))throw Error('同龄时点或容差无效')
  if(raw.platform && !Object.hasOwn(platforms,raw.platform))throw Error('复盘平台无效')
  if(raw.accountId && (typeof raw.accountId!=='string' || raw.accountId.length>100))throw Error('复盘账号无效')
  if(!fields.includes(raw.metric || 'views'))throw Error('复盘指标无效')
  return {ageHours,toleranceHours,platform:raw.platform || '',accountId:raw.accountId || '',metric:raw.metric || 'views'}
}
function postedMs(value){return Number.isSafeInteger(value) && value>0?value<1e11?value*1000:value:null}
function kind(work){
  if(work.jobId)return work.videoId?'video':'article'
  if(/\/(?:video|short-video|reel)\//i.test(work.url))return 'video'
  if(/\/read\//i.test(work.url) || work.platform==='wechat')return 'article'
  return 'unknown'
}
function reason(row){
  return ({unpublished:'作品尚未确认发表',unknown_posted:'缺少有效的作品发布时间',future_posted:'作品发布时间晚于当前时间',not_due:'尚未到目标发布年龄',no_sample:'容差内没有采样',invalid_sample:'采样数据无效',missing_metric:'目标指标缺失或沿用旧值',ready:'可查看'})[row.status]
}
function readSameAge(db,raw={},now=Date.now()){
  const spec=options(raw)
  if(!Number.isSafeInteger(now) || now<=0)throw Error('复盘时间无效')
  db.exec('SAVEPOINT fatio_same_age_read')
  try{
    if(spec.accountId && !db.prepare('SELECT 1 FROM accounts WHERE id=? AND archived=0').get(spec.accountId))throw Error('复盘账号已移除或不存在')
    const works=db.prepare(`SELECT w.id,w.accountId,w.platform,w.itemId,w.title,w.url,w.status,w.posted,w.jobId,j.videoId,a.name AS account
      FROM native_works w JOIN accounts a ON a.id=w.accountId LEFT JOIN jobs j ON j.id=w.jobId
      WHERE a.archived=0 AND (?='' OR w.platform=?) AND (?='' OR w.accountId=?) ORDER BY w.posted DESC,w.id LIMIT 10001`)
      .all(spec.platform,spec.platform,spec.accountId,spec.accountId)
    const before=db.prepare('SELECT time,metrics FROM native_samples WHERE workId=? AND time BETWEEN ? AND ? ORDER BY time DESC LIMIT 1')
    const after=db.prepare('SELECT time,metrics FROM native_samples WHERE workId=? AND time BETWEEN ? AND ? ORDER BY time ASC LIMIT 1')
    const rows=works.slice(0,10000).map(w=>{
      const postedAt=postedMs(w.posted),row={workId:w.id,accountId:w.accountId,account:w.account,platform:w.platform,title:w.title,url:w.url,kind:kind(w),visibility:w.status==='仅自己可见'?'private':w.status==='仅好友可见'?'friends':['平台已有记录','报表导入'].includes(w.status)?'unknown':'public',
        postedAt,publishedTimeBasis:'work.posted',targetAt:postedAt?postedAt+spec.ageHours*H:null,sampleAt:null,sampleAgeHours:null,offsetMinutes:null,
        source:null,timeBasis:null,metrics:Object.fromEntries(fields.map(k=>[k,null])),fieldTimes:{},missingFields:[...fields],staleFields:[],baseline:null,delta:null,changePercent:null}
      if(!published.has(w.status))row.status='unpublished'
      else if(!postedAt || !Number.isSafeInteger(postedAt))row.status='unknown_posted'
      else if(postedAt>now)row.status='future_posted'
      else if(row.targetAt>now)row.status='not_due'
      else{
        const start=Math.max(postedAt,row.targetAt-spec.toleranceHours*H),end=Math.min(now,row.targetAt+spec.toleranceHours*H)
        const candidates=[before.get(w.id,start,Math.min(row.targetAt,end)),after.get(w.id,row.targetAt,end)].filter(Boolean)
          .sort((a,b)=>Math.abs(a.time-row.targetAt)-Math.abs(b.time-row.targetAt) || a.time-b.time)
        const sample=candidates[0]
        row.status=sample?'missing_metric':'no_sample'
        if(sample){
          row.sampleAt=sample.time;row.sampleAgeHours=(sample.time-postedAt)/H;row.offsetMinutes=(sample.time-row.targetAt)/60000
          try{
            const m=JSON.parse(sample.metrics)
            if(!m || typeof m!=='object' || Array.isArray(m) || !Number.isSafeInteger(sample.time))throw Error('bad sample')
            row.source=typeof m._source==='string'?m._source:'来源未记录'
            row.timeBasis=m._times && typeof m._times==='object'?'field':'snapshot'
            for(const k of fields){
              const t=m._times?.[k] ?? (row.timeBasis==='snapshot'?sample.time:null)
              row.fieldTimes[k]=row.timeBasis==='field' && Number.isSafeInteger(t)?t:null
              if(t!==sample.time){if(m[k]!=null)row.staleFields.push(k);continue}
              if(Number.isSafeInteger(m[k]) && m[k]>=0)row.metrics[k]=m[k]
            }
            row.missingFields=fields.filter(k=>row.metrics[k]===null)
            if(row.metrics[spec.metric]!==null)row.status='ready'
          }catch{row.status='invalid_sample'}
        }
      }
      row.reason=reason(row)
      row.groupKey=JSON.stringify([row.platform,row.accountId,row.kind,row.visibility,row.source,row.timeBasis])
      return row
    })
    const groups=new Map()
    for(const row of rows.filter(r=>r.status==='ready')){
      if(!groups.has(row.groupKey))groups.set(row.groupKey,[])
      groups.get(row.groupKey).push(row)
    }
    const summaries=[]
    for(const [key,items] of groups){
      items.sort((a,b)=>a.postedAt-b.postedAt || a.workId.localeCompare(b.workId))
      for(let i=1;i<items.length;i++){
        if(items[i].kind==='unknown' || items[i].visibility==='unknown' || items[i].timeBasis==='snapshot' || items[i].source==='来源未记录')continue
        const current=items[i],previous=items.slice(0,i).reverse().find(p=>p.postedAt<current.postedAt && Math.abs((p.sampleAt-p.postedAt)-(current.sampleAt-current.postedAt))<=spec.toleranceHours*H)
        if(!previous)continue
        const value=previous.metrics[spec.metric]
        current.baseline={workId:previous.workId,title:previous.title,value,sampleAt:previous.sampleAt,sampleAgeHours:previous.sampleAgeHours,ageGapMinutes:Math.abs((previous.sampleAt-previous.postedAt)-(current.sampleAt-current.postedAt))/60000}
        current.delta=current.metrics[spec.metric]-value
        current.changePercent=value>0?current.delta/value*100:null
      }
      const values=items.map(r=>r.metrics[spec.metric]).sort((a,b)=>a-b),n=values.length
      summaries.push({key,platform:items[0].platform,accountId:items[0].accountId,account:items[0].account,kind:items[0].kind,source:items[0].source,timeBasis:items[0].timeBasis,count:n,
        median:n%2?values[(n-1)/2]:(values[n/2-1]+values[n/2])/2,paired:items.filter(r=>r.baseline).length})
    }
    const report={schemaVersion:1,generatedAt:now,options:spec,rows,groups:summaries,truncated:works.length>10000,
      counts:{total:rows.length,ready:rows.filter(r=>r.status==='ready').length,paired:rows.filter(r=>r.baseline).length,excluded:rows.filter(r=>r.status!=='ready').length},
      notes:['年龄起点只用作品发布时间，不用排期或任务创建时间。','选择目标时点容差内最近快照，同距优先较早快照；不会用最新累计值代替历史。','容差表示目标时点前后范围；成对样本的实际年龄差也不得超过该容差。','缺失或沿用字段保持空值；字段时刻、来源、类型或可见范围不明时只展示，不生成对照。','只在相同平台、账号、作品类型、可见范围、来源及时间口径内比较。','数值差异是描述，不证明标题、封面或其他因素造成结果。']}
    db.exec('RELEASE fatio_same_age_read')
    return report
  }catch(e){db.exec('ROLLBACK TO fatio_same_age_read; RELEASE fatio_same_age_read');throw e}
}
function csvCell(value){
  if(value==null)return '""'
  let s=String(value)
  if(typeof value==='string' && /^[\s]*[=+\-@]/.test(s))s="'"+s
  return '"'+s.replace(/"/g,'""')+'"'
}
const iso=t=>Number.isSafeInteger(t) && Number.isFinite(new Date(t).getTime())?new Date(t).toISOString():null
function serialize(report,format){
  if(format==='json')return JSON.stringify(report,null,2)+'\n'
  if(format!=='csv')throw Error('导出格式无效')
  const columns=['workId','accountId','account','platform','kind','visibility','title','url','postedAtUTC','targetAtUTC','sampleAtUTC','sampleAgeHours','offsetMinutes','ageHours','toleranceHours','source','timeBasis','status','reason','missingFields','staleFields',...fields,...fields.map(k=>k+'TimeUTC'),'comparisonMetric','baselineWorkId','baselineValue','baselineAgeGapMinutes','delta','changePercent']
  const data=report.rows.map(r=>{
    const value={...r,...r.metrics,postedAtUTC:iso(r.postedAt),targetAtUTC:iso(r.targetAt),sampleAtUTC:iso(r.sampleAt),ageHours:report.options.ageHours,toleranceHours:report.options.toleranceHours,
      comparisonMetric:report.options.metric,baselineWorkId:r.baseline?.workId,baselineValue:r.baseline?.value,baselineAgeGapMinutes:r.baseline?.ageGapMinutes}
    for(const k of fields)value[k+'TimeUTC']=iso(r.fieldTimes[k])
    return columns.map(k=>csvCell(value[k])).join(',')
  })
  return '\uFEFF'+[columns.map(csvCell).join(','),...data].join('\r\n')+'\r\n'
}
async function exportReview(report,file,format){
  const content=serialize(report,format)
  try{await fs.writeFile(file,content,{flag:'wx'})}
  catch(e){if(e.code==='EEXIST')throw Object.assign(Error('文件已存在，请选择新文件名；原文件未覆盖'),{code:'EEXIST'});throw e}
  return {file,rows:report.rows.length,sha256:createHash('sha256').update(content).digest('hex'),generatedAt:report.generatedAt}
}
class ReviewSnapshots{
  constructor(){this.items=new Map()}
  put(report){const token=randomUUID();for(const [key,item] of this.items)if(Date.now()-item.at>600000)this.items.delete(key)
    if(this.items.size>=10)this.items.delete(this.items.keys().next().value)
    this.items.set(token,{at:Date.now(),report});return {...report,token}}
  get(token){const item=this.items.get(token);if(!item || Date.now()-item.at>600000)throw Error('复盘快照已过期，请重新查看后导出');return item.report}
}
module.exports={readSameAge,serialize,exportReview,ReviewSnapshots,options,fields,ages}
