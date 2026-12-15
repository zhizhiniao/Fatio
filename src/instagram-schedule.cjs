function instagramScheduleDom(root,css,action,want,state){
  const visible=n=>n.getClientRects().length&&!n.closest('[hidden],[aria-hidden=true]')
  const all=(n,s)=>[...n.querySelectorAll(s)].filter(visible),one=ns=>ns.length===1?ns[0]:null
  const section=one(all(root,css))
  if(!section)return {pending:'当前 Instagram 账号或网页未显示可核对的定时区域，请在官方页面检查可用性'}
  const text=n=>String(n?.matches('input,select')?n.value:n?.innerText ?? n?.textContent ?? '').trim()
  const mode=one(all(section,'input[role=switch],input[type=checkbox]'))
  const zones=[...new Set(all(section,'.timezone,.time-zone,select[aria-label*=zone i],select[aria-label*=时区]').map(text).filter(Boolean))]
  const d=one(all(section,'input[type=date]')),t=one(all(section,'input[type=time]'))
  const h=one(all(section,'input[aria-label=Hours]')),m=one(all(section,'input[aria-label=Minutes]'))
  const value=n=>String(n?.getAttribute('aria-valuenow') ?? n?.value ?? '')
  let date=d?.value || ''
  if(!date){
    const dates=all(section,'button,[role=button],time').map(n=>{
      if(n.matches('time[datetime]'))return n.getAttribute('datetime')
      const s=text(n),zh=s.match(/^(\d{4})年\s*(\d{1,2})月\s*(\d{1,2})日$/)
      if(zh)return zh[1]+'-'+zh[2].padStart(2,'0')+'-'+zh[3].padStart(2,'0')
      const en=s.match(/^(?:\w+day,\s*)?(January|February|March|April|May|June|July|August|September|October|November|December)\s+(\d{1,2}),\s*(\d{4})$/)
      if(en)return en[3]+'-'+String(['January','February','March','April','May','June','July','August','September','October','November','December'].indexOf(en[1])+1).padStart(2,'0')+'-'+en[2].padStart(2,'0')
      return ''
    }).filter(Boolean)
    if(new Set(dates).size===1)date=dates[0]
  }
  const hm=t?.value || (h&&m&&/^\d{1,2}$/.test(value(h))&&/^\d{1,2}$/.test(value(m))?value(h).padStart(2,'0')+':'+value(m).padStart(2,'0'):'')
  const snapshot={enabled:mode?.checked===true,zone:zones.length===1?zones[0]:'',value:date&&hm?date+'T'+hm:'',errors:all(section,'[role=alert]').map(text).filter(Boolean)}
  if(action==='read')return snapshot
  if(!snapshot.enabled){
    if(!mode||mode.disabled||state.toggleSent)return {pending:'Instagram 尚未确认定时开关'}
    mode.click();return {toggle:true}
  }
  if(!d||!t||d.disabled||t.disabled||d.readOnly||t.readOnly)return {pending:'请在 Instagram 日历和时分控件设置时间，发条将继续核对；不按本机时区猜平台时区'}
  for(const [n,v] of [[d,want.date],[t,want.time]]){Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(n,v);n.dispatchEvent(new Event('input',{bubbles:true}));n.dispatchEvent(new Event('change',{bubbles:true}));n.blur()}
  return {written:true}
}
module.exports={instagramScheduleDom}
