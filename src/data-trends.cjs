const H=3600000,fields=['followers','likes','comments','views']
const dayKey=t=>{const d=new Date(t);return [d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-')}
function readTrends(db,accounts,now=Date.now()){
 const active=new Set(accounts.map(a=>a.id)),monthStart=new Date(now);monthStart.setDate(1);monthStart.setHours(0,0,0,0);monthStart.setMonth(monthStart.getMonth()-5)
 const lastHour=Math.floor(now/H)*H,today=new Date(now);today.setHours(0,0,0,0)
 const dates=n=>Array.from({length:n},(_,i)=>{const d=new Date(today);d.setDate(d.getDate()-n+1+i);return d})
 const specs={day:{label:'近24小时',unit:'小时',start:lastHour-23*H,buckets:Array.from({length:24},(_,i)=>{const t=lastHour-(23-i)*H,d=new Date(t);return {key:String(t),label:String(d.getHours()).padStart(2,'0')+':00',full:dayKey(t)+' '+String(d.getHours()).padStart(2,'0')+':00'}})},week:{label:'近7天',unit:'天',start:dates(7)[0].getTime(),buckets:dates(7).map(d=>({key:dayKey(d),label:dayKey(d).slice(5).replace('-','/'),full:dayKey(d)}))},month:{label:'近30天',unit:'天',start:dates(30)[0].getTime(),buckets:dates(30).map(d=>({key:dayKey(d),label:dayKey(d).slice(5).replace('-','/'),full:dayKey(d)}))},half:{label:'近6个月',unit:'月',start:monthStart.getTime(),buckets:Array.from({length:6},(_,i)=>{const d=new Date(monthStart);d.setMonth(d.getMonth()+i);return {key:dayKey(d).slice(0,7),label:d.getMonth()+1+'月',full:dayKey(d).slice(0,7)+(i===5?'（本月进行中）':'')}})}}
 const values=Object.fromEntries(Object.keys(specs).map(k=>[k,{}]))
 const add=(range,id,key,metric,value)=>{if(!active.has(id))return;const a=values[range][id]??={};const m=a[metric]??={};m[key]=(m[key]??0)+value}
 function pairs(rows,keys,reading){
  const previous=new Map()
  for(const row of rows){const data=reading(row);let byRange=previous.get(row.id);if(!byRange){byRange={};previous.set(row.id,byRange)}
   for(const [range,spec] of Object.entries(specs)){
    if(row.time<spec.start||!active.has(row.accountId))continue
    const prev=byRange[range]??={}
    for(const metric of keys){const value=data[metric];if(!Number.isFinite(value)||(data._times?.[metric]??row.time)!==row.time)continue
     if(prev[metric]!=null)add(range,row.accountId,range==='day'?String(Math.floor(row.time/H)*H):dayKey(row.time),metric,value-prev[metric])
     prev[metric]=value
    }
   }
  }
 }
 pairs(db.prepare('SELECT w.accountId,s.workId id,s.time,s.metrics FROM native_samples s JOIN native_works w ON w.id=s.workId WHERE s.time<=? ORDER BY s.workId,s.time').iterate(now),['views','likes','comments'],r=>JSON.parse(r.metrics))
 pairs(db.prepare('SELECT accountId,accountId id,time,followers FROM follower_samples WHERE time<=? ORDER BY accountId,time').iterate(now),['followers'],r=>r)
 // Daily reports override sampled daily changes. They cannot be split into hours.
 for(const row of db.prepare('SELECT accountId,day,change FROM follower_daily WHERE day BETWEEN ? AND ?').iterate(dayKey(monthStart),dayKey(now))){if(!active.has(row.accountId))continue;for(const range of ['week','month','half']){if(row.day<dayKey(specs[range].start))continue;values[range][row.accountId]??={};values[range][row.accountId].followers??={};values[range][row.accountId].followers[row.day]=row.change}}
 for(const [range,spec] of Object.entries(specs)){spec.accounts={};for(const account of accounts){const metrics={};for(const metric of fields){const source=values[range][account.id]?.[metric]||{};metrics[metric]=spec.buckets.map(bucket=>{if(range!=='half')return source[bucket.key]??null;const entries=Object.entries(source).filter(([date])=>date.startsWith(bucket.key));return entries.length?entries.reduce((sum,[,v])=>sum+v,0):null})}spec.accounts[account.id]={platform:account.platform,metrics}}}
 return {ranges:specs,method:'同一时段内两次有效读数计算变化，记在后一次采样时段；日级官方涨粉报告优先。缺失不补零，半年按已有记录汇总。'}
}
module.exports={readTrends}