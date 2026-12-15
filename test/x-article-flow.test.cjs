const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs/promises'),path=require('node:path'),os=require('node:os')
const {Store}=require('../src/store.cjs'),{importVideos}=require('../src/videos.cjs'),{XFlows,xUrl,manuscript}=require('../src/x-article-flow.cjs')
async function setup(t){
  const root=await fs.mkdtemp(path.join(os.tmpdir(),'fatio-x-flow-')),s=new Store(':memory:'),videoRoot=path.join(root,'videos'),source=path.join(root,'原稿.md')
  t.after(async()=>{s.db.close();assert.equal(path.dirname(await fs.realpath(root)),await fs.realpath(os.tmpdir()));await fs.rm(root,{recursive:true,force:true,maxRetries:4})})
  await fs.writeFile(source,'# 标题\n\n第一段。\n\n第二段。')
  const a=s.addAccount({platform:'x',name:'隔离',identity:'owner',mode:'web'}),[videoId]=await importVideos(s,videoRoot,[path.join(__dirname,'fixtures/clip.mp4')]),flows=new XFlows(s,videoRoot)
  return {root,s,source,videoRoot,videoId,accountId:a.id,flows,input:{accountId:a.id,videoId,source,caption:'正文'}}
}
test('manuscripts preserve ordered visible text and flag media/manual boundaries',()=>{
  const r=manuscript('---\ntitle: 正式标题\n---\n# 正文标题\n\n**第一段** [链接](https://example.com)。\n\n![图](image.gif)\n\n## 小节\n\n第二段。\n%%私密%%\n<!--内部-->')
  assert.equal(r.title,'正式标题');assert.equal(r.mediaCount,1);assert.deepEqual(r.paragraphs,['第一段 链接。','小节','第二段。']);assert(!r.body.includes('私密'));assert(r.warnings.length)
})
test('draft and public links remain distinct, canonical, account scoped and precision safe',()=>{
  assert.equal(xUrl('https://x.com/compose/articles/edit/2121603725190217728','draft').id,'2121603725190217728')
  assert.equal(xUrl('https://twitter.com/Owner/status/2121603725190217728','post','owner').url,'https://x.com/owner/status/2121603725190217728')
  for(const url of ['https://evil.com/owner/status/1','https://x.com/other/status/1','https://x.com/owner/status/1?q=x','https://x.com/compose/articles/edit/1','https://user:pass@x.com/owner/status/1'])assert.throws(()=>xUrl(url,'post','owner'))
})
test('identical handoffs reuse state without creating posts or altering the source',async t=>{
  const x=await setup(t),before=await fs.readFile(x.source),f=await x.flows.create(x.input)
  assert.equal((await x.flows.create(x.input)).id,f.id);assert.equal(x.s.snapshot().drafts.length,1);assert.equal(x.s.snapshot().jobs.length,0)
  assert.deepEqual(await fs.readFile(x.source),before);assert.deepEqual(x.s.draft(f.draftId).targets,[])
  x.flows.attachDraft(f.id,'https://x.com/compose/articles/edit/123')
  assert.equal(new XFlows(x.s,x.videoRoot).get(f.id).state.articleId,'123')
  assert.throws(()=>x.s.queue(f.draftId,f.revision,null),/专用流程/)
  assert.throws(()=>x.flows.attachDraft(f.id,'https://x.com/compose/articles/edit/456'),/已有长文草稿/)
})
test('changed source, handoff draft or cached video blocks continuation',async t=>{
  const x=await setup(t),f=await x.flows.create(x.input)
  await fs.appendFile(x.source,'\n新段');await assert.rejects(x.flows.valid(f.id),/原稿已改变/)
  const newer=await x.flows.create(x.input);assert.notEqual(newer.id,f.id)
  const d=x.s.draft(newer.draftId);x.s.save({...d,title:'本人已改'});await assert.rejects(x.flows.valid(newer.id),/交接稿已改变/)
  const other=await x.flows.create({...x.input,caption:'不同引用文案'}),row=x.s.db.prepare('SELECT filename FROM videos WHERE id=?').get(x.videoId)
  await fs.appendFile(path.join(x.videoRoot,row.filename),'changed');await assert.rejects(x.flows.valid(other.id),/缺失或已改变/)
})
test('quote caption reserves the article URL and retains twitter-text weighted limits',async t=>{
  const x=await setup(t)
  await assert.rejects(x.flows.create({...x.input,caption:'中'.repeat(140)}),/280/)
  assert.equal((await x.flows.create({...x.input,caption:''})).caption,'')
  const f=await x.flows.create({...x.input,caption:'英文 '.repeat(20)})
  assert.equal(f.caption.trim(),f.caption)
})
