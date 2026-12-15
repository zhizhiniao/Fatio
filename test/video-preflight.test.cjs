const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { createHash } = require('node:crypto')
const { DatabaseSync } = require('node:sqlite')
const { inspectVideo } = require('../src/video-preflight.cjs')
const { Store } = require('../src/store.cjs')
const { importVideos, checkStoredVideos, videoPath } = require('../src/videos.cjs')
const rules = require('../ui/rules.js')

function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'fatio-preflight-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true, maxRetries: 4 }))
  return (name, ...parts) => {
    const file = path.join(root, name)
    fs.writeFileSync(file, Buffer.concat(parts))
    return file
  }
}
function box(type, payload = Buffer.alloc(0), extended = false) {
  const header = Buffer.alloc(extended ? 16 : 8)
  header.writeUInt32BE(extended ? 1 : header.length + payload.length)
  header.write(type, 4, 4, 'latin1')
  if (extended) header.writeBigUInt64BE(BigInt(header.length + payload.length), 8)
  return Buffer.concat([header, payload])
}
const ftyp = () => box('ftyp', Buffer.from('isom0000'))
const moov = () => box('moov')
const mdat = () => box('mdat', Buffer.alloc(32))

test('video preflight distinguishes front and tail indexes without changing bytes', async t => {
  const write = fixture(t)
  for (const [name, parts, status] of [
    ['front.mp4', [ftyp(), moov(), mdat()], 'ready'],
    ['tail.mov', [ftyp(), mdat(), moov()], 'needs-faststart']
  ]) {
    const file = write(name, ...parts), before = fs.readFileSync(file)
    const r = await inspectVideo(file)
    assert.equal(r.status, status)
    assert.equal(r.boxes, 3)
    assert.ok(r.bytesRead <= 48)
    assert.deepEqual(fs.readFileSync(file), before)
  }
})
test('video preflight seeks past a box larger than 64 KiB instead of calling it checked blindly', async t => {
  const file = fixture(t)('large.mp4', ftyp(), box('free', Buffer.alloc(256 * 1024)), moov(), mdat())
  const r = await inspectVideo(file)
  assert.equal(r.status, 'ready')
  assert.ok(r.moovOffset > 65536)
  assert.ok(r.bytesRead < 100)
})
test('video preflight supports 64-bit extended sizes and media boxes extending to EOF', async t => {
  const write = fixture(t)
  const extended = await inspectVideo(write('extended.m4v', ftyp(), moov(), box('mdat', Buffer.alloc(64), true)))
  assert.equal(extended.status, 'ready')
  const eof = mdat(); eof.writeUInt32BE(0)
  assert.equal((await inspectVideo(write('eof.mp4', ftyp(), moov(), eof))).status, 'ready')
})
test('video preflight reports malformed, truncated, absent and duplicate metadata as unknown', async t => {
  const write = fixture(t)
  const pastEnd = box('mdat'); pastEnd.writeUInt32BE(1000)
  const shortSize = box('mdat'); shortSize.writeUInt32BE(4)
  const unsafe = box('mdat', Buffer.alloc(0), true); unsafe.writeBigUInt64BE(2n ** 60n, 8)
  const shortExtended = Buffer.alloc(8); shortExtended.writeUInt32BE(1); shortExtended.write('mdat', 4)
  for (const [name, bytes] of [
    ['past-end', [ftyp(), moov(), pastEnd]],
    ['short-size', [ftyp(), shortSize]],
    ['trailing', [ftyp(), moov(), mdat(), Buffer.from([1])]],
    ['no-index', [ftyp(), mdat()]],
    ['no-media', [ftyp(), moov()]],
    ['duplicate', [ftyp(), moov(), moov(), mdat()]],
    ['unsafe', [ftyp(), moov(), unsafe]],
    ['short-extended', [ftyp(), shortExtended]],
    ['bad-uuid', [ftyp(), box('uuid'), moov(), mdat()]]
  ]) assert.equal((await inspectVideo(write(name + '.mp4', ...bytes))).status, 'unknown', name)
})
test('video preflight keeps fragmented output distinct from a normal front index', async t => {
  const file = fixture(t)('fragmented.mp4', ftyp(), moov(), box('moof'), mdat())
  assert.equal((await inspectVideo(file)).status, 'fragmented')
})
test('video preflight bounds work on excessive top-level boxes', async t => {
  const file = fixture(t)('many.mp4', ...Array.from({ length: 4097 }, () => box('free')), moov(), mdat())
  const r = await inspectVideo(file)
  assert.equal(r.status, 'unknown')
  assert.equal(r.reason, 'inspection-limit')
  assert.ok(r.bytesRead <= 4096 * 16)
})
test('video preflight does not claim an unreadable file or WebM passed MP4 layout inspection', async t => {
  const write = fixture(t), webm = write('clip.webm', Buffer.from('1a45dfa3', 'hex'))
  assert.equal((await inspectVideo(webm)).status, 'not-applicable')
  assert.equal((await inspectVideo(webm + '.mp4')).status, 'unknown')
})
test('video import persists layout by content hash and keeps existing deduplication and integrity checks', async t => {
  const write = fixture(t), file = write('tail.mp4', ftyp(), mdat(), moov())
  const root = path.join(path.dirname(file), 'library'), store = new Store(':memory:')
  t.after(() => store.db.close())
  const [id] = await importVideos(store, root, [file, file])
  assert.equal(store.snapshot().videos.length, 1)
  assert.equal(store.snapshot().videos[0].preflight.status, 'needs-faststart')
  assert.equal(id, createHash('sha256').update(fs.readFileSync(file)).digest('hex'))
  const a = store.addAccount({ platform: 'douyin', identity: 'owner', name: '测试', mode: 'web' })
  const d = store.save({ title: '视频', body: '正文', xText: '', targets: [a.id], kind: 'video', videos: [id] })
  const jobs = store.queue(d.id, d.revision, null)
  assert.deepEqual(store.queue(d.id, d.revision, null), jobs)
  const cached = await videoPath(store, root, jobs[0])
  assert.deepEqual(fs.readFileSync(cached), fs.readFileSync(file))
  const bytes = fs.readFileSync(cached); bytes[bytes.length - 1] ^= 1; fs.writeFileSync(cached, bytes)
  await assert.rejects(videoPath(store, root, jobs[0]), /改变/)
})
test('old video rows migrate without changing IDs, and are inspected on demand', async t => {
  const write = fixture(t), file = write('legacy.mp4', ftyp(), moov(), mdat())
  const root = path.dirname(file), dbfile = path.join(root, 'legacy.sqlite')
  const id = createHash('sha256').update(fs.readFileSync(file)).digest('hex'), db = new DatabaseSync(dbfile)
  db.exec('CREATE TABLE videos(id TEXT PRIMARY KEY,name TEXT NOT NULL,filename TEXT NOT NULL,size INTEGER NOT NULL)')
  db.prepare('INSERT INTO videos VALUES(?,?,?,?)').run(id, 'legacy.mp4', 'legacy.mp4', fs.statSync(file).size)
  db.close()
  const store = new Store(dbfile)
  try {
    assert.equal(store.snapshot().videos[0].preflight, null)
    assert.equal((await checkStoredVideos(store, root, [id, id])).length, 1)
    assert.equal(store.snapshot().videos[0].preflight.status, 'ready')
    assert.equal(store.snapshot().videos[0].id, id)
    await assert.rejects(checkStoredVideos(store, root, ['../outside']), /参数/)
    await assert.rejects(checkStoredVideos(store, root, ['0'.repeat(64)]), /不存在/)
  } finally { store.db.close() }
})
test('temporary unknown checks can recover after the file becomes available', async t => {
  const write = fixture(t), file = write('retry.mp4', ftyp(), moov(), mdat()), root = path.dirname(file)
  const store = new Store(':memory:'), id = 'a'.repeat(64)
  t.after(() => store.db.close())
  store.db.prepare('INSERT INTO videos VALUES(?,?,?,?)').run(id, 'retry', 'delayed.mp4', fs.statSync(file).size)
  assert.equal((await checkStoredVideos(store, root, [id]))[0].preflight.status, 'unknown')
  fs.copyFileSync(file, path.join(root, 'delayed.mp4'))
  assert.equal((await checkStoredVideos(store, root, [id]))[0].preflight.status, 'ready')
})
test('platform precheck treats layout as advice, not a guaranteed platform rejection or acceptance', () => {
  const d = { kind: 'video', title: '测试视频', body: '', videos: [{ name: 'test.mp4', preflight: {
    status: 'needs-faststart', message: '视频索引在文件尾'
  } }] }
  assert.deepEqual(rules.checkPlatform(d, 'xhs').map(r => r.level + ':' + r.field), ['warn:视频'])
  assert.deepEqual(rules.checkPlatform(d, 'douyin').map(r => r.level + ':' + r.field), ['warn:视频'])
  assert.deepEqual(rules.checkPlatform(d, 'bilibili'), [])
  d.videos[0].preflight.status = 'ready'
  assert.deepEqual(rules.checkPlatform(d, 'xhs'), [])
})
