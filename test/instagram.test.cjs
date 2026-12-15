const test=require('node:test'),assert=require('node:assert/strict')
const ig=require('../src/instagram-studio.cjs'),{captionFor}=require('../src/instagram-handoff.cjs')
const {receiptUrl,accountInput}=require('../src/platforms.cjs'),{canonicalId}=require('../src/platform-data.cjs')
const {publicCatalog}=require('../src/catalog.cjs'),{publicationMatches}=require('../src/queue-reconcile.cjs')
const {reelRoute}=require('../src/instagram-editor.cjs')
const user={uid:'12345678901234567890',handle:'owner.test',private:false},id='3500000000000000000',code=ig.shortcode(id)
const row=(over={})=>({pk:id,code,user:{pk:user.uid},product_type:'clips',media_type:2,taken_at:Math.floor(Date.now()/1000)-20,caption:{text:'同名配文'},play_count:0,like_count:3,...over})
const page=(rows,over={})=>({status:'ok',items:rows,more_available:false,...over})
test('Instagram identity binds exact IDs and preserves unknown privacy and metrics',()=>{
  assert.equal(ig.identity({status:'ok',user:{pk_id:user.uid,username:'Owner.Test',is_private:false}}).handle,user.handle)
  assert.equal(ig.identity({status:'ok',user:{pk_id:user.uid,username:'Owner.Test'}}).private,null)
  assert.throws(()=>ig.identity({status:'fail'}),/登录/)
  assert.throws(()=>ig.identity({status:'ok',user:{pk:Number(user.uid),username:'name'}}),/精度/)
  assert.equal(accountInput({platform:'instagram',identity:'@Owner.Test',name:'账号',mode:'web'}).identity,user.handle)
  const p=publicCatalog().instagram;assert.equal(p.video,true);assert.equal(p.article,false);assert.equal(p.syncWorks,true);assert.deepEqual(p.coverSlots,{portrait:'portrait'})
})
test('Instagram shortcodes round trip large media IDs without Number truncation',()=>{
  for(const id of ['1','9007199254740993','3500000000000000000','9999999999999999999999999'])assert.equal(ig.mediaPk(ig.shortcode(id)),id)
  for(const c of ['A','AB','http://bad','a/b',''])assert.throws(()=>ig.mediaPk(c))
  assert.equal(ig.item(row({pk:Number(id)}),user).itemId,code,'exact shortcode remains authoritative when the transport number is rounded')
  assert.throws(()=>ig.item(row({code:'B'}),user),/编号/)
})
test('Instagram reads owned Reels only and preserves unknown measurements',()=>{
  const p=ig.works(page([row(),row({product_type:'feed',media_type:1})]),user)
  assert.equal(p.items.length,1);assert.equal(p.items[0].views,0);assert.equal(p.items[0].comments,null);assert.equal(p.items[0].shares,null)
  assert.equal(ig.item(row({reshare_count:15}),user).shares,null,'reposts are not total shares')
  assert.equal(ig.item(row({like_count:-1,play_count:'1.2K'}),user).likes,null)
  assert.equal(ig.item(row({play_count:'1.2K'}),user).views,null)
  assert.throws(()=>ig.works(page([row({user:{pk:'999'}})]),user),/作者/)
})
test('Instagram pending and private works cannot masquerade as public receipts',()=>{
  const base=ig.item(row(),user),j={id:'j',platform:'instagram',videoId:'v',receipt:code,title:'同名配文',body:'',created:Date.now()-60000,due:Date.now()-60000}
  assert.equal(publicationMatches([j],[base]).length,1)
  for(const w of [ig.item(row({is_draft:true}),user),ig.item(row({is_scheduled:true}),user),ig.item(row({is_archived:true}),user),ig.item(row({is_trial_reel:true}),user),ig.item(row({audience:'besties'}),user),ig.item(row({is_cf_media:true}),user),ig.item(row({audience:'unknown'}),user),ig.item(row(),{...user,private:true}),ig.item(row(),{...user,private:null}),ig.item(row({taken_at:Math.floor(Date.now()/1000)+10000}),user)])assert.equal(publicationMatches([j],[w]).length,0)
})
test('Instagram cursors and duplicate response IDs fail explicitly',()=>{
  assert.equal(ig.works(page([row()],{more_available:true,next_max_id:'next_12'}),user).next,'next_12')
  assert.throws(()=>ig.works(page([],{more_available:true}),user),/游标/)
  assert.throws(()=>ig.works(page([],{more_available:true,next_max_id:'next'}),user,'next'),/游标/)
  assert.throws(()=>ig.works(page([row(),row()]),user),/重复/)
})
test('Instagram receipt URLs reject ordinary posts and upload routes reject editing',()=>{
  const url=receiptUrl({platform:'instagram'},'https://instagram.com/reel/'+code+'/?igsh=tracking')
  assert.equal(url,'https://www.instagram.com/reel/'+code+'/');assert.equal(canonicalId('instagram',url),code)
  for(const u of ['https://www.instagram.com/p/'+code+'/','https://instagram.com.evil.test/reel/'+code+'/'])assert.throws(()=>receiptUrl({platform:'instagram'},u))
  assert.equal(reelRoute('https://www.instagram.com/create/select/'),true)
  assert.equal(reelRoute('https://www.instagram.com/create/details/',true),true)
  assert.equal(reelRoute('https://www.instagram.com/?media_id='+id,true),false)
  assert.equal(reelRoute(url,true),false)
  assert.equal(captionFor({title:'标题',body:'说明\n#AI',videoTags:'["AI","效率"]'}),'标题\n说明\n#AI\n#效率')
})
test('Instagram per-ID reads recheck ownership after fetching and never guess by caption',async()=>{
  let who=0,changed=false,requests=[]
  const wc={executeJavaScript:async script=>{
    const path=JSON.parse(script.match(/\)\(("\/api[\s\S]*?")\)}/)[1]);requests.push(path)
    if(path.includes('current_user'))return {value:{status:'ok',user:{pk_id:changed&&++who>1?'999':user.uid,username:user.handle,is_private:false}}}
    return {value:{status:'ok',items:[row()]}}
  }}
  const win={webContents:wc,loadURL:async()=>{}}
  const result=await ig.readPublished(win,{identity:user.uid},'0',code,u=>assert.equal(u.uid,user.uid))
  assert.equal(result.page.items[0].itemId,code);assert.ok(requests.some(p=>p.includes('/media/'+id+'/info/')))
  changed=true;who=0;await assert.rejects(ig.readPublished(win,{identity:user.uid},'0',code,()=>{}),/账号已切换/)
})
