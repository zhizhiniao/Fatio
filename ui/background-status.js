'use strict'
function closeBackgroundPanel() {
  const panel = $('background-popover')
  if (panel.matches(':popover-open')) panel.hidePopover()
}
let backgroundFilter = 'all'
const isProductionTask = t => t.kind === 'analysis' || t.kind === 'download'
const noticeStorageKey = 'fatio-read-notices-v1'
let readNoticeKeys = new Set()
try {
  const saved = JSON.parse(localStorage.getItem(noticeStorageKey) || '[]')
  if (Array.isArray(saved)) readNoticeKeys = new Set(saved.filter(k=>typeof k==='string'))
} catch {}
let taskNotices = [], healthNotices = []
function saveNoticeReads() {
  localStorage.setItem(noticeStorageKey, JSON.stringify([...readNoticeKeys]))
}
function refreshNoticeSource(prefix, rows) {
  const current = new Set(rows.map(row=>row.noticeKey))
  let changed = false
  for (const key of readNoticeKeys) {
    if (key.startsWith(prefix) && !current.has(key)) {
      readNoticeKeys.delete(key)
      changed = true
    }
  }
  if (changed) saveNoticeReads()
  renderBackgroundStatus()
}
function updateTaskNotices(rows) {
  taskNotices = rows.map(row=>{
    const revision = isProductionTask(row) && row.status!=='running' ? row.updatedAt : ''
    return {...row, noticeKey:'task:'+JSON.stringify([row.id,row.status,revision])}
  })
  refreshNoticeSource('task:',taskNotices)
}
function updateHealthNotices(health) {
  if (!health) {
    healthNotices = [{kind:'account',status:'account',label:'账号核对',message:'暂时无法读取登录状态',noticeKey:'health:error'}]
    renderBackgroundStatus()
    return
  }
  const unresolved = health.accounts.filter(a=>a.status!=='verified')
  healthNotices = unresolved.map(a=>({
    kind:'account', status:'account', label:a.name, message:healthLabels[a.status] || '待核对',
    noticeKey:'health:'+JSON.stringify([a.id,a.status])
  }))
  if (health.running) healthNotices.unshift({
    kind:'account', status:'account', label:'正在核对账号', message:health.done+' / '+health.total,
    noticeKey:'health:run:'+health.lastRun
  })
  if (!unresolved.length && health.accounts.length) healthNotices.push({
    kind:'account', status:'account', label:'账号登录已核对', message:health.accounts.length+' 个账号身份已核对',
    noticeKey:'health:verified:'+JSON.stringify(health.accounts.map(a=>a.id).sort())
  })
  refreshNoticeSource('health:',healthNotices)
}
function unreadTaskNotices() {
  return taskNotices.filter(t=>!readNoticeKeys.has(t.noticeKey))
}
function markNoticesRead(keys) {
  for (const key of keys) readNoticeKeys.add(key)
  saveNoticeReads()
  renderBackgroundStatus()
}
function backgroundCounts(rows) {
  const counts = {all:rows.length,running:0,failed:0,done:0}
  for(const row of rows) counts[row.status]++
  return counts
}
function backgroundTaskCard(t) {
  const unread = !readNoticeKeys.has(t.noticeKey)
  const kind = {review:'AI 作品复盘',benchmark:'博主更新',sync:'作品同步',download:'下载素材',analysis:'选题分析'}[t.kind] || '后台任务'
  const state = {running:'进行中',failed:'失败',done:'完成'}[t.status]
  const actions = []
  if(t.kind==='account'){
    actions.push(button('查看账号','health-settings'))
  }else if(isProductionTask(t)){
    if(t.status==='failed' && t.kind==='download')actions.push('<button class="outline" data-prod-download="'+escape(t.params.id)+'" data-profile="'+escape(t.params.profile)+'">重试下载</button>')
    if(t.status==='failed' && t.kind==='analysis')actions.push('<button class="outline" data-prod-analysis="'+escape(t.params.id)+'">回选题池重试</button>')
  }else{
    if(t.kind==='review' && t.status==='done')actions.push(button('查看复盘','content-review-open',t.contentId))
    if(t.kind==='sync' && t.status==='done' && t.result?.next)actions.push(button('同步下一页','background-next',t.id))
    if(t.status==='failed')actions.push(button('重试','background-retry',t.id))
  }
  if(unread)actions.push(button('关闭提示','background-dismiss',t.noticeKey))
  const timing = isProductionTask(t) ? fmtDate(t.updatedAt) : Math.max(0, Math.floor(((t.status==='running'?Date.now():t.updatedAt)-t.startedAt)/1000))+'秒'
  const progress = t.status==='running' && t.total>0 ? '<progress max="'+Number(t.total)+'" value="'+Number(t.completed||0)+'" aria-label="封面整理进度"></progress>' : ''
  return '<div class="background-task" role="listitem" data-state="'+escape(t.status)+'"><div><b>'+escape(t.kind==='account' ? t.label : kind+' · '+t.label)+'</b><small>'+escape(t.kind==='account' ? '账号核对' : state+' · '+timing)+'</small><span>'+escape(t.message)+'</span>'+progress+'</div>'+(actions.length?'<div class="actions">'+actions.join('')+'</div>':'')+'</div>'
}
function renderBackgroundStatus() {
  const corner = $('background-corner'), host = $('background-status')
  const rows = [...healthNotices,...taskNotices]
  const unread = rows.filter(t=>!readNoticeKeys.has(t.noticeKey))
  const counts = backgroundCounts(unreadTaskNotices())
  for(const el of document.querySelectorAll('[data-task-count]')) el.textContent=counts[el.dataset.taskCount]
  for(const el of $('background-filters').querySelectorAll('button')) el.setAttribute('aria-pressed',String(el.dataset.openTasks===backgroundFilter))
  $('background-read-all').disabled = !unread.length
  $('notification-accounts').hidden = backgroundFilter!=='account'
  corner.dataset.state = counts.failed ? 'failed' : counts.running ? 'running' : unread.length ? 'done' : 'idle'
  $('background-summary').textContent = unread.length ? '通知 '+unread.length : '通知'
  corner.title = unread.length+' 条未读通知'
  corner.setAttribute('aria-label','通知，'+corner.title)
  const visible = backgroundFilter==='read' ? rows.filter(t=>readNoticeKeys.has(t.noticeKey)) :
    unread.filter(t=>backgroundFilter==='all'||t.status===backgroundFilter)
  const empty = {all:'没有未读通知',account:'没有新的账号核对提示',running:'没有进行中的任务提醒',failed:'没有未读的失败提醒',done:'没有新的完成提醒',read:'暂无已读通知'}
  const markup = visible.map(backgroundTaskCard).join('') || '<p class="meta">'+empty[backgroundFilter]+'</p>'
  if (host.innerHTML !== markup) {
    const focused = host.contains(document.activeElement) ? {action:document.activeElement.dataset.action, id:document.activeElement.dataset.id} : null
    const scroll = host.scrollTop
    host.innerHTML = markup
    if (focused) ([...host.querySelectorAll('button')].find(b => b.dataset.action === focused.action && b.dataset.id === focused.id) || $('background-popover').querySelector('button')).focus({preventScroll:true})
    host.scrollTop = scroll
  }
}
document.addEventListener('DOMContentLoaded', () => {
  $('background-read-all').addEventListener('click',()=>markNoticesRead([...healthNotices,...taskNotices].map(t=>t.noticeKey)))
  $('background-corner').addEventListener('click',()=>{
    backgroundFilter='all'
    renderBackgroundStatus()
  })
  document.addEventListener('click',e=>{
    const b=e.target.closest('[data-open-tasks]')
    if(!b)return
    backgroundFilter=b.dataset.openTasks
    renderBackgroundStatus()
    const panel=$('background-popover')
    if(!panel.matches(':popover-open'))panel.showPopover()
  })
  $('background-popover').addEventListener('toggle', () => {
    $('background-corner').setAttribute('aria-expanded', String($('background-popover').matches(':popover-open')))
    placeTab()
  })
})
