// Serialized into the current upload dialog. Only the schedule section is writable.
function youtubeScheduleDom(root, css, action, want, state) {
  const visible = n => !!n && n.getClientRects().length && getComputedStyle(n).visibility !== 'hidden' && !n.closest('[hidden],[aria-hidden=true]')
  const all = (n, s) => [...n.querySelectorAll(s)].filter(visible)
  const one = nodes => nodes.length === 1 ? nodes[0] : null
  const section = one(all(root, css))
  if (!section) return {pending:'请先在 YouTube 确认儿童内容声明与检查项，并进入“公开范围 → 安排时间”'}
  const words = n => String(n?.matches('input,select,textarea') ? n.value : n?.innerText ?? n?.textContent ?? '').trim()
  const mode = one(all(root, '#schedule-radio-button,[name=SCHEDULE],#second-container-expand-button'))
  const enabled = !!mode && (mode.getAttribute('aria-checked') === 'true' || mode.getAttribute('aria-expanded') === 'true' || mode.checked === true)
  const zoneNodes = all(section, 'select[aria-label*=zone i],select[aria-label*=时区],.timezone,#timezone,ytcp-time-zone-picker')
  const zones = [...new Set(zoneNodes.map(words).filter(Boolean))]
  if (!zones.length) {
    const labels = all(section, '*').filter(n => !n.children.length && /^(?:GMT|UTC)[+-]\d{1,2}(?::?\d{2})?$/.test(words(n)))
    zones.push(...new Set(labels.map(words)))
  }
  const trigger = one(all(section, '#datepicker-trigger'))
  const dateInput = one(all(section, 'input[type=date],input[aria-label=Date],input[aria-label=日期]'))
  const time = one(all(section, 'input[type=time],input[aria-label=Time],input[aria-label=时间],ytcp-datetime-picker input')) ||
    one(all(section,'input').filter(n => n !== dateInput && !n.closest('#timezone,ytcp-time-zone-picker')))
  const calendar = value => {
    if (/^\d{4}-\d\d-\d\d$/.test(value)) return value
    const zh = value.match(/^(\d{4})年\s*(\d{1,2})月\s*(\d{1,2})日$/)
    if (zh) return zh[1]+'-'+zh[2].padStart(2,'0')+'-'+zh[3].padStart(2,'0')
    const en = value.match(/^(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\s+(\d{1,2}),?\s+(\d{4})$/i)
    if (en) return en[3]+'-'+String(['jan','feb','mar','apr','may','jun','jul','aug','sep','oct','nov','dec'].indexOf(en[1].toLowerCase())+1).padStart(2,'0')+'-'+en[2].padStart(2,'0')
    return ''
  }
  const clock = value => {
    if (/^\d{2}:\d{2}$/.test(value)) return value
    const m = value.match(/^(\d{1,2}):(\d{2})\s*(AM|PM)$/i)
    return m && Number(m[1])>=1 && Number(m[1])<=12 ? String(Number(m[1])%12 + (/pm/i.test(m[3])?12:0)).padStart(2,'0')+':'+m[2] : ''
  }
  const date = calendar(words(dateInput || trigger)), hm = clock(words(time))
  const errors = all(section, '[role=alert],.error-message').map(words).filter(Boolean)
  if (action === 'read') return {enabled,zone:zones.length===1?zones[0]:'',value:date && hm?date+'T'+hm:'',errors}
  if (!enabled) {
    if (!mode || state.toggleSent || mode.disabled || mode.getAttribute('aria-disabled')==='true') return {pending:'请在平台选择“安排时间”'}
    mode.click(); return {toggle:true}
  }
  const set = (n, value) => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(n,value)
    n.dispatchEvent(new Event('input',{bubbles:true}));n.dispatchEvent(new Event('change',{bubbles:true}));n.blur()
  }
  if (!dateInput || !time || dateInput.readOnly || time.readOnly || dateInput.disabled || time.disabled)
    return {pending:'请在 YouTube 日期选择器设置日期和时间；发条将继续回读核对时区与实际时间'}
  // Non-native calendar pickers stay manual until a concrete control is recognized.
  if (dateInput.type !== 'date') return {pending:'YouTube 日期格式尚待人工核对，未覆盖日期'}
  set(dateInput,want.date); set(time,time.type==='time' || !/AM|PM/i.test(words(time))?want.time:
    String(Number(want.time.slice(0,2))%12 || 12)+want.time.slice(2)+(Number(want.time.slice(0,2))>=12?' PM':' AM'))
  return {written:true}
}
module.exports = {youtubeScheduleDom}
