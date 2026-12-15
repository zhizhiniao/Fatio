const {createHash}=require('node:crypto')
const TYPES=['visit','signup','membership','order_created','order_paid','refund']
const MAX=8*1024*1024
function id(v,optional=false){if(optional&&(v==null||v===''))return null;if(typeof v!=='string'||!/^[A-Za-z0-9_-]{1,128}$/.test(v))throw Error('快照标识需为不含个人信息的稳定编号');return v}
function integer(v){if(!Number.isSafeInteger(v)||v<0)throw Error('快照时间、金额或数量需为精确非负整数');return v}
function landing(v){if(v==null||v==='')return null;let u;try{u=new URL(v)}catch{throw Error('快照产品链接无效')}
 if(u.protocol!=='https:'||u.username||u.password||u.hash||u.search||u.port)throw Error('快照产品链接需为不含凭据和查询参数的HTTPS地址');return u.href}
function clean(raw,at){
 if(!['production','test'].includes(raw.mode))throw Error('快照须声明production或test数据模式')
 const c=raw.coverage;if(!c||integer(c.from)>=integer(c.to)||c.to>at||!Array.isArray(c.stages)||c.stages.some(t=>!TYPES.includes(t)))throw Error('快照覆盖区间或采集阶段无效')
 if(!Array.isArray(raw.products)||raw.products.length>1000||!Array.isArray(raw.events)||raw.events.length>100000)throw Error('快照产品或事件列表无效')
 const products=raw.products.map(p=>{if(typeof p.name!=='string'||!p.name.trim()||p.name.length>100||!/^[A-Z]{3}$/.test(p.currency)||!Number.isInteger(p.currency_exponent)||p.currency_exponent<0||p.currency_exponent>6)throw Error('快照产品名称、币种或金额精度无效')
  return {id:id(p.id),name:p.name.trim(),currency:p.currency,currency_exponent:p.currency_exponent,landing_url:landing(p.landing_url)}})
 const pMap=new Map(products.map(p=>[p.id,p]));if(pMap.size!==products.length)throw Error('快照产品编号重复')
 const events=raw.events.map(e=>{
  const p=pMap.get(e.product_id);if(!p||!TYPES.includes(e.type)||!c.stages.includes(e.type))throw Error('快照事件产品或阶段不在声明范围内')
  const occurred_at=integer(e.occurred_at);if(occurred_at>=c.to)throw Error('快照事件超出已覆盖时间')
  const subject=e.subject_id==null?null:String(e.subject_id);if(subject!==null&&!/^[a-f0-9]{64}$/.test(subject))throw Error('快照访客标识只接受来源侧生成的64位匿名哈希，不接受姓名、邮箱或手机号')
  let attribution=null
  if(e.attribution){if(!['source_recorded','first_touch','last_touch'].includes(e.attribution.model))throw Error('快照归因模型未声明');attribution={model:e.attribution.model,channel:id(e.attribution.channel,true),campaign:id(e.attribution.campaign,true),content_id:id(e.attribution.content_id,true),work_id:id(e.attribution.work_id,true)}}
  const money=['order_paid','refund'].includes(e.type),order=['order_created','order_paid','refund'].includes(e.type)
  if(money&&e.currency!==p.currency)throw Error('快照付款或退款币种与产品不符')
  return {id:id(e.id),product_id:p.id,type:e.type,occurred_at,subject_id:subject,order_id:order?id(e.order_id):null,
    amount_minor:money?integer(e.amount_minor):null,currency:money?p.currency:null,attribution}
 })
 if(new Set(events.map(e=>e.id)).size!==events.length)throw Error('快照事件编号重复，生产方须先按事件ID去重')
 const result={source_id:id(raw.source_id),mode:raw.mode,coverage:{from:c.from,to:c.to,stages:[...new Set(c.stages)].sort()},products,events}
 ledger(result);return result
}
function pack(raw,exported_at=Date.now()){
 integer(exported_at);const data=clean(raw,exported_at),snapshot_id=createHash('sha256').update(JSON.stringify({exported_at,...data})).digest('hex')
 const out={manifest:{schema:1,kind:'conversion',exported_at,snapshot_id,counts:{products:data.products.length,events:data.events.length}},...data};report(out);return out
}
function validate(raw,now=Date.now()){
 if(raw?.manifest?.schema!==1||raw.manifest.kind!=='conversion'||!Number.isSafeInteger(raw.manifest.exported_at)||raw.manifest.exported_at>now+60000)throw Error('快照需为schema=1、kind=conversion的完整转化数据')
 const data=pack(raw,raw.manifest.exported_at)
 if(data.manifest.snapshot_id!==raw.manifest.snapshot_id||data.products.length!==raw.manifest.counts?.products||data.events.length!==raw.manifest.counts?.events)throw Error('快照摘要或条数不一致')
 if(Buffer.byteLength(JSON.stringify(data))>MAX)throw Error('快照超过8MB')
 return data
}
function ledger(data){
 const paid=new Map(),refunds=[],duplicates=[]
 for(const e of data.events)if(e.type==='order_paid'){
  const key=e.product_id+'|'+e.order_id,old=paid.get(key)
  if(old){if(['amount_minor','currency','subject_id','occurred_at'].some(k=>old[k]!==e[k])||JSON.stringify(old.attribution)!==JSON.stringify(e.attribution))throw Error('快照同一订单产品的付款记录冲突');duplicates.push(e.id)}else paid.set(key,e)
 }
 const sums=new Map()
 for(const e of data.events)if(e.type==='refund'){
  const key=e.product_id+'|'+e.order_id,p=paid.get(key)
  if(!p){refunds.push({...e,reconciled:false});continue}
  if(e.occurred_at<p.occurred_at)throw Error('快照退款时间早于付款')
  const total=(sums.get(key)||0)+e.amount_minor;if(!Number.isSafeInteger(total)||total>p.amount_minor)throw Error('快照累计退款超过该产品已收款')
  sums.set(key,total);refunds.push({...e,reconciled:true,payment:p})
 }
 return {paid:[...paid.values()],refunds,duplicates}
}
const inWindow=(e,from,to)=>e.occurred_at>=from&&e.occurred_at<to
function total(values){const n=values.reduce((a,b)=>a+b,0);if(!Number.isSafeInteger(n))throw Error('快照金额合计超出精确整数范围');return n}
function report(data,options={}){
 if(!data)return {schema:1,state:'unconnected',message:'未接入真实转化来源，当前无法判断成交或收入',products:[]}
 const from=options.from??data.coverage.from,to=options.to??data.coverage.to
 if(!Number.isSafeInteger(from)||!Number.isSafeInteger(to)||from>=to)throw Error('请选择有效UTC统计区间')
 const complete=from>=data.coverage.from&&to<=data.coverage.to,l=ledger(data),stages=new Set(data.coverage.stages)
 const selected=options.product_id?data.products.filter(p=>p.id===options.product_id):data.products
 if(options.product_id&&!selected.length)throw Error('产品不存在')
 const products=selected.map(p=>{
  const all=data.events.filter(e=>e.product_id===p.id),period=all.filter(e=>inWindow(e,from,to)),known=t=>stages.has(t)&&complete
  const count=t=>known(t)?period.filter(e=>e.type===t).length:null
  const payments=l.paid.filter(e=>e.product_id===p.id&&inWindow(e,from,to)),refunds=l.refunds.filter(e=>e.product_id===p.id&&inWindow(e,from,to))
  const gross=known('order_paid')?total(payments.map(e=>e.amount_minor)):null,refund=known('refund')&&refunds.every(e=>e.reconciled)?total(refunds.map(e=>e.amount_minor)):null
  const first=new Map(),registered=new Map(),members=new Set(),customers=new Set()
  for(const e of period.filter(e=>e.type==='visit'&&e.subject_id).sort((a,b)=>a.occurred_at-b.occurred_at))if(!first.has(e.subject_id))first.set(e.subject_id,e.occurred_at)
  for(const e of period.filter(e=>e.type==='signup'&&e.subject_id).sort((a,b)=>a.occurred_at-b.occurred_at))if(first.has(e.subject_id)&&e.occurred_at>=first.get(e.subject_id)&&!registered.has(e.subject_id))registered.set(e.subject_id,e.occurred_at)
  for(const e of period.filter(e=>e.type==='membership'&&e.subject_id))if(registered.has(e.subject_id)&&e.occurred_at>=registered.get(e.subject_id))members.add(e.subject_id)
  for(const e of payments)if(e.subject_id&&registered.has(e.subject_id)&&e.occurred_at>=registered.get(e.subject_id))customers.add(e.subject_id)
  const missingBy=Object.fromEntries(['visit','signup','membership','order_paid'].map(t=>[t,period.filter(e=>e.type===t&&!e.subject_id).length]))
  const missing=Object.values(missingBy).reduce((a,b)=>a+b,0),cohortReady=known('visit')&&known('signup')&&missingBy.visit===0&&missingBy.signup===0
  const ratio=(a,b,ready)=>ready&&b>0?a/b:null
  const channels=new Map(),campaigns=new Map()
  const group=(map,key,e)=>{const k=key || 'unattributed';if(!map.has(k))map.set(k,{key:k,paid_orders:0,gross_minor:0,refund_minor:0});const row=map.get(k);row.paid_orders++;row.gross_minor=total([row.gross_minor,e.amount_minor])}
  for(const e of payments){group(channels,e.attribution?.channel,e);group(campaigns,e.attribution?.campaign,e)}
  for(const r of refunds.filter(r=>r.reconciled))for(const [map,key] of [[channels,r.payment.attribution?.channel],[campaigns,r.payment.attribution?.campaign]]){const k=key||'unattributed';if(!map.has(k))map.set(k,{key:k,paid_orders:0,gross_minor:0,refund_minor:0});map.get(k).refund_minor=total([map.get(k).refund_minor,r.amount_minor])}
  const groups=map=>[...map.values()].map(r=>({...r,paid_orders:known('order_paid')?r.paid_orders:null,gross_minor:known('order_paid')?r.gross_minor:null,refund_minor:refund!==null?r.refund_minor:null}))
  return {id:p.id,name:p.name,currency:p.currency,currency_exponent:p.currency_exponent,
    counts:{visit_records:count('visit'),signup_records:count('signup'),membership_records:count('membership'),orders_created:known('order_created')?new Set(period.filter(e=>e.type==='order_created').map(e=>e.order_id)).size:null,paid_orders:known('order_paid')?new Set(payments.map(e=>e.order_id)).size:null},
    money:{gross_minor:gross,refund_minor:refund,net_received_minor:gross!==null&&refund!==null?gross-refund:null},
    funnel:{visitors:known('visit')&&missingBy.visit===0?first.size:null,signup_from_visit:cohortReady?registered.size:null,membership_from_signup:cohortReady&&known('membership')&&missingBy.membership===0?members.size:null,paid_from_signup:cohortReady&&known('order_paid')&&missingBy.order_paid===0?customers.size:null,
      visit_to_signup:ratio(registered.size,first.size,cohortReady),signup_to_membership:ratio(members.size,registered.size,cohortReady&&known('membership')&&missingBy.membership===0),signup_to_paid:ratio(customers.size,registered.size,cohortReady&&known('order_paid')&&missingBy.order_paid===0)},
    channels:groups(channels),campaigns:groups(campaigns),quality:{missing_subjects:missing,unattributed_paid_orders:payments.filter(e=>!e.attribution?.channel).length,unreconciled_refunds:refunds.filter(e=>!e.reconciled).length,duplicate_payments_ignored:l.duplicates.length}}
 })
 return {schema:1,state:'connected',mode:data.mode,source_id:data.source_id,exported_at:data.manifest.exported_at,snapshot_id:data.manifest.snapshot_id,period:{from,to,complete},coverage:data.coverage,products,
   note:'期间记录与同一批访客漏斗分别计算；归因仅复述来源记录，不能证明因果。金额为分摊到该产品的实际收退金额，净收款不等于利润。'}
}
function campaignLink(data,{product_id,channel,campaign,content_id}){
 const p=data?.products.find(p=>p.id===product_id);if(!p?.landing_url)throw Error('尚未配置该产品的真实购买页地址')
 const u=new URL(p.landing_url);u.searchParams.set('utm_source',id(channel));u.searchParams.set('utm_medium','content');u.searchParams.set('utm_campaign',id(campaign));if(content_id)u.searchParams.set('utm_content',id(content_id));return u.href
}
module.exports={TYPES,pack,validate,ledger,report,campaignLink}
