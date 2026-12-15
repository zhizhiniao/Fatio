const test = require('node:test'), assert = require('node:assert/strict')
const fs = require('node:fs/promises'), path = require('node:path'), os = require('node:os')
const { Store } = require('../src/store.cjs'), { Sources } = require('../src/sources.cjs')
const native = require('../src/hegaozi.cjs')
test('native saved cards: discover, order, platform copy, revisions, preserved edits and missing media', async t => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'fatio-hegaozi-'))
  const store = new Store(':memory:')
  t.after(async () => { store.db.close(); await fs.rm(root, { recursive: true, force: true }) })
  const { createCanvas } = require('@napi-rs/canvas'), canvas = createCanvas(30,40)
  const image = { createFromBuffer: () => ({ isEmpty: () => false, getSize: () => ({ width:30,height:40 }), resize: () => ({ toJPEG: () => Buffer.from('thumb') }) }) }
  const sources = new Sources(store, root, image)
  sources.bind('hegaozi', root)
  const dir = path.join(root, '.postvela/xiaohongshu-drafts'), name = 'a'.repeat(64) + '.json'
  await fs.mkdir(dir, { recursive: true }); await fs.writeFile(path.join(root,'测试原稿.md'), '# 正文')
  const pages = []
  for (let i=1;i<=2;i++) { canvas.getContext('2d').fillStyle = i===1?'red':'blue'; canvas.getContext('2d').fillRect(0,0,30,40); await fs.writeFile(path.join(root,`page-${i}.png`),canvas.toBuffer('image/png')); pages.push({ pageNumber:i, vaultPath:`page-${i}.png` }) }
  const value = { sourcePath:'测试原稿.md', contentHash:'a'.repeat(64), updatedAt:new Date().toISOString(), quickTransform:{ articleCards:{ xiaohongshu:{ contentHash:'a'.repeat(64),pages:[...pages].reverse(),ratio:'3:4',caption:'平台独立正文 #标签' }, 'x-post':{contentHash:'a'.repeat(64),pages,ratio:'1:1',caption:'X 文案'} } } }
  const write = () => fs.writeFile(path.join(dir,name),JSON.stringify(value))
  await write()
  const list = await sources.list('hegaozi'); assert.equal(list.items.length,2)
  const key = 'hegaozi:' + list.items[0].key
  const pack = await sources.openPostvela(key); assert.deepEqual(pack.pages.map(p=>p.number),[1,2]); assert.equal(pack.body,'平台独立正文 #标签')
  const d = await sources.postvelaDraft(key); assert.equal(d.assets.length,2); assert.equal(d.body,pack.body)
  store.save({...d,body:'发条手动修改'})
  value.quickTransform.articleCards.xiaohongshu.caption = '新文案'; await write()
  assert.equal((await sources.list('hegaozi')).items[0].changed,true)
  assert.equal((await sources.postvelaDraft(key)).body,'发条手动修改')
  const next = await sources.postvelaDraft(key,true); assert.notEqual(next.id,d.id); assert.equal(store.draft(d.id).body,'发条手动修改'); assert.equal(next.body,'新文案')
  await fs.unlink(path.join(root,'page-2.png'))
  await assert.rejects(sources.postvelaDraft(key,true),/ENOENT/)
  assert.equal(store.snapshot().drafts.length,2)
  value.quickTransform.articleCards.xiaohongshu.pages[0].vaultPath = '../outside.png'; await write()
  await assert.rejects(native.inspect(root,list.items[0].key),/路径无效/)
})
