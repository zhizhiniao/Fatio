const fs = require('node:fs/promises')
const path = require('node:path')

const VERSION = 1
const MAX_BOXES = 4096
const messages = {
  ready: '视频索引已前置',
  'needs-faststart': '视频索引在文件尾，建议开启快速播放后重新导出',
  fragmented: '分片视频，需核对投稿平台的兼容性',
  unknown: '视频结构尚未确认，请先检查文件是否能完整播放',
  'not-applicable': '此格式不适用 MP4 索引检查'
}

// Inspect top-level box headers by seeking. Never load or rewrite media payloads.
// This checks layout only, not tracks, codecs, audio, or platform acceptance.
async function inspectVideo(file) {
  const result = (status, detail = {}) => ({ status, message: messages[status], ...detail })
  if (path.extname(file).toLowerCase() === '.webm') return result('not-applicable')
  let handle
  try {
    handle = await fs.open(file, 'r')
    const stat = await handle.stat()
    if (!stat.isFile() || !Number.isSafeInteger(stat.size) || stat.size < 8)
      return result('unknown', { reason: 'invalid-size' })
    const header = Buffer.alloc(16)
    let offset = 0, boxes = 0, bytesRead = 0, moov = null, mdat = null, moovs = 0, fragmented = false
    const summary = () => ({ boxes, bytesRead, moovOffset: moov, mdatOffset: mdat })
    const read = async (length, at, into = 0) => {
      let done = 0
      while (done < length) {
        const r = await handle.read(header, into + done, length - done, at + done)
        bytesRead += r.bytesRead
        if (!r.bytesRead) return false
        done += r.bytesRead
      }
      return true
    }
    while (offset < stat.size) {
      if (boxes >= MAX_BOXES) return result('unknown', { ...summary(), reason: 'inspection-limit' })
      if (stat.size - offset < 8 || !(await read(8, offset)))
        return result('unknown', { ...summary(), reason: 'truncated-header' })
      const type = header.toString('latin1', 4, 8)
      let size = header.readUInt32BE(0), headerSize = 8
      if (size === 1) {
        if (stat.size - offset < 16 || !(await read(8, offset + 8, 8)))
          return result('unknown', { ...summary(), reason: 'truncated-extended-header' })
        const extended = header.readBigUInt64BE(8)
        if (extended > BigInt(Number.MAX_SAFE_INTEGER))
          return result('unknown', { ...summary(), reason: 'unsafe-box-size' })
        size = Number(extended)
        headerSize = 16
      } else if (size === 0) size = stat.size - offset
      if (type === 'uuid') headerSize += 16
      if (size < headerSize || size > stat.size - offset)
        return result('unknown', { ...summary(), reason: 'invalid-box-size' })
      boxes++
      if (type === 'moov') { moovs++; moov ??= offset }
      if (type === 'mdat') mdat ??= offset
      if (type === 'moof') fragmented = true
      offset += size
    }
    if (moovs !== 1 || mdat === null)
      return result('unknown', { ...summary(), reason: moovs > 1 ? 'multiple-indexes' : 'missing-index-or-media' })
    if (fragmented) return result('fragmented', summary())
    return result(moov < mdat ? 'ready' : 'needs-faststart', summary())
  } catch {
    return result('unknown', { reason: 'read-failed' })
  } finally {
    if (handle) await handle.close().catch(() => {})
  }
}

function ensureTable(db) {
  db.exec('CREATE TABLE IF NOT EXISTS video_preflight(videoId TEXT PRIMARY KEY REFERENCES videos(id),version INTEGER NOT NULL,result TEXT NOT NULL)')
}
function cachedCheck(db, id) {
  const row = db.prepare('SELECT result FROM video_preflight WHERE videoId=? AND version=?').get(id, VERSION)
  if (!row) return null
  try {
    const value = JSON.parse(row.result)
    return value && Object.hasOwn(messages, value.status) ? value : null
  } catch { return null }
}
async function checkVideo(db, id, file) {
  const cached = cachedCheck(db, id)
  // Unconfirmed reads may have been caused by a temporary filesystem failure.
  if (cached && cached.status !== 'unknown') return cached
  const value = await inspectVideo(file)
  db.prepare('INSERT INTO video_preflight VALUES(?,?,?) ON CONFLICT(videoId) DO UPDATE SET version=excluded.version,result=excluded.result')
    .run(id, VERSION, JSON.stringify(value))
  return value
}

module.exports = { inspectVideo, ensureTable, cachedCheck, checkVideo, VERSION }
