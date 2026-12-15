'use strict'
let preferenceCategory = 'general', preferenceSequence = 0, backgroundBusy = false, backgroundAgain = false, backgroundTimer
function mountPreferencePanel(category,title,body) {
  if(screen!=='settings' || preferenceCategory!==category || !$('preference-content'))return false
  $('preference-content').innerHTML='<div class="preference-heading"><h2>'+escape(title)+'</h2></div>'+body
  return true
}
async function openPreferencePanel(category) {
  if(dialog.open)dialog.close()
  preferenceCategory=category
  await navigate('settings')
}
let loginStatusTimer,loginStatusBusy=false
async function refreshLoginStatus() {
  if(loginStatusBusy)return
  loginStatusBusy=true
  let running=false
  try{
    const h=await api['login-health-status']()
    running=h.running
    updateHealthNotices(h)
    renderHealth(h)
  }catch{updateHealthNotices(null)}
  finally{loginStatusBusy=false;clearTimeout(loginStatusTimer);loginStatusTimer=setTimeout(()=>void refreshLoginStatus(),running?1000:30000)}
}
const completedBackground = new Set()
const preferenceGroups = [
  ['创作', {production:'采集与模型'}],
  ['全局', {general:'外观与更新', sources:'稿件与素材来源', ai:'AI 服务与模型'}],
  ['运营', {reviews:'自动复盘与经验', data:'数据采样与导出', notices:'通知', mobile:'手机与外部同步', conversions:'产品转化来源'}]
]
function preferenceNavigation(category) {
  return preferenceGroups.map(([group, items], index) => {
    const buttons = Object.entries(items).map(([key, label]) =>
      `<button data-pref-category="${key}" aria-pressed="${key === category}">${label}</button>`
    ).join('')
    return `<div class="preference-group" role="group" aria-labelledby="pref-group-${index}"><h3 id="pref-group-${index}">${group}</h3>${buttons}</div>`
  }).join('')
}
function preferenceThemeCard(theme,label,note) {
  const selected=document.documentElement.dataset.theme===theme
  return '<button class="theme-choice" data-pref-theme="'+theme+'" role="radio" aria-checked="'+selected+'" aria-label="'+label+'主题"><span class="theme-mini" data-preview-theme="'+theme+'" aria-hidden="true"><span class="mini-rail"><img src="fatio.svg" alt=""><i></i><i></i><i class="picked"></i><i></i></span><span class="mini-page"><span class="mini-topbar">工作台<span>···</span></span><span class="mini-content"><span class="mini-heading">运营概览</span><span class="mini-overview"><span class="mini-metrics"><i></i><i></i><i></i><i></i></span><span class="mini-chart"><i></i><i></i><i></i><i></i><i></i></span></span><span class="mini-posters"><i></i><i></i><i></i></span></span></span></span><span class="theme-caption"><span><b>'+label+'</b><small>'+note+'</small></span><span class="theme-selected" aria-hidden="true">'+(selected?'✓':'')+'</span></span></button>'
}
async function renderPreferences(category = preferenceCategory) {
  preferenceCategory = category
  const seq = ++preferenceSequence, host = $('preferences')
  host.innerHTML = '<div class="preferences-layout"><nav class="preferences-categories" aria-label="设置分类">' + preferenceNavigation(category) + '</nav><section id="preference-content"><p class="meta">正在读取设置…</p></section></div>'
  let body = ''
  try {
    if(category==='production'){body=await productionSettingsPanel()} else if(category==='general') {
      const u = await api['update-info']()
      body = '<div class="preference-heading"><h2>外观与更新</h2><p class="hint">选择你喜欢的工作台外观。</p></div><section class="preference-section"><h3>界面主题</h3><p class="hint">点击预览即可切换，下次打开时沿用。</p><div class="theme-choices" role="radiogroup" aria-label="界面主题">'+preferenceThemeCard('dark','深色','暖灰底色，柔和低亮')+preferenceThemeCard('light','浅色','明亮底色，清晰易读')+'</div></section><section class="preference-section preference-updates"><div><h3>软件更新</h3><p class="meta">当前版本 '+escape(u.currentVersion)+'</p></div><label class="check-row"><input id="pref-update-auto" type="checkbox" '+(u.auto?'checked':'')+'>自动检查更新<span class="hint">每6小时最多一次</span></label><button id="pref-updates" class="outline">查看版本与更新</button></section>'
    } else if(category==='sources') {
      const roots = await api['source-settings']()
      const sourceInfo = {vault:{name:'Obsidian 仓库',note:'读取禾高子已保存的分页图片与平台文案，也可按需导入原文。',mark:'files'},local:{name:'图文制作目录',note:'可选：读取本地制作工程与手动导出的图集。',mark:'graphic-workbench'}}
      body = '<div class="preference-heading"><h2>稿件与素材来源</h2><p class="hint">连接你的创作目录，在稿件库中继续准备内容。</p></div>' +
        '<section class="source-companion"><img class="companion-logo" src="integrations/hegaozi.png" alt="禾高子 Logo"><div class="companion-copy"><div class="companion-heading"><h3>禾高子</h3><span class="companion-tag">Obsidian 插件</span></div><p>禾高子中保存图片，发条中选择成图并准备发布。</p><small>在 GitHub 下载插件包，按安装说明放入 Obsidian。</small></div><div class="companion-actions"><button data-source-link="postvela-download" class="primary">GitHub 下载</button><button data-source-link="postvela-install" class="outline">安装说明</button></div></section>' +
        '<div class="source-directory-list">' + Object.entries(sourceInfo).map(([key,i])=>'<section class="source-directory" data-source-kind="'+key+'"><div class="source-directory-icon">'+icon(i.mark)+'</div><div class="source-directory-info"><h3>'+i.name+'</h3><p>'+i.note+'</p><div class="source-directory-path">'+escape(roots[key] || '尚未绑定')+'</div></div><button data-pref-bind="'+key+'" class="outline">'+(roots[key]?'更换目录':'选择目录')+'</button></section>').join('') + '</div><p class="hint source-directory-note">先绑定禾高子所在的 Obsidian 仓库；在禾高子点击「保存图片供发条使用」，回发条的「禾高子成图」选择内容。手动导出的 GIF / Live 图集仍可从「其他来源」打开。</p>'
    } else if(category==='ai') {
      await renderAISettings();return
    } else if(category==='reviews') {
      await renderReviewSettings();return
    } else if(category==='data') {
      if(seq===preferenceSequence)await showNasExport(true)
      return
    } else if(category==='notices') {
      if(seq===preferenceSequence)await showOperations(true)
      return
    } else if(category==='mobile') {
      if(seq===preferenceSequence)await showReadOnly(true)
      return
    } else {
      body = '<h2>产品转化来源</h2><p>选择产品、订单与付款数据的来源，查看访问至成交的记录与归因。</p>'+button('配置与查看产品转化','conversion')+'<p class="hint">没有接入来源时保持未知。</p>'
    }
    if(seq!==preferenceSequence)return
    $('preference-content').innerHTML = body + '<p id="pref-message" class="message" role="status"></p>'
    const action = fn => async()=>{try{await fn()}catch(e){if($('pref-message'))$('pref-message').textContent=e.message}}
    const themeButtons=[...host.querySelectorAll('[data-pref-theme]')]
    for(const b of themeButtons){b.onclick=()=>{setTheme(b.dataset.prefTheme);for(const choice of themeButtons){const selected=choice===b;choice.setAttribute('aria-checked',String(selected));choice.querySelector('.theme-selected').textContent=selected?'✓':''}$('pref-message').dataset.status='success';$('pref-message').textContent='已切换为'+(b.dataset.prefTheme==='dark'?'深色':'浅色')+'主题，自动保存'};b.onkeydown=e=>{if(!['ArrowLeft','ArrowRight','ArrowUp','ArrowDown','Home','End'].includes(e.key))return;e.preventDefault();const index=e.key==='Home'?0:e.key==='End'?themeButtons.length-1:(themeButtons.indexOf(b)+(['ArrowLeft','ArrowUp'].includes(e.key)?-1:1)+themeButtons.length)%themeButtons.length;themeButtons[index].focus();themeButtons[index].click()}}
    if($('pref-update-auto'))$('pref-update-auto').onchange=action(async()=>{await api['update-auto']($('pref-update-auto').checked);$('pref-message').textContent='更新偏好已保存'})
    if($('pref-updates'))$('pref-updates').onclick=()=>$('update-check').click()
    if($('pref-review-bind'))$('pref-review-bind').onclick=action(async()=>{if(await api['review-vault-bind']())await renderPreferences('reviews')})
    for(const b of host.querySelectorAll('[data-source-link]'))b.onclick=action(async()=>{await api['source-link'](b.dataset.sourceLink)})
    for(const b of host.querySelectorAll('[data-pref-bind]'))b.onclick=action(async()=>{if(await api['source-bind'](b.dataset.prefBind))await renderPreferences('sources')})
  } catch(e) { if(seq===preferenceSequence && $('preference-content'))$('preference-content').textContent=e.message }
}
async function refreshBackground() {
  if(backgroundBusy){backgroundAgain=true;return}
  backgroundBusy=true
  try {
    const rows=await api['background-status']()
    window.backgroundRows=rows
    updateTaskNotices(rows)
    const newly=rows.filter(t=>!isProductionTask(t)&&t.status!=='running'&&!completedBackground.has(t.id))
    for(const t of newly){completedBackground.add(t.id);if(t.kind==='sync'&&t.status==='done')workCursors.set(t.accountId,t.result?.next)}
    if(screen==='benchmarks'&&newly.some(t=>t.kind==='benchmark'))await loadBenchmarks()
    if(newly.length){await sync();if(!(screen==='data'&&dataTab==='contents'&&contentReviewDirty))await refreshAnalytics()}
    clearTimeout(backgroundTimer)
    if(rows.some(t=>t.status==='running'))backgroundTimer=setTimeout(()=>void refreshBackground(),1000)
  } catch(e) { toast(e.message) }
  finally { backgroundBusy=false;if(backgroundAgain){backgroundAgain=false;void refreshBackground()} }
}
async function startWorkSync(id,cursor='0') {
  if(dialog.open && $('work-source-account'))dialog.close()
  await api['work-sync-start'](id,cursor)
  await refreshBackground()
}
async function loadWorkReview(id){return openContentReview({workId:id})}
document.addEventListener('click',e=>{const b=e.target.closest('[data-pref-category]');if(b)void renderPreferences(b.dataset.prefCategory)})
