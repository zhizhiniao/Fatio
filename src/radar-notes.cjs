'use strict'
const { createHash } = require('node:crypto')

function notesOf(value) {
  return { test: typeof value?.test === 'string' ? value.test : '', material: typeof value?.material === 'string' ? value.material : '' }
}

function saveEvidence(db, id, patch) {
  if (!patch || typeof patch !== 'object' || Array.isArray(patch) || !Object.keys(patch).length) throw Error('请填写实测或素材')
  const row = db.prepare('SELECT data FROM topic_candidates WHERE id=?').get(id)
  if (!row) throw Error('找不到这张选题卡')
  const notes = notesOf(JSON.parse(row.data).evidenceNotes)
  for (const [k, v] of Object.entries(patch)) {
    if (!Object.hasOwn(notes, k) || typeof v !== 'string' || v.length > 2000 || v.includes('\0')) throw Error('实测和素材各限 2000 字')
    notes[k] = v.trim()
  }
  const saved = db.prepare("UPDATE topic_candidates SET data=json_set(data,'$.evidenceNotes',json(?)) WHERE id=? AND data=?")
    .run(JSON.stringify(notes), id, row.data)
  if (!saved.changes) throw Error('选题卡已更新，请刷新后重试')
  return notes
}

// 只按选题 ID + 真实平台回执取本人已确认的行动，不相信前端传入的正文、标题或进度。
function confirmedActions(db, now, ids) {
  const actions = new Map()
  if (!ids.length) return actions
  const tables = db.prepare(`SELECT count(*) n FROM sqlite_schema WHERE type='table'
    AND name IN ('production_state','accounts','native_works','review_members','content_reviews')`).get()
  if (tables.n !== 5) return actions
  const rows = db.prepare(`SELECT w.id, w.platform, w.accountId, w.itemId, r.contentId, r.next, r.actionRevision
    FROM native_works w JOIN accounts a ON a.id=w.accountId AND a.platform=w.platform
    JOIN review_members m ON m.workId=w.id JOIN content_reviews r ON r.contentId=m.contentId
    WHERE a.archived=0 AND w.id IN (SELECT value FROM json_each(?)) AND r.confirmed=1 AND trim(r.next)<>''
      AND w.status IN ('已发布','已发表','已有平台回执','仅自己可见','仅好友可见')
      AND w.posted>0 AND (CASE WHEN w.posted<100000000000 THEN w.posted*1000 ELSE w.posted END)<=?`).all(JSON.stringify(ids), now)
  if (!rows.length) return actions
  const byKey = new Map(rows.map(w => [JSON.stringify([w.platform, w.accountId, w.itemId]), w]))
  const topics = db.prepare(`SELECT j.value ->> '$.id' AS topic, c.id, c.purpose, c.data ->> '$.node' AS node,
      c.data ->> '$.evidence.profile' AS profile, c.data ->> '$.evidence.video' AS video
    FROM production_state p JOIN json_each(p.data, '$.topics') j JOIN topic_candidates c ON c.id=(j.value ->> '$.radar')
    WHERE p.id=1 AND NOT coalesce(j.value ->> '$.removed',0)`).all()
  const byTopic = new Map(topics.filter(t => t.topic).map(t => [t.topic, t]))
  const links = db.prepare(`SELECT pub.value ->> '$.key' AS receipt, pub.value ->> '$.linkId' AS linkId, src.value ->> '$.id' AS topic
    FROM production_state p, json_each(p.data,'$.publications') pub, json_each(pub.value,'$.sources') src
    WHERE p.id=1`).all()
  for (const link of links) {
    const w = byKey.get(link.receipt), source = byTopic.get(link.topic)
    if (!w || !source || !w.next.trim()) continue
    if (!actions.has(w.id)) {
      const fingerprint = createHash('sha256').update(JSON.stringify([w.contentId, w.actionRevision, w.next, link.linkId || link.receipt, link.topic])).digest('hex')
      actions.set(w.id, { workRowId: w.id, text: w.next.trim(), fingerprint, sources: [] })
    }
    actions.get(w.id).sources.push(source)
  }
  return actions
}

function matches(card, action) {
  if (!action || action.sources.some(s => s.id === card.id)) return false
  return action.sources.some(s =>
    (s.profile && s.video && s.profile === card.evidence?.profile && s.video === card.evidence?.video) ||
    (s.purpose === card.purpose && s.node === card.node && /^(主推|储备) · .+ · .+/.test(s.node)))
}

// 选题里只记采用的是哪一版，重新分组、撤销确认、编辑行动或解除作品关联后自动失效。
function withNotes(db, now, cards) {
  const ids = [...new Set(cards.map(c => c.usedPrior?.workRowId).filter(Boolean))]
  const actions = confirmedActions(db, now, ids)
  for (const card of cards) {
    const w = actions.get(card.usedPrior?.workRowId)
    card.usedPrior = matches(card, w) && card.usedPrior.fingerprint === w.fingerprint ? { workRowId: w.workRowId, text: w.text } : null
    card.evidenceNotes = notesOf(card.evidenceNotes)
  }
  return cards
}

function usePrior(store, now, id, workRowId) {
  if (typeof workRowId !== 'string' || workRowId.length > 512) throw Error('请选择有效作品')
  return store.atomic(() => {
    const db = store.db
    const row = db.prepare('SELECT data,purpose FROM topic_candidates WHERE id=?').get(id)
    if (!row) throw Error('找不到这张选题卡')
    if (workRowId === '') {
      db.prepare("UPDATE topic_candidates SET data=json_remove(data,'$.usedPrior') WHERE id=?").run(id)
      return null
    }
    const card = { ...JSON.parse(row.data), id, purpose: row.purpose }
    const action = confirmedActions(db, now, [workRowId]).get(workRowId)
    if (!matches(card, action)) throw Error('上期行动已变更或与当前选题不符，请刷新后重试')
    db.prepare("UPDATE topic_candidates SET data=json_set(data,'$.usedPrior',json(?)) WHERE id=?")
      .run(JSON.stringify({ workRowId, fingerprint: action.fingerprint }), id)
    return { workRowId, text: action.text }
  })
}

module.exports = { withNotes, saveEvidence, usePrior }
