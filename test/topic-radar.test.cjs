const test = require('node:test')
const assert = require('node:assert/strict')
const { Store } = require('../src/store.cjs')
const { Benchmarks } = require('../src/benchmarks.cjs')
const { TopicRadar, scoreVideos, creatorOverview, hotScore, totalScore, pickDaily, cleanStandard, defaultStandard, trainingStats } = require('../src/topic-radar.cjs')

const H = 3600000, NOW = Date.UTC(2026, 10, 28, 12)
const vid = (id, hoursAgo, likes, meta = {}) => ({ profile: 'p', id, title: '作品' + id, published: NOW - hoursAgo * H, likes, metadata: JSON.stringify(meta) })

test('爆款倍数跟博主自己的中位数比，观察期和样本不足不判定', () => {
  const rows = [vid('new', 10, 50000), vid('hot', 72, 30000), ...Array.from({ length: 8 }, (_, i) => vid('n' + i, 100 + i * 24, 10000))]
  const s = Object.fromEntries(scoreVideos(rows, { now: NOW }).map(x => [x.id, x]))
  assert.equal(s.new.tier, 'watch')
  assert.equal(s.new.mult, null)
  assert.equal(s.hot.mult, 3)
  assert.equal(s.hot.tier, 'hot')
  assert.equal(s.n0.tier, null)
  assert.equal(scoreVideos(rows, { now: NOW, preset: 'strict' }).find(x => x.id === 'hot').tier, 'potential')
  const few = scoreVideos([vid('a', 100, 10), vid('b', 120, 20)], { now: NOW })
  assert.ok(few.every(x => x.mult == null && x.insufficient))
  assert.equal(scoreVideos([vid('x', 100, 1000, { comments: 100 })], { now: NOW, minBaseline: 1 })[0].type, '讨论型')
  assert.equal(scoreVideos([vid('y', 100, 1000, { collects: 500 })], { now: NOW, minBaseline: 1 })[0].type, '干货型')
  assert.equal(scoreVideos([vid('z', 100, null)], { now: NOW, minBaseline: 1 })[0].mult, null)
})

test('博主按最近发布排序，分组，新作品只算上次查看之后发布的', () => {
  const profiles = [{ id: 'a', seenAt: NOW - 5 * H }, { id: 'b', seenAt: NOW - 1000 * H }, { id: 'c', seenAt: null }]
  const videos = [
    { profile: 'a', id: '1', published: NOW - 2 * H, likes: 1 }, { profile: 'a', id: '2', published: NOW - 30 * H, likes: 1 },
    { profile: 'b', id: '3', published: NOW - 900 * H, likes: 1 }, { profile: 'c', id: '4', published: NOW - 50 * H, likes: 1 }
  ]
  const o = creatorOverview(profiles, videos, { now: NOW })
  assert.deepEqual(o.map(x => x.id), ['a', 'c', 'b'])
  assert.equal(o[0].group, '今天更新')
  assert.equal(o[0].newCount, 1)
  assert.equal(o[1].newCount, 0)
  assert.equal(o[2].group, '超过 30 天没更新')
})

test('爆款证据分、按内容目的加权、按配比挑卡', () => {
  assert.equal(hotScore(1.5), 50)
  assert.equal(hotScore(3), 80)
  assert.equal(hotScore(8), 95)
  assert.equal(hotScore(null), null)
  const card = (id, purpose, fit, hot, pain) => ({ id, purpose, scores: { fit, hot, pain } })
  assert.equal(totalScore(card('x', 'grow', 92, 88, 90)), 89)
  assert.equal(totalScore(card('x', 'conv', 88, 70, 76)), 83)
  const cards = [card('a', 'grow', 92, 88, 90), card('b', 'grow', 35, 92, 64), card('c', 'grow', 72, 66, 70), card('d', 'grow', 50, 60, 40), card('e', 'long', 90, 84, 82), card('f', 'conv', 88, 70, 76)]
  const r = pickDaily(cards, { grow: 3, long: 2, conv: 0 })
  assert.deepEqual(r.grow.map(c => c.id), ['a', 'b', 'c'])
  assert.deepEqual(r.long.map(c => c.id), ['e'])
  assert.deepEqual(r.bench.map(c => c.id), ['f', 'd'])
})

test('雷达按本地自然日选近 7 天新题，历史、零配额与已入池题只进候补，不改原记录', () => {
  const s = new Store(':memory:')
  try {
    let now = new Date(2026, 10, 5, 23, 30).getTime()
    const radar = new TopicRadar(s, () => now)
    const add = (id, purpose, value) => radar.addCandidate({ id, purpose, scores: { fit: value }, quotes: [['原话', 1], [' 原话 ', 2], ['另一个问题', 0]] })
    add('in-pool', 'grow', 99)
    add('undone', 'grow', 76)
    add('conv', 'conv', 91)
    const current = now
    now = new Date(2026, 9, 30).getTime()
    add('recent', 'grow', 70)
    now--
    add('older', 'grow', 100)
    now = current
    s.db.exec('CREATE TABLE production_state(id INTEGER PRIMARY KEY, revision INTEGER, data TEXT)')
    s.db.prepare('INSERT INTO production_state VALUES (1,0,?)').run(JSON.stringify({ topics: [{ radar: 'in-pool' }, { radar: 'undone', removed: true }] }))
    const before = s.db.prepare('SELECT total_changes() changesCount').get()
    const { grow, conv, bench } = radar.today()
    assert.deepEqual(grow.map(c => [c.id, c.freshness, c.sourceCount]), [['undone', 'today', 2], ['recent', 'recent', 2]])
    assert.equal(grow[0].created, current)
    assert.equal(conv.length, 0)
    assert.deepEqual(bench.map(c => [c.id, c.selectionReason]), [['older', '超过 7 天'], ['in-pool', '已入选题池'], ['conv', '本期未分配名额']])
    assert.equal(bench[0].freshness, 'older')
    assert.deepEqual(s.db.prepare('SELECT total_changes() changesCount').get(), before)
    s.db.exec("UPDATE production_state SET data='{}'")
    assert.equal(radar.today().grow[0].id, 'in-pool')
  } finally { s.db.close() }
})

test('雷达跨目的按原作去重，先选不同博主，再补同作者其他原作，所有角度可查', () => {
  const s = new Store(':memory:')
  try {
    const radar = new TopicRadar(s, () => NOW)
    radar.saveStandard({ ...defaultStandard(), quota: { grow: 3, long: 1, conv: 0 } })
    const add = (id, purpose, profile, video, score) => radar.addCandidate({ id, purpose, scores: { fit: score }, quotes: [['问题', 1]], evidence: { profile, video } })
    add('a1', 'grow', 'a', '1', 99)
    add('a1-alt', 'long', 'a', '1', 98)
    add('a2', 'grow', 'a', '2', 95)
    add('a3', 'grow', 'a', '3', 94)
    add('b1', 'grow', 'b', '1', 84)
    add('c1', 'long', 'c', '1', 79)
    const { grow, long, bench } = radar.today()
    assert.deepEqual(grow.map(c => c.id), ['a1', 'b1', 'a2'])
    assert.deepEqual(long.map(c => c.id), ['c1'])
    assert.deepEqual(bench.map(c => [c.id, c.selectionReason]), [['a1-alt', '同一原作已推荐'], ['a3', '本组名额已满']])
    radar.saveStandard(defaultStandard())
    s.db.exec('CREATE TABLE production_state(id INTEGER PRIMARY KEY, revision INTEGER, data TEXT)')
    s.db.prepare('INSERT INTO production_state VALUES (1,0,?)').run(JSON.stringify({topics:[{radar:'a1'}]}))
    s.db.prepare("UPDATE topic_candidates SET status='adopted' WHERE id='a1'").run()
    assert.equal(radar.today().bench.find(c=>c.id==='a1-alt').selectionReason,'同一原作已有选题')
    s.db.exec("UPDATE production_state SET data='{}'")
    assert.equal(radar.today().long[0].id,'a1-alt')
  } finally { s.db.close() }
})

test('跨目的释放稀缺原作，连换三组仍按原分数和配额，不能重复推荐同一原作', () => {
  const card = (profile, purpose, fit, video = '1') => ({ id: profile + purpose, purpose, scores: { fit }, evidence: { profile, video } })
  const cards = [card('a','grow',99), card('a','long',98), card('b','grow',95)]
  const two = pickDaily(cards, { grow: 1, long: 1, conv: 0 })
  assert.equal(two.grow[0].id, 'bgrow')
  assert.equal(two.long[0].id, 'along')
  assert.deepEqual(two.bench.map(c => c.id), ['agrow'])
  const three = pickDaily([cards[0], cards[1], card('b','long',95), card('b','conv',92), card('c','grow',90)], { grow: 1, long: 1, conv: 1 })
  assert.deepEqual([three.grow[0].id, three.long[0].id, three.conv[0].id], ['cgrow', 'along', 'bconv'])
  const single = pickDaily([cards[0], cards[1], card('a','grow',81,'2')], { grow: 1, long: 1, conv: 0 })
  assert.deepEqual([single.grow[0].total, single.long[0].total], [81, 98])
})

test('雷达补证据能部分保存、清空、刷新恢复，不要求入池或改变人工判断', () => {
  const s = new Store(':memory:')
  try {
    const api = {}
    const radar = require('../src/topic-radar.cjs').registerTopicRadar((name, fn) => { api[name] = fn }, s)
    const id = radar.addCandidate({ title:'重试耗时', purpose:'grow', quotes:[['要多久？']] })
    const initial = { test:'', material:'' }
    assert.deepEqual(radar.today().grow[0].evidenceNotes, initial)
    assert.deepEqual(api['radar-evidence'](id, { test:'  90 秒  ' }), { ...initial, test:'90 秒' })
    const notes = { test:'90 秒', material:'https://example.org/abc' }
    assert.deepEqual(api['radar-evidence'](id, { material:notes.material }), notes)
    const restored = new TopicRadar(s)
    const card = restored.candidates('today')[0]
    assert.equal(card.feedbackId, null)
    assert.deepEqual(card.evidenceNotes, notes)
    assert.equal(card.usedPrior, null)
    assert.throws(() => api['radar-use-prior'](id, 'not-available'), /行动/)
    assert.throws(() => api['radar-evidence'](id, { test:'x'.repeat(2001) }), /2000/)
    assert.throws(() => api['radar-evidence'](id, { test:'替换', status:'adopted' }), /实测/)
    assert.deepEqual(restored.saveEvidence(id, { material:'' }), { ...notes, material:'' })
    assert.deepEqual(restored.saveEvidence(id, { test:'' }), initial)
  } finally { s.db.close() }
})

test('仅采用关联已发表作品的已确认行动，解除、改写、换目的后不沿用旧行动', () => {
  const s = new Store(':memory:')
  try {
    const { db } = s, { next } = require('./radar-fixture.cjs')(s)
    const api = {}
    const radar = require('../src/topic-radar.cjs').registerTopicRadar((name, fn) => { api[name] = fn }, s)
    const use = (id, work = 'work-a') => api['radar-use-prior'](id, work)
    const key = JSON.stringify(['douyin','a','007'])
    const linked = JSON.stringify({ topics:[{ id:'pool-1', radar:'topic', publishedKey:key }], publications:[{ key, sources:[{id:'pool-1'}] }] })
    db.exec('CREATE TABLE production_state(id INTEGER PRIMARY KEY,revision INTEGER,data TEXT)')
    db.prepare('INSERT INTO production_state VALUES(1,0,?)').run(linked)
    const expected = { workRowId:'work-a', text:next }
    assert.throws(() => use('topic'), /不符/)
    assert.throws(() => use('stale'), /不符/)
    assert.throws(() => use('echo', { text:'伪造' }), /有效作品/)
    assert.deepEqual(use('echo'), expected) // 同一原作，目的不同
    assert.deepEqual(use('later'), expected) // 不同原作，同目的、同课纲
    const later = () => radar.candidates('later')[0]
    assert.deepEqual(new TopicRadar(s).today().bench.find(c => c.id === 'echo').usedPrior, expected)
    assert.deepEqual(later().usedPrior, expected)
    db.exec('UPDATE content_reviews SET revision=revision+1')
    assert.deepEqual(later().usedPrior,expected,'新报告不能让已采用的本人行动消失')
    db.exec('UPDATE content_reviews SET actionRevision=actionRevision+1')
    assert.equal(later().usedPrior,null,'撤销再确认同文也须重新决定')
    assert.deepEqual(use('later'),expected)
    assert.equal(use('echo',''), null)
    assert.equal(radar.today().bench.find(c => c.id === 'echo').usedPrior, null)
    db.exec("UPDATE production_state SET data='{}'")
    assert.equal(later().usedPrior, null)
    assert.throws(() => use('later'), /不符/)
    const relinked=JSON.parse(linked)
    relinked.publications[0].linkId='another-confirmation'
    db.prepare('UPDATE production_state SET data=?').run(JSON.stringify(relinked))
    assert.equal(later().usedPrior,null,'解除再绑定不应代替本人重新采用')
    assert.deepEqual(use('later'),expected)
    db.exec("UPDATE native_works SET status='草稿'")
    assert.throws(() => use('later'), /不符/)
    db.exec("UPDATE native_works SET status='已发布'; UPDATE content_reviews SET confirmed=0")
    assert.equal(later().usedPrior, null)
    assert.throws(() => use('later'), /不符/)
    db.exec("UPDATE content_reviews SET confirmed=1,next='重新实测'")
    assert.equal(later().usedPrior, null)
    assert.equal(use('later').text, '重新实测')
    radar.evaluate('later', { decision:'later', purpose:'grow', scores:{ fit:70, pain:70, hot:70 } })
    assert.equal(later().usedPrior, null)
    assert.throws(() => use('later'), /不符/)
  } finally { s.db.close() }
})

test('选题标准：权重合计必须 100，自定义维度要有说明，阶段与档位受限', () => {
  const d = defaultStandard()
  assert.equal(cleanStandard(d).weights.grow.hot, 50)
  assert.throws(() => cleanStandard({ ...d, weights: { ...d.weights, grow: { fit: 50, hot: 50, pain: 30 } } }), /100/)
  assert.throws(() => cleanStandard({ ...d, stage: 'whatever' }), /阶段/)
  assert.throws(() => cleanStandard({ ...d, customDims: [{ key: 'c1', name: '时效性', how: '' }] }), /说明/)
  const custom = cleanStandard({ ...d, customDims: [{ key: 'c1', name: '时效性', how: '现在讲是否正当时' }], weights: { ...d.weights, grow: { fit: 20, hot: 40, pain: 30, c1: 10 } } })
  assert.equal(custom.weights.grow.c1, 10)
  assert.equal(custom.weights.long.c1, 0)
  assert.equal(cleanStandard({ ...d, stage: 'verify', quota: undefined }).quota.conv, 2)
  assert.equal(cleanStandard({ ...d, rules: { needQuote: false } }).rules.needQuote, true)
})

test('标准按版本保存；候选卡没有原话不出卡；人工评价必须打齐分并进入统计', () => {
  const s = new Store(':memory:')
  try {
    const bench = new Benchmarks(s), radar = new TopicRadar(s, () => NOW)
    assert.equal(radar.standard().version, 0)
    const v1 = radar.saveStandard(defaultStandard())
    const v2 = radar.saveStandard({ ...defaultStandard(), stage: 'verify', quota: undefined }, { confirm: true })
    assert.equal(v2.version, v1.version + 1)
    assert.equal(radar.standard().data.quota.conv, 2)
    assert.equal(radar.history().length, 2)
    assert.throws(() => radar.addCandidate({ purpose: 'grow', quotes: [], scores: {} }), /原话/)
    const id = radar.addCandidate({ title: '手机录音有风声', purpose: 'grow', quotes: [['人声听不清', 412]], scores: { fit: 92, hot: 88, pain: 90 } })
    assert.equal(radar.today().grow.length, 1)
    assert.throws(() => radar.evaluate(id, { decision: 'no', scores: { fit: 30 } }), /每一项/)
    assert.throws(() => radar.evaluate(id, { decision: 'no', scores: { fit: 33, hot: 70, pain: 30 } }), /很低/)
    const r = radar.evaluate(id, { decision: 'no', scores: { fit: 30, hot: 90, pain: 30 }, reasons: ['太泛'], note: '评论在比价' })
    assert.equal(r.status, 'rejected')
    assert.equal(radar.today().grow.length, 0)
    const t = radar.training()
    assert.equal(t.count, 1)
    assert.equal(t.deviation.fit, -62)
    assert.equal(t.rate, 0)
    assert.equal(radar.examples()[0].reasons[0], '太泛')
    const pid = bench.add('https://douyin.com/user/sample')
    radar.creators()
    assert.ok(bench.profile(pid).seenAt)
    assert.throws(() => radar.setTrack(pid, { track1: '不存在的赛道' }), /赛道体系/)
    radar.setTrack(pid, { track1: 'AI 工具', track2: '剪辑工具上手', trackConf: 0.58, trackPending: true, relevance: '高' })
    assert.equal(bench.profile(pid).track1, 'AI 工具')
    assert.equal(bench.profile(pid).trackPending, 1)
  } finally { s.db.close() }
})

test('一致率按总分差计算', () => {
  const w = { fit: 40, hot: 30, pain: 30 }, at = NOW
  const t = trainingStats([{ ai: { fit: 80, hot: 80, pain: 80 }, mine: { fit: 70, hot: 90, pain: 70 }, weights: w, at }, { ai: { fit: 80, hot: 80, pain: 80 }, mine: { fit: 10, hot: 50, pain: 30 }, weights: w, at }])
  assert.equal(t.rate, 50)
  assert.equal(t.byDay.length, 1)
})

test('AI 赛道建议按批请求，只能落在赛道体系里，失败的博主单独报错', async () => {
  const s = new Store(':memory:')
  try {
    const bench = new Benchmarks(s), radar = new TopicRadar(s, () => NOW)
    const a = bench.add('https://douyin.com/user/aaa'), b = bench.add('https://douyin.com/user/bbb'), c = bench.add('https://douyin.com/user/ccc'), d = bench.add('https://douyin.com/user/ddd')
    s.db.prepare("UPDATE benchmark_profiles SET bio=? WHERE id IN (?,?,?)").run('AI 剪辑工具教程', a, b, d)
    const calls = []
    const out = await radar.suggestTracks([a, b, c, d, a], async args => {
      calls.push(JSON.parse(args.prompt).creators.map(x => x.id))
      return { text: '结果如下：[{"id":"' + a + '","track1":"AI 工具","track2":"剪辑工具上手","conf":0.9,"relevance":"高","basis":"简介写AI 剪辑工具教程"},{"id":"' + b + '","track1":"美食","conf":0.9}]' }
    })
    assert.deepEqual(calls, [[a, b, d]])
    const byId = Object.fromEntries(out.map(x => [x.id, x]))
    assert.equal(out.length, 4)
    assert.equal(byId[a].track1, 'AI 工具')
    assert.equal(byId[a].relevance, '高')
    assert.match(byId[b].error, /不在赛道体系/)
    assert.match(byId[c].error, /读取/)
    assert.match(byId[d].error, /没有返回/)
    assert.equal(bench.profile(a).track1, '')
    const split = []
    await radar.suggestTracks([a, b, d], async args => { split.push(JSON.parse(args.prompt).creators.length); return { text: '[]' } }, { batch: 2 })
    assert.deepEqual(split, [2, 1])
  } finally { s.db.close() }
})

test('粘贴评论按行拆分，行尾数字当点赞数', () => {
  const { parsePasted } = require('../src/topic-radar.cjs')
  const r = parsePasted('录了三次，风声还是盖过了人声 412\n\n手机自带麦克风够用吗 ♡ 268\n2025 年还能用吗')
  assert.equal(r.length, 3)
  assert.equal(r[0].text, '录了三次，风声还是盖过了人声')
  assert.equal(r[0].likes, 412)
  assert.equal(r[1].likes, 268)
  assert.equal(r[2].text, '2025 年还能用吗')
  assert.equal(r[2].likes, null)
  assert.equal(parsePasted('同一句')[0].id, parsePasted('同一句 99')[0].id)
})

test('抽痛点只认编号、不改原文；生成候选卡校验原话、内容目的、不做清单并独立复核打分', async () => {
  const s = new Store(':memory:')
  try {
    const bench = new Benchmarks(s), radar = new TopicRadar(s, () => NOW)
    const pid = bench.add('https://douyin.com/user/sample')
    const rows = Array.from({ length: 8 }, (_, i) => ({ id: String(1e9 + i), title: i === 0 ? '我用手机拍完一段街头采访' : '日常' + i, description: '', url: 'https://www.douyin.com/video/' + (1e9 + i), published: NOW - (72 + i * 24) * H, likes: i === 0 ? 38000 : 9000, metadata: { comments: 300 } }))
    bench.merge(pid, { rows, name: '拍摄练习室' })
    radar.saveStandard({ ...defaultStandard(), painMap: ['收音', '取景'], donot: ['器材推荐'], anchors: [{ name: '手机短片入门', nodes: ['03 收音'] }] })
    const vid = String(1e9)
    assert.equal(radar.saveComments(pid, vid, [{ id: 'c1', text: '录了三次，风声还是盖过了人声', likes: 412 }, { id: 'c2', text: '太强了', likes: 900 }, { id: 'c3', text: '买哪种支架合适', likes: 77 }, { id: '', text: '无编号' }]), 3)
    const pains = await radar.extractPains(pid, vid, async ({ prompt }) => {
      const list = JSON.parse(prompt).comments
      assert.equal(list[0].text, '太强了')
      return { text: JSON.stringify([{ i: 1, map: '收音', question: false }, { i: 2, map: '器材', question: true }, { i: 99, map: '收音' }]) }
    })
    assert.equal(pains.ignored, 1)
    assert.deepEqual(pains.groups.map(g => g.map), ['收音', '未归类'])
    assert.equal(pains.groups[0].items[0].text, '录了三次，风声还是盖过了人声')
    const replies = [JSON.stringify([
      { title: '手机录音人声听不清怎么办', purpose: 'grow', node: '03 收音', quoteIds: ['c1', 'c1', 'c2'], relation: '对应主推 03', evidence: '23 条同类', form: '60 秒口播', fit: 90, pain: 80 },
      { title: '没有原话、目的也不对', purpose: 'free', quoteIds: ['nope'], fit: 90, pain: 90 },
      { title: '器材推荐怎么做', purpose: 'long', node: '随便写', quoteIds: ['c3'], fit: 60, pain: 60 },
      { title: '超过 3 张的不要', purpose: 'grow', quoteIds: ['c1'], fit: 90, pain: 90 }
    ]), JSON.stringify({fit:60,pain:84,opportunity:{x:78,y:62,why:'原话反复提到收音失败，可以对照演示。',next:'实测一次完整流程。',short:'收音实测'}}), '{"fit":50,"pain":50}']
    const res = await radar.generate(pid, vid, ['c1', 'c3'], async () => ({ text: replies.shift() }))
    assert.equal(res.created.length, 1)
    assert.equal(res.out.length, 1)
    assert.match(res.out[0].reason, /不做清单/)
    const card = radar.candidates('today')[0]
    assert.equal(card.opportunity.source, 'ai')
    assert.equal(card.opportunity.x, 78)
    assert.equal(radar.candidates('out')[0].opportunity, null)
    await assert.rejects(radar.assessOpportunity(card.id, async () => ({text:'{"x":120,"y":4,"why":"依据","next":"实测"}'})), /落点不完整/)
    assert.equal(radar.candidates('today')[0].opportunity.x, 78)
    await radar.assessOpportunity(card.id, async ({prompt}) => {
      const context = JSON.parse(prompt)
      assert.ok(context.peerTitles.length && !context.peerTitles.includes(rows[0].title))
      return {text:JSON.stringify({x:null,y:null,why:'需要复核实际需求',next:'补充对标案例'})}
    })
    assert.equal(radar.candidates('today')[0].opportunity.x, null)
    assert.equal(card.node, '主推 · 手机短片入门 · 03 收音')
    assert.deepEqual(card.twice.fit, [90, 60])
    assert.equal(card.scores.fit, 75)
    assert.equal(card.flag, true)
    assert.equal(card.scores.hot, 87)
    assert.equal(card.evidence.mult, 3.9)
    assert.deepEqual(card.quotes.map(q => q[0]), ['录了三次，风声还是盖过了人声'])
    assert.equal(radar.candidates('out')[0].node, '不对应课纲节点')
    await assert.rejects(radar.generate(pid, vid, ['c2'], async () => ({ text: '[]' })), /至少选一条/)
    const f = radar.funnel()
    assert.equal(f.hot, 1)
    assert.equal(f.pains, 2)
    assert.equal(f.cards.today, 1)
  } finally { s.db.close() }
})

test('评论接口只认这条作品，解析抖音和小红书的返回', () => {
  const { commentRows, isCommentApi } = require('../src/radar-comments.cjs')
  assert.equal(isCommentApi('douyin', 'https://www.douyin.com/aweme/v1/web/comment/list/?aweme_id=123&cursor=0', '123'), true)
  assert.equal(isCommentApi('douyin', 'https://www.douyin.com/aweme/v1/web/comment/list/?aweme_id=999', '123'), false)
  assert.equal(isCommentApi('douyin', 'https://evil.test/aweme/v1/web/comment/list/?aweme_id=123', '123'), false)
  assert.equal(isCommentApi('xhs', 'https://edith.xiaohongshu.com/api/sns/web/v2/comment/page?note_id=abc&cursor=', 'abc'), true)
  assert.deepEqual(commentRows('douyin', { status_code: 0, comments: [{ cid: '1', text: '人声听不清', digg_count: 412, aweme_id: '123' }, { cid: '2', text: '', digg_count: 1 }] }, '123'), [{ id: '1', text: '人声听不清', likes: 412, url: '' }])
  assert.equal(commentRows('douyin', { status_code: 8 }, '123'), null)
  assert.deepEqual(commentRows('xhs', { success: true, data: { comments: [{ id: 'x', content: '客户端连不上', like_count: '1.2万' }] } }, 'abc')[0], { id: 'x', text: '客户端连不上', likes: 12000, url: '' })
})

test('示例图片和旧存档引用按栏位兼容，拒绝其他路径，保留已上传的图片', () => {
  const { cleanPosition } = require('../src/position-profile.cjs')
  const old = {avatar:'brands/jiang-side.webp',banner:'brands/jiang-timeline.webp'}
  const sample = cleanPosition()
  assert.equal(sample.avatar,'assets/position-avatar.svg')
  assert.equal(sample.banner,'assets/position-banner.svg')
  assert.deepEqual(cleanPosition(old), sample)
  assert.deepEqual(cleanPosition(sample), sample)
  for(const avatar of [old.banner,sample.banner,'../avatar.svg','https://example.org/avatar.svg','data:image/svg+xml;base64,QQ==']){
    assert.throws(()=>cleanPosition({avatar}),/图片格式无效/)
  }
  const position = {...sample,name:'本机样例',avatar:'data:image/webp;base64,QQ==',banner:'data:image/webp;base64,Qg=='}
  const mod = { exports:{} }
  const source = require('node:fs').readFileSync(require.resolve('../src/position-profile.cjs'),'utf8')
  require('node:vm').runInNewContext(source, {module:mod,require:id=>{assert.equal(id,'./local-defaults.cjs');return {position}}})
  const restored = mod.exports.cleanPosition({...old,name:'已保存昵称'})
  assert.equal(restored.name,'已保存昵称')
  assert.equal(restored.avatar,position.avatar)
  assert.equal(restored.banner,position.banner)
  assert.equal(mod.exports.cleanPosition({avatar:'data:image/webp;base64,Qw=='}).avatar,'data:image/webp;base64,Qw==')
})

test('选题标准默认带 v0 内容；竞品对照和 AI 标记能存下；各块 AI 预判只回建议', async () => {
  const d = defaultStandard()
  assert.equal(d.anchors[0].name, '手机短片入门')
  assert.equal(d.painMap.length, 5)
  const c = cleanStandard({ ...d, competitors: [{ name: '竞品', nodes: ['a'], map: [{ theirs: 'a', mine: '', rel: 'theirs' }, { theirs: '', mine: '', rel: 'x' }] }], ai: { audience: '2026-11-28', bogus: '2026-11-28' }, donot: ['x'], donotAt: { x: '2026-11-01', y: '2026-11-01' } })
  assert.deepEqual(c.competitors[0].map, [{ theirs: 'a', mine: '', rel: 'theirs' }])
  assert.deepEqual(c.ai, { audience: '2026-11-28' })
  assert.deepEqual(c.donotAt, { x: '2026-11-01' })
  assert.equal(c.anchors[0].meta, '示例 · 拍一条日常短片')
  const s = new Store(':memory:')
  try {
    new Benchmarks(s)
    const radar = new TopicRadar(s, () => NOW)
    assert.equal(typeof radar.standardStats().pains, 'object')
    const seen = []
    const fake = reply => async args => { seen.push(args); return { text: JSON.stringify(reply) } }
    const pm = await radar.suggestSection('painMap', d, fake({ painMap: ['01 选题', '画面抖动'], basis: '原话多' }))
    assert.deepEqual(pm.painMap, ['01 选题', '画面抖动'])
    assert.match(seen[0].system, /痛点地图/)
    const cm = await radar.suggestSection('competitor', d, fake({ map: [{ theirs: '01', mine: '主推 02', rel: 'same' }] }))
    assert.equal(cm.map[0].rel, 'same')
    await assert.rejects(() => radar.suggestSection('examples', d, fake({})), /人工评价/)
    await assert.rejects(() => radar.suggestSection('donot', d, fake([])), /不要/)
    await assert.rejects(() => radar.suggestSection('weights', d, fake({})), /不支持/)
    const an = await radar.suggestSection('anchors', d, fake([{ kind: 'node', anchor: 0, node: '06 素材归档', why: '原话 31 条' }, { kind: 'node', node: '', why: 'x' }]))
    assert.equal(an.recs.length, 1)
  } finally { s.close?.() }
})

test('自动挖评论：挑出没挖过的爆款，读评论、挑痛点、出卡一次走完，挖过的不再重复', async () => {
  const s = new Store(':memory:')
  try {
    const bench = new Benchmarks(s), radar = new TopicRadar(s, () => NOW)
    const pid = bench.add('https://douyin.com/user/sample')
    bench.merge(pid, { name: '拍摄练习室', rows: Array.from({ length: 8 }, (_, i) => ({ id: String(1e9 + i), title: i === 0 ? '我用手机拍完一段街头采访' : '日常' + i, description: '', url: 'https://www.douyin.com/video/' + (1e9 + i), published: NOW - (72 + i * 24) * H, likes: i === 0 ? 38000 : 9000, metadata: { comments: i === 0 ? 3460 : 300, collects: 400 } })) })
    const q = radar.digQueue()
    assert.deepEqual(q.map(x => x.video), ['1000000000'])
    assert.equal(q[0].tier, 'hot')
    let reads = 0
    const readComments = async () => { reads++; return [{ id: 'c1', text: '录了三次，风声还是盖过了人声', likes: 412 }, { id: 'c2', text: '太强了', likes: 900 }] }
    const replies = [
      JSON.stringify([{ i: 1, map: '03 收音', question: true }]), // 评论按点赞排序，c1 排第二
      JSON.stringify([{ title: '手机拍摄时风声太大怎么办', purpose: 'grow', node: '03 收音', quoteIds: ['c1'], fit: 90, pain: 88 }]),
      JSON.stringify({ fit: 88, pain: 86 })
    ]
    const r = await radar.digOne(q[0], { readComments, request: async () => ({ text: replies.shift() }) })
    assert.equal(r.status, 'ok')
    assert.equal(r.cards, 1)
    assert.equal(reads, 1)
    assert.equal(radar.today().grow.length, 1)
    assert.equal(radar.digQueue().length, 0)
    assert.equal(radar.digLog().find(r => r.video === '1000000000').status, 'ok')
    // 失败的最多再试一次
    radar.markDug(pid, '1000000000', 'error', '没有读到评论')
    assert.equal(radar.digQueue().length, 0, 'tries 已到 2')
    const bad = await radar.digOne({ profile: pid, video: '1000000001' }, { readComments: async () => { throw Error('没有读到评论，可能需要先在主页登录') }, request: async () => ({ text: '[]' }) })
    assert.equal(bad.status, 'error')
    assert.match(radar.digLog().find(r => r.video === '1000000001').error, /登录/)
    radar.kv('autoLast', 123)
    assert.equal(radar.kv('autoLast'), '123')
    assert.equal(cleanStandard(defaultStandard()).rules.autoLimit, 6)
    assert.equal(cleanStandard({ ...defaultStandard(), rules: { autoDig: false, autoLimit: 99 } }).rules.autoLimit, 20)
  } finally { s.close?.() }
})
