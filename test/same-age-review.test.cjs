const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs/promises'),path=require('node:path'),os=require('node:os')
const {parse}=require('csv-parse/sync'),{Store}=require('../src/store.cjs'),{Library}=require('../src/library.cjs')
const {readSameAge,serialize,exportReview,ReviewSnapshots}=require('../src/same-age-review.cjs')
const H=3600000,D=24*H,NOW=Date.UTC(2026,10,16,12)
function setup(t){
  const s=new Store(':memory:');new Library(s);t.after(()=>s.db.close())
  for(const [id,p] of [['a','douyin'],['b','douyin'],['c','xhs']])s.db.prepare('INSERT INTO accounts(id,platform,name,identity,mode) VALUES(?,?,?,?,?)').run(id,p,id,id,'web')
  const work=(id,days=4,extra={})=>{
    const w={id,accountId:'a',platform:'douyin',title:id,url:'https://www.douyin.com/video/'+id,status:'已发布',posted:(NOW-days*D)/1000,...extra}
    s.db.prepare('INSERT INTO native_works(id,accountId,platform,itemId,title,url,status,posted,seen) VALUES(?,?,?,?,?,?,?,?,?)').run(id,w.accountId,w.platform,id,w.title,w.url,w.status,w.posted,NOW)
    return w
  }
  const sample=(w,hours,values,extra={})=>{
    const time=(w.posted<1e11?w.posted*1000:w.posted)+hours*H
    const metrics={...values,_source:'平台回读',_times:Object.fromEntries(Object.keys(values).map(k=>[k,time])),...extra}
    s.db.prepare('INSERT INTO native_samples VALUES(?,?,?)').run(w.id,time,JSON.stringify(metrics));return time
  }
  return {s,db:s.db,work,sample}
}
test('same-age comparison uses actual publication and nearest historical sample, never latest totals',t=>{
  const x=setup(t),a=x.work('old',9),b=x.work('new',4)
  x.sample(a,23,{views:100,likes:0});x.sample(a,25,{views:150});x.sample(a,100,{views:99999})
  x.sample(b,24,{views:200,likes:0})
  const r=readSameAge(x.db,{},NOW),old=r.rows.find(r=>r.workId==='old'),next=r.rows.find(r=>r.workId==='new')
  assert.equal(old.metrics.views,100);assert.equal(old.offsetMinutes,-60);assert.equal(old.metrics.likes,0)
  assert.equal(next.baseline.workId,'old');assert.equal(next.delta,100);assert.equal(next.changePercent,100)
  assert.equal(r.counts.paired,1);assert.equal(r.groups[0].median,150)
})
test('missing, carried and invalid fields remain null while genuine zero stays zero',t=>{
  const x=setup(t),a=x.work('a'),b=x.work('b',3)
  const at=x.sample(a,24,{views:999,likes:0},{_times:{views:(a.posted*1000)+H,likes:a.posted*1000+24*H}})
  x.sample(b,24,{views:0,comments:-1})
  const r=readSameAge(x.db,{},NOW),old=r.rows.find(r=>r.workId==='a'),next=r.rows.find(r=>r.workId==='b')
  assert.equal(old.status,'missing_metric');assert.equal(old.metrics.views,null);assert.equal(old.metrics.likes,0);assert.deepEqual(old.staleFields,['views'])
  assert.equal(next.metrics.views,0);assert.equal(next.metrics.comments,null)
  assert.equal(readSameAge(x.db,{metric:'likes'},NOW).rows.find(r=>r.workId==='a').status,'ready')
  assert.equal(old.sampleAt,at)
})
test('tolerance and pair age gap are enforced; future and immature data cannot backfill checkpoints',t=>{
  const x=setup(t),a=x.work('a',9),b=x.work('b',4),young=x.work('young',.9),future=x.work('future',-1),none=x.work('none',3,{posted:null}),pending=x.work('pending',2,{status:'定时发布'})
  x.sample(a,18,{views:10});x.sample(b,30,{views:20});x.sample(young,20,{views:30})
  const late=x.work('late',2);x.sample(late,31,{views:1})
  const r=readSameAge(x.db,{},NOW),by=id=>r.rows.find(r=>r.workId===id)
  assert.equal(by('a').status,'ready');assert.equal(by('b').status,'ready');assert.equal(by('b').baseline,null)
  assert.equal(by('young').status,'not_due');assert.equal(by('future').status,'future_posted');assert.equal(by('none').status,'unknown_posted');assert.equal(by('pending').status,'unpublished');assert.equal(by('late').status,'no_sample')
  assert.equal(readSameAge(x.db,{toleranceHours:0},NOW).counts.ready,0)
})
test('platform, account, media type, visibility, source and legacy time basis never mix baselines',t=>{
  const x=setup(t)
  const records=[x.work('base',9),x.work('peer',8),x.work('account',7,{accountId:'b'}),x.work('platform',6,{accountId:'c',platform:'xhs'}),x.work('article',5,{url:'https://www.bilibili.com/read/cv123'}),x.work('private',4,{status:'仅自己可见'}),x.work('report',3),x.work('legacy',2),x.work('unknown1',4,{url:'https://www.xiaohongshu.com/explore/1'}),x.work('unknown2',3,{url:'https://www.xiaohongshu.com/explore/2'})]
  for(const w of records)x.sample(w,24,{views:10})
  x.db.prepare('UPDATE native_samples SET metrics=? WHERE workId=?').run(JSON.stringify({views:10,_source:'平台报表',_times:{views:(NOW-3*D)+24*H}}),'report')
  x.db.prepare('UPDATE native_samples SET metrics=? WHERE workId=?').run(JSON.stringify({views:10,_source:'平台回读'}),'legacy')
  const r=readSameAge(x.db,{},NOW)
  assert.equal(r.counts.paired,1);assert.equal(r.rows.find(r=>r.workId==='peer').baseline.workId,'base')
  assert.equal(readSameAge(x.db,{accountId:'b'},NOW).rows.length,1)
  assert.equal(readSameAge(x.db,{platform:'xhs'},NOW).rows.length,1)
})
test('malformed samples and parameters fail visibly without writing data',t=>{
  const x=setup(t),a=x.work('bad');x.sample(a,24,{views:1})
  x.db.prepare('UPDATE native_samples SET metrics=?').run('{bad')
  assert.equal(readSameAge(x.db,{},NOW).rows[0].status,'invalid_sample')
  for(const opt of [{ageHours:2},{toleranceHours:-1},{metric:'revenue'},{platform:'none'},{accountId:'missing'}])assert.throws(()=>readSameAge(x.db,opt,NOW))
  assert.equal(x.s.snapshot().jobs.length,0);assert.equal(x.db.prepare('SELECT count(*) n FROM native_samples').get().n,1)
})
test('zero baseline produces a real difference and an unavailable percentage',t=>{
  const x=setup(t),a=x.work('old',9),b=x.work('new',4)
  x.sample(a,24,{views:0});x.sample(b,24,{views:5})
  const row=readSameAge(x.db,{},NOW).rows.find(r=>r.workId==='new')
  assert.equal(row.delta,5);assert.equal(row.changePercent,null)
})
test('CSV and JSON retain nulls, timestamps, scope and formula-safe text',t=>{
  const x=setup(t),a=x.work('zero',4,{title:'=SUM(1,2)\n带引号"测试"'});x.sample(a,24,{views:0})
  const report=readSameAge(x.db,{},NOW),json=JSON.parse(serialize(report,'json'))
  assert.equal(json.rows[0].metrics.likes,null);assert.equal(json.rows[0].metrics.views,0)
  const csv=parse(serialize(report,'csv'),{bom:true,columns:true})
  assert.equal(csv[0].views,'0');assert.equal(csv[0].likes,'');assert(csv[0].title.startsWith("'="));assert(csv[0].postedAtUTC.endsWith('Z'))
  assert.equal(csv[0].toleranceHours,'6');assert.equal(csv[0].viewsTimeUTC,csv[0].sampleAtUTC)
  assert.equal(csv[0].comparisonMetric,'views');assert(csv[0].missingFields.includes('likes'))
})
test('exports use the reviewed snapshot and never overwrite an existing file',async t=>{
  const x=setup(t),a=x.work('a');x.sample(a,24,{views:1})
  const snapshots=new ReviewSnapshots(),r=snapshots.put(readSameAge(x.db,{},NOW))
  x.db.prepare('UPDATE native_samples SET metrics=?').run('{"views":999}')
  assert.equal(snapshots.get(r.token).rows[0].metrics.views,1)
  assert.throws(()=>snapshots.get('unknown'),/过期/)
  const root=await fs.mkdtemp(path.join(os.tmpdir(),'fatio-age-export-')),file=path.join(root,'review.json')
  try{const out=await exportReview(snapshots.get(r.token),file,'json');assert.equal(out.rows,1);assert.equal(JSON.parse(await fs.readFile(file,'utf8')).rows[0].metrics.views,1);await assert.rejects(exportReview(snapshots.get(r.token),file,'json'),{code:'EEXIST'})}
  finally{assert.equal(path.dirname(await fs.realpath(root)),await fs.realpath(os.tmpdir()));await fs.rm(root,{recursive:true,force:true,maxRetries:4})}
})
test('task due and creation times never replace posted time, including legacy millisecond dates',t=>{
  const x=setup(t),video='f'.repeat(64)
  x.db.prepare('INSERT INTO videos(id,name,filename,size) VALUES(?,?,?,?)').run(video,'fixture.mp4','fixture.mp4',1)
  const draft=x.s.save({kind:'video',title:'只认实际发表',body:'隔离',xText:'',targets:['a'],videos:[video]})
  const [jobId]=x.s.queue(draft.id,draft.revision,NOW+10*D,NOW-20*D)
  const w=x.work('actual',4);x.sample(w,24,{views:7});x.db.prepare('UPDATE native_works SET jobId=? WHERE id=?').run(jobId,w.id)
  const row=readSameAge(x.db,{},NOW).rows[0]
  assert.equal(row.status,'ready');assert.equal(row.targetAt,w.posted*1000+24*H)
  x.db.prepare('UPDATE native_works SET posted=posted*1000 WHERE id=?').run(w.id)
  const legacy=readSameAge(x.db,{},NOW).rows[0]
  assert.equal(legacy.postedAt,row.postedAt);assert.equal(legacy.metrics.views,7)
  assert.equal(x.s.job(jobId).due,NOW+10*D)
})
