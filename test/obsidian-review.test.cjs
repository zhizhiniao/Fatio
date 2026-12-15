const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs/promises'), path = require('node:path'), os = require('node:os')
const { Store } = require('../src/store.cjs'), { Library } = require('../src/library.cjs')
const { ObsidianReview, props, edit, blocks } = require('../src/obsidian-review.cjs')
const { BackgroundTasks } = require('../src/background-tasks.cjs')
async function setup(t, generate = async () => ({ text:'### 事实观察\n当前有采样。\n### 可能原因\n猜测：需要继续验证。\n### 下次试什么\n只调整一项。', reason:'没有观看作品，采样不足不证明因果。' })) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'fatio-review-')), project = path.join(root,'04_图文工作台','03已发布','作品'), folder = path.join(root,'04_图文工作台','04 临时复盘')
  await fs.mkdir(project,{recursive:true}); await fs.mkdir(folder,{recursive:true})
  const source = path.join(project,'主稿.md'), file = path.join(folder,'content-one.md'), url = 'https://www.bilibili.com/video/BV111'
  await fs.writeFile(source,'---\ntype: content\ncontent_id: content-one\ntitle: 正式主稿标题\npublished_links:\n  - '+url+'\n---\n\n主稿保留')
  const s=new Store(':memory:');new Library(s)
  const a=s.addAccount({platform:'bilibili',identity:'12345',name:'隔离账号',mode:'web'}), now=Date.now(), posted=Math.floor((now-4*86400000)/1000)
  s.db.prepare('INSERT INTO native_works(id,accountId,platform,itemId,title,url,status,posted,seen) VALUES(?,?,?,?,?,?,?,?,?)').run('one',a.id,'bilibili','BV111','平台作品标题',url,'已发布',posted,now)
  const at=posted*1000+24*3600000
  s.db.prepare('INSERT INTO native_samples VALUES(?,?,?)').run('one',at,JSON.stringify({views:0,likes:0,comments:null,_source:'平台回读',_times:{views:at,likes:at}}))
  s.db.prepare('INSERT INTO native_samples VALUES(?,?,?)').run('one',now,JSON.stringify({views:125,likes:3,_source:'平台回读',_times:{views:now,likes:at}}))
  const reviews=new ObsidianReview(s,()=>root,generate)
  t.after(async()=>{s.db.close();const real=await fs.realpath(root);assert.equal(path.dirname(real),await fs.realpath(os.tmpdir()));assert.ok(path.basename(real).startsWith('fatio-review-'));await fs.rm(real,{recursive:true,force:true,maxRetries:3})})
  return {root,source,file,folder,s,reviews,url}
}
test('existing URL and unique content ID bind the same review; reads never create files',async t=>{
  const x=await setup(t),c=await x.reviews.context('one')
  assert.equal(c.content.id,'content-one');assert.equal(c.exists,false);assert.equal(c.etag,null)
  await assert.rejects(fs.access(x.file),{code:'ENOENT'})
  assert.equal(props('---\ntype: content\npublished_links: ["https://example.com/a"]\n---\n').links[0],'https://example.com/a')
})
test('AI writes facts and pending analysis, keeps human sections and source unchanged, and never fills missing metrics with zero',async t=>{
  let payload
  const x=await setup(t,async input=>{payload=JSON.parse(input.body);return {text:'### 事实观察\n24小时为0，当前125。\n### 可能原因\n猜测待验证。\n### 下次试什么\n试一项。',reason:'样本不足'}})
  const old='---\ntype: content-review\ncontent_id: content-one\nreview_status: draft\n---\n# 复盘\n<!-- fatio-auto:start -->\n旧数据\n<!-- fatio-auto:end -->\n\n## 可能的原因\n\n本人写的原因\n\n## 下次试什么\n\n本人写的下一步\n'
  await fs.writeFile(x.file,old);const source=await fs.readFile(x.source,'utf8')
  await x.reviews.analyze('one');const text=await fs.readFile(x.file,'utf8')
  assert.match(text,/本人写的原因/);assert.match(text,/本人写的下一步/);assert.match(text,/AI 分析候选（待本人审阅）/);assert.match(text,/当前累计/);assert.match(text,/约24小时/)
  assert.match(text,/当前累计[^\n]+125 \| —/,'carried likes are not treated as current')
  assert.match(text,/约24小时[^\n]+0 \| 0 \| —/,'zero and unknown remain distinct')
  assert.equal(props(text).review_status,'draft');assert.equal(await fs.readFile(x.source,'utf8'),source)
  assert.equal(payload.evidence.rows[0].at24h.views,0)
  assert.equal((text.match(/fatio-auto:start/g)||[]).length,1)
  await x.reviews.analyze('one');assert.equal(((await fs.readFile(x.file,'utf8')).match(/fatio-ai:start/g)||[]).length,1)
})
test('confirmed facts stay byte-for-byte unchanged; AI proposals never confirm human content',async t=>{
  const x=await setup(t),text='---\ntype: content-review\ncontent_id: content-one\nreview_status: confirmed\n---\n<!-- fatio-auto:start -->\n已确认数据\n<!-- fatio-auto:end -->\n## 可能的原因\n人工判断\n## 下次试什么\n人工下一步\n'
  await fs.writeFile(x.file,text);await x.reviews.analyze('one')
  const next=await fs.readFile(x.file,'utf8');assert.ok(next.startsWith(text.trimEnd()));assert.equal(props(next).review_status,'confirmed')
})
test('manual edit protects automatic blocks, optimistic conflicts and active write locks',async t=>{
  const x=await setup(t),c=await x.reviews.context('one')
  await x.reviews.save('one',{etag:c.etag,reason:'本人原因',next:'本人下一步',confirmed:true})
  const before=await fs.readFile(x.file,'utf8');assert.equal(props(before).review_status,'confirmed')
  await assert.rejects(x.reviews.save('one',{etag:null,reason:'覆盖',next:''}),/已改变/)
  const fresh=await x.reviews.context('one');await fs.writeFile(x.file+'.fatio-lock','owned by another writer')
  await assert.rejects(x.reviews.save('one',{etag:fresh.etag,reason:'覆盖',next:''}),/另一写入/)
  assert.equal(await fs.readFile(x.file,'utf8'),before);assert.equal(await fs.readFile(x.file+'.fatio-lock','utf8'),'owned by another writer')
  await fs.unlink(x.file+'.fatio-lock')
  assert.throws(()=>edit(before,'<!-- fatio-auto:start -->','',false),/不加入/)
  assert.throws(()=>blocks('<!-- fatio-auto:start -->','<!-- fatio-auto:start -->','<!-- fatio-auto:end -->'),/不完整/)
})
test('concurrent Obsidian edit during AI analysis is preserved and prevents writeback',async t=>{
  let x
  x=await setup(t,async()=>{await fs.writeFile(x.file,(await fs.readFile(x.file,'utf8'))+'\n本人同时新增\n');return {text:'AI候选',reason:''}})
  await fs.writeFile(x.file,(await x.reviews.context('one')).text)
  await assert.rejects(x.reviews.analyze('one'),/被其他操作修改/)
  assert.match(await fs.readFile(x.file,'utf8'),/本人同时新增/);assert.doesNotMatch(await fs.readFile(x.file,'utf8'),/AI候选/)
})
test('no title matching, explicit mapping and duplicate ID rejection',async t=>{
  const x=await setup(t);await fs.writeFile(x.source,'---\ntype: content\ncontent_id: content-one\ntitle: 平台作品标题\n---\n')
  assert.equal((await x.reviews.context('one')).content,null)
  assert.equal((await x.reviews.link('one','content-one')).content.id,'content-one')
  await fs.writeFile(path.join(path.dirname(x.source),'重复.md'),await fs.readFile(x.source,'utf8'))
  await assert.rejects(x.reviews.link('one','content-one'),/重复/)
  await assert.rejects(x.reviews.link('one',''),/先选择主稿/)
})
test('project directory junctions cannot escape the configured vault',async t=>{
  const x=await setup(t),outside=await fs.mkdtemp(path.join(os.tmpdir(),'fatio-review-outside-'))
  t.after(async()=>{assert.equal(path.dirname(await fs.realpath(outside)),await fs.realpath(os.tmpdir()));await fs.rm(outside,{recursive:true,force:true})})
  await fs.symlink(outside,path.join(x.root,'04_图文工作台','03已发布','escape'),process.platform==='win32'?'junction':'dir')
  await fs.writeFile(path.join(outside,'越界.md'),'---\ntype: content\ncontent_id: escaped\n---\n')
  assert.deepEqual((await x.reviews.catalog()).map(c=>c.id),['content-one'],'junction directories are skipped, never read')
})
test('background operations return immediately, dedupe active keys, retain failure and permit explicit retry',async()=>{
  let finish, runs=0
  const tasks=new BackgroundTasks(),id=tasks.start('sync:A',{kind:'sync',accountId:'A'},async update=>{runs++;update('已读取列表',{count:3});return new Promise(resolve=>finish=resolve)})
  assert.equal(tasks.start('sync:A',{},()=>assert.fail()),id)
  await Promise.resolve();assert.equal(tasks.list()[0].status,'running');assert.equal(tasks.list()[0].count,3);assert.equal(runs,1)
  tasks.dismiss(id);assert.equal(tasks.list().length,1)
  finish({count:3,next:'2'});await tasks.tasks.get(id).promise;assert.equal(tasks.list()[0].status,'done');assert.equal(tasks.list()[0].result.next,'2')
  const failed=tasks.start('sync:B',{kind:'sync'},async()=>{throw Error('接口不可用')});await tasks.tasks.get(failed).promise;assert.equal(tasks.list()[0].status,'failed');assert.match(tasks.list()[0].message,/接口不可用/)
  const retry=tasks.start('sync:B',{kind:'sync'},async()=>({count:0}));assert.notEqual(retry,failed);await tasks.tasks.get(retry).promise;assert.equal(tasks.list()[0].status,'done')
})
