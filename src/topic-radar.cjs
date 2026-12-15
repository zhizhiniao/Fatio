'use strict'
const {cleanPosition,editorialContext,reviewPosition}=require('./position-profile.cjs')
const { withNotes, saveEvidence, usePrior } = require('./radar-notes.cjs')
// 选题雷达：爆款倍数、博主更新概览、选题标准、候选卡与人工评价。
// 计算部分不调用大模型；需要 AI 的任务由调用方传入 models。

const DAY = 86400000
const PRESETS = {
  loose: { name: '宽松', hot: 2, potential: 1.3 },
  standard: { name: '标准', hot: 3, potential: 1.5 },
  strict: { name: '严格', hot: 5, potential: 2 }
}
const PURPOSES = {
  grow: { name: '涨粉内容', weights: { fit: 20, hot: 50, pain: 30 } },
  long: { name: '长期内容', weights: { fit: 40, hot: 20, pain: 40 } },
  conv: { name: '转化内容', weights: { fit: 60, hot: 10, pain: 30 } }
}
const STAGES = {
  grow: { name: '涨粉期', quota: { grow: 3, long: 2, conv: 0 } },
  verify: { name: '验证期', quota: { grow: 2, long: 1, conv: 2 } },
  cash: { name: '变现期', quota: { grow: 2, long: 2, conv: 1 } }
}
const TRACKS = ['AI 工具', '效率办公', '数码科技', '出海与留学', '职场成长', '情感', '生活方式']
const DECISIONS = ['yes', 'later', 'no']
const LEVELS = [10, 30, 50, 70, 90]

const num = v => (typeof v === 'number' && Number.isFinite(v) ? v : null)
function median(values) {
  const v = values.filter(x => x != null).sort((a, b) => a - b)
  if (!v.length) return null
  const m = Math.floor(v.length / 2)
  return v.length % 2 ? v[m] : (v[m - 1] + v[m]) / 2
}

function interaction(video, weights = { comment: 3, collect: 2, share: 2 }) {
  const m = typeof video.metadata === 'string' ? JSON.parse(video.metadata || '{}') : video.metadata || {}
  const likes = num(video.likes)
  if (likes == null) return null
  return likes + (num(m.comments) || 0) * weights.comment + (num(m.collects) || 0) * weights.collect + (num(m.shares) || 0) * weights.share
}

// 对一位博主的作品算爆款倍数。平时水平取最近 window 条（不含观察期作品）互动的中位数。
function scoreVideos(videos, { now = Date.now(), window = 30, observeHours = 48, preset = 'standard', minBaseline = 5, weights } = {}) {
  const p = PRESETS[preset] || PRESETS.standard
  const sorted = [...videos].sort((a, b) => (b.published || 0) - (a.published || 0))
  const settled = sorted.filter(v => v.published == null || now - v.published >= observeHours * 3600000)
  const baseRows = settled.slice(0, window).map(v => interaction(v, weights)).filter(x => x != null)
  const base = baseRows.length >= minBaseline ? median(baseRows) : null
  return sorted.map(v => {
    const m = typeof v.metadata === 'string' ? JSON.parse(v.metadata || '{}') : v.metadata || {}
    const likes = num(v.likes), value = interaction(v, weights)
    const watching = v.published != null && now - v.published < observeHours * 3600000
    const mult = watching || base == null || !base || value == null ? null : Math.round((value / base) * 10) / 10
    const tier = watching ? 'watch' : mult == null ? null : mult >= p.hot ? 'hot' : mult >= p.potential ? 'potential' : null
    const commentRatio = likes ? (num(m.comments) || 0) / likes : null
    const collectRatio = likes ? (num(m.collects) || 0) / likes : null
    const type = collectRatio != null && collectRatio >= 0.4 ? '干货型' : commentRatio != null && commentRatio >= 0.06 ? '讨论型' : ''
    return { profile: v.profile, id: v.id, interaction: value, base, mult, tier, type, commentRatio, collectRatio, insufficient: base == null && !watching }
  })
}

const groupOf = hours => hours == null ? '还没有作品' : hours < 24 ? '今天更新' : hours < 168 ? '本周' : hours < 720 ? '本月' : '超过 30 天没更新'

// 博主列表：按最近发布时间排序，新作品 = 上次打开详情后发布的作品。
function creatorOverview(profiles, videos, { now = Date.now(), preset = 'standard' } = {}) {
  const byProfile = new Map()
  for (const v of videos) byProfile.set(v.profile, [...(byProfile.get(v.profile) || []), v])
  return profiles.map(p => {
    const list = byProfile.get(p.id) || []
    const last = list.reduce((a, v) => Math.max(a, v.published || 0), 0) || null
    const scored = scoreVideos(list, { now, preset })
    const seen = p.seenAt || 0
    const latest = [...list].sort((a, b) => (b.published || 0) - (a.published || 0))[0]
    return {
      id: p.id, lastPublished: last,
      hoursSince: last ? Math.max(0, Math.floor((now - last) / 3600000)) : null,
      group: groupOf(last ? Math.floor((now - last) / 3600000) : null),
      newCount: seen ? list.filter(v => (v.published || 0) > seen).length : 0,
      hot30: scored.filter(s => s.tier === 'hot' && list.find(v => v.id === s.id)?.published > now - 30 * DAY).length,
      latestTitle: latest?.title || ''
    }
  }).sort((a, b) => (b.lastPublished || 0) - (a.lastPublished || 0))
}

// 爆款证据分：1.5× ≈ 50，3× ≈ 80，5× 以上 ≈ 95。
function hotScore(mult) {
  if (mult == null) return null
  const pts = [[0, 0], [1, 30], [1.5, 50], [3, 80], [5, 95]]
  if (mult >= 5) return 95
  for (let i = 1; i < pts.length; i++) {
    const [x1, y1] = pts[i - 1], [x2, y2] = pts[i]
    if (mult <= x2) return Math.round(y1 + ((mult - x1) / (x2 - x1)) * (y2 - y1))
  }
  return 95
}

function totalScore(card, weights) {
  const w = weights || PURPOSES[card.purpose]?.weights || PURPOSES.grow.weights
  let sum = 0, total = 0
  for (const [k, v] of Object.entries(w)) {
    if (!v) continue
    const s = num(card.scores?.[k])
    if (s == null) continue
    sum += s * v
    total += v
  }
  return total ? Math.round(sum / total) : 0
}

// 历史 day 是 UTC 日期。用本机午夜划分自然日，跨夏令时也不会多算或少算一天。
function dailyWindow(now) {
  const date = new Date(now)
  const today = date.setHours(0, 0, 0, 0)
  const start = date.setDate(date.getDate() - 6)
  return created => created >= today ? 'today' : created >= start ? 'recent' : 'older'
}

// 不改变原分数与入库状态。跨内容目的按原作去重，先让不同博主入围，再用其他原作补位。
function pickDaily(cards, quota, weightsByPurpose = {}, { now, poolIds = new Set(), poolWorks = new Set() } = {}) {
  const out = { grow: [], long: [], conv: [], bench: [] }
  const freshness = now == null ? null : dailyWindow(now)
  const ranked = cards.map(c => {
    const card = { ...c, total: totalScore(c, weightsByPurpose[c.purpose]) }
    if (freshness) {
      card.freshness = freshness(c.created)
      card.sourceCount = new Set((c.quotes || []).map(q => String(q?.[0] || '').trim()).filter(Boolean)).size
    }
    return card
  }).sort((a, b) => b.total - a.total || (b.created || 0) - (a.created || 0))
  const purposes = Object.keys(PURPOSES)
  const workOf = e => e?.profile && e.video ? JSON.stringify([e.profile, e.video]) : null
  function excluded(c) {
    if (poolIds.has(c.id)) return '已入选题池'
    if (c.freshness === 'older') return '超过 7 天'
    if (poolWorks.has(workOf(c.evidence))) return '同一原作已有选题'
    if (!(quota[c.purpose] > 0)) return '本期未分配名额'
    return ''
  }
  const eligible = ranked.filter(c => !excluded(c))
  const byPurpose = Object.fromEntries(purposes.map(k => [k, eligible.filter(c => c.purpose === k)]))
  // 先按分数占位。若 A 同时有涨粉和长期、B 只有涨粉，可让 A 改占长期，B 接替涨粉。
  // 每次找补位路径至多检查三个目的，各扫一次候选。不枚举卡片组合。
  function fill(key) {
    const used = new Map(purposes.flatMap(k => out[k].map(c => [key(c), c])))
    for (const c of eligible) {
      if (out[c.purpose].length >= quota[c.purpose] || used.has(key(c))) continue
      out[c.purpose].push(c)
      used.set(key(c), c)
    }
    function replace(purpose, seen) {
      seen.add(purpose)
      for (const c of byPurpose[purpose]) {
        const old = used.get(key(c))
        if (old) {
          if (seen.has(old.purpose) || !replace(old.purpose, seen)) continue
          out[old.purpose].splice(out[old.purpose].indexOf(old), 1)
        }
        out[purpose].push(c)
        used.set(key(c), c)
        return true
      }
      return false
    }
    for (const k of purposes) while (out[k].length < quota[k] && replace(k, new Set())) {}
  }
  fill(c => c.evidence?.profile || c)
  fill(c => workOf(c.evidence) || c)
  const chosen = new Set(purposes.flatMap(k => out[k]))
  const works = new Set([...chosen].map(c => workOf(c.evidence)).filter(Boolean))
  for (const c of ranked) {
    if (freshness) c.selectionReason = chosen.has(c) ? (c.freshness === 'today' ? '今日新题' : '近 7 天入选') :
      excluded(c) || (works.has(workOf(c.evidence)) ? '同一原作已推荐' : '本组名额已满')
    if (!chosen.has(c)) out.bench.push(c)
  }
  return out
}


// 首次打开使用可编辑的示例。保存过的选题标准仍以本人数据为准。
const V0 = {
  audience: '第一次用手机拍短片的创作者，有素材，但还不知道怎样选镜头、剪成一个故事。',
  anchors: [
    { name: '手机短片入门', meta: '示例 · 拍一条日常短片', nodes: ['01 选题', '02 取景', '03 收音', '04 剪辑', '05 发布'] },
    { name: '旅行拍摄清单', meta: '示例 · 记录一次出行', nodes: ['01 行前准备', '02 路线记录', '03 现场采访'] }
  ],
  painMap: ['01 选题', '02 取景', '03 收音', '04 剪辑', '05 发布'],
  competitors: [{
    name: '示例 · 手机摄影练习',
    nodes: ['01 取景构图', '02 夜景摄影'],
    map: [
      { theirs: '01 取景构图', mine: '主推 02 取景', rel: 'same' },
      { theirs: '02 夜景摄影', mine: '', rel: 'theirs' },
      { theirs: '', mine: '主推 03 收音、04 剪辑', rel: 'mine' }
    ]
  }],
  donot: ['未实测的器材推荐', '与拍摄无关的热点'],
  donotAt: {},
  examples: { good: ['怎样用三组镜头拍完一次散步？', '手机拍摄时风声太大怎么办？'], bad: ['只读参数的器材榜单', '与创作无关的热点解读'] },
  ai: {}
}
const AI_SECTIONS = ['audience', 'painMap', 'competitor', 'tracks', 'donot', 'examples', 'anchors']
const COMP_REL = ['same', 'theirs', 'mine']

function defaultStandard() {
  return {
    position: cleanPosition(), stage: 'grow', quota: { ...STAGES.grow.quota },
    weights: Object.fromEntries(Object.entries(PURPOSES).map(([k, v]) => [k, { ...v.weights }])),
    customDims: [], preset: 'standard', threshold: 70,
    audience: V0.audience, painMap: [...V0.painMap], tracks: [...TRACKS], donot: [...V0.donot], donotAt: { ...V0.donotAt },
    examples: { good: [...V0.examples.good], bad: [...V0.examples.bad] },
    anchors: JSON.parse(JSON.stringify(V0.anchors)), competitors: JSON.parse(JSON.stringify(V0.competitors)), ai: { ...V0.ai },
    rules: { needQuote: true, donot: true, splitFlag: 15, autoDig: true, autoLimit: 6 },
    training: { required: true, weekly: true, graduate: { days: 7, rate: 0.8, tolerance: 15 } }
  }
}

const TRACK_PROMPT = '你在给自媒体对标博主分类。输入里每位博主有 id、名称、简介和最近作品标题。一级赛道只能从 tracks 里选一个，不能自己起名；二级细分用 2 到 8 个字自己命名；relevance 表示这位博主的受众和 audience 有多接近，只能是高、中、低；conf 是 0 到 1 的把握程度；basis 用一句话写依据，只引用简介和标题里的事实。只返回 JSON 数组，每位博主一项：[{"id":"","track1":"","track2":"","conf":0.8,"relevance":"","basis":""}]'
const PAIN_PROMPT = '你在从一条爆款作品的评论里挑出「痛点原话」：评论者自己遇到的困难、卡住的步骤、报错、担心或在求助的问题。夸赞、求链接、闲聊、广告、只有表情的都不算。painMap 是痛点分类，每条痛点归到其中一类，归不进去写「未归类」。question 表示这条评论是不是在提问。只返回 JSON 数组，只填编号，不要改写原文：[{"i":0,"map":"","question":true}]'
const CARD_PROMPT = '你在把一条爆款作品和它评论里的痛点原话，写成 0 到 3 张选题候选卡。规则：只用给出的原话，quoteIds 只能填给出的评论编号，每张卡至少 1 条；purpose 只能是 grow（涨粉内容：话题面广、容易传播）、long（长期内容：会被收藏、半年后还有人搜的干货）、conv（转化内容：直接对应主推课某一节）；node 写对应锚点课纲的哪一节，必须原样取自 anchors 里的节点，对应不上就写「不对应」；fit 是契合度、pain 是痛点强度，都是 0 到 100；relation 用一句话写和产品的关系，evidence 用一句话写证据，form 写建议形式；参考 examples 里本人过去的评价调整口味，不要选 donot 里的题。只返回 JSON 数组：[{"title":"","purpose":"grow","node":"","quoteIds":["编号"],"relation":"","evidence":"","form":"","fit":80,"pain":80,"purposeNote":"","fitNote":"","painNote":""}]'
const STD_PROMPTS = {
  audience: '你在帮自媒体作者写「我服务谁」：一两句话写清目标人群是谁、他们卡在哪。依据输入里的产品锚点、痛点原话、样例和本人的评价，不要编造输入里没有的事实。只返回 JSON：{"audience":"","basis":"一句话依据"}',
  painMap: '你在整理评论痛点的分类（痛点地图）。默认用主推课（anchors 第一项）的节点作为分类；如果 painQuotes 里有很多原话归不进这些节点，可以补 1 到 2 个新分类。每类不超过 20 个字。只返回 JSON：{"painMap":[""],"basis":"一句话依据"}',
  tracks: '你在整理给对标博主打标用的一级赛道。参考 creators 里博主的简介和现有赛道、以及 audience。保留有博主在用的赛道，可以合并相近的、补充缺的，总数 5 到 10 个，每个不超过 8 个字。只返回 JSON：{"tracks":[""],"basis":"一句话依据"}',
  competitor: '你在把竞品课程（competitor.nodes）和本人的课纲（anchors，第一项是主推，其余是储备）逐项对照。rel 只能是 same（竞品和我都有）、theirs（竞品有、我没有）、mine（我有、竞品没有，是我的差异点）。相近的节点可以合并成一行，mine 写成「主推 02 取景」「储备 03」这样的形式；theirs 行 mine 留空，mine 行 theirs 留空。只返回 JSON：{"map":[{"theirs":"","mine":"","rel":"same"}]}',
  donot: '你在根据本人评价为「不要」（decision=no）的选题和原因，提议新的不做清单条目：本人明确不想做的题目类型或具体题目。不要重复 donot 里已有的。没有把握就少提。只返回 JSON 数组：[{"text":"条目","why":"一句话依据，引用评价里的原因或一句话"}]',
  anchors: '你在给作者的产品锚点（课程课纲）提建议。看 painQuotes 里近 30 天的痛点原话、竞品对照和本人评价：哪些痛点很多但课纲里没有对应节点，就建议给某个锚点加一节（kind=node，anchor 是锚点序号，0 是主推）；如果出现一组锚点都覆盖不了的需求，建议新建一个储备锚点（kind=anchor，给 name 和 nodes）。最多 3 条，why 写依据（引用原话数量或竞品情况）。没有把握就返回空数组。只返回 JSON 数组：[{"kind":"node","anchor":0,"node":"","why":""}]'
}
const SCORE_PROMPT = '你在独立复核一张选题候选卡的打分。根据产品锚点、目标人群、本人过去的评价和痛点原话，重新给 fit（契合度）和 pain（痛点强度）打 0 到 100 分，不要参考卡片上原来的分数。只返回 JSON：{"fit":80,"pain":80}'
const OPPORTUNITY_PROMPT = '根据给出的原作、同平台对标作品标题、实际评论和建议形式，预判这张选题卡的机会象限。x 表示做法的差异化，y 表示实现该卡内容目的的潜力，均为 0 到 100 的整数，50 为分界。grow 看持续关注的理由，long 看收藏复用，conv 看咨询或购买意愿。比较样本只作有限参照，不能声称全平台稀缺。不得用互动倍数或评分直接推算两轴，不得虚构发布实绩。证据不足时 x、y 都填 null。why 需联系卡片的做法和原话解释两轴或说明缺什么，next 写一个具体可验证的动作，short 写不超过 10 字的题目简称。'
function cleanOpportunity(raw, purpose, source = 'ai') {
  if (!raw || !text(raw.why, 240) || !text(raw.next, 160)) return null
  const point = [raw.x, raw.y].every(v => Number.isInteger(v) && v >= 0 && v <= 100)
  if (!point && !(raw.x === null && raw.y === null)) return null
  return { x:raw.x, y:raw.y, why:text(raw.why,240), next:text(raw.next,160), short:text(raw.short,14), purpose, source }
}
function decodeJSON(s) {
  const t = String(s || '').trim()
  try { return JSON.parse(t) } catch {}
  for (const [o, c] of [['[', ']'], ['{', '}']]) {
    const a = t.indexOf(o), b = t.lastIndexOf(c)
    if (a >= 0 && b > a) try { return JSON.parse(t.slice(a, b + 1)) } catch {}
  }
  throw Error('模型回复不是完整的 JSON')
}
const text = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '')
const list = (v, max, len = 200) => (Array.isArray(v) ? v.map(x => text(x, len)).filter(Boolean).slice(0, max) : [])
const cleanMap = v => (Array.isArray(v) ? v : []).slice(0, 40).map(r => ({ theirs: text(r?.theirs, 120), mine: text(r?.mine, 160), rel: COMP_REL.includes(r?.rel) ? r.rel : 'same' })).filter(r => r.theirs || r.mine)
const cleanDates = (v, keep) => Object.fromEntries(Object.entries(v && typeof v === 'object' ? v : {}).filter(([k, d]) => keep.includes(k) && /^\d{4}-\d\d-\d\d$/.test(String(d))))
function cleanStandard(raw) {
  const d = defaultStandard(), s = raw && typeof raw === 'object' ? raw : {}
  if (s.stage && !STAGES[s.stage]) throw Error('账号阶段无效')
  if (s.preset && !PRESETS[s.preset]) throw Error('爆款档位无效')
  const customDims = (Array.isArray(s.customDims) ? s.customDims : []).slice(0, 6).map(c => ({ key: text(c.key, 40), name: text(c.name, 20), how: text(c.how, 200) }))
  if (customDims.some(c => !/^c[\w-]{1,38}$/.test(c.key) || !c.name || !c.how)) throw Error('自定义维度需要名称和打分说明')
  const keys = ['fit', 'hot', 'pain', ...customDims.map(c => c.key)]
  const weights = {}
  for (const p of Object.keys(PURPOSES)) {
    const w = s.weights?.[p] || d.weights[p]
    weights[p] = Object.fromEntries(keys.map(k => [k, Math.max(0, Math.min(100, Math.round(Number(w[k]) || 0)))]))
    if (Object.values(weights[p]).reduce((a, b) => a + b, 0) !== 100) throw Error(PURPOSES[p].name + '的权重合计必须是 100')
  }
  const quota = Object.fromEntries(Object.keys(PURPOSES).map(k => [k, Math.max(0, Math.min(9, Math.round(Number(s.quota?.[k] ?? STAGES[s.stage || d.stage].quota[k])) || 0))]))
  const anchors = (Array.isArray(s.anchors) ? s.anchors : []).slice(0, 6).map((a, i) => ({ name: text(a.name, 60), role: i === 0 ? 'main' : 'reserve', meta: text(a.meta, 120), nodes: list(a.nodes, 40, 60) })).filter(a => a.name)
  return {
    position: cleanPosition(s.position), stage: s.stage || d.stage, quota, weights, customDims,
    preset: s.preset || d.preset,
    threshold: Math.max(0, Math.min(100, Math.round(Number(s.threshold ?? d.threshold)) || 0)),
    audience: text(s.audience, 1000), painMap: list(s.painMap, 20, 40),
    tracks: list(s.tracks ?? d.tracks, 20, 20), donot: list(s.donot, 100, 200),
    examples: { good: list(s.examples?.good, 30), bad: list(s.examples?.bad, 30) },
    anchors, competitors: (Array.isArray(s.competitors) ? s.competitors : []).slice(0, 10).map(c => ({ name: text(c.name, 60), source: text(c.source, 500), nodes: list(c.nodes, 40, 80), map: cleanMap(c.map) })).filter(c => c.name),
    donotAt: cleanDates(s.donotAt, list(s.donot, 100, 200)),
    ai: Object.fromEntries(Object.entries(s.ai && typeof s.ai === 'object' ? s.ai : {}).filter(([k, v]) => AI_SECTIONS.includes(k) && /^\d{4}-\d\d-\d\d$/.test(String(v)))),
    rules: { needQuote: true, donot: s.rules?.donot !== false, splitFlag: Math.max(0, Math.min(50, Math.round(Number(s.rules?.splitFlag ?? 15)))), autoDig: s.rules?.autoDig !== false, autoLimit: Math.max(1, Math.min(20, Math.round(Number(s.rules?.autoLimit ?? 6)) || 6)) },
    training: {
      required: s.training?.required !== false, weekly: s.training?.weekly !== false,
      graduate: { days: Math.max(1, Math.min(60, Math.round(Number(s.training?.graduate?.days ?? 7)))), rate: Math.max(0.5, Math.min(1, Number(s.training?.graduate?.rate ?? 0.8))), tolerance: Math.max(1, Math.min(50, Math.round(Number(s.training?.graduate?.tolerance ?? 15)))) }
    }
  }
}

// 人工评价的统计：一致 = 总分相差不超过 tolerance。
function trainingStats(rows, { tolerance = 15 } = {}) {
  const parsed = rows.map(r => ({ ...r, ai: typeof r.ai === 'string' ? JSON.parse(r.ai) : r.ai, mine: typeof r.mine === 'string' ? JSON.parse(r.mine) : r.mine }))
  const agree = r => Math.abs(totalScore({ scores: r.mine }, r.weights) - totalScore({ scores: r.ai }, r.weights)) <= tolerance
  const days = [...new Set(parsed.map(r => new Date(r.at).toISOString().slice(0, 10)))].sort()
  const dev = {}
  for (const k of ['fit', 'hot', 'pain']) {
    const both = parsed.filter(r => num(r.ai?.[k]) != null && num(r.mine?.[k]) != null)
    dev[k] = both.length ? Math.round(both.reduce((a, r) => a + r.mine[k] - r.ai[k], 0) / both.length) : null
  }
  return {
    count: parsed.length,
    rate: parsed.length ? Math.round((parsed.filter(agree).length / parsed.length) * 100) : null,
    byDay: days.map(d => { const ds = parsed.filter(r => new Date(r.at).toISOString().slice(0, 10) === d); return { day: d, count: ds.length, rate: Math.round((ds.filter(agree).length / ds.length) * 100) } }),
    deviation: dev
  }
}

class TopicRadar {
  constructor(store, now = () => Date.now()) {
    this.store = store
    this.db = store.db
    this.now = now
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS topic_standard(version INTEGER PRIMARY KEY, data TEXT NOT NULL, confirmed INTEGER NOT NULL DEFAULT 0, at INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS topic_candidates(id TEXT PRIMARY KEY, day TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'today', purpose TEXT NOT NULL, data TEXT NOT NULL, standardVersion INTEGER, created INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS topic_feedback(id INTEGER PRIMARY KEY AUTOINCREMENT, candidate TEXT NOT NULL, decision TEXT NOT NULL, reasons TEXT NOT NULL DEFAULT '[]', note TEXT NOT NULL DEFAULT '', ai TEXT NOT NULL, mine TEXT NOT NULL, weights TEXT NOT NULL, standardVersion INTEGER, at INTEGER NOT NULL);
      CREATE INDEX IF NOT EXISTS topic_feedback_candidate_id ON topic_feedback(candidate,id);
      CREATE TABLE IF NOT EXISTS topic_dig(profile TEXT NOT NULL, video TEXT NOT NULL, status TEXT NOT NULL, error TEXT NOT NULL DEFAULT '', cards INTEGER NOT NULL DEFAULT 0, tries INTEGER NOT NULL DEFAULT 1, source TEXT NOT NULL DEFAULT '', at INTEGER NOT NULL, PRIMARY KEY(profile, video));
      CREATE TABLE IF NOT EXISTS topic_kv(k TEXT PRIMARY KEY, v TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS benchmark_comments(profile TEXT NOT NULL, video TEXT NOT NULL, commentId TEXT NOT NULL, text TEXT NOT NULL, likes INTEGER, isQuestion INTEGER NOT NULL DEFAULT 0, painMap TEXT NOT NULL DEFAULT '', ignored INTEGER NOT NULL DEFAULT 0, url TEXT NOT NULL DEFAULT '', fetchedAt INTEGER NOT NULL, PRIMARY KEY(profile, video, commentId));
    `)
    const cols = this.db.prepare('PRAGMA table_info(benchmark_profiles)').all().map(c => c.name)
    for (const [k, t] of Object.entries({ track1: "TEXT DEFAULT ''", track2: "TEXT DEFAULT ''", trackConf: 'REAL', trackBasis: "TEXT DEFAULT ''", trackSource: "TEXT DEFAULT ''", trackPending: 'INTEGER DEFAULT 0', seenAt: 'INTEGER' }))
      if (cols.length && !cols.includes(k)) this.db.exec('ALTER TABLE benchmark_profiles ADD COLUMN ' + k + ' ' + t)
  }
  standard() {
    const row = this.db.prepare('SELECT version,data,confirmed,at FROM topic_standard ORDER BY version DESC LIMIT 1').get()
    if (!row) return {version:0,confirmed:false,at:null,data:defaultStandard()}
    const data=JSON.parse(row.data)
    return {version:row.version,confirmed:!!row.confirmed,at:row.at,data:{...data,position:cleanPosition(data.position)}}
  }
  saveStandard(raw, { confirm = false } = {}) {
    const data = cleanStandard(raw)
    const at = this.now()
    const version = this.db.prepare('INSERT INTO topic_standard(data,confirmed,at) VALUES(?,?,?) RETURNING version').get(JSON.stringify(data), confirm ? 1 : 0, at).version
    return { version, confirmed: confirm, at, data }
  }
  history() { return this.db.prepare('SELECT version,confirmed,at FROM topic_standard ORDER BY version DESC LIMIT 50').all().map(r => ({ ...r, confirmed: !!r.confirmed })) }
  // 博主列表要用的数据：概览 + 每条作品的爆款倍数。第一次看到的博主，从现在开始算新作品。
  creators() {
    const now = this.now(), preset = this.standard().data.preset
    this.db.prepare('UPDATE benchmark_profiles SET seenAt=? WHERE seenAt IS NULL').run(now)
    const profiles = this.db.prepare('SELECT * FROM benchmark_profiles').all()
    const videos = this.db.prepare('SELECT profile,id,title,published,likes,metadata FROM benchmark_videos').all()
    const scores = {}
    for (const p of profiles) for (const s of scoreVideos(videos.filter(v => v.profile === p.id), { now, preset })) scores[p.id + ':' + s.id] = s
    return { overview: creatorOverview(profiles, videos, { now, preset }), scores, preset, tracks: this.standard().data.tracks }
  }
  markSeen(id) {
    if (!this.db.prepare('UPDATE benchmark_profiles SET seenAt=? WHERE id=?').run(this.now(), id).changes) throw Error('找不到这个对标博主')
  }
  setTrack(id, patch) {
    const tracks = this.standard().data.tracks
    if (patch.track1 && !tracks.includes(patch.track1)) throw Error('一级赛道需要从赛道体系里选')
    if (patch.relevance != null && !['', '高', '中', '低'].includes(patch.relevance)) throw Error('请选择有效的相关性')
    const conf = patch.trackConf == null ? null : Math.max(0, Math.min(1, Number(patch.trackConf)))
    const r = this.db.prepare(`UPDATE benchmark_profiles SET track1=coalesce(?,track1),track2=coalesce(?,track2),trackConf=coalesce(?,trackConf),trackBasis=coalesce(?,trackBasis),trackSource=coalesce(?,trackSource),trackPending=coalesce(?,trackPending),relevance=coalesce(?,relevance) WHERE id=?`)
      .run(patch.track1 ?? null, patch.track2 == null ? null : text(patch.track2, 20), conf, patch.trackBasis == null ? null : text(patch.trackBasis, 300), patch.trackSource ?? null, patch.trackPending == null ? null : Number(!!patch.trackPending), patch.relevance ?? null, id)
    if (!r.changes) throw Error('找不到这个对标博主')
  }
  addCandidate(card) {
    if (!PURPOSES[card.purpose]) throw Error('内容目的无效')
    if (!Array.isArray(card.quotes) || !card.quotes.length) throw Error('没有痛点原话，不出卡')
    const id = card.id || require('node:crypto').randomUUID(), now = this.now()
    this.db.prepare('INSERT INTO topic_candidates(id,day,status,purpose,data,standardVersion,created) VALUES(?,?,?,?,?,?,?)')
      .run(id, new Date(now).toISOString().slice(0, 10), 'today', card.purpose, JSON.stringify({ ...card, id }), this.standard().version, now)
    return id
  }
  candidates(status) {
    const rows = this.db.prepare('SELECT c.*, f.id feedbackId, f.reasons FROM topic_candidates c LEFT JOIN topic_feedback f ON f.id=(SELECT MAX(id) FROM topic_feedback WHERE candidate=c.id)' + (status ? ' WHERE c.status=?' : '') + ' ORDER BY c.created DESC').all(...(status ? [status] : []))
    const cards = rows.map(r => ({ ...JSON.parse(r.data), id:r.id, feedbackId:r.feedbackId, feedbackReasons:JSON.parse(r.reasons || '[]'), status: r.status, purpose: r.purpose, standardVersion: r.standardVersion, day: r.day, created: r.created }))
    return withNotes(this.db, this.now(), cards)
  }
  saveEvidence(id, patch) { return saveEvidence(this.db, id, patch) }
  usePrior(id, workRowId) { return usePrior(this.store, this.now(), id, workRowId) }
  opportunityPeers(profile, video) {
    return this.db.prepare(`SELECT v.title FROM benchmark_videos v JOIN benchmark_profiles p ON p.id=v.profile
      JOIN benchmark_profiles original ON original.id=? AND p.platform=original.platform
      WHERE NOT (v.profile=? AND v.id=?) AND v.title<>''
      ORDER BY (p.track1<>'' AND p.track1=original.track1) DESC, v.published DESC LIMIT 16`)
      .all(profile, profile, video).map(r=>r.title)
  }
  async assessOpportunity(id, request) {
    const row = this.db.prepare('SELECT purpose,data FROM topic_candidates WHERE id=?').get(id)
    if (!row) throw Error('找不到这张选题卡')
    const c = JSON.parse(row.data), e = c.evidence || {}, std = this.standard().data
    const ctx = { title:c.title, purpose:row.purpose, form:c.form, quotes:(c.quotes || []).map(q=>q[0]), why:c.why,
      work:{ title:e.work, mult:e.mult }, peerTitles:this.opportunityPeers(e.profile || '', e.video || ''),
      audience:std.audience, position:editorialContext(std.position) }
    const result = await request({system:OPPORTUNITY_PROMPT + ' 只返回含 x、y、why、next、short 的 JSON 对象。', prompt:JSON.stringify(ctx)})
    const value = cleanOpportunity(decodeJSON(result.text),row.purpose)
    if (!value) throw Error('模型返回的落点不完整，请重试')
    const written = this.db.prepare("UPDATE topic_candidates SET data=json_set(data,'$.opportunity',json(?)) WHERE id=? AND purpose=? AND data=?")
      .run(JSON.stringify(value),id,row.purpose,row.data)
    if (!written.changes) throw Error('选题已更新，请刷新后再判断')
    return value
  }
  setAdvice(id, next, accepted) {
    const row = this.db.prepare('SELECT purpose,data FROM topic_candidates WHERE id=?').get(id)
    if (!row) throw Error('找不到这张选题卡')
    const card = JSON.parse(row.data), advice = card.opportunity
    if (typeof accepted !== 'boolean' || !next || advice?.purpose !== row.purpose || advice.next !== next) {
      throw Error('下一步建议已更新，请刷新选题卡')
    }
    const update = accepted ? "json_set(data,'$.acceptedAdvice',?)" : "json_remove(data,'$.acceptedAdvice')"
    const args = accepted ? [next, id, row.data] : [id, row.data]
    if (!this.db.prepare('UPDATE topic_candidates SET data=' + update + ' WHERE id=? AND data=?').run(...args).changes) {
      throw Error('选题卡已更新，请刷新后重试')
    }
    return accepted ? next : null
  }
  feedbackFor(id) {
    const r = this.db.prepare('SELECT * FROM topic_feedback WHERE candidate=? ORDER BY id DESC LIMIT 1').get(id)
    return r && {decision:r.decision, reasons:JSON.parse(r.reasons), note:r.note, ai:JSON.parse(r.ai), mine:JSON.parse(r.mine), weights:JSON.parse(r.weights)}
  }
  today() {
    const s = this.standard().data
    // 制作模块可能尚未初始化。只读取在用的雷达 ID，不载入文案和资料画布。
    const poolIds = new Set(), poolWorks = new Set()
    if (this.db.prepare("SELECT 1 FROM sqlite_schema WHERE type='table' AND name='production_state'").get()) {
      const topics = this.db.prepare(`SELECT c.id AS radar,c.data ->> '$.evidence.profile' AS profile,c.data ->> '$.evidence.video' AS video
        FROM production_state p JOIN json_each(p.data, '$.topics') j
        JOIN topic_candidates c ON c.id=(j.value ->> '$.radar')
        WHERE p.id=1 AND NOT coalesce(j.value ->> '$.removed',0)`).all()
      for (const t of topics) {
        poolIds.add(t.radar)
        if(t.profile && t.video)poolWorks.add(JSON.stringify([t.profile,t.video]))
      }
    }
    return { ...pickDaily(this.candidates('today'), s.quota, s.weights, { now:this.now(), poolIds, poolWorks }), quota: s.quota, stage: s.stage }
  }
  // 训练期内，每个决定都要带三项（自由维度除外）人工分数。
  evaluate(candidateId, input) {
    const row = this.db.prepare('SELECT * FROM topic_candidates WHERE id=?').get(candidateId)
    if (!row) throw Error('找不到这张候选卡')
    if (!DECISIONS.includes(input?.decision)) throw Error('请选择采用、稍后或不要')
    const card = JSON.parse(row.data), std = this.standard()
    const mine = {}
    for (const k of Object.keys(card.scores || {})) {
      const v = input.scores?.[k]
      if (v == null) { if (std.data.training.required) throw Error('训练期需要给每一项打分'); continue }
      if (!LEVELS.includes(v)) throw Error('分数只能选很低、低、中、高、很高')
      mine[k] = v
    }
    const purpose = input.purpose && PURPOSES[input.purpose] ? input.purpose : row.purpose
    const weights = std.data.weights[purpose]
    return this.store.atomic(() => {
      this.db.prepare('INSERT INTO topic_feedback(candidate,decision,reasons,note,ai,mine,weights,standardVersion,at) VALUES(?,?,?,?,?,?,?,?,?)')
        .run(candidateId, input.decision, JSON.stringify(list(input.reasons, 8, 20)), text(input.note, 300), JSON.stringify(card.scores || {}), JSON.stringify(mine), JSON.stringify(weights), std.version, this.now())
      const status = { yes: 'adopted', later: 'later', no: 'rejected' }[input.decision]
      this.db.prepare("UPDATE topic_candidates SET status=?, data=CASE WHEN purpose<>? THEN json_remove(data,'$.opportunity','$.acceptedAdvice','$.usedPrior') ELSE data END, purpose=? WHERE id=?").run(status, purpose, purpose, candidateId)
      return { status, mine, ai: card.scores || {} }
    })
  }
  training() {
    const std = this.standard().data
    const rows = this.db.prepare('SELECT * FROM topic_feedback ORDER BY at DESC').all().map(r => ({ ...r, weights: JSON.parse(r.weights), reasons: JSON.parse(r.reasons) }))
    return { ...trainingStats(rows, { tolerance: std.training.graduate.tolerance }), graduate: std.training.graduate, recent: rows.slice(0, 50).map(r => ({ ...r, ai: JSON.parse(r.ai), mine: JSON.parse(r.mine) })) }
  }
  // AI 给博主打赛道：只返回建议，用户确认后再用 setTrack 保存。
  async suggestTracks(ids, request, { batch = 8 } = {}) {
    const std = this.standard().data, out = new Map(), ready = []
    for (const id of [...new Set(ids)].slice(0, 80)) {
      const p = this.db.prepare('SELECT * FROM benchmark_profiles WHERE id=?').get(String(id))
      if (!p) continue
      const titles = this.db.prepare('SELECT title FROM benchmark_videos WHERE profile=? ORDER BY published DESC LIMIT 12').all(p.id).map(r => r.title.slice(0, 60))
      if (!p.bio && !titles.length) out.set(p.id, { id: p.id, error: '还没有简介和作品，先读取一次主页' })
      else { out.set(p.id, null); ready.push({ id: p.id, name: p.name || '', bio: (p.bio || '').slice(0, 300), titles }) }
    }
    // 一次请求处理多位博主，减少等待。
    for (let i = 0; i < ready.length; i += batch) {
      const group = ready.slice(i, i + batch)
      let rows = []
      try {
        const r = await request({ system: TRACK_PROMPT, prompt: JSON.stringify({ tracks: std.tracks, audience: std.audience, creators: group }) })
        const j = decodeJSON(r.text)
        rows = Array.isArray(j) ? j : Array.isArray(j?.creators) ? j.creators : [j]
      } catch (e) { for (const g of group) out.set(g.id, { id: g.id, error: e.message }); continue }
      for (const g of group) {
        const j = rows.find(x => x && String(x.id) === g.id) || (group.length === 1 ? rows[0] : null)
        if (!j) out.set(g.id, { id: g.id, error: '模型没有返回这位博主的结果' })
        else if (!std.tracks.includes(j.track1)) out.set(g.id, { id: g.id, error: '模型给出的一级赛道「' + text(String(j.track1 || ''), 20) + '」不在赛道体系里' })
        else out.set(g.id, { id: g.id, track1: j.track1, track2: text(String(j.track2 || ''), 20), conf: Math.max(0, Math.min(1, Number(j.conf) || 0)), relevance: ['高', '中', '低'].includes(j.relevance) ? j.relevance : '', basis: text(String(j.basis || ''), 300) })
      }
    }
    return [...out.values()]
  }
  // ---------- 评论与候选卡 ----------
  saveComments(profile, video, rows) {
    const now = this.now()
    const put = this.db.prepare('INSERT INTO benchmark_comments(profile,video,commentId,text,likes,isQuestion,painMap,ignored,url,fetchedAt) VALUES(?,?,?,?,?,0,\'\',0,?,?) ON CONFLICT(profile,video,commentId) DO UPDATE SET text=excluded.text,likes=coalesce(excluded.likes,benchmark_comments.likes),url=excluded.url,fetchedAt=excluded.fetchedAt')
    return this.store.atomic(() => {
      let n = 0
      for (const r of rows.slice(0, 300)) {
        const t = text(String(r.text || ''), 600)
        if (!t || !r.id) continue
        put.run(profile, video, String(r.id).slice(0, 80), t, num(Number(r.likes)) ?? null, String(r.url || '').slice(0, 500), now)
        n++
      }
      return n
    })
  }
  async extractPains(profile, video, request) {
    const std = this.standard().data
    const rows = this.db.prepare('SELECT commentId,text,likes FROM benchmark_comments WHERE profile=? AND video=? ORDER BY coalesce(likes,0) DESC LIMIT 100').all(profile, video)
    if (!rows.length) throw Error('还没有评论，先读取或粘贴评论')
    const maps = std.painMap.length ? std.painMap : (std.anchors[0]?.nodes || [])
    const r = await request({ system: PAIN_PROMPT, prompt: JSON.stringify({ audience: std.audience, painMap: maps, comments: rows.map((c, i) => ({ i, text: c.text, likes: c.likes })) }) })
    const got = decodeJSON(r.text), picks = new Map()
    for (const x of Array.isArray(got) ? got : []) {
      const c = rows[Number(x?.i)]
      if (c) picks.set(c.commentId, { map: maps.includes(x.map) ? x.map : '未归类', question: !!x.question })
    }
    this.store.atomic(() => {
      const upd = this.db.prepare('UPDATE benchmark_comments SET painMap=?,isQuestion=?,ignored=? WHERE profile=? AND video=? AND commentId=?')
      for (const c of rows) { const p = picks.get(c.commentId); upd.run(p?.map || '', Number(!!p?.question), p ? 0 : 1, profile, video, c.commentId) }
    })
    return this.pains(profile, video)
  }
  pains(profile, video) {
    const rows = this.db.prepare('SELECT * FROM benchmark_comments WHERE profile=? AND video=? ORDER BY coalesce(likes,0) DESC').all(profile, video)
    const groups = new Map()
    for (const r of rows.filter(r => !r.ignored && r.painMap)) groups.set(r.painMap, [...(groups.get(r.painMap) || []), { id: r.commentId, text: r.text, likes: r.likes, question: !!r.isQuestion, url: r.url }])
    return { total: rows.length, ignored: rows.filter(r => r.ignored).length, groups: [...groups].map(([map, items]) => ({ map, items })) }
  }
  async generate(profile, video, commentIds, request) {
    const std = this.standard(), s = std.data
    const p = this.db.prepare('SELECT * FROM benchmark_profiles WHERE id=?').get(profile)
    const v = this.db.prepare('SELECT * FROM benchmark_videos WHERE profile=? AND id=?').get(profile, video)
    if (!p || !v) throw Error('找不到这条作品')
    const score = scoreVideos(this.db.prepare('SELECT profile,id,published,likes,metadata FROM benchmark_videos WHERE profile=?').all(profile), { now: this.now(), preset: s.preset }).find(x => x.id === video)
    const quotes = this.db.prepare('SELECT * FROM benchmark_comments WHERE profile=? AND video=? AND ignored=0').all(profile, video).filter(c => commentIds.includes(c.commentId))
    if (!quotes.length) throw Error('请至少选一条痛点原话')
    const ctx = { position:editorialContext(s.position), audience: s.audience, anchors: s.anchors, donot: s.donot, examples: this.examples(20).map(e => ({ title: e.title, decision: e.decision, reasons: e.reasons, note: e.note, ai: e.ai, mine: e.mine })), work: { title: v.title, mult: score?.mult, type: score?.type }, quotes: quotes.map(q => ({ id: q.commentId, text: q.text, likes: q.likes })) }
    const got = decodeJSON((await request({ system: CARD_PROMPT, prompt: JSON.stringify(ctx) })).text)
    const peerTitles = this.opportunityPeers(profile, video)
    const nodes = s.anchors.flatMap((a, i) => a.nodes.map(n => ({ n, label: (i ? '储备 · ' : '主推 · ') + a.name + ' · ' + n })))
    const created = [], out = []
    for (const c of (Array.isArray(got) ? got : []).slice(0, 3)) {
      const title = text(String(c?.title || ''), 80)
      const ids = new Set(Array.isArray(c?.quoteIds) ? c.quoteIds.map(String) : [])
      const cited = quotes.filter(q => ids.has(q.commentId))
      if (!title || !cited.length || !PURPOSES[c.purpose]) continue
      const hit = s.rules.donot ? s.donot.find(d => d && (title.includes(d) || d.includes(title))) : null
      const again = decodeJSON((await request({ system: SCORE_PROMPT + ' 同时返回 opportunity 对象，内含 x、y、why、next、short。' + OPPORTUNITY_PROMPT, prompt: JSON.stringify({ peerTitles, work:ctx.work, position:editorialContext(s.position), anchors: s.anchors, audience: s.audience, examples: ctx.examples, card: { title, purpose: c.purpose, node: c.node, relation: c.relation, form:c.form }, quotes: cited.map(q => q.text) }) })).text)
      const clamp = x => Math.max(0, Math.min(100, Math.round(Number(x) || 0)))
      const fit2 = [clamp(c.fit), clamp(again?.fit)], pain2 = [clamp(c.pain), clamp(again?.pain)]
      const node = nodes.find(x => x.n === c.node)
      const card = {
        title, purpose: c.purpose, node: node ? node.label : '不对应课纲节点',
        scores: { fit: Math.round((fit2[0] + fit2[1]) / 2), hot: hotScore(score?.mult) ?? 30, pain: Math.round((pain2[0] + pain2[1]) / 2) },
        twice: { fit: fit2, pain: pain2 },
        flag: Math.abs(fit2[0] - fit2[1]) > s.rules.splitFlag || Math.abs(pain2[0] - pain2[1]) > s.rules.splitFlag,
        evidence: { profile, video, work: v.title, by: (p.name || p.uid) + ' · ' + p.platform, url: v.url, mult: score?.mult ?? null, tier: score?.tier || null, type: score?.type || '', base: score?.base ?? null, published: v.published },
        quotes: cited.sort((a, b) => (b.likes || 0) - (a.likes || 0)).map(q => [q.text, q.likes, !!q.isQuestion, q.url]),
        why: [text(String(c.relation || ''), 120), text(String(c.evidence || ''), 120)].filter(Boolean),
        form: text(String(c.form || ''), 80),
        notes: { purpose: text(String(c.purposeNote || ''), 120), fit: text(String(c.fitNote || ''), 120), pain: text(String(c.painNote || ''), 120) },
        opportunity:cleanOpportunity(again?.opportunity,c.purpose),
        source: '对标博主'
      }
      if (hit) { const id = this.addCandidate(card); this.db.prepare("UPDATE topic_candidates SET status='out' WHERE id=?").run(id); out.push({ id, title, reason: '命中不做清单：' + hit }) }
      else created.push(this.addCandidate(card))
    }
    this.markDug(profile, video, 'ok', '', created.length)
    return { created, out }
  }
  funnel() {
    const now = this.now(), preset = this.standard().data.preset
    const videos = this.db.prepare('SELECT profile,id,published,likes,metadata FROM benchmark_videos').all()
    const profiles = [...new Set(videos.map(v => v.profile))]
    let hot = 0, potential = 0
    for (const p of profiles) for (const x of scoreVideos(videos.filter(v => v.profile === p), { now, preset })) {
      const v = videos.find(y => y.profile === p && y.id === x.id)
      if (v.published > now - 30 * DAY) { if (x.tier === 'hot') hot++; if (x.tier === 'potential') potential++ }
    }
    const c = this.db.prepare("SELECT count(*) n, sum(CASE WHEN ignored=0 AND painMap<>'' THEN 1 ELSE 0 END) pains, count(DISTINCT profile||':'||video) works FROM benchmark_comments").get()
    const cards = this.db.prepare("SELECT status,count(*) n FROM topic_candidates GROUP BY status").all()
    return { creators: profiles.length, recent: videos.filter(v => v.published > now - 7 * DAY).length, hot, potential, comments: c.n || 0, dug: c.works || 0, pains: c.pains || 0, cards: Object.fromEntries(cards.map(r => [r.status, r.n])) }
  }
  // 选题标准页上的数字：痛点地图每类近 30 天的条数、每个一级赛道有几位博主。
  standardStats() {
    const since = this.now() - 30 * DAY
    const pains = Object.fromEntries(this.db.prepare("SELECT painMap m,count(*) n FROM benchmark_comments WHERE ignored=0 AND painMap<>'' AND fetchedAt>=? GROUP BY painMap").all(since).map(r => [r.m, r.n]))
    let tracks = {}
    try { tracks = Object.fromEntries(this.db.prepare("SELECT track1 t,count(*) n FROM benchmark_profiles WHERE coalesce(track1,'')<>'' GROUP BY track1").all().map(r => [r.t, r.n])) } catch {}
    const fb = this.db.prepare('SELECT decision,count(*) n FROM topic_feedback GROUP BY decision').all()
    return { pains, tracks, feedback: Object.fromEntries(fb.map(r => [r.decision, r.n])) }
  }
  // 选题标准某一块的 AI 预判：只返回建议，界面里填进表单或给出「采纳 / 忽略」，保存后才生效。
  async suggestSection(section, form, request) {
    if (!AI_SECTIONS.includes(section)) throw Error('这一块不支持 AI 预判')
    const f = { ...defaultStandard(), ...(form && typeof form === 'object' ? form : {}) }
    const feedback = this.examples(40)
    if (section === 'examples') {
      const good = feedback.filter(x => x.decision === 'yes').map(x => x.title).slice(0, 12)
      const bad = feedback.filter(x => x.decision === 'no').map(x => x.title + (x.reasons.length ? '（' + x.reasons.join('、') + '）' : '')).slice(0, 12)
      if (!good.length && !bad.length) throw Error('还没有人工评价，先在选题雷达里评几张卡')
      return { examples: { good: [...new Set([...good, ...f.examples.good])].slice(0, 30), bad: [...new Set([...bad, ...f.examples.bad])].slice(0, 30) } }
    }
    if (section === 'donot' && !feedback.some(x => x.decision === 'no')) throw Error('还没有评价为「不要」的选题，暂时没有可提议的条目')
    if (section === 'competitor' && !f.competitors?.[0]?.nodes?.length) throw Error('先填竞品名称和它的课纲节点')
    const since = this.now() - 30 * DAY
    const quotes = this.db.prepare("SELECT text,likes,painMap FROM benchmark_comments WHERE ignored=0 AND painMap<>'' AND fetchedAt>=? ORDER BY coalesce(likes,0) DESC LIMIT 60").all(since)
    let creators = []
    try { creators = this.db.prepare('SELECT name,bio,track1,track2 FROM benchmark_profiles LIMIT 60').all().map(p => ({ name: p.name || '', bio: (p.bio || '').slice(0, 120), track1: p.track1 || '', track2: p.track2 || '' })) } catch {}
    const ctx = { position:editorialContext(f.position), audience: f.audience, anchors: f.anchors, painMap: f.painMap, competitor: f.competitors?.[0] || null, tracks: f.tracks, donot: f.donot, examples: f.examples, painQuotes: quotes, creators, feedback: feedback.map(x => ({ title: x.title, decision: x.decision, reasons: x.reasons, note: x.note })) }
    const r = await request({ system: STD_PROMPTS[section], prompt: JSON.stringify(ctx) })
    const got = decodeJSON(r.text)
    if (section === 'audience') { const a = text(got?.audience, 1000); if (!a) throw Error('AI 没有给出人群描述'); return { audience: a, basis: text(got?.basis, 300) } }
    if (section === 'painMap') { const m = list(got?.painMap, 20, 40); if (!m.length) throw Error('AI 没有给出痛点分类'); return { painMap: m, basis: text(got?.basis, 300) } }
    if (section === 'tracks') { const t = list(got?.tracks, 20, 20); if (!t.length) throw Error('AI 没有给出赛道'); return { tracks: t, basis: text(got?.basis, 300) } }
    if (section === 'competitor') { const m = cleanMap(got?.map); if (!m.length) throw Error('AI 没有给出对照'); return { map: m } }
    if (section === 'donot') return { suggest: (Array.isArray(got) ? got : []).map(x => ({ text: text(x?.text, 200), why: text(x?.why, 200) })).filter(x => x.text && !f.donot.includes(x.text)).slice(0, 6) }
    // anchors
    const n = f.anchors.length
    return { recs: (Array.isArray(got) ? got : []).slice(0, 5).map(x => x?.kind === 'anchor'
      ? { kind: 'anchor', name: text(x.name, 60), nodes: list(x.nodes, 40, 60), why: text(x.why, 300) }
      : { kind: 'node', anchor: Math.max(0, Math.min(n - 1, Number(x?.anchor) || 0)), node: text(x?.node, 60), why: text(x?.why, 300) })
      .filter(x => x.why && (x.kind === 'anchor' ? x.name && x.nodes.length : x.node && n)) }
  }
  // 自动挖评论：记录每条作品挖过没有、结果如何，避免重复挖。
  markDug(profile, video, status, error = '', cards = 0, source = '') {
    this.db.prepare(`INSERT INTO topic_dig(profile,video,status,error,cards,tries,source,at) VALUES(?,?,?,?,?,1,?,?)
      ON CONFLICT(profile,video) DO UPDATE SET status=excluded.status,error=excluded.error,cards=excluded.cards,tries=CASE WHEN excluded.status='error' THEN topic_dig.tries+1 ELSE topic_dig.tries END,source=CASE WHEN excluded.source<>'' THEN excluded.source ELSE topic_dig.source END,at=excluded.at`)
      .run(profile, video, status, String(error).slice(0, 300), cards, source, this.now())
  }
  // 待挖的作品：抖音、小红书上近 N 天的爆款和潜力作品，没挖过的；失败的最多再试一次。爆款优先，倍数高的优先。
  digQueue({ limit = 6, days = 30 } = {}) {
    const now = this.now(), preset = this.standard().data.preset
    const profiles = this.db.prepare("SELECT id,name,uid,platform FROM benchmark_profiles WHERE platform IN ('douyin','xhs')").all()
    const videos = this.db.prepare('SELECT profile,id,title,published,likes,metadata FROM benchmark_videos').all()
    const dug = new Map(this.db.prepare('SELECT profile,video,status,tries FROM topic_dig').all().map(r => [r.profile + ':' + r.video, r]))
    const out = []
    for (const p of profiles) {
      const vs = videos.filter(v => v.profile === p.id)
      for (const x of scoreVideos(vs, { now, preset })) {
        if (!['hot', 'potential'].includes(x.tier)) continue
        const v = vs.find(y => y.id === x.id)
        if (v.published && v.published < now - days * DAY) continue
        const d = dug.get(p.id + ':' + x.id)
        if (d && (d.status !== 'error' || d.tries >= 2)) continue
        out.push({ profile: p.id, video: x.id, title: v.title, by: p.name || p.uid, tier: x.tier, mult: x.mult })
      }
    }
    return out.sort((a, b) => (a.tier === 'hot' ? 0 : 1) - (b.tier === 'hot' ? 0 : 1) || (b.mult || 0) - (a.mult || 0)).slice(0, limit)
  }
  // 一条作品走完整流程：读评论 → AI 挑痛点原话 → 用点赞最高的 15 条出候选卡。
  async digOne(item, { readComments, request, source = 'auto' }) {
    const { profile, video } = item
    try {
      let have = this.db.prepare('SELECT count(*) n FROM benchmark_comments WHERE profile=? AND video=?').get(profile, video).n
      if (!have) have = this.saveComments(profile, video, await readComments(profile, video))
      if (!have) { this.markDug(profile, video, 'error', '平台没有返回评论', 0, source); return { status: 'error', error: '平台没有返回评论' } }
      const pains = await this.extractPains(profile, video, request)
      const ids = pains.groups.flatMap(g => g.items).sort((a, b) => (b.likes || 0) - (a.likes || 0)).slice(0, 15).map(x => x.id)
      if (!ids.length) { this.markDug(profile, video, 'none', '评论里没有挑出痛点原话', 0, source); return { status: 'none', comments: pains.total } }
      const r = await this.generate(profile, video, ids, request)
      this.markDug(profile, video, 'ok', '', r.created.length, source)
      return { status: 'ok', comments: pains.total, pains: ids.length, cards: r.created.length, out: r.out.length }
    } catch (e) {
      this.markDug(profile, video, 'error', e.message, 0, source)
      return { status: 'error', error: e.message }
    }
  }
  digLog(limit = 30) {
    return this.db.prepare(`SELECT d.*, v.title, p.name, p.uid FROM topic_dig d LEFT JOIN benchmark_videos v ON v.profile=d.profile AND v.id=d.video LEFT JOIN benchmark_profiles p ON p.id=d.profile ORDER BY d.at DESC LIMIT ?`).all(limit)
      .map(r => ({ profile: r.profile, video: r.video, title: r.title || '', by: r.name || r.uid || '', status: r.status, error: r.error, cards: r.cards, tries: r.tries, source: r.source, at: r.at }))
  }
  kv(k, v) {
    if (v === undefined) return this.db.prepare('SELECT v FROM topic_kv WHERE k=?').get(k)?.v ?? null
    this.db.prepare('INSERT INTO topic_kv(k,v) VALUES(?,?) ON CONFLICT(k) DO UPDATE SET v=excluded.v').run(k, String(v))
  }
  // 最近的人工评价，作为打分样例带进提示词。
  examples(limit = 30) {
    return this.db.prepare(`SELECT f.decision,f.reasons,f.note,f.ai,f.mine,c.data FROM topic_feedback f JOIN topic_candidates c ON c.id=f.candidate ORDER BY f.at DESC LIMIT ?`).all(limit)
      .map(r => ({ title: JSON.parse(r.data).title, decision: r.decision, reasons: JSON.parse(r.reasons), note: r.note, ai: JSON.parse(r.ai), mine: JSON.parse(r.mine) }))
  }
}

function parsePasted(raw) {
  const lines = String(raw || '').split(/\r?\n/).map(l => l.trim()).filter(Boolean).slice(0, 300)
  return lines.map((l, i) => {
    const m = l.match(/^(.*?)[\s\t]*(?:♡|❤|赞|👍)?\s*(\d{1,7})\s*(?:赞)?$/u)
    const t = m && m[1].trim() ? m[1].trim() : l
    return { id: 'paste-' + require('node:crypto').createHash('sha1').update(t).digest('hex').slice(0, 12), text: t, likes: m && m[1].trim() ? Number(m[2]) : null, url: '' }
  })
}

function registerTopicRadar(invoke, store, models, benchmark, {offline=false}={}) {
  const radar = new TopicRadar(store)
  const provider = task => {
    let prefs = {}
    try { prefs = JSON.parse(store.db.prepare('SELECT data FROM production_preferences WHERE id=1').get()?.data || '{}') } catch {}
    return prefs.routes?.[task] || prefs.production || models().data.active
  }
  invoke('radar-standard-validate', data => cleanStandard(data))
  invoke('radar-position-review', input => reviewPosition(input, models, provider(input?.section === 'account' ? 'profileVisual' : 'positionReview'), decodeJSON))
  invoke('radar-track-suggest', ids => radar.suggestTracks(Array.isArray(ids) ? ids : [], args => models().request({ ...args, id: provider('tags') })))
  invoke('radar-standard', () => ({ ...radar.standard(), history: radar.history(), stats: radar.standardStats(), presets: PRESETS, purposes: PURPOSES, stages: STAGES }))
  invoke('radar-standard-save', (data, confirm) => radar.saveStandard(data, { confirm: confirm === true }))
  invoke('radar-creators', () => radar.creators())
  invoke('radar-creator-seen', id => radar.markSeen(String(id)))
  invoke('radar-track', (id, patch) => radar.setTrack(String(id), patch && typeof patch === 'object' ? patch : {}))
  invoke('radar-track-batch', rows => {
    if(!Array.isArray(rows)||!rows.length||rows.length>80)throw Error('请选择有效的博主批次')
    return store.atomic(()=>{for(const row of rows)radar.setTrack(String(row.id),row.patch)})
  })
  invoke('radar-covers', () => {
    const rows = store.db.prepare(`SELECT id,image FROM pictures WHERE id IN (
      SELECT 'production-cover:' || json_extract(data,'$.evidence.profile') || ':' || json_extract(data,'$.evidence.video')
      FROM topic_candidates
    )`).all()
    return Object.fromEntries(rows.map(row => [row.id, row.image]))
  })
  invoke('radar-today', () => radar.today())
  invoke('radar-pool-cards', ids => {
    if(!Array.isArray(ids)) throw Error('请指定选题')
    const pool=new Set(ids)
    return radar.candidates().filter(c=>pool.has(c.id))
  })
  invoke('radar-candidates', status => radar.candidates(['today', 'later', 'adopted', 'rejected', 'out'].includes(status) ? status : 'today'))
  invoke('radar-evaluate', (id, input) => radar.evaluate(String(id), input))
  invoke('radar-training', () => radar.training())
  invoke('radar-feedback-for', id => radar.feedbackFor(String(id)))
  invoke('radar-advice', (id, next, accepted) => radar.setAdvice(String(id), next, accepted))
  invoke('radar-evidence', (id, patch) => radar.saveEvidence(String(id), patch))
  invoke('radar-use-prior', (id, workRowId) => radar.usePrior(String(id), workRowId))
  invoke('radar-opportunity', id => radar.assessOpportunity(String(id), ai('analyse')))
  invoke('radar-funnel', () => radar.funnel())
  invoke('radar-pains', (profile, video) => radar.pains(String(profile), String(video)))
  const ai = task => args => models().request({ ...args, id: provider(task) })
  invoke('radar-dig', async (profile, video) => {
    profile = String(profile); video = String(video)
    let fetched = 0, error = ''
    try {
      const rows = await benchmark.readComments(profile, video)
      fetched = radar.saveComments(profile, video, rows)
      if (!fetched) error = '平台没有返回可读的评论'
    } catch (e) { error = e.message }
    if (!fetched) {
      const have = store.db.prepare('SELECT count(*) n FROM benchmark_comments WHERE profile=? AND video=?').get(profile, video).n
      if (!have) return { error: error + '。可以把评论粘贴进来，每行一条。', needPaste: true }
    }
    return { fetched, ...(await radar.extractPains(profile, video, ai('analyse'))) }
  })
  invoke('radar-dig-paste', async (profile, video, raw) => {
    const n = radar.saveComments(String(profile), String(video), parsePasted(raw))
    if (!n) throw Error('没有读到评论内容')
    return { fetched: n, ...(await radar.extractPains(String(profile), String(video), ai('analyse'))) }
  })
  // 自动挖评论：每天跑一次（打开发条 3 分钟后检查，之后每小时检查），也可以在选题雷达里手动「现在挖一遍」。
  const auto = { running: false, total: 0, done: 0, cards: 0, current: '', error: '', results: [], source: '', startedAt: null, finishedAt: null }
  const loginError = m => /登录|验证|关闭了评论|没有读到评论/.test(m || '')
  function runAuto(source) {
    if (auto.running) return autoState()
    const std = radar.standard().data
    let hasModel = true
    try { hasModel = !!provider('analyse') } catch { hasModel = false }
    const queue = radar.digQueue({ limit: std.rules?.autoLimit || 6 })
    Object.assign(auto, { running: true, total: queue.length, done: 0, cards: 0, current: '', error: '', results: [], source, startedAt: Date.now(), finishedAt: null })
    if (!hasModel) { Object.assign(auto, { running: false, error: '还没有设置大模型，先到「设置 · 制作」里选一个', finishedAt: Date.now() }); return autoState() }
    ;(async () => {
      let blocked = 0
      try {
        for (const item of queue) {
          auto.current = item.title + ' · ' + item.by
          const r = await radar.digOne(item, { readComments: (p, v) => benchmark.readComments(p, v), request: ai('analyse'), source })
          auto.done++; auto.cards += r.cards || 0; auto.results.push({ ...item, ...r })
          blocked = r.status === 'error' && loginError(r.error) ? blocked + 1 : 0
          if (blocked >= 2) { auto.error = '平台连续两次没给评论，可能需要在博主主页登录或完成验证，先停下了'; break }
          await new Promise(res => setTimeout(res, 3000))
        }
      } catch (e) { auto.error = e.message }
      finally { auto.running = false; auto.current = ''; auto.finishedAt = Date.now(); radar.kv('autoLast', auto.finishedAt) }
    })()
    return autoState()
  }
  function autoState() {
    const std = radar.standard().data
    return { ...auto, results: auto.results.slice(-20), enabled: std.rules?.autoDig !== false, limit: std.rules?.autoLimit || 6, waiting: radar.digQueue({ limit: 200 }).length, last: Number(radar.kv('autoLast')) || null, log: radar.digLog(30) }
  }
  function autoCheck() {
    try {
      const std = radar.standard().data, last = Number(radar.kv('autoLast')) || 0
      if (std.rules?.autoDig !== false && Date.now() - last > 20 * 3600000 && radar.digQueue({ limit: 1 }).length) runAuto('auto')
    } catch {}
  }
  if(!offline){
    setTimeout(autoCheck, 3 * 60000).unref?.()
    setInterval(autoCheck, 3600000).unref?.()
  }
  invoke('radar-auto-run', () => runAuto('manual'))
  invoke('radar-auto-state', () => offline ? {...autoState(),enabled:false,offline:true} : autoState())
  invoke('radar-std-suggest', (section, form) => radar.suggestSection(String(section), form, ai('analyse')))
  invoke('radar-generate', (profile, video, ids) => radar.generate(String(profile), String(video), Array.isArray(ids) ? ids.map(String) : [], ai('analyse')))
  return radar
}

module.exports = { parsePasted, TopicRadar, registerTopicRadar, scoreVideos, creatorOverview, hotScore, totalScore, pickDaily, cleanStandard, defaultStandard, trainingStats, interaction, median, PRESETS, PURPOSES, STAGES, TRACKS }
