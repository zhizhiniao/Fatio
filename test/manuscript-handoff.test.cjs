'use strict'
const {test}=require('node:test')
const assert=require('node:assert/strict')
const {createHash}=require('node:crypto')
const {Store}=require('../src/store.cjs')
const {Library}=require('../src/library.cjs')
const {ContentReviews}=require('../src/content-reviews.cjs')
const {registerProduction}=require('../src/production.cjs')

function setup(t){
  const store=new Store(':memory:'), db=store.db, handlers={}
  t.after(()=>db.close())
  new ContentReviews(store,new Library(store),{})
  // 不启动定时读取账号的任务。
  t.mock.method(global,'setInterval',()=>({unref(){}}))
  registerProduction((key,fn)=>{handlers[key]=fn},store,{},null,'.')
  const source={id:'original',title:'长任务对照',body:'同一套素材，不同发布格式。'}
  handlers['production-save'](0,{topics:[],drafts:[source]})
  return {store,db,source,handoff:handlers['production-handoff'],receipts:handlers['production-receipts']}
}

test('旧图文与新视频分别复用本人修改，回执都能找回原稿',t=>{
  const {store,db,source,handoff,receipts}=setup(t)
  const article=store.save({kind:'article',title:'已改标题',body:'我的图文稿',targets:[],assets:[],xText:''})
  const digest=createHash('sha256').update(JSON.stringify([source.title,source.body])).digest('hex')
  db.prepare('INSERT INTO production_handoffs VALUES(?,?,?)').run(source.id,digest,article.id)
  assert.equal(handoff(source.id).id,article.id)
  const video=handoff(source.id,'video')
  assert.notEqual(video.id,article.id)
  assert.equal(video.kind,'video')
  assert.deepEqual([video.title,video.body],[source.title,source.body])
  assert.deepEqual(video.videos,[])
  assert.deepEqual(video.targets,[])
  store.save({...video,body:'我的视频稿'})
  assert.equal(handoff(source.id,'video').body,'我的视频稿')
  assert.equal(handoff(source.id,'article').body,'我的图文稿')
  assert.equal(db.prepare('SELECT count(*) n FROM drafts').get().n,2)
  assert.equal(db.prepare('SELECT count(*) n FROM jobs').get().n,0)
  const now=Date.now()
  const owner=store.addAccount({platform:'douyin',identity:'sample',name:'样例',mode:'web'})
  for(const d of [article,video]){
    db.prepare("INSERT INTO jobs(id,draftId,accountId,title,body,fingerprint,due,created,status) VALUES(?,?,?,?,?,?,?,?,'published')")
      .run(d.kind,d.id,owner.id,d.title,d.body,d.id,now,now)
    db.prepare("INSERT INTO native_works(id,accountId,platform,itemId,title,url,status,posted,seen,jobId) VALUES(?,?,'douyin',?,?,?,'已发布',?,?,?)")
      .run(d.kind,owner.id,d.kind,d.title,'https://example.org/'+d.kind,now,now,d.kind)
  }
  assert.deepEqual(receipts().map(w=>w.manuscript),[source.id,source.id])
})

test('变更原稿另建版本，空稿与无效格式不产生运营草稿',t=>{
  const {db,source,handoff}=setup(t)
  const first=handoff(source.id,'video')
  const revise=body=>db.prepare('UPDATE production_state SET data=? WHERE id=1')
    .run(JSON.stringify({topics:[],drafts:[{...source,body}]}))
  revise('新的实测数据。')
  assert.notEqual(handoff(source.id,'video').id,first.id)
  assert.throws(()=>handoff(source.id,'other'),/图文或视频/)
  revise('  ')
  assert.throws(()=>handoff(source.id,'video'),/保存正文/)
  assert.equal(db.prepare('SELECT count(*) n FROM drafts').get().n,2)
})
