'use strict'
// 选题雷达：每日候选、人工评价、调教记录。选题标准页在 radar-standard.js。
const radar = { tab: 'today', std: null, today: null, lists: {}, training: null, funnel: null, open: new Set(), why: new Set(), drafts: {}, wTab: 'grow', form: null }
const RLV = [['很低', 10], ['低', 30], ['中', 50], ['高', 70], ['很高', 90]]
const RLvOf = v => v >= 80 ? 4 : v >= 60 ? 3 : v >= 40 ? 2 : v >= 20 ? 1 : 0
const RDIMS = [['fit', '契合度'], ['hot', '爆款证据'], ['pain', '痛点强度']]
const RPUR = { grow: { n: '涨粉内容', s: '涨粉', d: '话题面广、容易传播，让更多人关注你' }, long: { n: '长期内容', s: '长期', d: '会被收藏、半年后还有人搜的干货' }, conv: { n: '转化内容', s: '转化', d: '直接对应主推课某一节，看完会想买课' } }
const RDEC = { yes: '采用', later: '稍后', no: '不要' }
const RREASONS = { yes: ['痛点准', '和课强相关', '手上有素材', '形式好做'], later: ['时机不对', '还缺素材', '要先实测', '排期已满'], no: ['不契合', '太泛', '做过了', '不想做', '证据不可信', '形式不适合'] }
const rEsc = v => escape(String(v ?? ''))
const rSign = n => (n > 0 ? '+' : '') + n
function rTotal(c) {
  const w = radar.std?.data?.weights?.[c.purpose] || { fit: 40, hot: 30, pain: 30 }
  let s = 0, t = 0
  for (const [k] of RDIMS) if (w[k] && c.scores?.[k] != null) { s += c.scores[k] * w[k]; t += w[k] }
  return t ? Math.round(s / t) : 0
}

let radarLoadSequence = 0
async function loadRadar() {
  const seq = ++radarLoadSequence
  await flushProduction()
  const [auto, std, today, funnel, later, adopted, rejected, out, training, covers, production] = await Promise.all([api['radar-auto-state'](), api['radar-standard'](), api['radar-today'](), api['radar-funnel'](), api['radar-candidates']('later'), api['radar-candidates']('adopted'), api['radar-candidates']('rejected'), api['radar-candidates']('out'), api['radar-training'](), api['radar-covers'](), initProduction()])
  const receipts = production.radarIds().size ? await api['production-receipts']() : null
  if (seq !== radarLoadSequence) return
  if (receipts) {
    production.sync([],receipts)
    await refreshRadarRecords(production,[today.grow,today.long,today.conv,today.bench,later,adopted,rejected,out].flat())
    if (seq !== radarLoadSequence) return
  }
  if (!radar.today && !['grow','long','conv','bench'].some(k => today[k].length) && adopted.length) radar.tab = 'adopted'
  Object.assign(radar, { auto, std, today, funnel, training, covers, poolIds:production.radarIds(), progress:production.radarProgress(), lists: { later, adopted, rejected, out } })
  radarFollow.index()
  renderRadar()
  radarPoll()
  dailyDesk.afterRadarLoad()
}

function radarFunnel() {
  const f = radar.funnel, t = radar.today, q = t.quota
  const picks = ['grow', 'long', 'conv'].filter(k => q[k]).map(k => RPUR[k].s + ' ' + t[k].length).join(' · ')
  const n = ['grow', 'long', 'conv'].reduce((a, k) => a + t[k].length, 0)
  const cards = Object.values(f.cards || {}).reduce((a, b) => a + b, 0)
  const F = [[f.recent, '近 7 天新作品', f.creators + ' 位博主'], [f.hot + f.potential, '够火的', '爆款 ' + f.hot + ' · 潜力 ' + f.potential + '（近 30 天）'], [f.pains, '痛点原话', '从 ' + f.dug + ' 条作品的 ' + f.comments + ' 条评论里挑出'], [cards, '候选卡', (f.cards?.out || 0) + ' 张被不做清单拦下'], [n, '近 7 天推荐', picks + (t.bench.length ? ' · 候补 ' + t.bench.length : '')]]
  return '<div class="rd-funnel">' + F.map((x, i) => '<div class="rd-fn' + (i === 4 ? ' is-last' : '') + '"><b>' + x[0] + '</b><strong>' + x[1] + '</strong><small>' + rEsc(x[2]) + '</small></div>').join('') + '</div>'
}

function radarBreakdown(c) {
  const w = radar.std.data.weights[c.purpose], tw = c.twice || {}
  const rows = [['内容目的', c.notes?.purpose || '', RPUR[c.purpose].n], ['对应节点', c.node, ''], ['契合度', c.notes?.fit || '', tw.fit ? '两次 ' + tw.fit.join(' / ') : ''], ['痛点强度', c.notes?.pain || '', tw.pain ? '两次 ' + tw.pain.join(' / ') : ''], ['爆款证据', c.evidence?.mult != null ? '爆款倍数 ' + c.evidence.mult + '×（计算）' : '倍数暂未计算', String(c.scores.hot)]]
  return '<div class="rd-bd"><h4>这张卡的分数怎么来的</h4>' + rows.map(r => '<div class="rd-bdrow"><span>' + r[0] + '</span><span>' + rEsc(r[1]) + '</span><b>' + rEsc(r[2]) + '</b></div>').join('') +
    '<div class="rd-bdsum">总分 = 契合 ' + c.scores.fit + ' × ' + w.fit + '% + 爆款 ' + c.scores.hot + ' × ' + w.hot + '% + 痛点 ' + c.scores.pain + ' × ' + w.pain + '% = ' + rTotal(c) + '（' + RPUR[c.purpose].n + '的权重）</div></div>'
}

function radarEval(c, m = radar.drafts[c.id] || {}) {
  const ready = RDIMS.every(([k]) => Number.isInteger(m[k])) && m.dec
  const diff = RDIMS.every(([k]) => Number.isInteger(m[k])) ? '和 AI 的差距：' + RDIMS.map(([k, l]) => { const d = RLV[m[k]][1] - c.scores[k]; return l + ' <b class="' + (d >= 0 ? 'pos' : '') + '">' + rSign(d) + '</b>' }).join(' · ') : '还差 ' + RDIMS.filter(([k]) => !Number.isInteger(m[k])).length + ' 项分数'
  return '<div class="rd-eval"><div class="rd-evhead"><b>你的评价</b><span>' + (radar.std.data.training.required ? '训练期：每张卡都要评，AI 拿它校准之后的打分' : '评价会作为打分样例') + '</span><button class="outline" data-rd="agree">三项都同意 AI</button></div>' +
    RDIMS.map(([k, l]) => '<div class="rd-evrow"><span>' + l + '</span><small>AI ' + c.scores[k] + ' · ' + RLV[RLvOf(c.scores[k])][0] + '</small><div class="rd-seg">' + RLV.map((x, i) => '<button data-rd="lv" data-dim="' + k + '" data-lv="' + i + '" aria-pressed="' + (m[k] === i) + '" class="' + (RLvOf(c.scores[k]) === i ? 'is-ai' : '') + '">' + x[0] + '</button>').join('') + '</div></div>').join('') +
    '<div class="rd-evrow"><span>内容目的</span><small>AI：' + RPUR[c.purpose].n + '</small><div class="rd-seg">' + Object.entries(RPUR).map(([k, v]) => '<button data-rd="pur" data-pur="' + k + '" aria-pressed="' + ((m.purpose || c.purpose) === k) + '">' + v.n + '</button>').join('') + '</div></div>' +
    '<div class="rd-evrow"><span>决定</span><small>AI 总分 ' + rTotal(c) + '</small><div class="rd-seg">' + Object.entries(RDEC).map(([k, v]) => '<button data-rd="dec" data-dec="' + k + '" aria-pressed="' + (m.dec === k) + '">' + v + '</button>').join('') + '</div></div>' +
    (m.dec ? '<div class="rd-evrow"><span>原因</span><small>可多选</small><div class="rd-chips">' + RREASONS[m.dec].map(r => '<button class="rd-reason" data-rd="reason" data-r="' + r + '" aria-pressed="' + (m.r || []).includes(r) + '">' + r + '</button>').join('') + '</div></div>' : '') +
    '<div class="rd-evrow"><span>一句话</span><small>可选</small><input data-rd-note maxlength="300" value="' + rEsc(m.note || '') + '" placeholder="比如：评论里的人是开发者，不是我的用户"></div>' +
    '<div class="rd-evfoot"><span class="rd-diff">' + diff + '</span><button class="outline" data-rd="cancel">收起</button><button class="primary" data-rd="submit"' + (ready ? '' : ' disabled') + '>' + (m.dec ? '提交评价并' + RDEC[m.dec] : '提交评价') + '</button></div></div>'
}

function radarCard(c, label, mode, inspector = null) {
  const e = c.evidence || {}, tier = e.tier === 'hot' ? '爆款' : e.tier === 'potential' ? '潜力' : ''
  const source = 'data-profile="' + rEsc(e.profile) + '" data-video="' + rEsc(e.video) + '"'
  const cover = radar.covers['production-cover:' + e.profile + ':' + e.video]
  const poster = cover
    ? '<button class="rd-poster" data-rd="cover" aria-label="放大封面 · ' + rEsc(e.work) + '"><img loading="lazy" alt="' + rEsc(e.work) + ' 的视频封面" src="' + rEsc(cover) + '"></button>'
    : '<div class="rd-poster rd-no-cover">暂无视频封面</div>'
  const title = e.profile && e.video ? '<a href="#" data-rd="openwork" ' + source + '>' + rEsc(e.work || '查看原视频') + ' ↗</a>' : rEsc(e.work || '来源视频')
  const mult = e.mult == null ? '倍数暂未计算' : (tier || '爆款倍数') + ' ' + e.mult + '×'
  const act = mode === 'today' || mode === 'later'
    ? '<span class="rd-chip is-warn">' + (mode === 'later' ? '稍后' : '未评价') + '</span>' + (mode === 'later' ? '' : '<button class="outline" data-rd="act" data-dec="later">稍后</button>') + '<button class="outline" data-rd="act" data-dec="no">不要</button><button class="primary" data-rd="act" data-dec="yes">采用 → 选题池</button>'
    : ''
  const figure = '<figure>' + poster + '<figcaption>' + title + '<small>' + rEsc((e.by || '').replace(/ · douyin$/, ' · 抖音')) +
    (e.published ? ' · ' + new Date(e.published).toLocaleDateString('zh-CN') : '') + '</small></figcaption></figure>'
  const heading = '<div class="rd-chips"><strong class="rd-total"><small>AI 总分</small> ' + rTotal(c) + '</strong>' +
    '<span class="rd-chip is-' + c.purpose + '">' + RPUR[c.purpose].n + '</span><span class="rd-chip is-hot">' + rEsc(mult) + '</span>' +
    (e.type ? '<span class="rd-chip">' + rEsc(e.type) + '</span>' : '') + (label !== 'AI 总分' ? '<span class="rd-chip">' + rEsc(label) + '</span>' : '') + '</div>' +
    '<h3>' + rEsc(c.title) + '</h3>' + radarFollow.context(c)
  const quotes = [...new Map(c.quotes.map(q=>[String(q[0]).trim(),q])).values()]
  const evidence = radarFollow.next(c,inspector) + '<div class="rd-label">痛点原话 · ' + quotes.length + ' 条' + (quotes.length===1?'，仅作线索':'') + '</div><ul class="rd-quotes">' + quotes.map(q => '<li><q>' + rEsc(q[0]) + '</q>' + (q[2] ? '<em>提问</em>' : '') + '<span>♡ ' + rEsc(q[1] ?? '—') + '</span></li>').join('') + '</ul>' +
    '<details class="rd-why" open><summary>选题关系与证据</summary>' + (c.why || []).map((w, i) => '<p><b>' + (i ? '证据' : '关系') + '</b>　' + rEsc(w) + '</p>').join('') +
    '<p><b>建议形式</b>　' + rEsc(c.form || '—') + '</p></details>'
  const evaluation = (c.flag ? '<div class="rd-card-warning">两次打分分歧大，需你判断</div>' : '') +
    (radar.why.has(c.id) ? radarBreakdown(c) : '') +
    '<div class="rd-foot"><button class="outline rd-ghost" data-rd="why">' + (radar.why.has(c.id) ? '收起打分明细' : '为什么排这里') + '</button>' + act + '</div>' +
    (radar.open.has(c.id) ? radarEval(c) : '')
  const article = '<article class="rd-card' + (inspector ? ' fx-inspected' : '') + '" data-card="' + rEsc(c.id) + '" data-label="' + rEsc(label) + '">'
  if (inspector) return article + '<div class="fx-card-scroll"><div class="rd-card-columns">' + figure +
    '<section class="rd-card-copy">' + heading + inspector.location + '</section></div>' + evidence + inspector.advice + evaluation +
    '</div>' + inspector.actions + '</article>'
  return article + '<div class="rd-card-columns">' + figure + '<section class="rd-card-copy">' + heading + evidence + '</section></div>' + evaluation + '</article>'
}

function radarTodayHTML() {
  const t = radar.today, q = t.quota
  const groups = ['grow', 'long', 'conv'].filter(k => q[k] > 0).map(k => '<div class="rd-slot"><span>' + RPUR[k].n + '<small>' + RPUR[k].d + '</small></span><span><b>' + t[k].length + '</b> / ' + q[k] + '</span></div>' + (t[k].map((c, i) => radarCard(c, RPUR[k].s + ' #' + (i + 1), 'today')).join('') || '<div class="rd-empty">近 7 天没有符合条件的新推荐。</div>'))
  if (t.bench.length) groups.push('<div class="rd-slot is-bench"><span>候补<small>保留历史选题、同一原作的其他角度和未入围的卡片</small></span><span>' + t.bench.length + ' 张</span></div>' + t.bench.map(c => radarCard(c, '候补', 'today')).join(''))
  return groups.join('')
}

function radarTrainingHTML() {
  const t = radar.training, g = t.graduate
  if (!t.count) return '<div class="rd-empty">还没有评价。给候选卡逐张评价后，这里会显示你和 AI 的差距和变化。</div>'
  const max = Math.max(...t.byDay.map(d => d.rate), 1)
  return '<div class="rd-stats"><div><small>已评价</small><b>' + t.count + ' 条</b><small>评价覆盖 ' + t.byDay.length + ' 天</small></div><div><small>评分一致率（仅比较分数，差距 ≤ ' + g.tolerance + '）</small><b>' + t.rate + '%</b><div class="rd-trend">' + t.byDay.slice(-10).map(d => '<i style="height:' + Math.max(6, d.rate / max * 100) + '%" title="' + d.day + ' · ' + d.rate + '%"></i>').join('') + '</div></div><div><small>你比 AI 平均高 / 低</small><b class="rd-dev">' + RDIMS.map(([k, l]) => l + ' <span class="' + ((t.deviation[k] || 0) < 0 ? 'neg' : 'pos') + '">' + (t.deviation[k] == null ? '—' : rSign(t.deviation[k])) + '</span>').join('<br>') + '</b></div><div><small>毕业条件</small><b class="rd-dev">连续 ' + g.days + ' 天一致率 ≥ ' + Math.round(g.rate * 100) + '%</b><small>达到后可以在选题标准里关掉「每张都要评」</small></div></div>' +
    '<table class="rd-table"><thead><tr><th>时间</th><th>决定</th><th>原因</th><th>一句话</th><th>我 − AI（契合 / 爆款 / 痛点）</th></tr></thead><tbody>' + t.recent.map(r => '<tr><td>' + new Date(r.at).toLocaleString('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }) + '</td><td class="rd-dec-' + r.decision + '">' + RDEC[r.decision] + '</td><td>' + rEsc(r.reasons.join('、') || '—') + '</td><td>' + rEsc(r.note || '—') + '</td><td>' + RDIMS.map(([k]) => r.mine[k] == null || r.ai[k] == null ? '—' : '<span class="' + (r.mine[k] - r.ai[k] < 0 ? 'neg' : 'pos') + '">' + rSign(r.mine[k] - r.ai[k]) + '</span>').join(' / ') + '</td></tr>').join('') + '</tbody></table>'
}

const rTime = x => x ? new Date(x).toLocaleString('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : ''
const RDIG = { ok: r => '出 ' + r.cards + ' 张卡', none: () => '没挑出痛点原话', error: r => '失败：' + (r.error || '') }
function radarAutoHTML() {
  const a = radar.auto
  if (!a) return ''
  const sum = rs => { const ok = rs.filter(r => r.status === 'ok'), none = rs.filter(r => r.status === 'none').length, bad = rs.filter(r => r.status === 'error').length; return '处理 ' + rs.length + ' 条，出 ' + ok.reduce((n, r) => n + (r.cards || 0), 0) + ' 张卡' + (none ? '，' + none + ' 条没挑出痛点' : '') + (bad ? '，' + bad + ' 条失败' : '') }
  const main = a.running
    ? '<b><i class="rd-spin"></i>正在自动挖评论 ' + Math.min(a.done + 1, a.total) + ' / ' + a.total + '</b><span>' + rEsc(a.current) + '</span><span>已出 ' + a.cards + ' 张卡</span>'
    : '<b>自动挖评论</b><span>' + (a.offline ? '真实数据副本 · 自动采集已暂停' : a.enabled ? '每天自动跑一次，每次最多 ' + a.limit + ' 条爆款' : '已关闭，可在「选题标准」里打开') + '</span><span>' + (a.last ? '上次 ' + rTime(a.last) + (a.results.length ? '：' + sum(a.results) : '') : '还没跑过') + '</span><span>待挖爆款 <b>' + a.waiting + '</b> 条</span>'
  const log = radar.autoLog ? '<div class="rd-autolog">' + (a.log.length ? '<table class="rd-table"><thead><tr><th>时间</th><th>作品</th><th>博主</th><th>结果</th></tr></thead><tbody>' + a.log.map(r => '<tr><td>' + rTime(r.at) + '</td><td><a href="#" data-rd="openwork" data-profile="' + rEsc(r.profile) + '" data-video="' + rEsc(r.video) + '">' + rEsc(r.title || r.video) + '</a></td><td>' + rEsc(r.by) + '</td><td class="rd-dig-' + r.status + '">' + rEsc(RDIG[r.status](r)) + '</td></tr>').join('') + '</tbody></table>' : '<p class="rd-note">还没有挖过评论。</p>') + '</div>' : ''
  return '<div class="rd-auto' + (a.running ? ' is-running' : '') + '" id="rd-auto">' + main + '<span class="rd-sp"></span><button class="outline" data-rd="auto-log">' + (radar.autoLog ? '收起记录' : '挖评论记录') + '</button><button class="primary" data-rd="auto-run"' + (a.offline || a.running || !a.waiting ? ' disabled' : '') + '>现在挖一遍</button>' + (a.error ? '<p class="rd-autoerr">' + rEsc(a.error) + '</p>' : '') + log + '</div>'
}
function radarAutoRefresh() { const el = document.getElementById('rd-auto'); if (el) el.outerHTML = radarAutoHTML() }
function radarPoll() {
  if (radar.polling || !radar.auto?.running) return
  radar.polling = true
  setTimeout(async () => {
    radar.polling = false
    try {
      const was = radar.auto.cards, st = await api['radar-auto-state']()
      radar.auto = st
      if (!st.running || st.cards !== was) { if (document.getElementById('radar-root')?.isConnected) await loadRadar(); if (!st.running) toast('自动挖评论完成：出 ' + st.cards + ' 张卡' + (st.error ? '。' + st.error : '')) }
      else { radarAutoRefresh(); radarPoll() }
    } catch { radarPoll() }
  }, 2500)
}

function renderRadar() {
  const root = document.getElementById('radar-root'), std = radar.std.data, stageName = radar.std.stages[std.stage].name
  const tabs = [['today', '选题库', ['grow', 'long', 'conv'].reduce((a, k) => a + radar.today[k].length, 0) + radar.today.bench.length], ['later', '稍后', radar.lists.later.length], ['adopted', '评价为采用', radar.lists.adopted.length], ['out', '已淘汰', radar.lists.out.length + radar.lists.rejected.length], ['log', '调教记录', radar.training.count]]
  tabs.splice(1,0,['follow','运营跟进',radarFollow.count()])
  let body = ''
  const listMode = !radarOpportunity.isOpen()
  if (listMode && radar.tab === 'today') body = radarTodayHTML()
  if (listMode && radar.tab === 'later') body = radar.lists.later.map(c => radarCard(c, 'AI 总分', 'later')).join('') || '<div class="rd-empty">没有放进「稍后」的选题。</div>'
  if (listMode && radar.tab === 'adopted') body = radar.lists.adopted.map(c => radarCard(c, 'AI 总分', 'adopted')).join('') || '<div class="rd-empty">评价后点「采用」，选题会带着证据进入选题池。</div>'
  if (listMode && radar.tab === 'out') body = '<p class="rd-note">被不做清单拦下的，和你评价为「不要」的候选。</p>' + ([...radar.lists.out, ...radar.lists.rejected].map(c => radarCard(c, c.status === 'out' ? '已拦下' : '不要', 'out')).join('') || '<div class="rd-empty">没有淘汰的候选。</div>')
  if (radar.tab === 'log') body = radarTrainingHTML()
  if (radar.tab === 'follow') body = radarFollow.html()
  root.innerHTML = '<div class="rd-head"><div><p>' + (['#radar-trial','#daily-trial'].includes(location.hash) ? '<b>本地试用 · 示例数据</b>　' : '') + '按「选题标准 ' + (radar.std.version ? 'v' + radar.std.version : '默认') + '」打分 · 账号阶段：<b>' + stageName + '</b>' + (std.anchors[0] ? ' · 主推：' + rEsc(std.anchors[0].name) : ' · 还没有设置产品锚点') + '</p></div><div class="rd-headbtn"><button class="outline" data-rd="gostd">调整选题标准</button><button class="outline" data-rd="reload">刷新</button></div></div>' + radarAutoHTML() + radarFunnel() +
    '<div class="rd-tabs" role="tablist">' + tabs.map(([k, l, n]) => '<button role="tab" data-rd="tab" data-tab="' + k + '" aria-selected="' + (radar.tab === k) + '">' + l + (n !== '' ? '<span>' + n + '</span>' : '') + '</button>').join('') + '</div>' + (body ? '<div class="rd-list' + (radar.tab === 'log' ? '' : ' rd-card-list') + '">' + body + '</div>' : '')
  if (radar.tab !== 'follow') radarOpportunity.mount()
}

function radarFind(id) { return [...['grow', 'long', 'conv', 'bench'].flatMap(k => radar.today[k]), ...radar.lists.later, ...radar.lists.adopted, ...radar.lists.out, ...radar.lists.rejected].find(c => c.id === id) }
function radarRerender(id) {
  if (radarOpportunity.isOpen()) return radarOpportunity.updateCard(id)
  const el = document.querySelector('.rd-card[data-card="' + CSS.escape(id) + '"]'), c = radarFind(id)
  if (!el || !c) return renderRadar()
  el.outerHTML = radarCard(c, el.dataset.label, radar.tab)
  radarOpportunity.decorate(id)
}

function radarPoolRecord(c, purpose = c.purpose) {
    const lines = [c.title, '爆款证据：' + (c.evidence?.work || '') + (c.evidence?.mult != null ? '（' + c.evidence.mult + '×）' : ''),
      ...(c.why || []), '痛点原话：', ...c.quotes.map(q => '「' + q[0] + '」 ♡' + (q[1] ?? '—')), '建议形式：' + (c.form || '')]
    if (purpose === c.purpose && c.opportunity?.purpose === purpose && c.acceptedAdvice && c.acceptedAdvice === c.opportunity.next) lines.push('已采纳的下一步：' + c.acceptedAdvice)
    if (c.evidenceNotes?.test) lines.push('我的实测：' + c.evidenceNotes.test)
    if (c.evidenceNotes?.material) lines.push('我的素材：' + c.evidenceNotes.material)
    if (c.usedPrior?.text && purpose === c.purpose) lines.push('采用上期行动：' + c.usedPrior.text)
    return {title:c.title, text:lines.join('\n'), words:[RPUR[purpose].n,c.node].filter(Boolean), radar:c.id}
}
async function refreshRadarRecords(flow,cards) {
  const ids=flow.radarIds()
  if(ids.size){
    const current=cards || await api['radar-pool-cards']([...ids])
    flow.updateRadarEvidence(current.filter(c=>ids.has(c.id)).map(c=>radarPoolRecord(c)))
  }
  await flushProduction()
}
async function syncRadarRecord(c) {
  const flow=await initProduction()
  if(flow.updateRadarEvidence(radarPoolRecord(c)))await flushProduction()
}
async function radarPoolSelection(c, included, purpose = c.purpose) {
  const flow = await initProduction()
  if (included) {
    flow.addIdea(radarPoolRecord(c,purpose))
  } else flow.removeRadarIdea(c.id)
  await flushProduction()
  radar.poolIds = flow.radarIds()
}

document.addEventListener('input', e => {
  const t = e.target
  if (t.matches('[data-rd-note]')) { const id = t.closest('.rd-card').dataset.card; (radar.drafts[id] ||= {}).note = t.value }

})

document.addEventListener('click', async e => {
  const b = e.target.closest('[data-rd]')
  if (!b || !(document.getElementById('radar')?.contains(b) || document.getElementById('radarstd')?.contains(b))) return
  const kind = b.dataset.rd, card = b.closest('.rd-card'), id = card?.dataset.card, c = id && radarFind(id)
  try {
    if (kind === 'tab') { radar.tab = b.dataset.tab; renderRadar() }
    else if (kind === 'evidence') dailyDesk.edit(radarFind(b.dataset.idea))
    else if (kind === 'compose') await dailyDesk.compose(radarFind(b.dataset.idea))
    else if (kind === 'prior') {
      const target=radarFind(b.dataset.idea)
      b.disabled=true
      try {
        target.usedPrior=await api['radar-use-prior'](target.id,b.dataset.work)
        await syncRadarRecord(target)
        await loadRadar()
        toast(target.usedPrior?'已记到本期选题依据':'已撤销，本期笔记保留')
      } finally { b.disabled=false }
    }
    else if (kind === 'continue') await openShortlistIdea(b.dataset.idea)
    else if (kind === 'archive') await openProductionArchive(b.dataset.topic)
    else if (kind === 'review') await openContentReview({workId:b.dataset.work})
    else if (kind === 'compare') await radarFollow.compare(b)
    else if (kind === 'locate') {
      const target = radarFind(b.dataset.idea)
      if (target) radarOpportunity.locate(target)
    }
    else if (kind === 'gostd') await navigate('radarstd')
    else if (kind === 'reload') await loadRadar()
    else if (kind === 'why') { radar.why.has(id) ? radar.why.delete(id) : radar.why.add(id); radarRerender(id) }
    else if (kind === 'act') { radar.open.add(id); const d = radar.drafts[id] ||= {}; if (d.dec !== b.dataset.dec) d.r = []; d.dec = b.dataset.dec; radarRerender(id); document.querySelector('.fx-inspected .rd-eval')?.scrollIntoView({block:'nearest'}) }
    else if (kind === 'agree') { const d = radar.drafts[id] ||= {}; for (const [k] of RDIMS) d[k] = RLvOf(c.scores[k]); radarRerender(id) }
    else if (kind === 'lv') { (radar.drafts[id] ||= {})[b.dataset.dim] = Number(b.dataset.lv); radarRerender(id) }
    else if (kind === 'pur') { (radar.drafts[id] ||= {}).purpose = b.dataset.pur; radarRerender(id) }
    else if (kind === 'dec') { const d = radar.drafts[id] ||= {}; if (d.dec !== b.dataset.dec) d.r = []; d.dec = b.dataset.dec; radarRerender(id) }
    else if (kind === 'reason') { const d = radar.drafts[id] ||= {}, r = b.dataset.r; d.r ||= []; d.r.includes(r) ? d.r.splice(d.r.indexOf(r), 1) : d.r.push(r); radarRerender(id) }
    else if (kind === 'cancel') { radar.open.delete(id); radarRerender(id) }
    else if (kind === 'submit') {
      const d = radar.drafts[id]; b.disabled = true
      const res = await api['radar-evaluate'](id, { decision: d.dec, scores: Object.fromEntries(RDIMS.map(([k]) => [k, RLV[d[k]][1]])), reasons: d.r || [], note: d.note || '', purpose: d.purpose || c.purpose })
      if (d.purpose && d.purpose !== c.purpose) {
        Object.assign(c, {purpose:d.purpose,opportunity:null,acceptedAdvice:'',usedPrior:null})
        await syncRadarRecord(c)
      }
      let poolErr = ''
      if (d.dec === 'yes') try {
        await radarPoolSelection(c, true, d.purpose || c.purpose)
      } catch (err) { poolErr = err.message }
      const big = RDIMS.map(([k, l]) => [l, res.mine[k] - res.ai[k]]).filter(x => Math.abs(x[1]) >= 20)
      delete radar.drafts[id]; radar.open.delete(id)
      toast((d.dec === 'yes' ? (poolErr ? '已采用，但没能放进选题池（' + poolErr + '），可以在「已采用」里找到它。' : '已采用，选题和证据进入选题池。') : '已记录。') + (big.length ? big.map(([l, x]) => l + '你比 AI ' + (x < 0 ? '低 ' : '高 ') + Math.abs(x)).join('，') : '和 AI 的判断基本一致'))
      await loadRadar()
    }
    else if (kind === 'auto-run') { b.disabled = true; radar.auto = await api['radar-auto-run'](); if (!radar.auto.running && radar.auto.error) toast(radar.auto.error); else if (!radar.auto.total) toast('没有待挖的爆款：近 30 天的爆款都挖过了，或者还没读取博主主页'); radarAutoRefresh(); radarPoll() }
    else if (kind === 'auto-log') { radar.autoLog = !radar.autoLog; radarAutoRefresh() }
    else if (kind === 'cover') {
      const dialog = document.getElementById('rd-cover-dialog')
      const img = dialog.querySelector('img')
      img.src = b.querySelector('img').src
      img.alt = c.evidence.work
      dialog.querySelector('strong').textContent = c.evidence.work
      Object.assign(dialog.querySelector('[data-rd=openwork]').dataset, { profile:c.evidence.profile, video:c.evidence.video })
      dialog.showModal()
    }
    else if (kind === 'openwork') { e.preventDefault(); await api['benchmark-open'](b.dataset.profile, b.dataset.video) }
  } catch (err) { toast(err.message); b.disabled = false }
})
