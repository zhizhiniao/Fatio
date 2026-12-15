'use strict'
let queueSearch = '', queueSelected = '', queueDisplayed = '', queueInspectorOpen = false
const queueBatchKey = j => j.videoId && j.baseVideoId && j.videoBatchId
  ? JSON.stringify([j.videoBatchId, j.baseVideoId])
  : JSON.stringify([j.draftId, j.created, j.videoId])
const queueTone = status => groups.done.includes(status) ? 'done' : groups.attention.includes(status) ? 'attention' : groups.pending.includes(status) ? 'pending' : 'cancelled'
function queueState(j) {
  const label = {published:'已发布',recorded:'已登记',uncertain:'待核对',waiting:'待发表',queued:'待执行',cancelled:'已取消'}[j.status] || states[j.status]
  return '<span class="q-state q-' + queueTone(j.status) + '" title="' + escape(states[j.status]) + '">' + escape(label) + '</span>'
}
const queueAssets = j => JSON.parse(j.assets || '[]')
function queueArt(j, label = '') {
  const cover = j.coverId || queueAssets(j)[0]
  return cover ? '<img src="studio-media://image/' + escape(cover) + '" alt="' + escape(label) + '">' : icon(j.videoId ? 'film' : 'file-text')
}
function queuePrimary(j) {
  const progress = j.status === 'waiting' && data.videoProgress?.[j.id]
  const work = analyticsData?.native?.find(w => w.jobId === j.id)
  if (j.status === 'waiting') {
    if (progress?.phase === 'queued') return button('进度','detail',j.id,'q-primary')
    return button(progress && progress.phase !== 'queued' ? '打开核对' : j.videoId ? '带入平台' : '去编辑', progress ? 'open-only' : 'open',j.id,'q-primary queue-open')
  }
  if ((groups.done.includes(j.status) || j.status === 'needs_fix') && work) return button('作品数据','native-detail',work.id,'q-primary')
  if ((groups.done.includes(j.status) || j.status === 'needs_fix') && j.url) return button('查看作品','visit',j.id,'q-primary')
  if (j.status === 'failed') return button('重试','retry',j.id,'q-primary')
  return button(j.status === 'uncertain' ? '核对' : j.status === 'queued' ? '排期' : '详情','detail',j.id,'q-primary')
}
function queueRowActions(j) {
  const primary = queuePrimary(j)
  return primary + (['queued','waiting','failed'].includes(j.status) ? button('取消','cancel',j.id,'queue-cancel') : primary.includes('data-action="detail"') ? '' : button('记录','detail',j.id,''))
}
function queueProgressHTML(j) {
  const p = j.status === 'waiting' && data.videoProgress?.[j.id], last = !p && data.lastVideoSync?.[j.id], notes = []
  if (p?.message) notes.push(p.message)
  if (last) notes.push('上次同步 · ' + last)
  if (p?.phase === 'ready' && p.uploadConfirmed === false) notes.push('视频已选入；平台未提供上传完成读数，请在后台核对')
  if (p?.topics?.requested?.length) notes.push(p.topics.missing.length ? '话题待核对（保留文字）：' + p.topics.missing.join('、') : '已核对话题 ' + p.topics.picked.length + '/' + p.topics.requested.length)
  if (p?.topics?.duplicates?.length) notes.push('重复话题待核对：' + p.topics.duplicates.join('、'))
  if (p?.covers?.length) notes.push('封面已核对：' + p.covers.map(c => ({wide:'横版',portrait:'竖版',single:'所选封面'}[c.slot] || c.slot)).join('、'))
  if (j.platformSchedule) {
    const schedule = JSON.parse(j.platformSchedule), publication = data.publicationTimes?.[j.id]
    notes.push('平台定时目标：' + schedule.wallTime.replace('T',' ') + ' · ' + schedule.timeZone)
    if (p?.schedule?.verified) notes.push('平台时间已核对：' + p.schedule.wallTime.replace('T',' ') + ' · ' + p.schedule.timeZone + '；待本人提交')
    notes.push(publication?.actualAt ? '平台实际发表：' + fmtDate(publication.actualAt) + ' · ' + (publication.status === 'matched' ? '与计划在同一分钟' : '与计划相差 ' + publication.deltaSeconds + ' 秒，需核对') : publication?.status === 'unknown' ? '平台未提供可核对的实际发表时间' : '尚未取得平台已发表时间')
  }
  if (j.note && !notes.includes(j.note)) notes.push(j.note)
  return notes.length ? '<div class="q-note">' + notes.map(n => '<small>' + escape(n) + '</small>').join('') + '</div>' : ''
}
function queueTargetHTML(j, versionLabel = '') {
  const account = accountById(j.accountId), p = j.status === 'waiting' && data.videoProgress?.[j.id], controls = []
  const primary = queuePrimary(j)
  if (j.status === 'waiting') {
    controls.push(deskButton('标记已发表','await-receipt',j.id,'queue-mark'))
    if (p?.phase === 'partial') {
      controls.push(button('继续未完成项','open',j.id))
      if (p.stage === 'recovery') controls.push(button('核对后重选','restart-video',j.id))
      if (j.coverId) controls.push(button('封面文件夹','video-materials',j.id))
    }
    if (p?.phase === 'working') controls.push(button('暂停等待','pause-video',j.id))
  }
  if (data.manualMarks?.includes(j.id)) controls.push(deskButton('退回待处理','undo-manual',j.id,'queue-return'))
  if (['queued','waiting','failed'].includes(j.status)) controls.push(button('取消此平台','cancel',j.id,'queue-cancel'))
  return '<div class="q-target" data-target-job="' + escape(j.id) + '"><div class="q-target-line">' + badge(account.platform) + '<div class="q-target-name"><b title="' + escape(nickname(account)) + '">' + escape(nickname(account)) + '</b><small>' + escape(platforms[account.platform]) + versionLabel + '</small></div>' + queueState(j) + '<div class="q-actions">' + primary + (primary.includes('data-action="detail"') ? '' : button('详情','detail',j.id,'')) + '</div></div>' + (controls.length ? '<div class="q-target-controls">' + controls.join('') + '</div>' : '') + queueProgressHTML(j) + '</div>'
}
function queueInspectorHTML(job) {
  if (!job) return '<div class="q-empty">选择任务，查看内容和各平台状态</div>'
  const batch = data.jobs.filter(j => queueBatchKey(j) === queueBatchKey(job)), assets = queueAssets(job), cancellable = batch.filter(j => ['queued','waiting','failed'].includes(j.status)).map(j => j.id)
  const versions = [...new Set(batch.map(j => j.videoId))]
  const multiple = versions.length > 1
  const variantLabel = j => multiple ? ' · 版本 ' + (versions.indexOf(j.videoId) + 1) : ''
  // 跨版本只合并查看。保留逐项取消，避免一键取消其他版本。
  const done = batch.filter(j => groups.done.includes(j.status)).length, attention = batch.filter(j => groups.attention.includes(j.status)).length
  return '<div class="q-inspect-heading"><h2>内容详情</h2><small>' + (job.videoId ? '视频' : '图文') + ' · ' + batch.length + ' 个平台任务</small><button class="q-inspect-close" data-queue-close aria-label="关闭内容详情">' + icon('x') + '</button></div>' +
    '<div class="q-article">' + queueArt(job,'内容封面') + '<div><h3>' + escape(job.title || '未命名稿件') + '</h3><div class="q-meta">创建于 ' + fmtDate(job.created) + '<br>' + assets.length + ' 张图片' + (job.videoId ? ' · 视频稿' : ' · 图文稿') + '</div><div class="q-totals"><span>' + done + ' 已完成</span>' + (attention ? '<span>' + attention + ' 待核对</span>' : '') + '</div></div></div>' +
    '<section class="q-section"><div class="q-section-title"><h3>各平台状态</h3><small>' + (multiple ? '同一母片 · '+versions.length+' 个版本' : '本篇全部平台') + '</small></div>' + batch.map(j => queueTargetHTML(j, variantLabel(j))).join('') + '</section>' +
    '<section class="q-section"><div class="q-section-title"><h3>正文摘要' + variantLabel(job) + '</h3><small>' + (job.body || '').length + ' 字</small></div><p class="q-copy">' + escape(job.body?.slice(0,2000) || '此记录未保存正文。') + '</p></section>' +
    (assets.length ? '<section class="q-section"><div class="q-section-title"><h3>发布素材</h3><small>' + assets.length + ' 张 · 点击放大</small></div><div class="q-gallery">' + assets.slice(0,5).map((id,i) => '<button data-queue-image="' + escape(id) + '" aria-label="查看第 ' + (i+1) + ' 张素材"><img loading="lazy" src="studio-media://image/' + escape(id) + '" alt="第 ' + (i+1) + ' 张素材"><small>' + (i+1) + '</small></button>').join('') + '</div></section>' : '') +
    '<div class="q-inspect-footer">' + (!job.videoId ? button('加载为新稿','reuse-article',job.id,'outline') : '') + (!multiple && cancellable.length > 1 ? button('取消本篇待处理','cancel-pending',JSON.stringify(cancellable),'queue-cancel') : '') + button('任务完整记录','detail',job.id,'outline') + '</div>'
}
function renderQueueWorkbench() {
  const host = $('jobs'), listScroll = host.querySelector('.q-rows')?.scrollTop || 0, detailScroll = host.querySelector('.q-inspector')?.scrollTop || 0
  const query = queueSearch.trim().toLowerCase(), all = data.jobs.filter(j => !queuePlatform || accountById(j.accountId)?.platform === queuePlatform)
  const jobs = all.filter(j => groups[filter].includes(j.status) && (!query || (j.title + ' ' + nickname(accountById(j.accountId)) + ' ' + platforms[accountById(j.accountId)?.platform]).toLowerCase().includes(query)))
  if (!jobs.some(j => j.id === queueSelected)) queueSelected = jobs[0]?.id || ''
  const options = '<option value="">全部平台</option>' + [...new Set(data.jobs.map(j => accountById(j.accountId)?.platform).filter(Boolean))].map(p => '<option value="' + escape(p) + '">' + escape(platforms[p]) + '</option>').join('')
  if ($('queue-platform').innerHTML !== options) $('queue-platform').innerHTML = options
  $('queue-platform').value = queuePlatform
  host.innerHTML = '<div class="queue-workbench' + (queueInspectorOpen ? ' q-inspector-open' : '') + '"><div class="q-panel"><div class="q-list-heading"><h2>平台任务</h2><small>' + new Set(jobs.map(queueBatchKey)).size + ' 篇内容 · ' + jobs.length + ' 个平台任务</small></div><div class="q-columns"><span>内容</span><span>平台 / 账号</span><span>状态</span><span class="q-time">创建时间</span><span>操作</span></div><div class="q-rows">' +
    (jobs.map(j => { const account = accountById(j.accountId); return '<div class="q-task' + (j.status === 'cancelled' ? ' q-cancelled' : '') + '" role="button" tabindex="0" aria-label="查看内容详情：' + escape(j.title + ' · ' + platforms[account.platform] + ' · ' + nickname(account)) + '" aria-pressed="' + (j.id === queueSelected) + '" data-queue-job="' + escape(j.id) + '"><div class="q-content">' + queueArt(j) + '<span><strong title="' + escape(j.title) + '">' + escape(j.title || '未命名稿件') + '</strong><small>' + (j.videoId ? '视频' : '图文') + '</small></span></div><div class="q-account">' + badge(account.platform) + '<span title="' + escape(nickname(account)) + '">' + escape(nickname(account)) + '</span></div><div class="q-status">' + queueState(j) + '</div><span class="q-time">' + fmtDate(j.created) + '</span><div class="q-actions">' + queueRowActions(j) + '</div></div>' }).join('') || '<div class="q-empty">当前没有符合条件的任务</div>') +
    '</div><div class="q-footer"><span>显示 ' + jobs.length + ' / ' + all.length + ' 条任务</span><span>单击任务，在右侧查看详情</span></div></div><aside class="q-inspector" aria-label="内容详情">' + queueInspectorHTML(jobs.find(j => j.id === queueSelected)) + '</aside></div>'
  host.querySelector('.q-rows').scrollTop = listScroll
  if (queueDisplayed === queueSelected) host.querySelector('.q-inspector').scrollTop = detailScroll
  queueDisplayed = queueSelected
}
document.addEventListener('input', e => {
  if (e.target.id !== 'queue-search') return
  queueSearch = e.target.value
  renderQueueWorkbench()
})
function selectQueueTask(id) {
  queueSelected = id
  queueInspectorOpen = true
  renderQueueWorkbench()
}
document.addEventListener('click', e => {
  if (e.target.closest('[data-queue-close]')) {queueInspectorOpen = false;$('jobs').querySelector('.queue-workbench')?.classList.remove('q-inspector-open');return}
  const image = e.target.closest('[data-queue-image]')
  if (image) {modal('发布素材','<img class="q-large-image" src="studio-media://image/' + escape(image.dataset.queueImage) + '" alt="发布素材">');return}
  const row = e.target.closest('[data-queue-job]')
  if (row && !e.target.closest('button,a,input,select,textarea')) selectQueueTask(row.dataset.queueJob)
})
document.addEventListener('keydown', e => {
  const row = e.target.closest('[data-queue-job]')
  if (row && e.target === row && ['Enter',' '].includes(e.key)) {e.preventDefault();selectQueueTask(row.dataset.queueJob);$('jobs').querySelector('[data-queue-job="' + queueSelected + '"]')?.focus({preventScroll:true})}
  if (e.key === 'Escape' && !dialog.open && queueInspectorOpen) {queueInspectorOpen=false;$('jobs').querySelector('.queue-workbench')?.classList.remove('q-inspector-open')}
})

function showArticleHistory() {
  const batches = new Map()
  for (const job of data.jobs.filter(j => !j.videoId).sort((a,b) => b.created - a.created)) {
    const key = queueBatchKey(job)
    if (!batches.has(key)) batches.set(key, [])
    batches.get(key).push(job)
  }
  modal('图文发布历史', '<p class="hint">加载当时的文案、图片和封面为新稿，再选择其他平台。原记录保留，加载不会自动发布。</p><div class="article-history">' +
    ([...batches.values()].map(batch => {
      const job = batch[0], cover = job.coverId || JSON.parse(job.assets)[0]
      return '<article class="article-history-item">' + (cover ? '<img alt="历史稿件封面" src="studio-media://image/' + escape(cover) + '">' : icon('file-text')) +
        '<div><strong>' + escape(job.title || '未命名图文') + '</strong><small>' + escape(fmtDate(job.created)) + ' · ' + batch.length + ' 个账号</small><small>' +
        escape(batch.map(j => (platforms[accountById(j.accountId)?.platform] || '历史账号') + ' · ' + states[j.status]).join(' / ')) + '</small></div>' +
        button('加载为新稿', 'reuse-article', job.id, 'outline') + '</article>'
    }).join('') || '<p class="empty">暂无图文发布记录。入队后的记录会保留在这里。</p>') + '</div>')
}
