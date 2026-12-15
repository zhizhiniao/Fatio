const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs/promises'),path=require('node:path'),os=require('node:os')
const {Store}=require('../src/store.cjs'),{readBundle,preview,importBundle,exportBundle,fingerprint}=require('../src/publish-bundle.cjs')
const image={createFromBuffer:()=>({isEmpty:()=>false,getSize:()=>({width:8,height:8}),resize:()=>({toJPEG:()=>Buffer.from('j')})})}
async function setup(t){
  const root=await fs.mkdtemp(path.join(os.tmpdir(),'fatio-bundle-')),pack=path.join(root,'工程'),cache=path.join(root,'cache'),out=path.join(root,'out')
  await fs.mkdir(pack);await fs.mkdir(out)
  const bytes=await fs.readFile(path.join(__dirname,'fixtures/clip.mp4'))
  await fs.writeFile(path.join(pack,'成片.mp4'),bytes);await fs.writeFile(path.join(pack,'小红书版.mp4'),Buffer.concat([bytes,Buffer.from('version-xhs')]))
  await fs.copyFile(path.resolve('ui/brands/xhs.png'),path.join(pack,'封面.png'))
  const raw={version:1,name:'跨平台版本测试',video:'成片.mp4',covers:{'3x4':'封面.png'},requiredTags:['AE'],
    platforms:{douyin:{title:'抖音标题',body:'完整正文',topics:['AE'],covers:['3x4']},xhs:{title:'小红书标题',body:'',video:'小红书版.mp4',topics:['After Effects','AE'],covers:['3x4']},youtube:{title:'未来平台保留',desc:'原始描述',skip:'本轮不发',video:'小红书版.mp4',covers:[]}},custom:{retained:true}}
  const file=path.join(pack,'publish.json'),s=new Store(':memory:')
  const write=()=>fs.writeFile(file,JSON.stringify(raw,null,2))
  await write()
  t.after(async()=>{s.db.close();const real=await fs.realpath(root);assert.equal(path.dirname(real),await fs.realpath(os.tmpdir()));await fs.rm(real,{recursive:true,force:true,maxRetries:4})})
  return {root,pack,cache,out,raw,file,s,write}
}
test('upstream v1 preview lists exact copy, per-platform video, hashes and skipped data without writes',async t=>{
  const x=await setup(t),p=await readBundle(x.file),view=preview(p,{id:'old',title:'原稿',body:'本人内容',videos:[]})
  assert.equal(view.platforms.find(p=>p.id==='xhs').video,'小红书版.mp4')
  assert.equal(view.platforms.find(p=>p.id==='xhs').body,'')
  assert.equal(view.previous.body,'本人内容');assert.equal(view.files.length,3)
  assert(view.files.every(f=>/^[a-f0-9]{64}$/.test(f.sha256)));assert(view.warnings.some(w=>w.includes('youtube')))
  assert.equal(x.s.snapshot().drafts.length,0);assert.equal(x.s.snapshot().jobs.length,0)
})
test('import creates one base with mapped versions, and duplicate import preserves subsequent edits',async t=>{
  const x=await setup(t),plan=await readBundle(x.file),r=await importBundle(x.s,x.cache,image,plan),d=r.draft,base=d.videos[0]
  assert.equal(d.videos.length,1);assert(d.videoVersions[base].xhs);assert.deepEqual(d.targets,[])
  assert.deepEqual(d.variants.xhs.tagList,['After Effects','AE']);assert.equal(d.variants.xhs.body,'')
  assert.deepEqual(require('../src/video-topics.cjs').normalizeTopics(d.variants.xhs.tagList),['After Effects','AE'])
  assert(d.platformCovers[base].douyin.card);assert.equal(d.publishMeta.manifest.platforms.youtube.skip,'本轮不发')
  const edited=x.s.save({...d,title:'本人改过',body:'修改保留'})
  const again=await importBundle(x.s,x.cache,image,plan)
  assert.equal(again.reused,true);assert.equal(again.draft.id,d.id);assert.equal(again.draft.revision,edited.revision);assert.equal(again.draft.title,'本人改过')
  await fs.writeFile(x.file,'\uFEFF'+JSON.stringify(x.raw))
  assert.equal((await importBundle(x.s,x.cache,image,await readBundle(x.file))).draft.id,d.id,'formatting-only changes remain the same import')
  x.raw.name='外部新版本';await x.write()
  const newer=await importBundle(x.s,x.cache,image,await readBundle(x.file))
  assert.notEqual(newer.draft.id,d.id);assert.equal(x.s.draft(d.id).title,'本人改过');assert.equal(x.s.snapshot().jobs.length,0)
})
test('preview-to-import changes and declared hash mismatches cannot create a draft',async t=>{
  const x=await setup(t),plan=await readBundle(x.file)
  await fs.appendFile(path.join(x.pack,'小红书版.mp4'),'changed')
  await assert.rejects(importBundle(x.s,x.cache,image,plan),/预览后已改变/)
  assert.equal(x.s.snapshot().drafts.length,0)
  x.raw.checksums={'成片.mp4':{sha256:'a'.repeat(64),size:1}};await x.write()
  await assert.rejects(readBundle(x.file),/摘要/)
})
test('YouTube manifest imports and exports descriptions, structured tags and video versions',async t=>{
  const x=await setup(t)
  delete x.raw.platforms.youtube.skip
  x.raw.platforms.youtube.desc='第一行\n第二行';x.raw.platforms.youtube.tags=['After Effects','AE']
  await x.write()
  const bundle=await readBundle(x.file)
  assert.equal(bundle.platforms.find(p=>p.id==='youtube').supported,true)
  const {draft}=await importBundle(x.s,x.cache,image,bundle)
  assert.equal(draft.variants.youtube.body,'第一行\n第二行')
  assert.deepEqual(draft.variants.youtube.tagList,['After Effects','AE'])
  const result=await exportBundle(x.s,x.cache,x.out,draft.id,draft.videos[0])
  const raw=(await readBundle(result.file)).raw.platforms.youtube
  assert.equal(raw.desc,'第一行\n第二行');assert.deepEqual(raw.tags,['After Effects','AE'])
})

test('Instagram manifest preserves exact captions, tags and its own video version',async t=>{
  const x=await setup(t)
  x.raw.platforms.instagram={caption:'首行就是标题\n保留原配文 #AE',topics:['AE','After Effects'],video:'小红书版.mp4',covers:[]}
  await x.write()
  const {draft}=await importBundle(x.s,x.cache,image,await readBundle(x.file))
  assert.equal(draft.variants.instagram.title,'');assert.equal(draft.variants.instagram.body,'首行就是标题\n保留原配文 #AE')
  assert.equal(draft.videoVersions[draft.videos[0]].instagram,draft.videoVersions[draft.videos[0]].xhs)
  const result=await exportBundle(x.s,x.cache,x.out,draft.id,draft.videos[0]),raw=(await readBundle(result.file)).raw.platforms.instagram
  assert.equal(raw.caption,'首行就是标题\n保留原配文 #AE');assert.deepEqual(raw.topics,['AE','After Effects'])
})

test('absolute, traversal, remote and junction escapes are rejected',async t=>{
  const x=await setup(t)
  for(const name of ['../escape.mp4','C:\\private.mp4','/etc/file.mp4','https://example.com/video.mp4','foo/../成片.mp4']){
    x.raw.video=name;await x.write();await assert.rejects(readBundle(x.file),/相对路径/)
  }
  const outside=path.join(x.root,'outside');await fs.mkdir(outside);await fs.copyFile(path.join(x.pack,'成片.mp4'),path.join(outside,'成片.mp4'))
  await fs.symlink(outside,path.join(x.pack,'link'),process.platform==='win32'?'junction':'dir')
  try{x.raw.video='link/成片.mp4';await x.write();await assert.rejects(readBundle(x.file),/越界/)}
  finally{await fs.unlink(path.join(x.pack,'link'))} // Remove only this fixture's junction before recursive temp cleanup.
})
test('export round trip verifies copied media, exact fields and unknown skipped platforms without overwriting',async t=>{
  const x=await setup(t),{draft}=await importBundle(x.s,x.cache,image,await readBundle(x.file))
  const a=await exportBundle(x.s,x.cache,x.out,draft.id,draft.videos[0]),b=await exportBundle(x.s,x.cache,x.out,draft.id,draft.videos[0])
  assert.notEqual(a.directory,b.directory)
  const p=await readBundle(a.file)
  assert.deepEqual(p.raw.custom,{retained:true});assert.equal(p.raw.platforms.youtube.skip,'本轮不发')
  assert.equal(p.platforms.find(p=>p.id==='xhs').body,'');assert.deepEqual(p.raw.platforms.xhs.topics,['After Effects','AE'])
  assert.notEqual(p.raw.video,p.raw.platforms.xhs.video)
  assert(p.raw.platforms.xhs.covers.includes('3x4'));assert(p.raw.covers['3x4'])
  for(const f of p.files.values())assert.deepEqual(p.raw.checksums[f.name],{sha256:f.sha256,size:f.size})
  const other=new Store(':memory:')
  try{const imported=await importBundle(other,path.join(x.root,'other-cache'),image,p);assert.equal(imported.draft.videos[0],draft.videos[0]);assert.deepEqual(imported.draft.videoVersions,draft.videoVersions)}finally{other.db.close()}
})
test('queue maps all six platform videos once, keeps blank copy and spaced tags, and freezes existing jobs',async t=>{
  const x=await setup(t),{draft}=await importBundle(x.s,x.cache,image,await readBundle(x.file))
  const accounts=['douyin','xhs','channels','bilibili','kuaishou','tiktok'].map(platform=>x.s.addAccount({platform,identity:'12345',name:platform,mode:'web'}))
  const d=x.s.save({...draft,targets:accounts.map(a=>a.id)}),ids=x.s.queue(d.id,d.revision,null),jobs=ids.map(id=>x.s.job(id))
  assert.equal(jobs.length,6);assert.equal(jobs[0].videoId,d.videos[0]);assert.equal(jobs[1].videoId,d.videoVersions[d.videos[0]].xhs)
  for(const [i,job] of jobs.entries()){
    const file=await require('../src/videos.cjs').videoPath(x.s,x.cache,job.id)
    assert.equal((await fingerprint(file)).sha256,i===1?d.videoVersions[d.videos[0]].xhs:d.videos[0])
  }
  assert.equal(jobs[1].body,'');assert.deepEqual(JSON.parse(jobs[1].videoTags),['After Effects','AE'])
  assert.deepEqual(x.s.queue(d.id,d.revision,null),ids)
  x.s.save({...d,videoVersions:{}})
  assert.equal(x.s.job(ids[1]).videoId,jobs[1].videoId)
  assert.throws(()=>x.s.save({...x.s.draft(d.id),videoVersions:{[d.videos[0]]:{xhs:'b'.repeat(64)}}}),/未导入/)
})
test('invalid schema and malformed platform fields are rejected and skipped known platforms cannot queue',async t=>{
  const x=await setup(t)
  x.raw.version=2;await x.write();await assert.rejects(readBundle(x.file),/结构或版本/)
  x.raw.version=1;x.raw.platforms.douyin.topics=[42];await x.write();await assert.rejects(readBundle(x.file),/标签无效/)
  x.raw.platforms.douyin.topics=['AE'];x.raw.platforms.douyin.skip='已经发过';await x.write()
  const {draft}=await importBundle(x.s,x.cache,image,await readBundle(x.file))
  const a=x.s.addAccount({platform:'douyin',identity:'owner',name:'隔离',mode:'web'}),d=x.s.save({...draft,targets:[a.id]})
  assert.throws(()=>x.s.queue(d.id,d.revision,null),/跳过/)
})
test('changed cached video blocks export and leaves no completed manifest',async t=>{
  const x=await setup(t),{draft}=await importBundle(x.s,x.cache,image,await readBundle(x.file))
  const row=x.s.db.prepare('SELECT filename FROM videos WHERE id=?').get(draft.videos[0]);await fs.appendFile(path.join(x.cache,row.filename),'tampered')
  await assert.rejects(exportBundle(x.s,x.cache,x.out,draft.id,draft.videos[0]),/缺失或已改变/)
  for(const f of await fs.readdir(x.out))assert(f.endsWith('.partial'))
})
test('different platform covers of the same ratio survive round trip and external compatibility is explicit',async t=>{
  const x=await setup(t),png=await fs.readFile(path.join(x.pack,'封面.png'))
  await fs.writeFile(path.join(x.pack,'专用.png'),Buffer.concat([png,Buffer.from('unique-cover')]))
  x.raw.covers['xhs-3x4']='专用.png';x.raw.platforms.xhs.covers=['xhs-3x4'];await x.write()
  const {draft}=await importBundle(x.s,x.cache,image,await readBundle(x.file)),result=await exportBundle(x.s,x.cache,x.out,draft.id,draft.videos[0])
  assert(result.warnings.some(w=>w.includes('外部发布器')))
  const p=await readBundle(result.file),key=p.raw.platforms.xhs.covers[0]
  assert.notEqual(p.files.get(p.raw.covers[key]).sha256,p.files.get(p.raw.covers['3x4']).sha256)
})
