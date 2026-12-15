const test = require('node:test'), assert = require('node:assert/strict')
const {works} = require('../src/youtube-studio.cjs')
const {accountInput,receiptUrl,editorUrl} = require('../src/platforms.cjs')
const {canonicalId} = require('../src/platform-data.cjs')
const {videoRoute} = require('../src/video-handoff.cjs')
const {publicCatalog} = require('../src/catalog.cjs')
const {publicationMatches} = require('../src/queue-reconcile.cjs')
const uid = 'UCabcdefghijklmnopqrstuv', user = {uid}
const id = 'abcdefghijk'
const row = (over={}) => ({href:'https://studio.youtube.com/video/'+id+'/edit',title:'同名测试作品',visibility:'Public',date:'Published',views:'1,234',comments:'0',likes:'',...over})
const page = rows => ({ready:true,more:false,rows})

test('YouTube accounts bind stable channel IDs and expose only video capabilities', () => {
  const a = accountInput({platform:'youtube',identity:uid,name:'频道',mode:'web'})
  assert.equal(a.identity,uid)
  for (const identity of ['@handle','name@gmail.com','UCshort']) assert.throws(()=>accountInput({...a,identity}),/频道 ID/)
  const p=publicCatalog().youtube
  assert.equal(p.login,true);assert.equal(p.syncWorks,true);assert.equal(p.video,true);assert.equal(p.article,false)
  assert.deepEqual(p.coverSlots,{wide:'wide'})
  assert.equal(editorUrl(a,'video'),'https://studio.youtube.com/channel/'+uid+'/videos/upload?d=ud')
  assert.equal(videoRoute('youtube',editorUrl(a,'video'),false),true)
  for (const u of ['https://studio.youtube.com/video/'+id+'/edit',editorUrl(a,'video')+'&id='+id,'https://evil.test/channel/'+uid+'/videos/upload?d=ud']) assert.equal(videoRoute('youtube',u,false),false)
})
test('YouTube receipts retain video IDs across watch, Shorts and short links', () => {
  for (const u of ['https://youtu.be/'+id+'?si=tracking','https://www.youtube.com/shorts/'+id,'https://www.youtube.com/watch?v='+id+'&t=2']) {
    const url=receiptUrl({platform:'youtube'},u)
    assert.equal(url,'https://www.youtube.com/watch?v='+id);assert.equal(canonicalId('youtube',url),id)
  }
  for (const u of ['https://studio.youtube.com/video/'+id+'/edit','https://youtube.com.evil.test/watch?v='+id,'https://www.youtube.com/watch','https://www.youtube.com/playlist?list='+id]) assert.throws(()=>receiptUrl({platform:'youtube'},u))
})
test('YouTube separates public, unlisted, private, draft and scheduled works', () => {
  const labels=[['Public','Published','已发布'],['Private','Published','私密'],['Unlisted','Published','不公开'],['Public','Scheduled','定时待发布'],['Private','Draft','草稿'],['unknown','Published','状态待核对']]
  for (const [visibility,date,status] of labels) assert.equal(works(page([row({visibility,date})]),user).items[0].status,status)
  assert.equal(works(page([]),user).next,null)
  assert.equal(works({...page([]),more:true},user,'1').next,'2')
})
test('YouTube leaves rounded counts and publication calendar dates unknown', () => {
  let item=works(page([row({date:'Nov 15, 2026'})]),user).items[0]
  assert.equal(item.views,1234);assert.equal(item.comments,0);assert.equal(item.likes,null);assert.equal(item.shares,null);assert.equal(item.publishedAt,null)
  for (const views of ['1.2K','1万','—','1,2','95%','']) assert.equal(works(page([row({views})]),user).items[0].views,null)
  const exactTime=new Date(Date.now()-60000).toISOString()
  item=works(page([row({exactTime})]),user).items[0];assert.equal(item.publishedAt,Math.floor(Date.parse(exactTime)/1000))
  assert.equal(works(page([row({exactTime,visibility:'Private'})]),user).items[0].publishedAt,null)
  assert.equal(works(page([row({exactTime:new Date(Date.now()+60000).toISOString()})]),user).items[0].publishedAt,null)
})
test('YouTube rejects uncertain structures, duplicate IDs and off-site links', () => {
  assert.throws(()=>works({ready:false,rows:[]},user),/就绪/)
  assert.throws(()=>works(page([row()]),{uid:'nickname'}),/就绪/)
  assert.throws(()=>works(page([row(),row()]),user),/唯一/)
  assert.throws(()=>works(page([row({href:'https://evil.test/video/'+id+'/edit'})]),user),/唯一/)
})
test('YouTube automatic recognition cannot claim private, draft or scheduled uploads', () => {
  const now=Date.now(),j={id:'j',platform:'youtube',videoId:'v',title:'同名测试作品',body:'',created:now-60000,due:now-60000,receipt:id}
  for (const visibility of ['Private','Unlisted','Draft','Scheduled']) {
    const item=works(page([row({visibility,date:visibility})]),user).items[0]
    assert.equal(publicationMatches([j],[item],now).length,0)
  }
  assert.equal(publicationMatches([j],works(page([row()]),user).items,now).length,1)
  assert.equal(publicationMatches([{...j,receipt:''}],works(page([row()]),user).items,now).length,0,'date-only rows cannot satisfy a time window')
})
test('YouTube reads paged owned IDs, never the first matching title, and rechecks the channel', async () => {
  const {readPublished}=require('../src/youtube-studio.cjs')
  let current=0,checks=0,switched=false
  const pages=[{...page([row()]),more:true,previous:false},{...page([row({href:'https://studio.youtube.com/video/123456789ab/edit'})]),previous:true}]
  const wc={executeJavaScript:async script=>{
    if(script.includes('function channelIdentity'))return {user:{uid:switched && ++checks>1?'UCzzzzzzzzzzzzzzzzzzzzzz':uid,name:'测试频道'}}
    if(script.includes('function readRows'))return pages[current]
    current++;return true
  }}
  const win={webContents:wc,loadURL:async()=>{current=0}}
  const found=await readPublished(win,{identity:uid},'0','123456789ab',u=>assert.equal(u.uid,uid))
  assert.equal(found.page.items[0].itemId,'123456789ab')
  switched=true;checks=0
  await assert.rejects(readPublished(win,{identity:uid},'0',id,()=>{}),/频道已切换/)
})

test('Studio identity-only rechecks preserve the verified YouTube profile',()=>{
  const {Store}=require('../src/store.cjs'),{Library}=require('../src/library.cjs')
  const store=new Store(':memory:'),library=new Library(store)
  try {
    const account=store.addAccount({platform:'youtube',identity:uid,name:'备注',mode:'web'})
    assert.ok(library.saveProfile(account.id,{uid,name:'频道名字',handle:'@creator',followers:0}))
    assert.ok(library.saveProfile(account.id,{uid,name:uid,handle:uid}))
    const [profile]=library.profiles()
    assert.equal(profile.name,'频道名字')
    assert.equal(profile.handle,'@creator')
    assert.equal(profile.followers,0)
    assert.equal(store.account(account.id).name,'备注')
    const {youtubePage}=require('../src/benchmark-public.cjs')
    assert.throws(()=>youtubePage({uid:'channel/'+uid},{metadata:{channelMetadataRenderer:{externalId:'other',ownerUrls:['https://www.youtube.com/channel/'+uid]}}}))
  }finally{store.db.close()}
})
