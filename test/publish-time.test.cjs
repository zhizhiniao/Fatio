const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path')
const {zone,instant,wallAt,normalizeSchedule,publicationCheck}=require('../src/publish-time.cjs')
const {Store}=require('../src/store.cjs'),{importVideos}=require('../src/videos.cjs')
const {publicationMatches}=require('../src/queue-reconcile.cjs')
test('one instant converts across date boundaries and variable DST offsets',()=>{
  const at=instant('2026-11-17T18:00','Asia/Shanghai')
  assert.equal(wallAt(at,'America/Denver'),'2026-11-17T03:00')
  assert.equal(wallAt(at,'UTC-08:00'),'2026-11-17T02:00')
  assert.equal(wallAt(instant('2026-07-01T18:00','Asia/Shanghai'),'America/Denver'),'2026-07-01T04:00')
  assert.equal(wallAt(instant('2026-01-01T02:00','Asia/Shanghai'),'America/Los_Angeles'),'2025-12-31T10:00')
  assert.equal(zone('(UTC+08:00) 北京'),'UTC+08:00')
})
test('invalid, ambiguous and nonexistent wall times never silently normalize',()=>{
  for(const value of ['2026-02-30T12:00','2026-11-17T25:00','2026-11-17 18:00'])assert.throws(()=>instant(value,'UTC'))
  assert.throws(()=>instant('2026-03-08T02:30','America/Denver'),/不存在/)
  assert.throws(()=>instant('2026-11-01T01:30','America/Denver'),/重复/)
  assert.throws(()=>instant('2026-11-17T12:00','unknown'))
  assert.throws(()=>normalizeSchedule({wallTime:'2026-11-17T12:00',timeZone:'UTC'},Date.parse('2026-11-17T11:59Z')),/一分钟/)
})
test('platform scheduling is persistent, separate from due time and does not bypass deduplication',async()=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'fatio-time-')),db=path.join(root,'db.sqlite')
  let s=new Store(db)
  try{
    const a=s.addAccount({platform:'douyin',name:'隔离',identity:'owner',mode:'web'})
    const [video]=await importVideos(s,root,[path.resolve('test/fixtures/clip.mp4')])
    const d=s.save({title:'隔离定时稿件',body:'仅本机模拟',xText:'',targets:[a.id],kind:'video',videos:[video]})
    const now=Date.now(),p={wallTime:wallAt(Math.ceil((now+86400000)/60000)*60000,'UTC'),timeZone:'UTC'}
    assert.throws(()=>s.queue(d.id,d.revision,now+100000,now,p),/不能同时/)
    const [id]=s.queue(d.id,d.revision,null,now,p)
    assert.equal(s.job(id).due,now)
    const plan=JSON.parse(s.job(id).platformSchedule)
    assert.equal(plan.at,instant(p.wallTime,p.timeZone))
    assert.deepEqual(s.queue(d.id,d.revision,null,now,p),[id])
    assert.throws(()=>s.queue(d.id,d.revision,null,now),/安排不同/)
    assert.throws(()=>s.reschedule(id,now+100000),/不能用本地日历/)
    s.db.close();s=new Store(db);assert.deepEqual(JSON.parse(s.job(id).platformSchedule),plan)
    const article=s.save({title:'图文定时',body:'正文',xText:'',targets:[a.id]})
    assert.throws(()=>s.queue(article.id,article.revision,null,now,p),/视频网页平台/)
  }finally{s.db.close();assert.equal(path.dirname(fs.realpathSync(root)),fs.realpathSync(os.tmpdir()));fs.rmSync(root,{recursive:true,force:true,maxRetries:4})}
})
test('actual publication is separate from scheduled and pending timestamps',()=>{
  const at=Date.parse('2026-11-17T10:00Z'),p={at,timeZone:'Asia/Shanghai'}
  assert.equal(publicationCheck(p,{posted:at/1000,status:'定时发布'},at+100000).status,'pending')
  assert.equal(publicationCheck(p,{posted:null,status:'已发布'},at+100000).status,'unknown')
  assert.equal(publicationCheck(p,{posted:at/1000+30,status:'已发布'},at+100000).status,'matched')
  assert.equal(publicationCheck(p,{posted:at/1000+60,status:'已发布'},at+100000).status,'different')
})
test('a platform post scheduled more than seven days ahead can be matched after publication',()=>{
  const created=Date.parse('2026-11-01T00:00Z'),at=created+30*86400000
  const j={id:'j',title:'这是隔离定时内容测试',body:'',created,due:created,platformSchedule:JSON.stringify({at})}
  const item={itemId:'w',url:'https://example.com/post',title:j.title,status:'已发布',publishedAt:at/1000}
  assert.equal(publicationMatches([j],[item],at+60000).length,1)
  assert.equal(publicationMatches([j],[{...item,publishedAt:created/1000+3600}],at+60000).length,0)
})
