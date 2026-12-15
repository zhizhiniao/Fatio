'use strict'
const { Library } = require('../src/library.cjs')
const { TopicRadar } = require('../src/topic-radar.cjs')
const { ContentReviews } = require('../src/content-reviews.cjs')

module.exports=function seedRadar(store){
  const {db}=store
  const lib = new Library(store), radar = new TopicRadar(store)
  const reviews = new ContentReviews(store,lib,{})
  const now=Date.now(), day=86400000
  const card=(id,title,video,purpose='long',score=84)=>radar.addCandidate({
    id,title,purpose,form:'录屏实测',node:'主推 · 实操 · 接口稳定性',
    evidence:{profile:'a',video,work:'免费接口做长任务的真实体验',by:'技术手记 · douyin',mult:2.7,tier:'potential'},
    scores:{fit:score,pain:score,hot:score},quotes:[[id==='later'?'视频生成失败，怎么判断卡在了哪一步？':'免费额度能跑完一个长任务吗？',5,true]],
    why:['先核对实际任务完成率，再讨论价格。','一条提问，尚未做对照。'],
    opportunity:{x:({topic:72,echo:32,later:54,stale:62})[id],y:({topic:73,echo:54,later:39,stale:28})[id],why:'有可对照的完成记录',purpose,short:({topic:'接口实测',echo:'任务对照',later:'故障定位',stale:'工具入门'})[id],next:'记录完成时间和重试次数。'}
  })
  card('topic','免费接口跑长任务，中途断了还省钱吗？','one')
  card('echo','同一批任务，换接口值不值？','one','grow',65)
  card('later','如何找出视频生成卡住的那一步？','two','long',75)
  radar.evaluate('later',{decision:'later',scores:{fit:70,pain:70,hot:70},reasons:['要先实测','还缺素材']})
  card('stale','早期工具入门指南','prev','grow',99)
  db.prepare('UPDATE topic_candidates SET created=? WHERE id=?').run(now-12*day,'stale')
  db.prepare('INSERT INTO accounts(id,platform,name,identity,mode) VALUES(?,?,?,?,?)').run('a','douyin','运营样例','fake','web')
  const work='work-a',posted=now-9*day
  db.prepare('INSERT INTO native_works(id,accountId,platform,itemId,title,url,status,posted,seen) VALUES(?,?,?,?,?,?,?,?,?)')
    .run(work,'a','douyin','007','长任务实测，重试到底花了多少时间？','https://example.org/video/7','已发布',posted,now)
  for(const [hours,count] of [[24,13],[168,46]]){
    const t=posted+hours*3600000
    db.prepare('INSERT INTO native_samples VALUES(?,?,?)').run(work,t,JSON.stringify({collects:count,views:400,_source:'平台回读',_times:{collects:t,views:t}}))
  }
  const content=reviews.contentId(work)
  const next='补一组相同任务在高峰时段的对照。'
  db.prepare('UPDATE content_reviews SET next=?,confirmed=1 WHERE contentId=?').run(next,content)
  return {content,next}
}
