const {editorExpression}=require('./video-editor-dom.cjs')
const {zone,wallAt,instant}=require('./publish-time.cjs')
const selectors={
  instagram:'[data-fatio-reel-schedule]',
  youtube:'ytcp-visibility-scheduler',
  douyin:'[class*=schedule-part]',xhs:'.post-time-wrapper,.post-time-switch-container',
  channels:'.post-time-wrap',bilibili:'.time-container',
  kuaishou:'.publish-time,.publish-setting-schedule,.schedule-publish',
  tiktok:'[data-e2e=schedule-container],[data-testid=schedule-container],.schedule-container'
}
// Restricted to each platform's scheduling section. Never submit or press Enter.
function scheduleDom(root,css,action,want,state) {
  const visible=n=>!!n && n.getClientRects().length && getComputedStyle(n).visibility!=='hidden'
  const all=(n,s)=>[...n.querySelectorAll(s)].filter(visible)
  const leaf=nodes=>nodes.filter(n=>!nodes.some(c=>n!==c && n.contains(c)))
  let sections=all(root,css)
  // XHS renders the switch and date input in sibling wrappers.
  if(sections.length>1 && sections.every(n=>n.matches('.post-time-wrapper,.post-time-switch-container')) && sections[0].parentElement.tagName!=='BODY' && sections.every(n=>n.parentElement===sections[0].parentElement)) sections=[sections[0].parentElement]
  sections=leaf(sections)
  if(sections.length!==1) return {pending:'未识别唯一的平台定时区域，请在平台核对'}
  const section=sections[0],words=n=>String(n.matches('input,select,textarea')?n.value:(n.innerText ?? n.textContent ?? '')).trim()
  const selected=n=>{
    if(n.matches('input[type=checkbox],input[type=radio]')) return n.checked
    for(const a of ['aria-checked','aria-selected']) if(n.hasAttribute(a)) return n.getAttribute(a)==='true'
    const input=n.querySelector('input[type=radio],input[type=checkbox]');if(input)return input.checked
    return !/unchecked|inactive|unselected/.test(n.className) && /(?:^|[-_\s])(checked|active|selected)(?:$|[-_\s])/.test(n.className)
  }
  const safe=n=>n && !n.disabled && n.getAttribute('aria-disabled')!=='true' && !(n.form && n.type==='submit')
  const buttons=(scope,re)=>leaf(all(scope,'button,label,[role=radio],[role=switch],span,div').filter(n=>safe(n) && re.test(words(n))))
  const switches=all(section,'.d-switch-simulator,.switch-container,[role=switch]')
  const labels=all(section,'label,[role=radio]').filter(n=>safe(n) && /^(定时发布|定时发表|定时|Schedule|Scheduled)$/i.test(words(n)))
  const modes=labels.length?leaf(labels):buttons(section,/^(定时发布|定时发表|定时|Schedule|Scheduled)$/i)
  const mode=switches.length===1?switches[0]:modes.length===1?modes[0]:null
  const enabled=mode?selected(mode):false
  const zones=all(section,'select[aria-label*=时区],select[aria-label*=zone i],input[aria-label*=时区],input[aria-label*=zone i],.bcc-select-input-inner,[data-e2e=timezone],[data-testid=timezone],.timezone,.time-zone')
  const zoneValues=[...new Set(zones.map(n=>n.tagName==='SELECT'?n.value || n.selectedOptions[0]?.textContent:words(n)).filter(Boolean))]
  const errors=all(section,'[role=alert],.error,.error-message,.ant-form-item-explain-error').map(words).filter(Boolean)
  const inputs=all(section,'input').filter(n=>!n.matches('[type=radio],[type=checkbox]') && !zones.includes(n))
  const full=inputs.filter(n=>n.type==='datetime-local' || /请选择发表时间|定时时间|发布时间|schedule|date.?time/i.test([n.placeholder,n.getAttribute('aria-label')].join(' ')))
  const dates=inputs.filter(n=>n.type==='date' || /日期|date/i.test([n.placeholder,n.getAttribute('aria-label')].join(' ')) && !full.includes(n))
  const times=inputs.filter(n=>n.type==='time' || /请选择时间|time/i.test([n.placeholder,n.getAttribute('aria-label')].join(' ')) && !full.includes(n))
  // The fixed upstream controls use unlabelled input fields.
  if(!full.length && inputs.length===1) full.push(inputs[0])
  let value=full.length===1?words(full[0]):dates.length===1 && times.length===1?words(dates[0])+' '+words(times[0]):''
  if(!value) value=all(section,'.date-show').map(words).join(' ')
  const snapshot={enabled,zone:zoneValues.length===1?zoneValues[0]:'',value,errors}
  if(action==='read')return snapshot
  const click=n=>{if(!safe(n) || !visible(n))return {pending:'定时控件不可操作'};n.click();return {acted:true}}
  if(!enabled) {
    if(state.toggleSent)return {pending:'平台未确认定时开关已开启'}
    return mode?{...click(mode),toggle:true}:{pending:'未识别定时开关，请在平台核对'}
  }
  const set=(n,value)=>{
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(n,value)
    n.dispatchEvent(new Event('input',{bubbles:true}));n.dispatchEvent(new Event('change',{bubbles:true}));n.blur()
  }
  if(full.length===1 && !full[0].readOnly && !full[0].disabled){set(full[0],full[0].type==='datetime-local'?want.wall:want.text);return {written:true}}
  if(dates.length===1 && times.length===1 && !dates[0].readOnly && !times[0].readOnly){set(dates[0],want.date);set(times[0],want.time);return {written:true}}
  const title=all(section,'.date-picker-nav-title,.weui-desktop-picker__panel__label').map(words).join('')
  const month=/(\d{4})年\s*(\d{1,2})月/.exec(title)
  if(month){
    const delta=(want.year-+month[1])*12+want.month-+month[2]
    if(delta){const next=all(section,delta>0?'.next-btn-day,.weui-desktop-btn__icon__right':'.prev-btn-day,.weui-desktop-btn__icon__left');return next.length===1?click(next[0]):{pending:'无法切换定时月份'}}
    const days=all(section,'.date-wrp .date-item,.date-wrp .date-item-selected,.weui-desktop-picker__table a').filter(n=>words(n)===String(want.day) && !/disabled|faded|other-month/.test(n.className))
    if(!state.day && days.length===1)return {...click(days[0]),day:true}
  }
  if(!state.day){const date=full[0] || all(section,'.date-picker-date')[0];return date?click(date):{pending:'平台日期控件需手动选择'}}
  const hour=all(section,'.weui-desktop-picker__time__hour li,.time-picker-panel-select-wrp:first-child > *').filter(n=>words(n)===want.time.slice(0,2))
  const minute=all(section,'.weui-desktop-picker__time__minute li,.time-picker-panel-select-wrp:nth-child(2) > *').filter(n=>words(n)===want.time.slice(3))
  if(!state.hour && hour.length===1)return {...click(hour[0]),hour:true}
  if(!state.minute && minute.length===1)return {...click(minute[0]),minute:true}
  const time=all(section,'.date-picker-timer,input[placeholder="请选择时间"]')
  if(!state.timeOpened && time.length===1)return {...click(time[0]),timeOpened:true}
  return {pending:'平台定时日期或时间尚未回显，请在平台核对'}
}
function cleanWall(value) {
  const m=/(\d{4})[-/年](\d{1,2})[-/月](\d{1,2})日?[ T]+(\d{1,2}):(\d{2})(?::00)?$/.exec(String(value || '').trim())
  return m?`${m[1]}-${m[2].padStart(2,'0')}-${m[3].padStart(2,'0')}T${m[4].padStart(2,'0')}:${m[5]}`:''
}
async function advanceSchedule(wc,href,platform,schedule,state,options={}) {
  if(!schedule)return null
  if(!selectors[platform])throw Error('该平台尚未接入平台定时')
  if(schedule.at<=Date.now()+60000)throw Error('平台定时已到或不足一分钟，请核对后另建排期')
  const run=async(action,want)=>{
    if(options.valid && !options.valid())throw Error('任务状态已改变，定时未继续设置')
    const dom=platform==='instagram'?require('./instagram-schedule.cjs').instagramScheduleDom:platform==='youtube'?require('./youtube-schedule.cjs').youtubeScheduleDom:scheduleDom
    const expr='performance.timeOrigin === '+JSON.stringify(options.documentTime)+' ? ('+editorExpression(platform,href,dom,selectors[platform],action,want,state)+') : null'
    const r=await (options.runScript?options.runScript(expr):wc.executeJavaScript(expr,true))
    if(!r || wc.getURL()!==href)throw Error('页面已改变，请核对平台定时')
    return r
  }
  const got=await run('read',null)
  if(got.pending)return {pending:got.pending}
  if(got.errors.length)throw Error('平台定时校验：'+got.errors.join('；').slice(0,160))
  if(!got.enabled && !state.done && !state.written && !options.readOnly){
    if(state.actionPending)throw Error('上次定时设置结果未知，请在平台核对；未重复设置')
    state.actionPending=true
    const result=await run('set',null)
    state.actionPending=false
    if(result.toggle)state.toggleSent=true
    return {pending:result.pending || '等待平台确认定时开关'}
  }
  if(!got.zone)return {pending:'平台未显示唯一时区，定时尚待核对'}
  let platformZone
  try{platformZone=zone(got.zone)}catch{return {pending:'未识别平台时区：'+got.zone}}
  const wall=wallAt(schedule.at,platformZone),current=cleanWall(got.value)
  if(state.platformZone && state.platformZone!==platformZone)throw Error('平台时区已改变，请核对定时')
  state.platformZone=platformZone
  if(got.enabled && current===wall){
    if(instant(current,platformZone)!==schedule.at)throw Error('平台实际定时与计划不一致')
    if(state.observed===wall && Date.now()-state.observedAt>=250){state.done=true;state.actionPending=false;return {verified:true,at:schedule.at,timeZone:platformZone,wallTime:wall,requestedZone:schedule.timeZone}}
    state.observed=wall;state.observedAt??=Date.now()
    return {pending:'等待平台定时读数稳定'}
  }
  if(state.done || state.written)throw Error('平台定时已改变或未保持目标时间，请在平台核对')
  if(state.actionPending)throw Error('上次定时设置结果未知，请在平台核对；未重复设置')
  if(got.enabled && got.value && !state.toggleSent && !state.started)throw Error('平台已有其他定时时间，请在平台核对；未覆盖')
  if(options.readOnly)return {pending:'平台定时尚未核对'}
  if((state.steps=(state.steps || 0)+1)>60)throw Error('定时控件未完成回显，请在平台核对')
  const [date,time]=wall.split('T'),[year,month,day]=date.split('-').map(Number)
  state.started=true
  state.actionPending=true
  const result=await run('set',{wall,text:wall.replace('T',' '),date,time,year,month,day})
  state.actionPending=false
  for(const flag of ['toggle','written','day','hour','minute','timeOpened'])if(result[flag])state[flag==='toggle'?'toggleSent':flag]=true
  return {pending:result.pending || '正在设置平台定时，等待回读'}
}
module.exports={advanceSchedule,scheduleDom,cleanWall,selectors}
