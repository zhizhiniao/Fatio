const origin='https://www.instagram.com',manager=origin+'/'
const alphabet='ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_'
function pk(value){
  if(typeof value==='number' && !Number.isSafeInteger(value))throw Error('Instagram 数字ID精度不足')
  const id=String(value ?? '')
  if(!/^[1-9]\d{0,24}$/.test(id))throw Error('Instagram 数字ID无效')
  return id
}
function mediaPk(code){
  if(typeof code!=='string'||!/^[A-Za-z0-9_-]{1,16}$/.test(code))throw Error('Instagram Reel编号无效')
  let n=0n;for(const c of code)n=n*64n+BigInt(alphabet.indexOf(c))
  const id=pk(n.toString())
  if(shortcode(id)!==code)throw Error('Instagram Reel编号不规范')
  return id
}
function shortcode(id){let n=BigInt(pk(id)),s='';while(n){s=alphabet[Number(n%64n)]+s;n/=64n}return s}
const count=v=>(typeof v==='string'||typeof v==='number') && /^\d+$/.test(String(v)) && Number.isSafeInteger(Number(v))?Number(v):null
function identity(raw){
  const u=raw?.user
  if(raw?.status!=='ok'||!u)throw Error('Instagram 尚未返回已登录账号，请完成登录或安全检查')
  const uid=pk(u.pk_id ?? u.pk ?? u.id),handle=String(u.username || '').toLowerCase()
  if(!/^[a-z0-9._]{1,30}$/.test(handle))throw Error('Instagram 未返回可核对的用户名')
  return {uid,handle,name:u.full_name || handle,avatarUrl:u.profile_pic_url || '',followers:count(u.follower_count),private:typeof u.is_private==='boolean'?u.is_private:null}
}
// Read-only, credentialed requests within the account's isolated official page.
async function pageRequest(path){
  if(location.origin!=='https://www.instagram.com'||!/^\/api\/v1\/(?:accounts\/current_user\/\?edit=true|feed\/user\/[1-9]\d*\/\?|media\/[1-9]\d*\/info\/)/.test(path))throw Error('请在 Instagram 官方页面核对账号')
  const r=await fetch(path,{credentials:'same-origin',redirect:'error',cache:'no-store',headers:{'X-IG-App-ID':'936619743392459'},signal:AbortSignal.timeout(12000)})
  if(!r.ok)throw Error(r.status===429?'Instagram 请求过于频繁，请稍后重试':'Instagram 登录或作品读取返回 HTTP '+r.status)
  const text=await r.text();if(text.length>6*1024*1024)throw Error('Instagram 单页数据过大')
  let raw;try{raw=JSON.parse(text)}catch{throw Error('Instagram 返回了登录或安全检查页，请在官方窗口处理')}
  if(raw?.status!=='ok')throw Error('Instagram 登录、安全检查或作品权限尚待确认')
  return raw
}
function client(wc){
  const request=async path=>{
    const result=await wc.executeJavaScript('(async()=>{try{return {value:await ('+pageRequest+')('+JSON.stringify(path)+')}}catch(e){return {error:String(e.message)}}})()')
    if(result?.error)throw Error(result.error)
    if(!result?.value)throw Error('Instagram 页面未返回数据')
    return result.value
  }
  return {request,self:async()=>identity(await request('/api/v1/accounts/current_user/?edit=true'))}
}
function item(row,user){
  const owner=pk(row.user?.pk_id ?? row.user?.pk ?? row.user?.id)
  if(owner!==user.uid)throw Error('Instagram 作品作者与绑定账号不符')
  if(row.product_type!=='clips'||row.media_type!==2)return null
  const exact=row.pk_id ?? (typeof row.pk==='string'?row.pk:typeof row.id==='string'?row.id.split('_')[0]:null)
  const id=exact?pk(exact):row.code?mediaPk(row.code):pk(row.pk),code=row.code || shortcode(id)
  if(mediaPk(code)!==id)throw Error('Instagram 作品编号与链接不符')
  if(typeof row.pk==='number'&&(!Number.isInteger(row.pk)||row.pk!==Number(id)))throw Error('Instagram 作品编号不一致')
  const pending=row.is_draft || row.is_unpublished || row.is_pending || row.is_scheduled || row.is_archived || row.is_trial_reel ||
    row.publish_status && row.publish_status!=='published' || row.audience!=null && !['everyone','all','public','close_friends','besties'].includes(row.audience)
  const at=count(row.taken_at)
  const restricted=row.is_cf_media===true || ['close_friends','besties'].includes(row.audience)
  const status=pending?'状态待核对':!at || at>Date.now()/1000?'状态待核对':restricted?'仅亲密好友可见':user.private===true?'仅粉丝可见':user.private===false?'已发布':'状态待核对'
  const body=String(row.caption?.text || '')
  return {itemId:code,title:body,url:origin+'/reel/'+code+'/',coverUrl:row.image_versions2?.candidates?.[0]?.url || '',status,
    publishedAt:['已发布','仅粉丝可见','仅亲密好友可见'].includes(status)?at:null,views:count(row.play_count ?? row.ig_play_count),
    likes:count(row.like_count),comments:count(row.comment_count),shares:count(row.share_count),collects:count(row.save_count)}
}
function works(raw,user,cursor='0'){
  if(raw?.status!=='ok'||!Array.isArray(raw.items)||typeof raw.more_available!=='boolean')throw Error('Instagram 作品列表或分页未能核对')
  const items=raw.items.map(r=>item(r,user)).filter(Boolean)
  if(new Set(items.map(i=>i.itemId)).size!==items.length)throw Error('Instagram 返回重复作品编号')
  const next=raw.more_available?String(raw.next_max_id || ''):null
  if(next && (!/^[\w.:-]{1,512}$/.test(next)||next===cursor)||raw.more_available&&!next)throw Error('Instagram 分页游标无效')
  return {items,next}
}
async function readPublished(win,account,cursor,itemId,validate){
  if(!/^(?:0|[\w.:-]{1,512})$/.test(String(cursor)))throw Error('Instagram 分页游标无效')
  let timer
  try{await Promise.race([win.loadURL(manager),new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('Instagram 页面加载超时')),20000)})])}finally{clearTimeout(timer)}
  const api=client(win.webContents),initial=await api.self();validate(initial)
  let page
  if(itemId){
    const raw=await api.request('/api/v1/media/'+mediaPk(itemId)+'/info/')
    if(!Array.isArray(raw.items)||raw.items.length!==1)throw Error('Instagram 未返回唯一目标作品')
    const work=item(raw.items[0],initial)
    if(!work||work.itemId!==itemId)throw Error('该链接并非目标账号的 Instagram Reel')
    page={items:[work],next:null}
  }else{
    const q=new URLSearchParams({count:'12'});if(cursor!=='0')q.set('max_id',cursor)
    page=works(await api.request('/api/v1/feed/user/'+initial.uid+'/?'+q),initial,cursor)
  }
  const user=await api.self()
  if(user.uid!==initial.uid)throw Error('Instagram 账号已切换')
  if(user.private!==initial.private)throw Error('Instagram 账号公开范围已改变，请重新核对')
  validate(user);return {user,page}
}
module.exports={origin,manager,pk,shortcode,mediaPk,identity,item,works,client,readPublished,pageRequest}
