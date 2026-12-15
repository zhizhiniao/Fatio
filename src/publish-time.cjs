const videoPlatforms = new Set(['douyin','xhs','channels','bilibili','kuaishou','tiktok','youtube','instagram'])
function zone(value) {
  const text=String(value || '').trim()
  if(/^(?:UTC|GMT|Z)$/i.test(text)) return 'UTC'
  const offset=/(?:UTC|GMT)\s*([+-])(\d{1,2})(?::?(\d{2}))?/i.exec(text)
  if(offset) {
    const h=+offset[2],m=+(offset[3] || 0)
    if(h>14 || m>59 || (h===14 && m)) throw Error('时区偏移无效')
    return 'UTC'+offset[1]+String(h).padStart(2,'0')+':'+String(m).padStart(2,'0')
  }
  if(/北京时间|中国标准时间/.test(text)) return 'Asia/Shanghai'
  try {return new Intl.DateTimeFormat('en',{timeZone:text}).resolvedOptions().timeZone}
  catch {throw Error('未识别平台时区，请在平台核对')}
}
function wallAt(at, timeZone) {
  const z=zone(timeZone),offset=/^UTC([+-])(\d{2}):(\d{2})$/.exec(z)
  if(offset) return new Date(at+(offset[1]==='+'?1:-1)*(+offset[2]*60 + +offset[3])*60000).toISOString().slice(0,16)
  const p=Object.fromEntries(new Intl.DateTimeFormat('en-CA',{timeZone:z,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(at).map(p=>[p.type,p.value]))
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`
}
function instant(wallTime,timeZone) {
  if(!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(wallTime || '')) throw Error('时间格式应精确到分钟')
  const nominal=Date.parse(wallTime+'Z')
  if(!Number.isFinite(nominal) || new Date(nominal).toISOString().slice(0,16)!==wallTime) throw Error('日期或时间无效')
  const z=zone(timeZone),offsets=new Set()
  for(let h=-36;h<=36;h+=6){const t=nominal+h*3600000;offsets.add(Date.parse(wallAt(t,z)+'Z')-t)}
  const matches=[...offsets].map(o=>nominal-o).filter(t=>wallAt(t,z)===wallTime)
  if(matches.length!==1) throw Error(matches.length?'该时间处于夏令时回拨的重复时段，请改用UTC时间':'该时间因夏令时跳时不存在，请选择其他时间')
  return matches[0]
}
function normalizeSchedule(value,now=Date.now()) {
  if(!value) return null
  const timeZone=zone(value.timeZone),at=instant(value.wallTime,timeZone)
  if(at<=now+60000) throw Error('平台定时必须至少晚于当前时间一分钟')
  return {at,timeZone,wallTime:value.wallTime}
}
function publicationCheck(schedule,work,now=Date.now()) {
  const plannedAt=schedule.at
  if(!work || !['已发布','已发表','仅自己可见','仅好友可见'].includes(work.status))return {status:'pending',plannedAt}
  if(!Number.isSafeInteger(work.posted) || work.posted<=0 || work.posted*1000>now)return {status:'unknown',plannedAt}
  const actualAt=work.posted*1000,deltaSeconds=(actualAt-plannedAt)/1000
  return {status:Math.floor(actualAt/60000)===Math.floor(plannedAt/60000)?'matched':'different',plannedAt,actualAt,deltaSeconds,timeZone:schedule.timeZone}
}
module.exports={zone,wallAt,instant,normalizeSchedule,publicationCheck,videoPlatforms}
