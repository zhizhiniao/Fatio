'use strict'
const test=require('node:test')
const assert=require('node:assert/strict')
const vm=require('node:vm')
const fs=require('node:fs')
const {Store}=require('../src/store.cjs')
const {Library}=require('../src/library.cjs')
const {ContentReviews}=require('../src/content-reviews.cjs')

function setup(t){
  const store=new Store(':memory:'), db=store.db
  t.after(()=>db.close())
  const reviews=new ContentReviews(store,new Library(store),{})
  const targets=['douyin','xhs'].map(platform=>store.addAccount({name:platform,identity:platform,mode:'web',platform}).id)
  const [base,portrait,other]=['a','b','c'].map(letter=>letter.repeat(64))
  for(const id of [base,portrait,other])db.prepare('INSERT INTO videos VALUES(?,?,?,?)').run(id,id+'.mp4',id,200)
  const draft=store.save({kind:'video',title:'同标题',body:'同文案',xText:'',targets,videos:[base,other],videoVersions:{[base]:{xhs:portrait}}})
  const now=Date.now()
  const queue=d=>store.queue(d.id,d.revision,null,now).map(id=>store.job(id))
  const receive=job=>{
    const a=store.account(job.accountId)
    db.prepare("INSERT INTO native_works(id,accountId,platform,itemId,title,url,status,posted,seen,jobId) VALUES(?,?,?,?,?,?,'已发布',?,?,?)")
      .run(job.id,a.id,a.platform,job.id,job.title,'https://example.org/video/'+job.id,now,now,job.id)
  }
  return {store,db,reviews,draft,base,portrait,other,queue,receive}
}

function render(store,job){
  const env={document:{addEventListener(){}},data:{jobs:store.snapshot().jobs},analyticsData:null,
    groups:{done:['published'],attention:['uncertain'],pending:['queued']},states:{queued:'排期'},
    button:(label,action,id)=>'<button data-action="'+action+'" data-id="'+id+'">'+label+'</button>',
    nickname:a=>a.name,accountById:id=>store.account(id),platforms:{douyin:'抖音',xhs:'小红书'},
    escape:String,badge:String,icon:String,fmtDate:String}
  const src=fs.readFileSync(require.resolve('../ui/queue-workbench.js'),'utf8')
  return vm.runInNewContext(src+'\nqueueInspectorHTML',env)(job)
}

test('同母片跨版本合看，独立母片分开，取消不扩大到其他版本',t=>{
  const {store,draft,base,portrait,other,queue}=setup(t)
  const jobs=queue(draft)
  assert.deepEqual(jobs.map(j=>j.videoId),[base,other,portrait,other])
  assert.deepEqual(jobs.map(j=>j.baseVideoId),[base,other,base,other])
  assert.ok(jobs[0].videoBatchId)
  assert.equal(new Set(jobs.map(j=>j.videoBatchId)).size,1)
  const html=render(store,jobs[0])
  assert.match(html,/同一母片 · 2 个版本/)
  for(const j of jobs)assert.equal(html.includes('data-target-job="'+j.id+'"'),j.baseVideoId===base)
  assert.doesNotMatch(html,/cancel-pending/)
  assert.match(render(store,jobs[1]),/cancel-pending/)
  store.cancel(jobs[0].id)
  assert.equal(store.job(jobs[2].id).status,'queued')
  assert.throws(()=>store.cancelPending([jobs[2].id,jobs[0].id]))
  assert.equal(store.job(jobs[2].id).status,'queued')
})

test('跨版复盘按不可变批次与母片建组，重复入队、修改草稿、手动拆分不破坏原关系',t=>{
  const {store,reviews,draft,queue,receive}=setup(t)
  const first=queue(draft)
  assert.deepEqual(queue(draft),first)
  const second=queue(store.save({...draft,title:'改过标题',videoVersions:{}}))
  assert.notEqual(first[0].videoBatchId,second[0].videoBatchId)
  for(const j of [...first,...second])receive(j)
  const ids=first.map(j=>reviews.contentId(j.id))
  assert.equal(ids[0],ids[2])
  assert.equal(ids[1],ids[3])
  assert.notEqual(ids[0],ids[1])
  assert.notEqual(ids[0],reviews.contentId(second[0].id))
  reviews.unlink(first[2].id)
  assert.notEqual(reviews.contentId(first[2].id),ids[0])
})

test('历史任务缺母片和批次时只保留已有成片关系，不推测横竖版本',t=>{
  const {db,store,reviews,draft,queue,receive}=setup(t)
  const jobs=queue(draft)
  db.exec('UPDATE jobs SET videoBatchId=NULL,baseVideoId=NULL')
  for(const j of jobs)receive(j)
  const first=store.job(jobs[0].id)
  assert.ok(!render(store,first).includes('data-target-job="'+jobs[2].id+'"'))
  assert.notEqual(reviews.contentId(first.id),reviews.contentId(jobs[2].id))
})
