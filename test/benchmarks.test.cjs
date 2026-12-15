const test = require('node:test')
const assert = require('node:assert/strict')
const { Store } = require('../src/store.cjs')
const { Benchmarks, profileLink, videoRow } = require('../src/benchmarks.cjs')

test('profile identity rejects unrelated origins and single works; XHS keeps its access parameters', () => {
  for (const u of ['https://www.douyin.com.evil.test/user/abc','file:///user/author',
    'https://www.douyin.com/video/123456789','https://abc@www.douyin.com/user/abc']) assert.throws(() => profileLink(u))
  const id = 'a'.repeat(24), url = 'https://www.xiaohongshu.com/user/profile/' + id
  assert.deepEqual(profileLink(url + '?tracking=foo&xsec_token=bar'),{platform:'xhs',uid:id,url:url+'?xsec_token=bar'})
})

test('refresh retains saved videos, isolates creators and preserves previous data on failure', () => {
  const s = new Store(':memory:'), repo = new Benchmarks(s)
  try {
    const id = repo.add('https://douyin.com/user/sample'), p = repo.profile(id)
    assert.equal(repo.add(p.url+'?track=1'),id)
    const item = { aweme_id:'123456789', author:{sec_uid:p.uid,nickname:'博主'}, desc:'视频文案',
      video:{}, create_time:1700000000, statistics:{digg_count:0} }
    assert.equal(videoRow(p,{...item,author:{sec_uid:'other'}}),null)
    assert.equal(videoRow(p,{...item,images:[{}]}),null)
    const row = videoRow(p,item)
    repo.merge(id,{rows:[row],name:row.name})
    repo.save(id,row.id,true)
    repo.merge(id,{rows:[{...row,title:'更新标题',likes:10}],name:''})
    repo.merge(id,{rows:[],name:''})
    assert.throws(() => repo.merge(id,{rows:[{...row,title:null}],name:'错误'}))
    assert.equal(repo.list().videos.length,1)
    assert.equal(repo.list().videos[0].saved,1)
    assert.equal(repo.list().videos[0].likes,10)
    assert.equal(repo.list().videos[0].published,1700000000000)
    assert.equal(repo.workUrl(id,row.id),'https://www.douyin.com/video/123456789')
    repo.remove(id)
    assert.equal(repo.list().videos.length,0)
    assert.throws(() => repo.merge(id,{rows:[row]}))
  } finally { s.db.close() }
})

test('XHS video cards require the locked author and retain access to the original', () => {
  const uid = 'a'.repeat(24), p = {platform:'xhs',uid}, id = 'b'.repeat(24)
  const item = { id, xsecToken:'sample', noteCard:{type:'video',displayTitle:'样片',user:{userId:uid}} }
  const row = videoRow(p,item)
  assert.equal(row.title,'样片')
  assert.match(row.url,/xsec_token=sample/)
  assert.equal(videoRow({...p,uid:'unknown'},item),null)
  assert.equal(videoRow(p,{...item,noteCard:{...item.noteCard,type:'normal'}}),null)
})

test('all catalog platforms can be followed without changing operators or inventing a homepage', () => {
  const {platforms}=require('../src/catalog.cjs')
  const samples={instagram:'nasa',youtube:'@NASA',douyin:'https://douyin.com/user/sample',kuaishou:'sample',
    tiktok:'@nasa',bilibili:'1234',xhs:'https://www.xiaohongshu.com/user/profile/'+'a'.repeat(24),
    channels:'测试视频号',wechat:'test_wechat',toutiao:'sample',zhihu:'sample',x:'NASA',xiaobot:'sample',weibo:'123456',
    other:'https://vimeo.com/staff'}
  const s=new Store(':memory:'),repo=new Benchmarks(s)
  try {
    for(const key of [...Object.keys(platforms),'other']){
      const id=repo.add(samples[key],key)
      assert.equal(repo.profile(id).platform,key)
      assert.equal(repo.add(samples[key],key),id)
    }
    assert.equal(repo.profile(repo.add('test_wechat','wechat')).url,'')
    assert.throws(()=>repo.add('https://www.youtube.com/watch?v=12345678901','other'))
    assert.throws(()=>repo.add('https://127.0.0.1/test','other'))
    assert.throws(()=>repo.add('https://www.tiktok.com/@one/video/123456789','other'))
  } finally {s.db.close()}
})

test('TikTok keeps only the selected creator and preserves real zeroes through sparse refreshes',()=>{
  const {tiktokRows}=require('../src/benchmark-public.cjs')
  const s=new Store(':memory:'),repo=new Benchmarks(s)
  try{
    const id=repo.add('@NASA','tiktok'),p=repo.profile(id)
    const own={id:'123456789123456789',author:{uniqueId:'NASA'},video:{},stats:{diggCount:0,shareCount:4,commentCount:2,collectCount:3}}
    const rows=tiktokRows(p,[own,{...own,author:{uniqueId:'other'}}])
    assert.equal(rows.length,1)
    repo.merge(id,{name:'NASA',profile:{followers:200,workCount:0},rows})
    repo.merge(id,{rows:tiktokRows(p,[{...own,stats:{}}])})
    assert.equal(repo.profile(id).workCount,0)
    assert.equal(repo.list().videos[0].likes,0)
    assert.equal(JSON.parse(repo.list().videos[0].metadata).collects,3)
    assert.equal(repo.workUrl(id,own.id),'https://www.tiktok.com/@nasa/video/'+own.id)
  }finally{s.db.close()}
})

test('public Douyin hydration matches creator even when the signed-in visitor appears first',()=>{
  const {douyinPublicAuthor}=require('../src/benchmark-public.cjs')
  const data={visitor:{secUid:'viewer',nickname:'登录用户',followerCount:4},page:{user:{secUid:'creator',nickname:'目标',followerCount:28945,awemeCount:21}}}
  const scripts=[encodeURIComponent(JSON.stringify(data))]
  assert.equal(douyinPublicAuthor(scripts,'creator').followers,28945)
  assert.equal(douyinPublicAuthor(scripts,'unknown'),null)
})

test('Douyin share text follows only official creator redirects and ignores an unverified numeric prefix',async()=>{
  const {shareUrl,resolveShare,searchAccount}=require('../src/douyin-profile-input.cjs')
  const link=shareUrl('67790100407:长按复制此条消息。 https\\://v.douyin.com/E8qVPW6FTiU/')
  assert.equal(link.hostname,'v.douyin.com')
  const next=async()=> 'https://www.iesdouyin.com/share/user/MS4wExample/?share_from=test'
  assert.equal(await resolveShare(link,next),'https://www.douyin.com/user/MS4wExample')
  for(const bad of ['https://outside.example/user/MS4wExample','https://www.douyin.com/video/12345','http://www.douyin.com/user/MS4wExample']){
    let calls=0
    await assert.rejects(resolveShare(link,async()=>{calls++;return bad}))
    assert.equal(calls,1)
  }
  assert.equal(shareUrl('https://v.douyin.com.attacker.test/test'),null)
  const user={sec_uid:'MS4wExample',nickname:'测试作者',unique_id:'67790100407'}
  assert.equal(searchAccount(user,'67790100407').exact,true)
  assert.equal(searchAccount({...user,unique_id:'other',short_id:'67790100407'},'67790100407').exact,false)
})
