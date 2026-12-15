'use strict'
const $ = (id) => document.getElementById(id)
const api = window.studio
const dialog = $('dialog')
let platforms = {},
  catalog = {}
const states = {
  queued: '待执行',
  waiting: '待手动发表',
  sending: '发送中',
  hub_pending: 'CreatorHub 执行中',
  published: '已发布 · 有回执',
  recorded: '已登记',
  needs_fix: '需优化',
  uncertain: '结果待核对',
  failed: '失败',
  cancelled: '已取消'
}
const groups = {
  pending: ['queued', 'waiting', 'sending', 'hub_pending'],
  done: ['published', 'recorded'],
  attention: ['failed', 'uncertain', 'needs_fix'],
  all: Object.keys(states)
}
const blank = (kind = 'article') => ({
  kind,
  videos: [],
  covers: {},
  id: null,
  revision: 0,
  title: '',
  body: '',
  xText: '',
  targets: [],
  assets: []
})
let imageIds = [],
  videoIds = [],
  variants = {}, videoVersions={}
let data = { accounts: [], drafts: [], jobs: [] },
  draft = blank(),
  screen = location.hash === '#radar-trial' ? 'radar' : location.hash === '#concept' ? 'concept' : location.hash === '#shortlist' ? 'shortlist' : 'home',
  filter = 'all',
  timed = false
let autosave,
  saveChain = Promise.resolve(),
  toastTimer,
  countVersion = 0,
  modalOrigin,
  actionBusy = false
const escape = (value) =>
  String(value ?? '').replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]
  )
const icon = (name) => '<i aria-hidden="true" data-icon="' + name + '"></i>'
const badge = (platform) =>
  platform === 'youtube' ? '<img class="brand-icon" src="brands/youtube.svg" alt="YouTube">' :
  catalog[platform] && platform!=='instagram'
    ? '<img class="brand-icon" alt="" src="brands/' + encodeURIComponent(platform) + '.png">'
    : platform==='instagram' ? '<span class="brand-icon" aria-label="'+catalog[platform].label+'">'+catalog[platform].mark+'</span>' : icon('users-round')
const button = (label, action, id = '', style = 'outline') =>
  '<button class="' +
  style +
  '" data-action="' +
  action +
  '" data-id="' +
  escape(id) +
  '">' +
  escape(label) +
  '</button>'
const displayName = (d) =>
  d.title.trim() || d.body.trim().split('\n')[0]?.slice(0, 32) || '未命名草稿'
const fmtDate = (t) =>
  new Intl.DateTimeFormat('zh-CN', {
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false
  }).format(t)
const accountById = (id) => data.accounts.find((a) => a.id === id)
const modeName = (a) => (a.mode === 'api' ? 'API' : a.mode === 'creatorhub' ? 'CreatorHub' : '网页')
const activeAccounts = () => data.accounts.filter((a) => !a.archived)
function toast(message) {
  $('toast').textContent = message
  clearTimeout(toastTimer)
  toastTimer = setTimeout(() => ($('toast').textContent = ''), 5000)
}
function localValues() {
  const mapping=Object.fromEntries(Object.entries(videoVersions).filter(([id])=>videoIds.includes(id)))
  const allowed=[...videoIds,...Object.values(mapping).flatMap(Object.values)]
  return {
    kind: draft.kind || 'article',
    videos: [...videoIds],
    artNote,
    coverLayout: $('cover-layout').value,
    covers: Object.fromEntries(Object.entries(editorCovers).filter(([id])=>allowed.includes(id))),
    coverFormats: Object.fromEntries(Object.entries(editorFormats).filter(([id]) => allowed.includes(id))),
    videoVersions:structuredClone(mapping),
    platformCovers:Object.fromEntries(Object.entries(draft.platformCovers || {}).filter(([id])=>videoIds.includes(id))),
    publishMeta:draft.publishMeta || null,
    videoTags: draft.kind === 'video' ? $('video-tags').value : '',
    variants: structuredClone(variants),
    title: $('title').value,
    body: $('body').value,
    xText: $('x-text').value,
    assets: [...imageIds],
    ...(draft.kind !== 'video' ? {articleCover, articleMedia:structuredClone(articleMedia)} : {}),
    targets: [...$('targets').querySelectorAll('input:checked')].map((el) => el.value)
  }
}
function signature(d) {
  return JSON.stringify([
    d.kind || 'article',
    d.title,
    d.body,
    d.xText,
    d.targets,
    d.assets ?? [],
    d.videos ?? [],
    d.variants ?? {},
    d.covers ?? {},
    d.coverFormats ?? {},
    d.videoTags ?? '',
    d.artNote ?? '',
    d.coverLayout || 'contain',
    d.videoVersions || {},d.platformCovers || {},d.publishMeta || null,d.articleCover || '',d.articleMedia || {}
  ])
}
function renderImages() {
  if(draft.kind !== 'video') { renderArticleImages(); return }
  $('images').innerHTML = imageIds
    .map((id) => data.assets.find((a) => a.id === id))
    .filter(Boolean)
    .map(
      (a) =>
        '<div class="art-tile"><button class="thumb" data-desk="art" data-key="'+imageIds.indexOf(a.id)+'"><img alt="'+escape(a.name)+'" src="studio-media://image/'+a.id+'"></button><button class="remove-art" data-action="remove-image" data-id="'+a.id+'" aria-label="移除 '+escape(a.name)+'">×</button><small>'+escape(a.name)+'</small></div>'
    )
    .join('')
}
function renderVideoList() {
  updateVideoPreview()
  const size = (n) =>
    n < 1024
      ? n + ' B'
      : n < 1048576
        ? formatNumber(n / 1024) + ' KB'
        : n < 1073741824
          ? formatNumber(n / 1048576) + ' MB'
          : formatNumber(n / 1073741824) + ' GB'
  $('video-list').innerHTML = videoIds
    .map((id) => data.videos?.find((v) => v.id === id))
    .filter(Boolean)
    .map(
      (v) =>
        '<div class="source-line"><span>' +
        escape(v.name) +
        '<small>' +
        size(v.size) + (v.preflight ? ' · ' + escape(v.preflight.message) : ' · 入队前检查视频结构') +
        '</small></span>' +
        button('预览', 'select-clip', v.id, '') + button('移除', 'remove-video', v.id, '') +
        '</div>'
    )
    .join('')
}
async function importVideoSelection(read) {
  const button = $('video-drop')
  button.disabled = true
  button.textContent = '正在导入视频…'
  try {
    await addVideos(await read())
  } finally {
    button.innerHTML = icon('film') + '选择或拖入视频'
    button.disabled = false
  }
}
async function addVideos(ids) {
  if (!ids.length) return
  const all = [...new Set([...videoIds, ...ids])]
  if (all.length > 32) throw Error('每批最多 32 个视频')
  await sync()
  videoIds = all
  renderVideoList()
  dirty()
}
function save() {
  clearTimeout(autosave)
  const op = saveChain.then(async () => {
    const values = localValues()
    if (signature(values) === signature(draft)) return
    $('saved').textContent = '保存中…'
    draft = await api.save({ ...values, id: draft.id, revision: draft.revision })
    data.drafts = [draft, ...data.drafts.filter((d) => d.id !== draft.id)]
    $('saved').textContent = signature(localValues()) === signature(draft) ? '已保存' : '待保存'
    renderDraftList()
  })
  saveChain = op.catch(() => {
    $('saved').textContent = '保存失败'
  })
  return op
}
function dirty() {
  $('saved').textContent = '待保存'
  clearTimeout(autosave)
  autosave = setTimeout(() => save().catch((e) => toast(e.message)), 380)
  updateControls()
}
function renderDraftList() {
  $('draft-list').innerHTML = data.drafts
    .filter((d) => (d.kind || 'article') === (screen === 'video' ? 'video' : 'article'))
    .map(
      (d) =>
        '<button class="draft-link ' +
        (draft.id === d.id ? 'current' : '') +
        '" data-action="draft" data-id="' +
        d.id +
        '" title="' +
        escape(displayName(d)) +
        '">' +
        escape(displayName(d)) +
        '</button>'
    )
    .join('')
}
function setDraft(d) {
  coverOwner++
  $('art-status').textContent = ''
  $('cover-title').checked = false
  $('cover-idea').value = d.artNote || ''
  $('cover-layout').value = d.coverLayout === 'fill' ? 'fill' : 'contain'
  draft = d
  $('title').value = d.title
  $('body').value = d.body
  $('x-text').value = d.xText
  imageIds = [...(d.assets ?? [])]
  articleMedia = structuredClone(d.articleMedia || {})
  articleCover = d.articleCover || ''
  articleScope = articleMedia[d.publishMeta?.platform] ? d.publishMeta.platform : ''
  videoIds = [...(d.videos ?? [])]
  videoVersions=structuredClone(d.videoVersions || {})
  artNote=d.artNote || ''
  editorCovers = {...d.covers}
  editorFormats = structuredClone(d.coverFormats || {})
  $('video-tags').value = d.videoTags || ''
  resetAssist()
  variants = structuredClone(d.variants ?? {})
  $('variant-platform').replaceChildren()
  renderVideoList()
  renderImages()
  $('saved').textContent = d.id ? '已保存' : '空白草稿'
  renderTargets(d.targets)
  renderDraftList()
  updateControls()
}
function renderTargets(selected) {
  const kind = draft.kind || 'article'
  const active = activeAccounts().filter((a) => catalog[a.platform]?.[kind])
  $('targets').innerHTML = active.length
    ? active
        .map(
          (a) =>
            '<label class="target"><input type="checkbox" aria-label="' +
            escape([platforms[a.platform], a.name, a.identity, modeName(a)].join(' ')) +
            '" value="' +
            a.id +
            '" ' +
            (selected.includes(a.id) ? 'checked' : '') +
            '>' +
            portrait(a) +
            '<span class="name">' +
            escape(nickname(a)) +
            '<small>' +
            escape(a.platform === 'x' ? '@' + a.identity : a.identity) +
            ' · ' +
            modeName(a) +
            '</small></span></label>'
        )
        .join('')
    : '<button class="platform-add" data-action="add" data-id="douyin">' +
      icon('plus') +
      '添加发布账号</button>'
  document.querySelector('[aria-label="添加目标账号"]').hidden = !active.length
}
async function updateControls() {
  const version = ++countVersion
  const v = localValues(),
    targets = v.targets.map(accountById).filter(Boolean)
  $('word-count').textContent = Array.from(v.body.trim()).length + ' 字'
  const hasX = targets.some((a) => a.platform === 'x')
  $('x-option').hidden = !hasX
  const others = [...new Set(targets.map((a) => a.platform).filter((p) => p !== 'x'))]
  const chooser = $('variant-platform')
  if (JSON.stringify([...chooser.options].map((o) => o.value)) !== JSON.stringify(others)) {
    const previous = chooser.value
    chooser.innerHTML = others
      .map((p) => '<option value="' + p + '">' + platforms[p] + '</option>')
      .join('')
    if (others.includes(previous)) chooser.value = previous
    loadVariant()
  }
  $('variants').hidden = !others.length
  $('variant-video').hidden = v.kind !== 'video'
  renderPrecheck(v)
  $('enqueue').disabled =
    !targets.length ||
    (v.kind === 'video'
      ? !videoIds.length
      : targets.some(
          (a) =>
            !(a.platform === 'x'
              ? v.xText.trim() || v.body.trim()
              : variants[a.platform]?.body.trim() || v.body.trim())
        ))
  const direct = targets.some((a) => a.mode !== 'web')
  document.querySelector('[data-action=publish-import]').hidden=v.kind!=='video'
  document.querySelector('[data-action=publish-export]').hidden=v.kind!=='video'
  document.querySelector('[data-action=publish-export]').disabled=v.kind!=='video' || !videoIds.length
  $('schedule-kind').querySelector('[value=platform]').disabled=v.kind!=='video' || direct
  if($('schedule-kind').selectedOptions[0].disabled)$('schedule-kind').value='local'
  const platformTimed=timed && $('schedule-kind').value==='platform'
  const batchAvailable = v.kind === 'video' && !direct && (!timed || platformTimed)
  $('sync-video').hidden = !batchAvailable
  $('sync-video').disabled = $('enqueue').disabled
  $('sync-video').querySelector('span').textContent = targets.length ? '一键带入 ' + targets.length + ' 个账号' : '一键带入所选账号'
  $('enqueue').classList.toggle('primary', !batchAvailable)
  $('enqueue').querySelector('span').textContent = direct
    ? timed
      ? '安排发布'
      : '立即发布'
    : timed
      ? '安排发布'
      : '加入发布队列'
  if(platformTimed) $('enqueue').querySelector('span').textContent='带入平台定时'
  if (hasX) {
    const n = await api.count(v.xText.trim() || v.body.trim())
    if (version !== countVersion) return
    $('x-count').textContent = n + ' / 280'
    $('x-count').classList.toggle('over', n > 280)
    if (n > 280) $('enqueue').disabled = true
  }
}
function renderScreen() {
  const stage = ['benchmarks','radar','radarstd','shortlist','concept','manuscript'].includes(screen) ? 'production' : 'operations'
  stageRoutes[stage] = screen
  document.querySelectorAll('[data-stage]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.stage === stage)))
  document.querySelectorAll('[data-stage-nav]').forEach(nav => { nav.hidden = nav.dataset.stageNav !== stage })
  for (const name of ['home', 'write', 'data', 'queue', 'accounts', 'settings', 'benchmarks', 'radar', 'radarstd', 'production-flow'])
    $(name).hidden = name !== (screen === 'video' ? 'write' : ['shortlist','concept','manuscript'].includes(screen) ? 'production-flow' : screen)
  const video = screen === 'video'
  $('draft-heading').textContent = video ? '我的视频' : '我的图文'
  document.body.dataset.screen = screen
  const bar = $('command-bar')
  const barHost = document.querySelector(screen === 'accounts' ? '.account-directory' : 'main')
  if (bar.parentElement !== barHost) barHost.prepend(bar)
  document
    .querySelectorAll('[data-action=format]')
    .forEach((b) => b.classList.toggle('active', b.dataset.id === (video ? 'video' : 'article')))
  $('video-panel').hidden = !video
  $('images').hidden = video
  document.querySelector('[data-action=images]').hidden = video
  $('title').placeholder = video ? '视频标题（可沿用文件名）' : '文章标题'
  $('body').placeholder = video ? '视频简介（选填）' : '从这里开始写…'
  document.querySelectorAll('[data-nav]').forEach((b) => {
    const active = b.dataset.nav === screen
    b.classList.toggle('active', active)
    b.setAttribute('aria-current', active ? 'page' : 'false')
  })
  $('screen-title').textContent = {
    benchmarks: '灵感', radar:'选题雷达', radarstd:'定位', concept:'文案构思', manuscript:'写文案',
    shortlist: '选题池',
    home: '工作台',
    video: '发视频',
    data: '数据',
    write: '发图文',
    accounts: '账号管理',
    queue: '发布队列',
    settings: '设置'
  }[screen]
  $('header-tools').innerHTML = ['write', 'video'].includes(screen)
    ? '<button class="mobile-drafts" data-action="drafts">' +
      icon('files') +
      '草稿</button><button data-action="import">' +
      icon('file-input') +
      '导入</button><button class="outline" data-action="new">' +
      icon('plus') +
      '新稿</button>' + (screen === 'write' ? button('发布历史', 'article-history') : '')
    : screen === 'accounts'
      ? button('扫码添加抖音', 'new-douyin') +
        '<button class="primary" data-action="add">' +
        icon('plus') +
        '添加账号</button>'
      : screen === 'settings' || stage === 'production' ? '' : screen === 'data'
        ? '<button id="prod-archive">制作已发布</button>'+button('同步与导入', 'work-sources-open') + button('刷新', 'data-refresh')
        : screen === 'queue'
          ? button('核对发表状态', 'reconcile-queue') + button('发布历史','article-history') + button('X长文衔接','x-flow') + button('发图文', 'to-write')
          : '<span class="today">' +
            new Intl.DateTimeFormat('zh-CN', {
              month: 'long',
              day: 'numeric',
              weekday: 'long'
            }).format(new Date()) +
            '</span>' +
            button('刷新数据', 'sync-dashboard')
  renderDraftList()
  renderQueue()
  renderAccounts()
  renderHome()
  if (stage === 'production' && screen!=='benchmarks' && screen!=='radar' && screen!=='radarstd') void openProduction(screen).catch(e=>toast(e.message))
  if (screen === 'radar') void loadRadar().catch(e => toast(e.message))
  if (screen === 'radarstd') void loadRadarStandard().catch(e => toast(e.message))
  if (screen === 'benchmarks') void loadBenchmarks().catch(e => toast(e.message))
  if (screen === 'data') renderAnalytics()
  if (screen === 'settings') void renderPreferences()
  refreshDeskScreen()
}
async function sync() {
  data = await api.snapshot()
  // 平台已登记但要求修改的作品保留回执。仅调整显示分组，避免再次提交。
  for (const job of data.jobs) if (job.status === 'recorded' && /需优化\s*$/.test(job.note || '')) job.status = 'needs_fix'
  catalog = data.catalog
  platforms = Object.fromEntries(Object.entries(catalog).map(([id, p]) => [id, p.label]))
  renderDraftList()
  renderQueue()
  renderAccounts()
  if (screen === 'home') renderHome()
}
async function navigate(to) {
  if(screen==='data')await flushContentReview()
  await save()
  await sync()
  if (['write', 'video'].includes(to)) {
    const kind = to === 'video' ? 'video' : 'article'
    if ((draft.kind || 'article') !== kind)
      setDraft(data.drafts.find((d) => (d.kind || 'article') === kind) || blank(kind))
  }
  const selected = draft.targets.filter((id) => activeAccounts().some((a) => a.id === id))
  renderTargets(selected)
  if (selected.length !== draft.targets.length) dirty()
  screen = to
  renderScreen()
  if (to !== 'accounts') {
    placement = JSON.stringify([null, null])
    await api['account-tab'](null, null)
  }
  updateControls()
  if (to === 'queue') void checkPublicationStatus(false)
  if (to === 'data' || to === 'home') await refreshAnalytics()
}
let checkingQueue = false
async function checkPublicationStatus(force) {
  if (checkingQueue) return
  const status = $('queue-check-status')
  if (!force && !data.jobs.some(j => ['waiting','uncertain'].includes(j.status))) return
  checkingQueue = true
  status.hidden = false
  status.textContent = '正在从账号后台核对发表状态…'
  try {
    const result = await api['reconcile-queue'](force)
    await sync()
    const remaining=data.jobs.filter(j=>['waiting','uncertain'].includes(j.status)).length
    status.textContent = result.errors.length ? result.errors.join('；') : remaining
      ? '还有 ' + remaining + ' 条未核实，可在任务详情选择本人作品。'
      : '当前可核对的任务均已处理。'
  } catch (error) { status.textContent = error.message } finally { checkingQueue = false }
}
function renderQueue() {
  const pending = data.jobs.filter((j) => groups.pending.includes(j.status)).length
  $('pending').textContent = pending || ''
  $('queue-filters').innerHTML = Object.entries({
    pending: '待处理',
    attention: '需核对',
    done: '已完成',
    all: '全部'
  })
    .map(
      ([k, name]) =>
        '<button data-action="filter" data-id="' +
        k +
        '" class="' +
        (k === filter ? 'active' : '') +
        '">' +
        name + ' <span class="queue-tab-count">' + data.jobs.filter(j => groups[k].includes(j.status) && (!queuePlatform || accountById(j.accountId)?.platform === queuePlatform)).length + '</span>' +
        '</button>'
    )
    .join('')
  renderJobGroups()
  applyQueueView()
}
function modal(title, body) {
  if (!dialog.open) modalOrigin = document.activeElement
  $('dialog-inner').innerHTML =
    '<div class="modal-head"><h2>' +
    escape(title) +
    '</h2><button class="icon" data-action="close" aria-label="关闭">' +
    icon('x') +
    '</button></div>' +
    body
  if (!dialog.open) dialog.showModal()
}
function showAccount(platform = 'x') {
  modal(
    '添加账号',
    '<form id="account-form"><label class="form-row">平台<span class="brand-select"><span id="platform-symbol"></span><select id="platform">' +
      Object.keys(platforms)
        .map(
          (p) =>
            '<option value="' +
            p +
            '" ' +
            (platform === p ? 'selected' : '') +
            '>' +
            platforms[p] +
            '</option>'
        )
        .join('') +
      '</select></span></label><button type="button" id="platform-login" class="outline">通过官方窗口登录</button><label class="form-row">本机备注<input id="a-name" maxlength="64" required autocomplete="off" placeholder="账号名称或备注"></label>' + accountTagsField('a-tags') + '<label class="form-row"><span id="identity-label"></span><input id="identity" required autocomplete="off"></label><label id="mode-row" class="form-row">发布方式<select id="mode"><option value="web">官方网页</option><option value="api">官方 API 直发</option></select></label><div id="credentials"></div><p class="message" id="modal-error" role="alert"></p><div class="modal-foot"><button class="primary" type="submit">保存账号</button></div></form>'
  )
  function fields(reset = false) {
    const p = $('platform').value
    $('platform-symbol').innerHTML = badge(p)
    $('platform-login').hidden = !catalog[p]?.login
    $('platform-login').onclick = async () => {
      try {
        await (p === 'douyin' ? api['new-douyin']() : api['new-creator'](p))
        dialog.close()
      } catch (e) {
        $('modal-error').textContent = e.message
      }
    }
    if (reset) {
      $('identity').value = ''
      $('mode').value = 'web'
    }
    $('identity-label').textContent = catalog[p].hint
    $('identity').placeholder =
      {
        x: '@username',
        xiaobot: 'https://xiaobot.net/p/专栏ID',
        weibo: '个人主页中的数字'
      }[p] || catalog[p].hint
    $('mode-row').hidden = p !== 'x'
    $('credentials').innerHTML =
      p === 'x' && $('mode').value === 'api'
        ? Object.entries({
            appKey: 'API Key',
            appSecret: 'API Key Secret',
            accessToken: 'Access Token',
            accessSecret: 'Access Token Secret'
          })
            .map(
              ([k, l]) =>
                '<label class="form-row">' +
                l +
                '<input type="password" id="' +
                k +
                '" required autocomplete="new-password"></label>'
            )
            .join('')
        : ''
  }
  fields()
  $('platform').onchange = () => fields(true)
  $('mode').onchange = () => fields()
  $('account-form').onsubmit = async (ev) => {
    ev.preventDefault()
    const submit = ev.submitter
    if (submit.disabled) return
    submit.disabled = true
    $('modal-error').textContent = ''
    try {
      const keys = Object.fromEntries(
        ['appKey', 'appSecret', 'accessToken', 'accessSecret'].map((k) => [k, $(k)?.value])
      )
      const a = await api['add-account']({
        platform: $('platform').value,
        name: $('a-name').value,
        identity: $('identity').value,
        mode: $('mode').value,
        tags: parseAccountTags($('a-tags').value),
        keys
      })
      const selected = localValues().targets
      await sync()
      renderTargets(['write', 'video'].includes(screen) ? [...selected, a.id] : selected)
      if (['write', 'video'].includes(screen)) dirty()
      dialog.close()
      toast('账号已保存')
    } catch (e) {
      $('modal-error').textContent = e.message
    } finally {
      submit.disabled = false
    }
  }
}
function details(id) {
  const j = data.jobs.find((row) => row.id === id),
    a = accountById(j.accountId)
  const canRecord = ['waiting', 'uncertain'].includes(j.status)
  const actions = [
    button('复制正文', 'copy', id),
    ...(j.title ? [button('复制标题', 'copy-title', id)] : [])
  ]
  JSON.parse(j.assets).forEach((a, i) =>
    actions.push(button('复制图 ' + (i + 1), 'copy-img', id + '|' + a))
  )
  if (j.status === 'waiting') actions.push(button(j.videoId ? '一键带入平台' : '打开编辑器', 'open', id))
  if (j.videoId) {
    if (j.status === 'waiting') actions.push(button('仅打开后台', 'open-only', id))
    actions.push(button('复制整份文案', 'copy-video-copy', id), button('打开封面文件夹', 'video-materials', id))
  }
  if (data.manualMarks?.includes(id)) actions.push(deskButton('退回待处理', 'undo-manual', id))
  if (j.videoId) actions.push(button('复制视频路径', 'video-path', id))
  if (j.status === 'failed') actions.push(button('重试', 'retry', id))
  if (['waiting', 'queued', 'failed'].includes(j.status))
    actions.push(button('取消任务', 'cancel', id))
  if (j.status === 'uncertain') actions.push(button('已核对未发布', 'missing', id))
  modal(
    states[j.status],
    '<p class="meta">' +
      escape(platforms[a.platform] + ' · ' + a.name + ' · ' + a.identity + ' · ' + fmtDate(j.due)) +
      '</p><div class="preview">' +
      (j.platformSchedule?escape((s=>'平台定时目标：'+s.wallTime.replace('T',' ')+' · '+s.timeZone+'；需本人在平台最终提交\n\n')(JSON.parse(j.platformSchedule))):'') +
      escape([j.title, j.body, ...JSON.parse(j.videoTags || '[]').map(tag => '#' + tag)].filter(Boolean).join('\n\n')) +
      '</div><p class="hint">' +
      escape(j.note) +
      '</p><div class="actions">' +
      actions.join('') +
      '</div>' +
      (catalog[a.platform]?.syncWorks && canRecord
        ? button('选择本人作品', 'choose-work', id) +
          (data.candidates?.some((c) => c.jobId === id)
            ? button('核对本窗口回执', 'candidate', id)
            : '')
        : '') +
      (canRecord
        ? '<form id="record-form"><label class="form-row">已发表的作品链接<input type="url" id="receipt" required placeholder="https://…"></label><p class="hint">登记为本人确认发表。</p><div class="modal-foot"><button class="primary" type="submit">登记链接</button></div></form>'
        : '') +
      '<p class="message" id="modal-error" role="alert"></p>'
  )
  if (canRecord)
    $('record-form').onsubmit = async (ev) => {
      ev.preventDefault()
      try {
        await api.record(id, $('receipt').value)
        await sync()
        dialog.close()
        toast('已登记作品链接')
      } catch (e) {
        $('modal-error').textContent = e.message
      }
    }
}
async function showNasExport(embedded = false) {
  if(!embedded)return openPreferencePanel('data')
  const s = await api['nas-export-status']()
  const auto = await api['auto-sample-status']()
  const name = (r) => (platforms[r.platform] || r.platform) + ' · ' + r.name
  const autoHtml =
    '<p class="preference-lead">采样读取平台指标，供账号趋势、作品库、同龄比较和复盘共同使用；发条本机 AI 分析直接读取这些采样，不要求先导出。</p><div class="data-purpose-flow"><span>平台作品</span><b>→</b><span>指标采样</span><b>→</b><span>趋势 · 对比 · 复盘</span></div><h3>自动读取指标</h3><p class="hint">发条开着时，按作品发布后 1 小时、24 小时、3 天、7 天、30 天去各账号官方后台读一次指标；30 天内的作品每天至少读一次。每次只读一个账号，同一账号至少间隔 30 分钟，读取失败的账号 2 小时后再试。</p>' +
    '<p class="meta">状态：' + (auto.enabled ? '已开启' : '已关闭') + '</p>' +
    (auto.recent.length
      ? '<p class="meta">' + auto.recent.map((r) => escape(fmtDate(r.time) + ' ' + name(r) + '：' + (r.ok ? r.message || '成功' : '失败，' + r.message))).join('<br>') + '</p>'
      : '') +
    button(auto.enabled ? '关闭自动采样' : '开启自动采样', 'auto-sample-toggle', auto.enabled ? 'off' : 'on')
  if(!mountPreferencePanel('data',
    '数据采样与导出',
    autoHtml +
    '<h3>共享给 NAS 或其他工具（可选）</h3><p class="hint">把账号、作品、指标和发布状态导出成只读快照，供 NAS、Obsidian 插件或其他工具读取。不导出登录态、密钥和稿件正文。设置目录后，有新数据时每 10 分钟自动导出一次，关闭程序前也会导出。</p>' +
      '<div class="output-directory"><div><b>快照导出目录</b><p class="setting-path" id="nas-output-dir">' + escape(s.dir || '尚未指定') + '</p></div>' +
      button(s.dir ? '更换目录' : '选择目录', 'nas-export-bind') + '</div>' +
      (s.lastExport
        ? '<p class="meta">上次导出：' + fmtDate(s.lastExport) +
          (s.counts ? ' · ' + s.counts.works + ' 条作品、' + s.counts.metrics + ' 条指标' +
            (s.counts.works_with_quality_flags ? '，' + s.counts.works_with_quality_flags + ' 条带质量标记' : '') : '') + '</p>'
        : '') +
      (s.lastError ? '<p class="message">上次导出失败：' + escape(s.lastError.replace(/^\d+ /, '')) + '</p>' : '') +
      '<p class="hint">可选择本机或 NAS 上的文件夹。更换目录后会立即导出一次。</p><div class="modal-foot">' +
      (s.dir ? button('立即导出', 'nas-export-run', '', 'primary') : '') +
      '</div>'
  ))return
}
async function showConversion(){
  const s=await api['conversion-status'](),c=s.source.config,r=s.report,products=r.products || []
  modal('产品转化','<p class="hint">查看内容是否带来产品成交。当前不连接支付平台、不收款；只读取你指定的业务记录，缺数据不推算。</p><details><summary>配置真实数据来源</summary>'+
    '<label class="form-row">来源名称<input id="cv-name" value="'+escape(c.name || '产品转化来源')+'"></label><label class="form-row">读取方式<select id="cv-kind"><option value="file">本地/NAS转化文件</option><option value="url">只读数据接口</option></select></label><label class="form-row">文件或接口<input id="cv-location" value="'+escape(c.location || '')+'"></label><button id="cv-file">选择转化JSON</button><input id="cv-token" type="password" autocomplete="off" aria-label="转化接口口令" placeholder="只读口令，留空沿用"><label class="form-row"><input id="cv-auto" type="checkbox" '+(c.enabled?'checked':'')+'>应用运行时每5分钟读取</label><div class="actions"><button id="cv-save">保存来源</button><button id="cv-pull">读取已保存来源</button></div></details>'+
    '<p class="meta">上次有效快照：'+escape(s.source.exported_at?fmtDate(s.source.exported_at):'尚未接入')+(s.source.error?' · '+escape(s.source.error):'')+'</p><div class="conversion-form"><label>产品<select id="cv-product"><option value="">全部产品（币种分别显示）</option>'+products.map(p=>'<option value="'+escape(p.id)+'">'+escape(p.name)+'</option>').join('')+'</select></label><label>统计范围<select id="cv-range"><option value="all">来源完整区间</option><option value="7">最近7天内</option><option value="30">最近30天内</option></select></label><button id="cv-refresh">查看汇总</button><button id="cv-export">导出当前复盘</button></div>'+
    '<div id="conversion-result">'+FatioConversions.html(r)+'</div><details><summary>生成内容来源链接</summary><p class="hint">链接只附加来源标记；购买页必须实际保存这些标记才可能归因，不会自动安装跟踪或采集。</p><label>渠道标识<input id="cv-channel" placeholder="例如 douyin"></label><label>期数/活动标识<input id="cv-campaign" placeholder="例如 lesson-01"></label><label>内容编号（可选）<input id="cv-content" placeholder="内容项目编号"></label><button id="cv-link">复制所选产品的来源链接</button></details><p id="cv-message" role="status" class="message"></p>')
  $('cv-kind').value=c.kind || 'file'
  const action=f=>async()=>{try{await f()}catch(e){if($('cv-message'))$('cv-message').textContent=e.message}}
  const query=()=>{const q={product_id:$('cv-product').value || undefined},n=Number($('cv-range').value);if(n&&r.period){q.to=r.period.to;q.from=Math.max(r.coverage.from,q.to-n*86400000)}return q}
  $('cv-file').onclick=action(async()=>{const f=await api['external-file']();if(f){$('cv-kind').value='file';$('cv-location').value=f}})
  $('cv-save').onclick=action(async()=>{await api['conversion-save']({name:$('cv-name').value,kind:$('cv-kind').value,location:$('cv-location').value,token:$('cv-token').value,enabled:$('cv-auto').checked});await showConversion()})
  $('cv-pull').onclick=action(async()=>{await api['conversion-pull']();await showConversion()})
  $('cv-refresh').onclick=action(async()=>{$('conversion-result').innerHTML=FatioConversions.html(await api['conversion-report'](query()))})
  $('cv-export').onclick=action(async()=>{const out=await api['conversion-export'](query());if(out)$('cv-message').textContent='已导出当前区间汇总，不含访客和订单明细'})
  $('cv-link').onclick=action(async()=>{if(!$('cv-product').value)throw Error('请先选择一个产品');await api['conversion-link']({product_id:$('cv-product').value,channel:$('cv-channel').value,campaign:$('cv-campaign').value,content_id:$('cv-content').value});$('cv-message').textContent='已复制来源链接；是否记录来源取决于目标站点'})
}
async function showReadOnly(embedded = false){
  if(!embedded)return openPreferencePanel('mobile')
  const s=await api['readonly-status'](),c=s.service.config,x=s.external.config
  if(!mountPreferencePanel('mobile','手机看板与外部同步','<p class="hint">三个口令分别只读看板、汇总小组件和完整数据快照。默认关闭；局域网访问需电脑开着、手机可达，不自动穿透公网或修改防火墙。</p>'+
    '<label class="form-row"><input type="checkbox" id="ro-enabled" '+(c.enabled?'checked':'')+'>开启只读服务</label><label class="form-row"><input type="checkbox" id="ro-lan" '+(c.lan?'checked':'')+'>允许同一可信局域网访问</label><label class="form-row">端口<input type="number" id="ro-port" min="1024" max="65535" value="'+c.port+'"></label><button id="ro-save">保存服务设置</button>'+
    '<p class="meta">'+(s.service.running?'服务已启动':'服务未启动')+(s.service.error?' · '+escape(s.service.error):'')+'</p><label class="form-row">连接地址<select id="ro-base">'+s.service.addresses.map(b=>'<option>'+escape(b)+'</option>').join('')+'</select></label>'+
    '<div class="actions"><button id="ro-board">复制看板连接链接</button><button id="ro-widget">复制小组件口令</button><button id="ro-sync">复制数据接口口令</button><button id="ro-rotate">更换全部只读口令</button></div><p class="hint">手机打开看板链接即可连接。小组件：打开该地址下的 /fatio-widget.js，在Scriptable内运行并填写地址和小组件口令。外部读取接口为 /api/snapshot；口令放Authorization请求头。</p>'+
    '<h3>外部快照</h3><p class="hint">读取其他发条或兼容来源的完整snapshot.json，单独展示，不覆盖本机账号与作品，也不触发采集或投稿。</p><label class="form-row">来源名称<input id="ex-name" value="'+escape(x.name || '外部快照')+'"></label><label class="form-row">读取方式<select id="ex-kind"><option value="file">本地或NAS文件</option><option value="url">HTTP数据接口</option></select></label><label class="form-row">文件或接口<input id="ex-location" value="'+escape(x.location || '')+'"></label><button id="ex-file">选择snapshot.json</button><input type="password" id="ex-token" autocomplete="off" aria-label="外部只读口令" placeholder="数据接口口令，留空沿用已保存凭据"><label class="form-row"><input id="ex-auto" type="checkbox" '+(x.enabled?'checked':'')+'>应用运行时每5分钟读取</label>'+
    '<div class="actions"><button id="ex-save">保存来源</button><button id="ex-pull">立即读取</button></div><p class="meta">原快照：'+escape(s.external.exported_at?fmtDate(s.external.exported_at):'尚未读取')+' · 上次成功读取：'+escape(s.external.fetched_at?fmtDate(s.external.fetched_at):'—')+(s.external.error?' · '+escape(s.external.error):'')+'</p><p id="ro-message" role="status" class="message"></p>'))return
  $('ex-kind').value=x.kind || 'file'
  const action=f=>async()=>{try{await f()}catch(e){if($('ro-message'))$('ro-message').textContent=e.message}}
  $('ro-save').onclick=action(async()=>{await api['readonly-save']({enabled:$('ro-enabled').checked,lan:$('ro-lan').checked,port:Number($('ro-port').value)});await showReadOnly(true)})
  for(const scope of ['board','widget','sync'])$('ro-'+scope).onclick=action(async()=>{const r=await api['readonly-access'](scope,$('ro-base').value);$('ro-message').textContent='已复制'+r.copied+'；请勿转发。'})
  $('ro-rotate').onclick=action(async()=>{await api['readonly-rotate']();$('ro-message').textContent='旧口令已失效，请重新连接看板和小组件'})
  $('ex-file').onclick=action(async()=>{const f=await api['external-file']();if(f){$('ex-kind').value='file';$('ex-location').value=f}})
  $('ex-save').onclick=action(async()=>{await api['external-save']({name:$('ex-name').value,kind:$('ex-kind').value,location:$('ex-location').value,token:$('ex-token').value,enabled:$('ex-auto').checked});await showReadOnly(true)})
  $('ex-pull').onclick=action(async()=>{await api['external-pull']();await showReadOnly(true)})
}
const healthLabels={verified:'已核对身份',mismatch:'账号不符',login_required:'需要登录',unavailable:'网络/权限未确认',unsupported:'请手动核对',busy:'正在使用，已跳过',unchecked:'尚未体检'}
const accountHealth = new Map()
function accountHealthBadge(id) {
  const record = accountHealth.get(id)
  if (!record) return ''
  const label = healthLabels[record.status] || '状态未知'
  const checked = record.checked ? ' · ' + fmtDate(record.checked) : ''
  return '<span class="account-health-state" data-state="' + escape(record.status) + '" title="' + escape(label + checked) + '">' + escape(label) + '</span>'
}
function renderHealth(h) {
  accountHealth.clear()
  for (const record of h.accounts) accountHealth.set(record.id, record)
  for (const node of $('account-list').querySelectorAll('[data-health-id]')) {
    node.innerHTML = accountHealthBadge(node.dataset.healthId)
  }
  $('health-progress').textContent = h.running ? '正在检查 ' + h.done + '/' + h.total : h.lastRun ? '最近检查 ' + fmtDate(h.lastRun) : '尚无检查记录'
  $('health-run').disabled = h.running || !h.accounts.length
  $('health-cancel').hidden = !h.running
  $('health-startup').checked = h.startupEnabled
}
async function changeHealth(fn) {
  try { await fn(); await refreshLoginStatus() } catch (error) { toast(error.message) }
}
$('health-startup').onchange = e => changeHealth(() => api['login-health-startup-save'](e.target.checked))
$('health-run').onclick = () => changeHealth(() => api['login-health-start'](activeAccounts().slice(0,50).map(a => a.id)))
$('health-cancel').onclick = () => changeHealth(() => api['login-health-cancel']())
async function showOperations(embedded = false){
  if(!embedded)return openPreferencePanel('notices')
  const s=await api['notification-status'](),c=s.settings
  const checks=[['enabled','开启通知'],['desktop','桌面通知'],['feishu','飞书机器人卡片'],['reminders','待处理任务每小时提醒']]
  const attempts=s.recent.map(r=>escape((r.channel==='feishu'?'飞书':'桌面')+' · '+new Date(r.time).toLocaleString('zh-CN')+' · '+({sent:'服务已接受',rejected:'明确拒绝',unknown:'结果未知，未自动重发',sending:'请求中'}[r.status] || r.status))).join('<br>')
  if(!mountPreferencePanel('notices','通知设置','<p class="hint">卡片只含平台、局部编号和状态，不含稿件正文、凭据或原始错误；每渠道每小时最多10次，并合并待发提醒。</p>'+
    checks.map(([key,label])=>'<label class="form-row"><input type="checkbox" id="notice-'+key+'" '+(c[key]?'checked':'')+'>'+label+'</label>').join('')+
    '<label class="form-row">最短发送间隔<select id="notice-interval"><option value="60">1分钟</option><option value="300">5分钟</option><option value="900">15分钟</option></select></label>'+
    '<p class="meta">飞书凭据：'+(s.configured?'已加密保存，输入留空则沿用':'未设置')+' · 待发 '+s.queued+' 条</p>'+
    '<input id="notice-webhook" type="password" autocomplete="off" aria-label="飞书Webhook" placeholder="飞书自定义机器人Webhook（留空沿用）">'+
    '<input id="notice-secret" type="password" autocomplete="off" aria-label="飞书签名密钥" placeholder="签名密钥（机器人未开启签名时留空）">'+
    '<div class="actions"><button id="notice-save">保存设置</button><button id="notice-clear">清除飞书凭据</button><button id="notice-preview">预览测试卡片</button><button id="notice-test">发送测试通知</button></div><p id="notice-message" role="status" class="message"></p><pre id="notice-card" hidden></pre><p id="notice-attempts" class="meta">'+attempts+'</p>'))return
  $('notice-interval').value=String(c.intervalSeconds)
  const operation=fn=>async()=>{try{await fn()}catch(e){if($('notice-message'))$('notice-message').textContent=e.message}}
  $('notice-save').onclick=operation(async()=>{
    const value=Object.fromEntries(checks.map(([key])=>[key,$('notice-'+key).checked]))
    value.intervalSeconds=Number($('notice-interval').value);value.webhook=$('notice-webhook').value;value.signingSecret=$('notice-secret').value
    await api['notification-save'](value);$('notice-webhook').value='';$('notice-secret').value='';$('notice-message').textContent='设置已保存，凭据不回显'
  })
  $('notice-clear').onclick=operation(async()=>{await api['notification-save']({clearCredentials:true});await showOperations(true)})
  $('notice-preview').onclick=operation(async()=>{$('notice-card').hidden=false;$('notice-card').textContent=JSON.stringify(await api['notification-preview'](),null,2)})
  $('notice-test').onclick=operation(async()=>{const r=await api['notification-test']();$('notice-message').textContent=r.queued?'已加入待发队列，受发送间隔限制':'测试请求结束，请核对下方回执及目标群';$('notice-attempts').textContent=r.recent.map(a=>(a.channel==='feishu'?'飞书':'桌面')+'：'+({sent:'服务已接受（群内展示仍需核对）',unknown:'结果未知，未自动重发',rejected:'明确拒绝'}[a.status] || a.status)).join('；')})

}
async function showXFlows(selected){
  const flows=await api['x-flow-list'](),current=flows.find(f=>f.id===selected) || flows[0]
  const accounts=activeAccounts().filter(a=>a.platform==='x' && a.mode==='web')
  const stageNames={source_ready:'交接原稿已保存，交给禾高子创建Articles草稿',draft_linked:'已关联长文草稿，待逐段核对',article_checked:'文字逐段一致，媒体/链接/版式待本人查看并发布',article_verified:'已回读长文对应的发表链接',video_attempted:'已尝试选入视频，尚待回显核对',quote_ready:'引用和视频已回读，待本人最终发布',completed:'已回读最终视频帖、长文引用与正文'}
  modal('X Articles与引用视频帖衔接','<p class="hint">禾高子负责创建Articles草稿。这里核对文字、实际长文链接和引用视频帖；所有发布按钮由本人操作。两个网站会话需分别登录同一X账号。</p>'+
    '<details '+(flows.length?'':'open')+'><summary>新建衔接版本</summary><label class="form-row">X网页账号<select id="x-flow-account">'+accounts.map(a=>'<option value="'+escape(a.id)+'">'+escape(a.name+' · @'+a.identity)+'</option>').join('')+'</select></label>'+
    '<label class="form-row">引用帖视频<select id="x-flow-video">'+(data.videos || []).map(v=>'<option value="'+escape(v.id)+'">'+escape(v.name+' · '+v.id.slice(0,8))+'</option>').join('')+'</select></label><textarea id="x-flow-caption" aria-label="引用视频帖文案" placeholder="普通视频帖文案；280加权字符包含长文链接"></textarea><button id="x-flow-create">选择Markdown原稿并建立衔接</button></details>'+
    '<label class="form-row">已有衔接<select id="x-flow-select">'+flows.map(f=>'<option value="'+escape(f.id)+'" '+(current?.id===f.id?'selected':'')+'>'+escape(f.title+' · '+stageNames[f.state.stage])+'</option>').join('')+'</select></label>'+
    (current?'<p id="x-flow-stage" class="meta">'+escape(stageNames[current.state.stage])+'</p><p class="hint">'+escape(current.warnings.join('；'))+'</p><div class="actions"><button id="x-flow-source">打开原稿，在禾高子创建草稿</button></div>'+
      '<label>Articles草稿编辑链接<input id="x-flow-draft" value="'+escape(current.state.draftUrl || '')+'" placeholder="https://x.com/compose/articles/edit/…"></label><div class="actions"><button id="x-flow-link">关联草稿</button><button id="x-flow-open-article">打开长文窗口</button><button id="x-flow-check-article">逐段核对文字</button></div>'+
      '<p id="x-flow-paragraphs" class="meta">'+(current.state.articleCheck?'文字核对 '+(current.state.articleCheck.paragraphs?.filter(Boolean).length || 0)+'/'+current.paragraphs.length+' 段；标题'+(current.state.articleCheck.titleMatches?'一致':'待核对'):'尚未核对长文')+'</p>'+
      '<label>本人发布后的长文帖子链接<input id="x-flow-article-post" value="'+escape(current.state.articleUrl || '')+'" placeholder="https://x.com/本人用户名/status/…"></label><div class="actions"><button id="x-flow-open-article-post">打开长文发表页</button><button id="x-flow-check-article-post">核对长文发表记录</button></div>'+
      '<div class="actions"><button id="x-flow-compose">打开引用视频帖</button><button id="x-flow-prepare">带入/继续核对文案与视频</button><button id="x-flow-reselect">已核对，需要重选视频</button></div>'+
      '<label>本人发布后的引用视频帖链接<input id="x-flow-quote-post" value="'+escape(current.state.quoteUrl || '')+'" placeholder="https://x.com/本人用户名/status/…"></label><div class="actions"><button id="x-flow-open-quote-post">打开最终帖子</button><button id="x-flow-check-quote-post">核对视频与长文引用</button></div>':'')+
      '<p id="x-flow-message" class="message" role="status"></p>')
  $('x-flow-select').onchange=()=>showXFlows($('x-flow-select').value)
  $('x-flow-create').onclick=async()=>{try{
    const f=await api['x-flow-create']({accountId:$('x-flow-account').value,videoId:$('x-flow-video').value,caption:$('x-flow-caption').value})
    if(f){await sync();await showXFlows(f.id)}
  }catch(e){$('x-flow-message').textContent=e.message}}
  if(!current)return
  const actions=[['source','source'],['link','draft-link','x-flow-draft'],['open-article','article-open'],['check-article','article-check'],['open-article-post','post-open','x-flow-article-post'],['check-article-post','article-published-check','x-flow-article-post'],['compose','compose-open'],['prepare','quote-prepare'],['reselect','reselect'],['open-quote-post','post-open','x-flow-quote-post'],['check-quote-post','quote-published-check','x-flow-quote-post']]
  for(const [button,action,input] of actions)$('x-flow-'+button).onclick=async()=>{
    const value=input?$(input).value:undefined,element=$('x-flow-'+button);element.disabled=true
    try{const result=await api['x-flow-action'](current.id,action,value)
      if(['source','article-open','compose-open','post-open'].includes(action)){$('x-flow-message').textContent='已打开。完成核对后关闭该X窗口，再进入下一步。';element.disabled=false}
      else{await showXFlows(current.id);if(result.result?.pending)$('x-flow-message').textContent=result.result.pending}
    }catch(e){if($('x-flow-message'))$('x-flow-message').textContent=e.message;element.disabled=false}
  }
}
function confirmAction(title, body, label, fn) {
  modal(
    title,
    '<p>' +
      escape(body) +
      '</p><p class="message" id="modal-error"></p><div class="modal-foot">' +
      button('返回', 'close') +
      '<button id="confirm" class="primary">' +
      escape(label) +
      '</button></div>'
  )
  $('confirm').onclick = async (ev) => {
    ev.target.disabled = true
    try {
      await fn()
      await sync()
      dialog.close()
    } catch (e) {
      $('modal-error').textContent = e.message
      ev.target.disabled = false
    }
  }
}
function timing(next) {
  timed = next
  $('due').hidden = !next
  $('schedule-note').hidden = !next
  $('schedule-kind-row').hidden = !next
  $('schedule-zone-row').hidden = !next
  $('schedule-zone').value ||= Intl.DateTimeFormat().resolvedOptions().timeZone
  $('now').classList.toggle('selected', !next)
  $('later').classList.toggle('selected', next)
  if (next && !$('due').value) {
    const date = new Date(Date.now() + 3600000)
    $('due').value = new Date(date - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16)
  }
  updateControls()
}
async function enqueue(prepare = false) {
  if (makingCovers) throw Error('封面正在保存，请稍候再带入')
  if (!(await precheckGate())) return
  await save()
  const plan=timed?await api['schedule-preview']({wallTime:$('due').value,timeZone:$('schedule-zone').value}):null
  const platformTimed=timed && $('schedule-kind').value==='platform'
  const due=plan && !platformTimed?plan.at:null
  const ids = await api.queue(draft.id, draft.revision, due, prepare, platformTimed?plan:null)
  await sync()
  const statuses = ids.map((id) => data.jobs.find((j) => j.id === id)?.status)
  filter = statuses.every((s) => groups.done.includes(s))
    ? 'done'
    : statuses.some((s) => groups.attention.includes(s))
      ? 'attention'
      : 'pending'
  screen = 'queue'
  renderScreen()
  toast(prepare || platformTimed ? '同步中心已打开，按账号查看进度' : '已定位 ' + ids.length + ' 项发布任务')
}
$('schedule-kind').onchange=()=>updateControls()
async function dispatch(action, id) {
  if (dialog.open && ['profile-mode','account-open','tab-command'].includes(action)) dialog.close()
  if (action === 'select-clip') { selectVideo(id); return }
  if (await visualAction(action, id)) return
  switch (action) {
    case 'article-history': showArticleHistory(); break
    case 'reuse-article': {
      await save()
      const copy = await api['reuse-article'](id)
      await sync()
      screen = 'write'
      timing(false)
      setDraft(copy)
      renderScreen()
      if (dialog.open) dialog.close()
      toast('已加载为新稿，请重新选择要发布的平台')
      break
    }
    case 'cancel-pending': {
      const ids = JSON.parse(id)
      confirmAction('取消本篇待处理任务', '将取消本篇的 ' + ids.length + ' 个待处理任务。已发表及待核对结果保留；已打开的官方编辑器需另行核对。', '取消待处理任务', () => api['cancel-pending'](ids))
      break
    }
    case 'x-flow':await showXFlows();break
    case 'operations':await showOperations();break
    case 'publish-import': {
      await save()
      const p=await api['publish-preview'](draft.id)
      if(!p)return
      const files=p.files.map(f=>'<li>'+escape(f.name)+' · '+f.size+' B · SHA-256 '+escape(f.sha256)+'</li>').join('')
      modal('导入发布清单预览','<p>确认后创建新草稿；原稿和发布任务保留。相同清单与素材再次导入时打开已有草稿。</p>'+
        (p.previous?'<details><summary>当前原稿</summary><pre>'+escape(p.previous.title+'\n'+p.previous.body)+'</pre></details>':'')+
        p.platforms.map(v=>'<details open><summary>'+escape(v.id+(v.supported?'':' · 跳过/未接入'))+'</summary>'+
          (p.previous?'<details><summary>原稿该平台</summary><pre>'+escape((p.previous.variants[v.id]?.title || p.previous.title)+'\n'+(p.previous.variants[v.id]?.body || p.previous.body))+'</pre></details>':'')+
          '<p>新清单：</p><pre>'+escape(v.title+'\n'+v.body+'\n话题：'+v.tags.join('、')+'\n视频：'+v.video+'\n封面：'+v.covers.join('、'))+'</pre></details>').join('')+
        '<ul>'+files+'</ul><p class="hint">'+escape(p.warnings.join('；'))+'</p><button id="confirm-publish-import">确认导入新草稿</button>')
      $('confirm-publish-import').onclick=async()=>{
        const button=$('confirm-publish-import');button.disabled=true
        try{const r=await api['publish-import'](p.token);dialog.close();await sync();screen='video';setDraft(r.draft);timing(false);renderScreen();toast(r.reused?'已打开此前导入稿，保留本人修改':'已导入新草稿，请选择目标账号')}
        catch(e){$('modal-error').textContent=e.message;button.disabled=false}
      }
      break
    }
    case 'publish-export': {
      await save()
      const r=await api['publish-export'](draft.id,selectedClip)
      if(r)modal('发布包已导出','<p>'+escape(r.file)+'</p><p class="hint">'+escape(r.warnings.join('；'))+'</p>')
      break
    }
    case 'variant-import-video': {
      const platform=$('variant-platform').value,base=selectedClip
      if(!platform || !base)throw Error('请先选择主视频和目标平台')
      const ids=await api['pick-videos'](true);if(!ids.length)break
      await sync();videoVersions[base] ||= {};videoVersions[base][platform]=ids[0];loadVariant();dirty();break
    }
    case 'new':
      await save()
      screen = screen === 'video' ? 'video' : 'write'
      timing(false)
      setDraft(blank(screen === 'video' ? 'video' : 'article'))
      renderScreen()
      $('title').focus()
      break
    case 'draft':
      await save()
      await sync()
      screen = data.drafts.find((d) => d.id === id)?.kind === 'video' ? 'video' : 'write'
      timing(false)
      setDraft(data.drafts.find((d) => d.id === id))
      renderScreen()
      if (dialog.open) dialog.close()
      break
    case 'drafts':
      await showMobileSources()
      break
    case 'draft-list-only':
      modal(
        '草稿',
        data.drafts.map((d) => button(displayName(d), 'draft', d.id)).join('') || '<p>尚无草稿</p>'
      )
      break
    case 'import': {
      await save()
      const item = await api.import()
      if (!item) break
      await sync()
      setDraft(blank())
      screen = 'write'
      imageIds = item.assets
      renderImages()
      $('title').value = item.title
      $('body').value = item.body
      dirty()
      await save()
      renderScreen()
      break
    }
    case 'add':
      showAccount(id || (screen === 'video' ? 'douyin' : 'x'))
      break
    case 'videos':
      await importVideoSelection(() => api['pick-videos']())
      break
    case 'remove-video':
      videoIds = videoIds.filter((x) => x !== id)
      renderVideoList()
      dirty()
      break
    case 'video-path':
      await api['video-path'](id)
      toast('视频路径已复制')
      break
    case 'data-refresh':
      await refreshAnalytics()
      break
    case 'pause-video':
      await api['pause-video'](id)
      break
    case 'restart-video':
      await api['restart-video'](id)
      await sync()
      break
    case 'new-douyin':
      await api['new-douyin']()
      break
    case 'format': {
      await save()
      const kind = id === 'video' ? 'video' : 'article'
      if (!draft.id) setDraft(blank(kind))
      else {
        const next = await api['creative-variant'](draft.id, kind)
        await sync()
        setDraft(next)
      }
      screen = kind === 'video' ? 'video' : 'write'
      renderScreen()
      break
    }
    case 'project-info':
      await save()
      if (!draft.id) {
        toast('先写入标题、正文或添加素材')
        break
      }
      await projectInfo()
      break
    case 'version-save':
      await save()
      await saveProjectNotes()
      await api['version-save'](draft.id)
      await projectInfo()
      break
    case 'version-restore': {
      await saveProjectNotes()
      const next = await api['version-restore'](draft.id, Number(id), draft.revision)
      await sync()
      setDraft(next)
      dialog.close()
      renderScreen()
      toast('已恢复，原版本仍保留')
      break
    }
    case 'lookup-work': {
      modal(
        '读取本人作品',
        '<form id="lookup-form"><label class="form-row">作品链接<input id="lookup-url" type="url" required></label><button class="primary">读取</button><p id="lookup-error" class="message"></p></form>'
      )
      $('lookup-form').onsubmit = async (e) => {
        e.preventDefault()
        try {
          const w = await api['lookup-work'](id, $('lookup-url').value)
          await refreshAnalytics()
          await nativeDetail(w.id)
        } catch (error) {
          $('lookup-error').textContent = error.message
        }
      }
      break
    }
    case 'work-report': {
      const n = await api['work-report'](id)
      if (n !== null) {
        await refreshAnalytics()
        toast('已读取 ' + n + ' 行作品指标')
      }
      break
    }
    case 'native-sync':
    case 'native-next': {
      await startWorkSync(id, action === 'native-next' ? workCursors.get(id) : '0')
      break
    }
    case 'work-sources-open':workSources();break
    case 'open-review-settings':dialog.close();preferenceCategory='reviews';await navigate('settings');break
    case 'background-dismiss':markNoticesRead([id]);break
    case 'background-retry':
    case 'background-next': {
      const task=(window.backgroundRows || []).find(t=>t.id===id);if(!task)break
      if(task.kind==='review')await api['content-review-start'](task.contentId)
      else if(task.kind==='benchmark')await api['benchmark-sync-start'](task.profileId)
      else await startWorkSync(task.accountId,action==='background-next'?task.result.next:task.cursor)
      await api['background-dismiss'](id);await refreshBackground();break
    }
    case 'content-review-open':closeBackgroundPanel();await openContentReview({contentId:id});break
    case 'native-detail':
      await nativeDetail(id)
      break
    case 'native-refresh':
      try {
        await api['work-refresh'](id)
        await refreshAnalytics()
        await nativeDetail(id)
      } catch (e) {
        if ($('native-error')) $('native-error').textContent = e.message
        else throw e
      }
      break
    case 'health-settings':
      closeBackgroundPanel()
      if (dialog.open) dialog.close()
      tabMode = 'info'
      await navigate('accounts')
      if (document.body.classList.contains('folded')) resizeDirectory(Number(localStorage.getItem('desk-account-width')) || 242)
      $('account-health-controls').open = true
      $('account-health-controls').querySelector('summary').focus()
      break
    case 'review-open-works':dialog.close();dataTab='native';await navigate('data');break
    case 'readonly':await showReadOnly();break
    case 'conversion':await showConversion();break
    case 'nas-export':
      await showNasExport()
      break
    case 'nas-export-bind':
      if (await api['nas-export-bind']()) toast('已选择目录并完成导出')
      await showNasExport()
      break
    case 'auto-sample-toggle':
      await api['auto-sample-toggle'](id === 'on')
      await showNasExport()
      break
    case 'nas-export-run':
      await api['nas-export-run']()
      toast('已导出最新数据')
      await showNasExport()
      break
    case 'history-menu':
      modal(
        '导入资料',
        button('易媒报表 CSV', 'report-import') +
          button('账号快照数据库', 'history-import', 'creator') +
          button('观看与收藏归档', 'history-import', 'review')
      )
      break
    case 'history-import':
      if (await api['history-import'](id)) {
        await refreshAnalytics()
        toast('历史资料已迁入本机')
      }
      dialog.close()
      break
    case 'data-tab':
      await flushContentReview()
      if(id==='contents')contentReviewSelected=''
      dataTab = id
      sourceFilter = ''
      pageIndex = 0
      renderAnalytics()
      if(id==='review' && !sameAgeReport)await loadSameAge()
      break
    case 'same-age-load':
      await loadSameAge()
      break
    case 'same-age-export':{
      if(!sameAgeReport)throw Error('请先查看复盘')
      const r=await api['same-age-export'](sameAgeReport.token,id)
      if(r)toast('已导出 '+r.rows+' 条：'+r.file)
      break
    }
    case 'same-age-refresh':
      try{await api['work-refresh'](id);await refreshAnalytics();await loadSameAge();toast('已读取当前指标；过去时点不会补造')}
      catch(e){sameAgeMessage=e.message;renderAnalytics()}
      break
    case 'data-page':
      pageIndex += Number(id)
      renderAnalytics()
      break
    case 'report-import': {
      if (dialog.open) dialog.close()
      const count = await api['report-import']()
      if (count !== null) {
        await sync()
        await refreshAnalytics()
        toast('已读取 ' + count + ' 行')
      }
      break
    }
    case 'account-meta': {
      const a = accountById(id)
      modal(
        '账号设置',
        '<form id="meta-form"><label class="form-row">名称<input id="edit-name" required maxlength="64" value="' +
          escape(a.name) +
          '"></label>' + accountTagsField('edit-tags', a) +
          '<button class="primary">保存</button></form>' +
          button(a.archived === 2 ? '重试清理' : '移除账号', 'archive', a.id, 'plain')
      )
      $('meta-form').onsubmit = async (e) => {
        e.preventDefault()
        try {
          const labels = parseAccountTags($('edit-tags').value)
          await api['account-meta'](id, $('edit-name').value, labels.includes(a.groupName) ? a.groupName : '', labels.filter(t => t !== a.groupName))
          await sync()
          dialog.close()
        } catch (err) {
          toast(err.message)
        }
      }
      break
    }
    case 'projects':
      await save()
      await showProjects()
      break
    case 'project-open':
      await showProjectFiles(id)
      break
    case 'project-folders':
      showProjectFolders()
      break
    case 'easel-export':
      await save()
      await saveProjectNotes()
      if (draft.id && (await api['easel-export'](draft.id))) toast('作品项目已导出')
      break
    case 'easel-item': {
      await save()
      const d = await api['easel-import'](...JSON.parse(id))
      await sync()
      setDraft(d)
      screen = d.kind === 'video' ? 'video' : 'write'
      renderScreen()
      dialog.close()
      break
    }
    case 'images': {
      const ids = await api['pick-images']()
      if (!ids.length) break
      const selection = articleSelection()
      const combined = [...new Set([...selection.assets, ...ids])]
      if (combined.length > 64) throw Error('单稿最多 64 张配图')
      await sync()
      setArticleSelection(combined,selection.coverId)
      break
    }
    case 'remove-image':
      removeArticleImage(id)
      break
    case 'copy-img':
      await api['copy-image'](...id.split('|'))
      toast('配图已复制')
      break
    case 'to-write':
      await navigate('write')
      break
    case 'archive':
      confirmAction('移除账号', '移除本机登录会话，保留草稿和历史记录。', '移除', async () => {
        await api.archive(id)
      })
      break
    case 'login':
      await api.login(id)
      break
    case 'filter':
      filter = id
      renderQueue()
      break
    case 'reconcile-queue':
      void checkPublicationStatus(true)
      break
    case 'choose-work': {
      const job = data.jobs.find((j) => j.id === id)
      await api['sync-works'](job.accountId, '0')
      await refreshAnalytics()
      const items = analyticsData.native.filter(
        (w) => w.accountId === job.accountId && (!w.jobId || w.jobId === id)
      )
      modal(
        '选择本任务在' +
          platforms[data.accounts.find((a) => a.id === job.accountId).platform] +
          '发表的作品',
        items
          .map((w) => button([w.title || '无标题', w.posted ? new Date(w.posted < 1e11 ? w.posted * 1000 : w.posted).toLocaleString('zh-CN') : '时间未知', w.itemId].join(' · '), 'confirm-link', JSON.stringify([id, w.itemId])))
          .join('') || '<p>此账号尚未返回作品，请稍后再试。</p>'
      )
      break
    }
    case 'candidate': {
      const c = data.candidates.find((c) => c.jobId === id)
      if (c) await dispatch('confirm-link', JSON.stringify([id, c.itemId]))
      break
    }
    case 'confirm-link': {
      const [job, item] = JSON.parse(id)
      confirmAction(
        '核对作品关联',
        '将平台作品 ' + item + ' 关联到此发布任务。确认它对应本稿和所选素材。',
        '核对并关联',
        async () => {
          await api['sync-job-work'](job, item)
          await refreshAnalytics()
        }
      )
      break
    }
    case 'detail':
      details(id)
      break
    case 'open':
    case 'open-only':
      await api['open-job'](id, action === 'open')
      if (dialog.open) dialog.close()
      break
    case 'copy-video-copy':
    case 'video-materials':
      await api[action](id)
      if (action === 'copy-video-copy') toast('已复制标题、正文和话题')
      break
    case 'visit':
      await api.visit(id)
      break
    case 'copy':
    case 'copy-title':
      await api.copy(id, action === 'copy' ? 'body' : 'title')
      toast('已复制')
      break
    case 'retry':
      await api.retry(id)
      await sync()
      dialog.close()
      break
    case 'cancel':
      confirmAction(
        '取消发布任务',
        '本机队列将结束此任务，请另行核对已经打开的官方编辑器。',
        '取消任务',
        () => api.cancel(id)
      )
      break
    case 'missing':
      confirmAction(
        '核对发送结果',
        '请确认目标账号未发表。CreatorHub 任务还须核对原工具队列，确认没有待发或执行中的同一稿件。',
        '确认未发布',
        () => api['resolve-missing'](id)
      )
      break
    case 'close':
      dialog.close()
      break
  }
}
document.addEventListener('click', async (e) => {
  const b = e.target.closest('button')
  if (!b || (b.type === 'submit' && b.closest('form')) || actionBusy) return
  if (!b.dataset.action && !b.dataset.nav && !b.dataset.stage && !['enqueue', 'sync-video', 'now', 'later'].includes(b.id)) return
  actionBusy = true
  try {
    if (b.dataset.stage) await navigate(stageRoutes[b.dataset.stage])
    else if (b.dataset.nav) await navigate(b.dataset.nav)
    else if (b.id === 'enqueue') await enqueue()
    else if (b.id === 'sync-video') await enqueue(true)
    else if (b.id === 'now' || b.id === 'later') timing(b.id === 'later')
    else await dispatch(b.dataset.action, b.dataset.id)
  } catch (err) {
    toast(err.message)
  } finally {
    actionBusy = false
  }
})
dialog.addEventListener('close', () => {
  $('dialog-inner').replaceChildren()
  modalOrigin?.focus()
})
const dropZone = $('video-drop')
$('cover-idea').oninput = () => {
  artNote = $('cover-idea').value
  dirty()
}
$('cover-layout').onchange = () => dirty()
$('targets').addEventListener('change', () => { if (screen === 'video') showSelectedCover() })
function loadVariant() {
  const v = variants[$('variant-platform').value]
  $('variant-title').value = v?.title || ''
  $('variant-body').value = v?.body || ''
  $('variant-tags').value = v?.tags || ''
  const slots=catalog[$('variant-platform').value]?.coverSlots || {}
  for(const option of $('variant-cover').options) option.disabled=!!option.value && !Object.hasOwn(slots,option.value)
  $('variant-cover').value = Object.hasOwn(slots,v?.cover)?v.cover:''
  const platform=$('variant-platform').value,base=typeof selectedClip==='string'?selectedClip:''
  $('variant-clip').innerHTML='<option value="">使用主视频</option>'+(data.videos || []).filter(v=>v.id!==base).map(v=>'<option value="'+escape(v.id)+'">'+escape(v.name+' · '+v.id.slice(0,8))+'</option>').join('')
  $('variant-clip').value=videoVersions[base]?.[platform] || ''
  const covers=draft.platformCovers?.[base]?.[platform]
  $('variant-mapped-cover-status').textContent=covers?'该平台使用清单里的专用封面，可改用工作室封面。':''
  $('variant-reset-covers').hidden=!covers
}
$('variant-clip').onchange=()=>{
  if(!selectedClip)return
  const p=$('variant-platform').value;videoVersions[selectedClip] ||= {}
  if($('variant-clip').value)videoVersions[selectedClip][p]=$('variant-clip').value;else delete videoVersions[selectedClip][p]
  dirty()
}
$('variant-reset-covers').onclick=()=>{delete draft.platformCovers[selectedClip][$('variant-platform').value];loadVariant();dirty()}
$('variant-platform').onchange = loadVariant
for (const id of ['variant-title', 'variant-body', 'variant-tags', 'variant-cover'])
  $(id).oninput = () => {
    const p = $('variant-platform').value
    if (!p) return
    const value = { title: $('variant-title').value, body: $('variant-body').value }
    if(variants[p]?.exact)value.exact=true
    if(id!=='variant-tags' && variants[p]?.tagList)value.tagList=variants[p].tagList
    if (draft.kind === 'video' && $('variant-tags').value) value.tags = $('variant-tags').value
    if (draft.kind === 'video' && $('variant-cover').value) value.cover = $('variant-cover').value
    if (Object.values(value).some(Boolean)) variants[p] = value
    else delete variants[p]
    if (id === 'variant-cover') showSelectedCover()
    dirty()
  }
$('account-search').oninput = renderAccounts
$('account-group').onchange = renderAccounts
$('account-platform').onchange = renderAccounts
dropZone.addEventListener('dragover', (e) => {
  e.preventDefault()
  dropZone.classList.add('dragging')
})
dropZone.addEventListener('dragleave', () => dropZone.classList.remove('dragging'))
dropZone.addEventListener('drop', async (e) => {
  e.preventDefault()
  dropZone.classList.remove('dragging')
  if (actionBusy) return
  actionBusy = true
  const files = [...e.dataTransfer.files]
  try {
    await importVideoSelection(() => api.dropVideos(files))
  } catch (error) {
    toast(error.message)
  } finally {
    actionBusy = false
  }
})
for (const id of ['body', 'title', 'x-text', 'targets', 'video-tags']) $(id).addEventListener('input', dirty)
for (const id of ['body', 'title', 'x-text'])
  $(id).addEventListener('paste', (event) => {
    const field = event.target,
      pasted = event.clipboardData?.getData('text/plain') || ''
    if (
      field.value.length - (field.selectionEnd - field.selectionStart) + pasted.length >
      field.maxLength
    ) {
      event.preventDefault()
      toast('此栏最多 ' + field.maxLength + ' 个字符，已保留原稿，请缩短后粘贴。')
    }
  })
api.onQueue(() => sync().catch((e) => toast(e.message)))
api.onQueue(()=>void initProduction().then(async flow=>flow.sync([],await api['production-receipts']())).catch(e=>toast(e.message)))
api.onBackground(() => void refreshBackground())
api.onHealth(() => void refreshLoginStatus())
void refreshLoginStatus()
void refreshBackground()
api.onWorks(() => {
  dataTab = 'native'
  navigate('data').catch((e) => toast(e.message))
})
api.onJob((id) =>
  navigate('queue')
    .then(() => details(id))
    .catch((e) => toast(e.message))
)
api.onClose(() =>
  Promise.all([save(),flushProduction(),flushContentReview()])
    .then(() => api.closed())
    .catch((e) => toast('草稿未保存：' + e.message))
)
sync()
  .then(() => {
    setDraft(data.drafts[0] || blank())
    renderScreen()
    return refreshAnalytics()
  })
  .catch((e) => toast(e.message))
