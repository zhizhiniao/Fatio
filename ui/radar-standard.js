'use strict'
// 选题标准页：表单状态放在 radar.form，所有改动直接改它，保存时整份提交。
const RSEC = { audience: '我服务谁', painMap: '痛点地图', competitor: '竞品参照', tracks: '赛道体系', donot: '不做清单', examples: '样例', anchors: '产品锚点' }
const rToday = () => new Date().toISOString().slice(0, 10)
Object.assign(radar, { busy: null, recs: { anchors: [], donot: [] }, dirty: false, compOpen: false })

async function loadRadarStandard() {
  const [standard,candidates]=await Promise.all([api['radar-standard'](),api['radar-candidates']('today')])
  Object.assign(radar,{std:standard,positionCandidates:candidates})
  if (!radar.form) { radar.form = JSON.parse(JSON.stringify(radar.std.data)); radar.dirty = false }
  const f = radar.form
  f.ai ||= {}; f.donotAt ||= {}; f.anchors ||= []; f.competitors ||= []; f.examples ||= { good: [], bad: [] }
  renderRadarStandard()
}

function rsMark(sec) { radar.dirty = true; if (radar.form.ai[sec]) { delete radar.form.ai[sec]; const t = document.querySelector('[data-aitag="' + sec + '"]'); if (t) t.outerHTML = rsTag(sec) } rsDirty() }
function rsDirty() { const el = document.getElementById('rs-dirty'); if (el) el.hidden = !radar.dirty }
function rsTag(sec) { return radar.form.ai[sec] ? '<span class="rs-tag is-ai" data-aitag="' + sec + '">AI 预判 · 可改</span>' : '<span class="rs-tag" data-aitag="' + sec + '">你定的</span>' }
function rsAI(sec, label = 'AI 重新预判') { return '<button class="outline rs-sm" data-rs="ai" data-sec="' + sec + '"' + (radar.busy ? ' disabled' : '') + '>' + (radar.busy === sec ? 'AI 预判中…' : label) + '</button>' }
function rsHead(sec, title, desc, extra = '') { return '<div class="rs-bh"><h3>' + title + '</h3>' + (sec ? rsTag(sec) : '') + '<span class="rs-sp"></span>' + (sec ? positionReview(['audience','painMap'].includes(sec)?'position':'topic',title) : '') + extra + (sec && sec !== 'anchors' ? rsAI(sec) : '') + '</div><p class="rs-desc">' + desc + '</p>' }

// 可删可加的标签：painMap、tracks、anchor:0、comp-nodes
function rsListOf(key) {
  const f = radar.form
  if (key.startsWith('anchor:')) return f.anchors[Number(key.slice(7))].nodes
  if (key === 'comp-nodes') return f.competitors[0].nodes
  if (key === 'good' || key === 'bad') return f.examples[key]
  return f[key]
}
const rsSecOf = key => key.startsWith('anchor:') ? 'anchors' : key === 'comp-nodes' ? 'competitor' : key === 'good' || key === 'bad' ? 'examples' : key
function rsChips(key, items, { count, add = '＋ 加一项', cls = '' } = {}) {
  return '<div class="rs-chips ' + cls + '">' + items.map((x, i) => '<span class="rs-chip">' + rEsc(x) + (count ? '<small>' + count(x) + '</small>' : '') + '<button data-rs="del" data-list="' + key + '" data-i="' + i + '" aria-label="移除 ' + rEsc(x) + '">×</button></span>').join('') +
    '<input class="rs-chipadd" data-add="' + key + '" placeholder="' + add + '" aria-label="' + add.replace('＋ ', '') + '"></div>'
}
function rsRows(key, items, { date, add = '＋ 加一条' } = {}) {
  return '<ul class="rs-rows">' + items.map((x, i) => '<li><span>' + rEsc(x) + '</span>' + (date && date(x) ? '<small>' + date(x) + '</small>' : '') + '<button data-rs="del" data-list="' + key + '" data-i="' + i + '" aria-label="删除">×</button></li>').join('') + '</ul>' +
    '<input class="rs-rowadd" data-add="' + key + '" placeholder="' + add + '，回车添加">'
}

function rsFlowHTML() {
  const st = radar.std.stages, q = k => ['grow', 'long', 'conv'].map(p => st[k].quota[p]).join(' · ')
  const steps = [
    ['找证据', ['计算', 'AI'], '爆款倍数是计算出来的；痛点原话由 AI 从评论里挑，只摘原文。没有原话不出卡。'],
    ['归属节点和内容目的', ['AI'], '说出对应课纲的哪一节（说不出就是「不对应」），再判断更适合做涨粉、长期还是转化内容。'],
    ['打分', ['计算', 'AI'], '爆款证据按倍数换算；契合度和痛点强度由 AI 独立打两次，参照锚点、「我服务谁」、样例和你最近的评价。'],
    ['算总分', ['计算'], '三类内容各用一套权重：涨粉内容最看爆款，长期内容看契合和痛点，转化内容最看契合度。'],
    ['按账号阶段选出当天的卡', ['计算'], Object.keys(st).map(k => st[k].name + ' ' + q(k)).join('；') + '（涨粉 · 长期 · 转化）。超额进候补，没有就空着。']
  ]
  return '<section class="rd-block rs-flow"><div class="rs-bh"><h3>选题怎么排出来</h3><span class="rs-sp"></span><span class="rs-legend"><i class="rs-t is-ai">AI</i>调用大模型　<i class="rs-t">计算</i>发条本地计算，可复查</span></div>' +
    '<ol>' + steps.map(([t, tags, d], i) => '<li><b><em>' + (i + 1) + '</em>' + t + tags.map(x => '<i class="rs-t' + (x === 'AI' ? ' is-ai' : '') + '">' + x + '</i>').join('') + '</b><p>' + d + '</p></li>').join('') + '</ol></section>'
}

function rsAnchorsHTML() {
  const f = radar.form
  const cards = f.anchors.map((a, i) => '<div class="rs-anchor' + (i ? '' : ' is-main') + '"><div class="rs-anchortop"><span class="rs-pill' + (i ? '' : ' is-ok') + '">' + (i ? '储备' : '当前主推') + '</span><span class="rs-sp"></span>' + (i ? '<button class="outline rs-sm" data-rs="main" data-i="' + i + '">设为主推</button>' : '') + '<button class="rs-x" data-rs="anchor-del" data-i="' + i + '" aria-label="删除这个锚点" title="删除这个锚点">×</button></div>' +
    '<input class="rs-flat rs-name" data-field="anchor-name" data-i="' + i + '" value="' + rEsc(a.name) + '" placeholder="课程或产品名称">' +
    '<input class="rs-flat rs-meta" data-field="anchor-meta" data-i="' + i + '" value="' + rEsc(a.meta || '') + '" placeholder="简述要带读者完成的任务">' +
    rsChips('anchor:' + i, a.nodes, { add: '＋ 加一节' }) + '</div>').join('')
  const recs = radar.recs.anchors.map((r, i) => '<div class="rs-rec"><div><b>AI 建议</b>' + (r.kind === 'node' ? '给「' + rEsc(f.anchors[r.anchor]?.name || '') + '」加一节：<strong>' + rEsc(r.node) + '</strong>' : '新建储备锚点：<strong>' + rEsc(r.name) + '</strong>（' + r.nodes.length + ' 节）') + '<small>' + rEsc(r.why) + '</small></div><button class="outline rs-sm" data-rs="rec-no" data-kind="anchors" data-i="' + i + '">忽略</button><button class="primary rs-sm" data-rs="rec-yes" data-kind="anchors" data-i="' + i + '">采纳</button></div>').join('')
  return '<section class="rd-block">' + rsHead('', '产品锚点', '契合度对着这里的课纲节点判断。第一个是当前主推，其余是储备。AI 会根据近 30 天的痛点原话、竞品对照和你的评价给出建议，你采纳后才生效。',
    positionReview('position','产品与课程参照')+'<button class="outline rs-sm" data-rs="anchor-add"' + (f.anchors.length >= 6 ? ' disabled' : '') + '>＋ 添加锚点</button><button class="primary rs-sm" data-rs="ai" data-sec="anchors"' + (radar.busy ? ' disabled' : '') + '>' + (radar.busy === 'anchors' ? 'AI 分析中…' : 'AI 推荐') + '</button>') +
    '<div class="rs-anchors">' + (cards || '<div class="rd-empty">还没有产品锚点。点「添加锚点」写下你的课程和课纲。</div>') + '</div>' + (recs ? '<div class="rs-recs">' + recs + '</div>' : '') + '</section>'
}

function rsCompHTML() {
  const f = radar.form, c = f.competitors[0]
  if (!c) return '<section class="rd-block">' + rsHead('', '竞品参照', '和你课程高度重合的竞品。AI 会把它的课纲和你的逐项对照：重合的提示你讲出差异，你的差异点加分，竞品有你没有的只做标注。') + positionReview('topic','竞品参照')+'<button class="outline rs-sm" data-rs="comp-add">＋ 添加竞品</button></section>'
  const REL = { same: ['重合', 'is-same'], theirs: ['竞品有，你没有', 'is-theirs'], mine: ['你的差异点', 'is-mine'] }
  const rows = (c.map || []).map((r, i) => '<tr><td>' + (rEsc(r.theirs) || '—') + '</td><td>' + (rEsc(r.mine) || '—') + '</td><td><span class="rs-rel ' + REL[r.rel][1] + '">' + REL[r.rel][0] + '</span></td><td><button class="rs-x" data-rs="map-del" data-i="' + i + '" aria-label="删除这一行">×</button></td></tr>').join('')
  return '<section class="rd-block">' + rsHead('competitor', '竞品参照', '重合的不加分，提示你讲出差异；你的差异点 +5；竞品有、你没有的只做标注。一张海报看不出销量，只当信号。') +
    '<div class="rs-compname"><label>竞品<input data-field="comp-name" value="' + rEsc(c.name) + '" placeholder="竞品名称"></label><button class="outline rs-sm" data-rs="comp-toggle">' + (radar.compOpen ? '收起竞品课纲' : '竞品课纲 · ' + c.nodes.length + ' 节') + '</button></div>' +
    (radar.compOpen ? '<div class="rs-compnodes">' + rsChips('comp-nodes', c.nodes, { add: '＋ 加一节' }) + '</div>' : '') +
    (rows ? '<table class="rs-table"><thead><tr><th>竞品节点</th><th>对应你的</th><th>关系</th><th></th></tr></thead><tbody>' + rows + '</tbody></table>' : '<div class="rd-empty">还没有对照。填好竞品课纲后点「AI 重新预判」。</div>') + '</section>'
}

function rsSideHTML() {
  const f = radar.form, std = radar.std
  return '<aside class="rd-block rd-side">' + profileSide(f.position) + '<h3>账号阶段与每日配比</h3><div class="rd-seg">' + Object.entries(std.stages).map(([k, v], i) => '<button data-rs="stage" data-acct="' + k + '" aria-pressed="' + (f.stage === k) + '">' + (i + 1) + ' ' + v.name + '</button>').join('') + '</div><div class="rd-quota">' + Object.entries(RPUR).map(([k, v]) => '<label>' + v.n + '<input type="number" min="0" max="9" data-field="quota" data-k="' + k + '" value="' + f.quota[k] + '"></label>').join('') + '</div>' +
    '<div class="rs-bh"><h3>规则</h3><span class="rs-sp"></span>'+positionReview('rank','运行规则')+'</div><label class="rd-check"><input type="checkbox" checked disabled>没有痛点原话，不出卡</label><label class="rd-check"><input type="checkbox" data-field="rule-donot"' + (f.rules.donot ? ' checked' : '') + '>命中不做清单，直接淘汰</label><label class="rd-check"><input type="checkbox" data-field="required"' + (f.training.required ? ' checked' : '') + '>训练期：每张卡都要人工评价</label><label class="rd-check"><input type="checkbox" data-field="auto-dig"' + (f.rules.autoDig !== false ? ' checked' : '') + '>每天自动挖评论、出候选卡</label><label class="rd-inline">每次最多 <input type="number" min="1" max="20" data-field="auto-limit" value="' + (f.rules.autoLimit || 6) + '"> 条爆款</label><label class="rd-inline">毕业：连续 <input type="number" min="1" max="60" data-field="gdays" value="' + f.training.graduate.days + '"> 天一致率 ≥ <input type="number" min="50" max="100" data-field="grate" value="' + Math.round(f.training.graduate.rate * 100) + '">%</label>' +
    '<p class="rs-src">AI 预判时读取：产品锚点、竞品课纲、近 30 天挖到的痛点原话、灵感里博主的赛道，以及你在雷达里的人工评价。</p>' +
    (std.history?.length ? '<p class="rd-left">历史版本：' + std.history.slice(0, 6).map(h => 'v' + h.version + (h.confirmed ? '✓' : '')).join(' · ') + '</p>' : '') + '</aside>'
}

function rsRankSummary(f) {
  const dimensions=[...RDIMS,...f.customDims.map(d=>[d.key,d.name])]
  return Object.entries(RPUR).map(([key,v])=>'<div><dt>'+v.n+'</dt><dd>'+f.quota[key]+' 个名额　·　'+dimensions.map(([k,l])=>rEsc(l)+' '+f.weights[key][k]+'%').join(' / ')+'</dd></div>').join('')
}
function updatePositionRanking() {
  document.getElementById('pos-evidence').innerHTML=positionEvidence()
  document.getElementById('pos-rank-summary').innerHTML=rsRankSummary(radar.form)
}
function rsWeightPanel() {
  const f=radar.form,std=radar.std,w=f.weights[radar.wTab],used=Object.values(w).reduce((a,b)=>a+b,0)
  return '<section class="rd-block pos-section">' +
    '<div class="rs-bh"><h3>选题内容</h3><span class="rs-sp"></span>'+positionReview('topic','选题内容')+'</div><h3>打分权重</h3><p>切换内容类型可查看对应候选。调整一项，其余权重按比例分配，合计 100。</p><div class="rd-seg">' + Object.entries(RPUR).map(([k, v]) => '<button data-rs="wtab" data-w="' + k + '" aria-pressed="' + (radar.wTab === k) + '">' + v.n + '</button>').join('') + '</div>' + [...RDIMS,...f.customDims.map(c=>[c.key,c.name])].map(([k, l]) => '<div class="rd-wrow"><span>' + rEsc(l) + '</span><input type="range" aria-label="' + rEsc(l) + '" min="0" max="100" data-field="weight" data-k="' + k + '" value="' + w[k] + '"><b>' + w[k] + '</b></div>').join('') + '<p class="rd-left" id="rs-wleft">' + (used === 100 ? '合计 100' : '合计 ' + used + ' · 还有 ' + (100 - used) + ' 没分出去') + '</p>' +
    '<h3>爆款怎么算</h3><p>用该作品加权互动量除以同一博主最近最多 30 条成熟作品的互动中位数。发布未满 48 小时为观察中，基线不足 5 条时暂缺倍数。</p><div class="rd-seg">' + Object.entries(std.presets).map(([k, v]) => '<button data-rs="preset" data-p="' + k + '" aria-pressed="' + (f.preset === k) + '">' + v.name + '</button>').join('') + '</div><p>' + std.presets[f.preset].name + '：爆款 ≥ ' + std.presets[f.preset].hot + ' 倍，潜力 ≥ ' + std.presets[f.preset].potential + ' 倍</p>' + '<div id="pos-evidence">'+positionEvidence()+'</div></section>'
}

const rsSlideNames = ['定位', '内容框架', '选题内容', '排序逻辑']
let rsActiveSlide = 0

function radarStandardHTML() {
  const f = radar.form, stats = radar.std.stats || { pains: {}, tracks: {} }
  const audience =
    '<div class="rs-row">' +
      '<section class="rd-block">' + rsHead('audience', '我服务谁', '一两句话写清目标人群和他们卡在哪。AI 判断「契合度」主要看这里。') + '<textarea data-field="audience" rows="4">' + rEsc(f.audience) + '</textarea></section>' +
      '<section class="rd-block">' + rsHead('painMap', '痛点地图', '挖评论时，痛点按这几类归档，默认就是主推课的节点；归不进去的进「未归类」。') + rsChips('painMap', f.painMap, { count: x => '近 30 天 ' + (stats.pains[x] || 0) + ' 条', add: '＋ 加一类' }) + '</section>' +
    '</div>'
  const references = rsCompHTML() +
    '<div class="rs-row">' +
      '<section class="rd-block">' + rsHead('tracks', '赛道体系', '给对标博主打标用。一级赛道固定在这里，AI 只能从中选；二级细分由 AI 命名。') + rsChips('tracks', f.tracks, { count: x => (stats.tracks[x] || 0) + ' 位', add: '＋ 加一级赛道' }) + '</section>' +
      '<section class="rd-block">' + rsHead('donot', '不做清单', '标题命中这里的选题直接淘汰。AI 会从你评价为「不要」的原因里提议新条目，你确认后才加。') + rsRows('donot', f.donot, { date: x => f.donotAt[x] }) +
        (radar.recs.donot.length ? '<div class="rs-recs">' + radar.recs.donot.map((r, i) => '<div class="rs-rec"><div><b>AI 建议</b><strong>' + rEsc(r.text) + '</strong><small>' + rEsc(r.why) + '</small></div><button class="outline rs-sm" data-rs="rec-no" data-kind="donot" data-i="' + i + '">忽略</button><button class="primary rs-sm" data-rs="rec-yes" data-kind="donot" data-i="' + i + '">加入</button></div>').join('') + '</div>' : '') + '</section>' +
    '</div>' +
    '<section class="rd-block">' + rsHead('examples', '样例', '给 AI 看的参照物。「AI 重新预判」会把你在雷达里采用和不要的选题整理进来。') + '<div class="rs-two"><div><h4 class="is-good">✓ 契合</h4>' + rsRows('good', f.examples.good) + '</div><div><h4 class="is-bad">✕ 不契合</h4>' + rsRows('bad', f.examples.bad) + '</div></div></section>'
  const slides = [positionOverview(f) + audience + '<details class="pos-fold"><summary>产品与课程参照</summary>' + rsAnchorsHTML() + '</details>',
    positionSeries(f.position), '<section class="rd-block"><div class="rs-bh"><h3>选题判断</h3><span class="rs-sp"></span>'+positionReview('topic','选题判断')+'</div><dl class="pos-facts"><div><dt>读者任务</dt><dd>谁在哪一步卡住？保留一条能指向具体困难的原话。</dd></div><div><dt>手上证据</dt><dd>哪件作品、哪段评论或哪次实测能说明问题？记录出处和互动基线。</dd></div><div><dt>可验证的结果</dt><dd>读者做完能交出什么？再决定它适合哪个栏目、承担哪类内容目的。</dd></div></dl></section>' + rsWeightPanel() + '<details class="pos-fold"><summary>竞品、赛道与选题边界</summary>' + references + '</details>',
    '<section class="rd-block"><div class="rs-bh"><h3>排序逻辑</h3><span class="rs-sp"></span>'+positionReview('rank','排序逻辑')+'</div><p>每天优先选各类型中加权得分最高的候选，超过名额进入候补。</p><dl class="pos-facts" id="pos-rank-summary">'+rsRankSummary(f)+'</dl></section>' + rsFlowHTML()]
  const tabs = rsSlideNames.map((name, i) => '<button data-rs-slide="' + i + '" aria-pressed="' + (i === rsActiveSlide) + '">' + name + '</button>')
  return '<div class="rd-std">' + rsSideHTML() + '<div class="rs-main"><nav class="rd-seg rs-slide-tabs" aria-label="定位分栏">' + tabs.join('') +
    '</nav><div class="rs-slides">' + slides.map((html, i) => '<section class="rs-slide" aria-label="' + rsSlideNames[i] + '">' + html + '</section>').join('') +
    '</div></div></div>'
}

function renderRadarStandard() {
  const std = radar.std, root = document.getElementById('radarstd-root')
  if (!root || !std || !radar.form) return
  const sideY = root.querySelector('.rd-side')?.scrollTop || 0
  const folds=Array.from(root.querySelectorAll('.pos-fold'),d=>d.open)
  const slideYs = Array.from(root.querySelectorAll('.rs-slide'), slide => slide.scrollTop)
  root.innerHTML = '<div class="rd-head"><div><p>选题雷达里所有 AI 判断（挖评论、写候选卡、打分）都按这里来。' + (std.version ? '当前 <b>v' + std.version + '</b>' + (std.confirmed ? ' · 已确认' : ' · 未确认') : '还没有保存过，下面是初始版本，检查后点「保存并确认」') + '<span class="rs-dirty" id="rs-dirty"' + (radar.dirty ? '' : ' hidden') + '> · 有未保存的改动</span></p></div><div class="rd-headbtn"><button class="outline" data-rs="import">导入 JSON</button><button class="outline" data-rs="export">导出 JSON</button><button class="outline" data-rs="save">保存为新版本</button><button class="primary" data-rs="save-confirm">保存并确认</button></div></div>' + radarStandardHTML()
  const strip = root.querySelector('.rs-slides')
  root.querySelectorAll('.pos-fold').forEach((d,i)=>{d.open=Boolean(folds[i])})
  const tabs = Array.from(root.querySelectorAll('[data-rs-slide]'))
  const slides = Array.from(strip.children)
  function select(index) {
    rsActiveSlide = index
    tabs.forEach((tab, i) => tab.setAttribute('aria-pressed', String(i === index)))
  }
  tabs.forEach((tab, i) => tab.onclick = () => {
    select(i)
    strip.scrollLeft = i * strip.clientWidth
  })
  strip.scrollLeft = rsActiveSlide * strip.clientWidth
  strip.onscroll = () => {
    if (strip.clientWidth) select(Math.round(strip.scrollLeft / strip.clientWidth))
  }
  slides.forEach((slide, i) => slide.scrollTop = slideYs[i] || 0)
  root.querySelector('.rd-side').scrollTop = sideY
}

async function rsRunAI(sec) {
  const f = radar.form
  radar.busy = sec; renderRadarStandard()
  try {
    const r = await api['radar-std-suggest'](sec, f)
    if (sec === 'audience') f.audience = r.audience
    if (sec === 'painMap') f.painMap = r.painMap
    if (sec === 'tracks') f.tracks = r.tracks
    if (sec === 'competitor') f.competitors[0].map = r.map
    if (sec === 'examples') f.examples = r.examples
    if (sec === 'donot') radar.recs.donot = r.suggest
    if (sec === 'anchors') radar.recs.anchors = r.recs
    if (['audience', 'painMap', 'tracks', 'competitor', 'examples'].includes(sec)) { f.ai[sec] = rToday(); radar.dirty = true }
    const none = (sec === 'donot' && !r.suggest.length) || (sec === 'anchors' && !r.recs.length)
    toast(none ? 'AI 看完了，暂时没有要补的建议' : sec === 'donot' || sec === 'anchors' ? 'AI 给了 ' + (r.suggest || r.recs).length + ' 条建议，采纳后才生效' : RSEC[sec] + '已按 AI 预判更新，可以直接改，保存后生效' + (r.basis ? '。依据：' + r.basis : ''))
  } catch (err) { toast(err.message) }
  radar.busy = null; renderRadarStandard()
}

function rsAdd(input) {
  const key = input.dataset.add, v = input.value.trim()
  if (!v) return
  const list = rsListOf(key)
  if (list.includes(v)) { toast('已经有「' + v + '」了'); return }
  list.push(v); input.value = ''
  if (key === 'donot') radar.form.donotAt[v] = rToday()
  rsMark(rsSecOf(key)); renderRadarStandard()
  document.querySelector('[data-add="' + CSS.escape(key) + '"]')?.focus()
}

document.addEventListener('keydown', e => {
  const t = e.target
  if (e.key === 'Enter' && t.matches?.('#radarstd [data-add]')) { e.preventDefault(); rsAdd(t) }
})
document.addEventListener('change', e => { if (e.target.matches?.('#radarstd [data-add]')) rsAdd(e.target) })

document.addEventListener('input', e => {
  const t = e.target
  if (!t.closest?.('#radarstd') || !t.dataset.field || !radar.form) return
  const f = radar.form, k = t.dataset.field, i = Number(t.dataset.i)
  if (k === 'audience') { f.audience = t.value; rsMark('audience') }
  else if (k === 'anchor-name') { f.anchors[i].name = t.value; radar.dirty = true; rsDirty() }
  else if (k === 'anchor-meta') { f.anchors[i].meta = t.value; radar.dirty = true; rsDirty() }
  else if (k === 'comp-name') { f.competitors[0].name = t.value; radar.dirty = true; rsDirty() }
  else if (k === 'quota') { f.quota[t.dataset.k] = Math.min(9,Math.max(0,Math.floor(Number(t.value)||0)));updatePositionRanking(); radar.dirty = true; rsDirty() }
  else if (k === 'rule-donot') { f.rules.donot = t.checked; radar.dirty = true; rsDirty() }
  else if (k === 'required') { f.training.required = t.checked; radar.dirty = true; rsDirty() }
  else if (k === 'auto-dig') { f.rules.autoDig = t.checked; radar.dirty = true; rsDirty() }
  else if (k === 'auto-limit') { f.rules.autoLimit = Math.max(1, Math.min(20, Number(t.value) || 6)); radar.dirty = true; rsDirty() }
  else if (k === 'gdays') { f.training.graduate.days = Number(t.value) || 7; radar.dirty = true; rsDirty() }
  else if (k === 'grate') { f.training.graduate.rate = (Number(t.value) || 80) / 100; radar.dirty = true; rsDirty() }
  else if (k === 'weight') {
    const w=f.weights[radar.wTab], key=t.dataset.k, value=Number(t.value)
    const others=Object.keys(w).filter(k=>k!==key), old=others.reduce((sum,k)=>sum+w[k],0)
    const rest=100-value, shares=others.map(k=>({key:k,exact:rest*(old?w[k]/old:1/others.length)}))
    w[key]=value
    for(const item of shares) w[item.key]=Math.floor(item.exact)
    const leftover=100-Object.values(w).reduce((a,b)=>a+b,0)
    shares.sort((a,b)=>(b.exact%1)-(a.exact%1)).slice(0,leftover).forEach(item=>w[item.key]++)
    for(const range of t.closest('section').querySelectorAll('[data-field=weight]')){range.value=w[range.dataset.k];range.nextElementSibling.textContent=range.value}
    document.getElementById('rs-wleft').textContent='合计 100'
    updatePositionRanking()
    radar.dirty = true; rsDirty()
  }
})

document.addEventListener('click', async e => {
  const b = e.target.closest('[data-rs]')
  if (!b || !document.getElementById('radarstd')?.contains(b)) return
  const f = radar.form, kind = b.dataset.rs, i = Number(b.dataset.i)
  try {
    if (kind === 'ai') return void await rsRunAI(b.dataset.sec)
    if (kind === 'del') { const key = b.dataset.list, list = rsListOf(key), [gone] = list.splice(i, 1); if (key === 'donot') delete f.donotAt[gone]; rsMark(rsSecOf(key)) }
    else if (kind === 'main') { f.anchors.unshift(...f.anchors.splice(i, 1)); radar.recs.anchors = []; radar.dirty = true; toast('「' + f.anchors[0].name + '」已设为主推。痛点地图可以点「AI 重新预判」换成新课的节点') }
    else if (kind === 'anchor-add') { f.anchors.push({ name: '', meta: '', nodes: [] }); radar.dirty = true; renderRadarStandard(); return void document.querySelector('[data-field="anchor-name"][data-i="' + (f.anchors.length - 1) + '"]')?.focus() }
    else if (kind === 'anchor-del') { if (f.anchors[i].name && !confirm('删除锚点「' + f.anchors[i].name + '」？保存后生效，之前的版本里还在。')) return; f.anchors.splice(i, 1); radar.recs.anchors = []; radar.dirty = true }
    else if (kind === 'comp-add') { f.competitors.push({ name: '', nodes: [], map: [] }); radar.compOpen = true; radar.dirty = true }
    else if (kind === 'comp-toggle') radar.compOpen = !radar.compOpen
    else if (kind === 'map-del') { f.competitors[0].map.splice(i, 1); rsMark('competitor') }
    else if (kind === 'rec-no') radar.recs[b.dataset.kind].splice(i, 1)
    else if (kind === 'rec-yes') {
      const [r] = radar.recs[b.dataset.kind].splice(i, 1)
      if (b.dataset.kind === 'donot') { if (!f.donot.includes(r.text)) { f.donot.push(r.text); f.donotAt[r.text] = rToday() } }
      else if (r.kind === 'node') { const a = f.anchors[r.anchor]; if (a && !a.nodes.includes(r.node)) a.nodes.push(r.node) }
      else f.anchors.push({ name: r.name, meta: 'AI 建议 · ' + rToday(), nodes: r.nodes })
      radar.dirty = true; toast('已采纳，保存后生效')
    }
    else if (kind === 'stage') { f.stage = b.dataset.acct; f.quota = { ...radar.std.stages[b.dataset.acct].quota }; radar.dirty = true }
    else if (kind === 'wtab') radar.wTab = b.dataset.w
    else if (kind === 'preset') { f.preset = b.dataset.p; radar.dirty = true }
    else if (kind === 'save' || kind === 'save-confirm') {
      const bad = f.anchors.findIndex(a => !a.name.trim() && a.nodes.length)
      if (bad >= 0) throw Error('第 ' + (bad + 1) + ' 个锚点还没有名称')
      b.disabled = true
      const r = await api['radar-standard-save'](f, kind === 'save-confirm')
      toast('已保存为 v' + r.version + (kind === 'save-confirm' ? '，已确认' : '') + '。之后生成的候选卡按这一版打分')
      radar.form = null; radar.recs = { anchors: [], donot: [] }
      return void await loadRadarStandard()
    }
    else if (kind === 'export') { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([JSON.stringify(f, null, 2)], { type: 'application/json' })); a.download = '定位与选题标准.json'; a.click(); return }
    else if (kind === 'import') {
      const input = Object.assign(document.createElement('input'), { type: 'file', accept: '.json,application/json' })
      input.onchange = async () => { try { const data = JSON.parse(await input.files[0].text()); radar.form = await api['radar-standard-validate']({ ...JSON.parse(JSON.stringify(radar.std.data)), ...data, ai: {} }); radar.dirty = true; await loadRadarStandard(); toast('已导入，检查后点「保存并确认」') } catch (err) { toast('不是有效的选题标准 JSON：' + err.message) } }
      return input.click()
    }
    renderRadarStandard()
  } catch (err) { toast(err.message); b.disabled = false }
})
