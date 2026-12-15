let analyticsData = null,
  dataTab = 'platforms',
  pageIndex = 0,
  loadingData = false,
  sourceFilter = '',
  archiveKind = 'accounts',
  archiveMetric = 'views',
  archivePlatform = ''
const workCursors = new Map()
function formatNumber(value) {
  return value == null
    ? '—'
    : Intl.NumberFormat('zh-CN', { maximumFractionDigits: 2 }).format(value)
}
function counters(entries) {
  return (
    '<div class="metrics">' +
    entries
      .map(
        ([name, value]) =>
          '<div><span>' + escape(name) + '</span><strong>' + formatNumber(value) + '</strong></div>'
      )
      .join('') +
    '</div>'
  )
}
function dataTable(rows, columns, paginate = true) {
  const limit = 50,
    pages = Math.max(1, Math.ceil(rows.length / limit))
  const page = paginate ? Math.max(0, Math.min(pageIndex, pages - 1)) : 0
  if (!rows.length) return '<p class="empty">暂无此类数据</p>'
  return (
    '<div class="table-scroll"><table><thead><tr>' +
    columns.map(([_, label]) => '<th>' + label + '</th>').join('') +
    '</tr></thead><tbody>' +
    (paginate ? rows.slice(page * limit, (page + 1) * limit) : rows)
      .map(
        (row) =>
          '<tr>' +
          columns
            .map(
              ([k]) =>
                '<td>' +
                escape(typeof row[k] === 'number' ? formatNumber(row[k]) : (row[k] ?? '—')) +
                '</td>'
            )
            .join('') +
          '</tr>'
      )
      .join('') +
    '</tbody></table></div>' +
    (paginate && pages > 1
      ? '<div class="pager">' +
        (page > 0 ? button('上一页', 'data-page', '-1') : '') +
        ' ' +
        (page + 1) +
        ' / ' +
        pages +
        ' ' +
        (page < pages - 1 ? button('下一页', 'data-page', '1') : '') +
        '</div>'
      : '')
  )
}
function renderAnalytics() {
  const container = $('analytics')
  if (!analyticsData) {
    container.innerHTML =
      '<p class="empty">' + (loadingData ? '正在读取本机数据…' : '数据尚未读取') + '</p>'
    return
  }
  if(dataTab==='archive')dataTab='platforms'
  const tabs = { platforms: '账号表现', native: '作品库', contents:'内容复盘', review:'同龄对比' }
  if(dataTab==='contents'){void renderContentReviews();return}
  const content = dataTab === 'platforms' ? comparisonView() : dataTab === 'native' ? workLibrary() : sameAgeView()
  container.innerHTML = '<div class="tabs data-sections">' + Object.entries(tabs).map(([id, name]) =>
    '<button data-action="data-tab" data-id="' + id + '" class="' + (id === dataTab ? 'active' : '') + '">' + name + '</button>'
  ).join('') + '</div><div class="data-content">' + content + Object.values(analyticsData.errors).map(message =>
    '<p class="message">' + escape(message) + '</p>').join('') + '</div>'
  bindWorkFilters()
  if(dataTab==='review')bindSameAge()
  window.paintDataTrend?.()
}
function workSources(selected) {
  const accounts = activeAccounts(), a = accounts.find(a => a.id === selected) || accounts[0]
  const actions = !a ? '' :
    (catalog[a.platform]?.syncWorks ? button('同步作品','native-sync',a.id,'primary') +
      (workCursors.get(a.id) ? button('同步下一页','native-next',a.id) : '') : '') +
    button('官方后台','open-account-workspace',a.id) +
    (['bilibili','kuaishou','xhs','tiktok','wechat'].includes(a.platform) ? button('按链接读取','lookup-work',a.id) : '') +
    (!['douyin','channels'].includes(a.platform) ? button('导入指标','work-report',a.id) : '')
  modal('同步与导入', (a ? '<label class="form-row">账号<select id="work-source-account">' +
    optionsHTML(accounts.map(a => [a.id, platforms[a.platform] + ' · ' + nickname(a)]), a.id) + '</select></label>' : '') +
    '<div class="actions">' + actions + button('添加账号','add') + '</div>')
}
document.addEventListener('change', e => {
  const el = e.target
  if (el.id === 'work-source-account') return workSources(el.value)
  if (!el.id.startsWith('archive-')) return
  if (el.id === 'archive-kind') { archiveKind = el.value; sourceFilter = ''; archivePlatform = '' }
  if (el.id === 'archive-source') sourceFilter = el.value
  if (el.id === 'archive-platform') archivePlatform = el.value
  if (el.id === 'archive-order') archiveMetric = el.value
  pageIndex = 0
  renderAnalytics()
})
async function refreshAnalytics() {
  loadingData = true
  try {
    analyticsData = await api.insights()
  } finally {
    loadingData = false
    renderAnalytics()
    if (screen === 'home') {
      renderHome()
      await dailyDesk.refresh()
    }
    if (screen === 'accounts') renderAccounts()
  }
}
let projectChoices = []
function showProjectFolders() {
  modal('导入项目 · 选择文件夹',
    '<p class="hint">这里只显示所选目录下的项目文件夹。选择项目后，再选择要导入的文稿或视频。</p>' +
    '<div class="project-picker">' +
    (projectChoices.map(p => button(p.title, 'project-open', p.key)).join('') || '<p>此目录没有项目文件夹，请选择包含项目子文件夹的 projects 目录。</p>') +
    '</div>')
}
async function showProjects() {
  const projects = await api['project-import']()
  if (!projects) return
  projectChoices = projects
  showProjectFolders()
}
async function showProjectFiles(key) {
  const p = await api['project-files'](key)
  modal('导入项目 · 选择内容',
    button('返回项目列表', 'project-folders') + '<h3 class="project-name">' + escape(key) + '</h3>' +
    '<p class="hint">选择一份文稿或视频，导入为发条新草稿。源文件保持原样，不会自动发布。</p>' +
    '<div class="project-picker">' +
    (p.items.map(n => button(n, 'easel-item', JSON.stringify([p.key, n]))).join('') ||
      '<p>此项目没有可导入的文稿或视频。正文若保存在 Obsidian，请从稿件库选择对应主稿。</p>') + '</div>')
}
async function projectInfo() {
  const notes = await api['creative-notes'](draft.id),
    versions = await api.versions(draft.id)
  modal(
    '创作备注与版本',
    '<p class="hint">记录这件作品的创作想法和参考链接，供自己回看；这些备注不会作为发布正文。图文稿与转出的视频稿共用备注。</p>' +
    '<form id="project-form"><label class="form-row">创作想法<textarea id="project-idea" placeholder="例如：这篇要解决什么问题、还需要补充什么" maxlength="12000">' +
      escape(notes.idea) +
      '</textarea></label><label class="form-row">参考链接与资料<textarea id="project-refs" placeholder="粘贴来源链接，或记下素材位置" maxlength="20000">' +
      escape(notes.refs) +
      '</textarea></label><button class="primary">保存备注</button></form>' +
      '<div class="desk-section"><h3>稿件版本</h3><p class="hint">保存当前标题、正文和素材的快照，之后可恢复到这个版本。</p>' +
      button('保存当前版本', 'version-save') +
      versions
        .map((v) =>
          button('恢复版本 ' + v.revision + ' · ' + fmtDate(v.time), 'version-restore', v.revision)
        )
        .join('') +
      '</div>' +
      button('导出文稿与素材', 'easel-export')
  )
  $('project-form').onsubmit = async (e) => {
    e.preventDefault()
    try {
      await saveProjectNotes()
      dialog.close()
      toast('创作备注已保存')
    } catch (error) {
      toast(error.message)
    }
  }
}
async function saveProjectNotes() {
  if (dialog.open && $('project-form'))
    await api['creative-save-notes'](draft.id, $('project-idea').value, $('project-refs').value)
}
async function nativeDetail(id) {
  return openContentReview({workId:id})

}
