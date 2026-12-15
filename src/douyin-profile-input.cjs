const shortHost='v.douyin.com'
const profileHosts=new Set(['www.douyin.com','douyin.com','www.iesdouyin.com','iesdouyin.com'])
function shareUrl(input){
  if(typeof input!=='string'||input.length>3000)return null
  const links=input.replace(/\\:/g,':').match(/https:\/\/[^\s<>"，。！？、；]+/gi)||[]
  if(links.length!==1)return null
  const u=URL.parse(links[0])
  if(!u||u.username||u.password||u.port)return null
  if(u.hostname===shortHost&&/^\/[A-Za-z0-9_-]+\/?$/.test(u.pathname))return u
  if(profileHosts.has(u.hostname)&&/^\/(?:share\/)?user\/[\w-]+\/?$/.test(u.pathname))return u
  return null
}
function redirectTarget(url,request) {
  return new Promise((resolve,reject)=>{
    const req=request({url,method:'GET',redirect:'manual',credentials:'omit',useSessionCookies:false})
    const timer=setTimeout(()=>{reject(Error('抖音短链响应超时'));req.abort()},8000)
    req.on('redirect',(_status,_method,next)=>{clearTimeout(timer);resolve(next);req.abort()})
    req.on('response',res=>{clearTimeout(timer);resolve(res.headers.location?.[0]||null);req.abort()})
    req.on('error',err=>{clearTimeout(timer);reject(err)})
    req.end()
  })
}
async function resolveShare(link,nextRedirect){
  let u=link
  for(let hop=0;hop<5;hop++){
    if(!u || u.protocol!=='https:'||u.username||u.password||u.port)break
    if(profileHosts.has(u.hostname)){
      const uid=/^\/(?:share\/)?user\/([\w-]+)\/?$/.exec(u.pathname)?.[1]
      if(uid)return 'https://www.douyin.com/user/'+uid
      break
    }
    if(u.hostname!==shortHost||!/^\/[A-Za-z0-9_-]+\/?$/.test(u.pathname))break
    const location=await nextRedirect(u.href)
    if(!location)break
    u=URL.parse(location,u)
  }
  throw Error('这条分享链接没有跳转到抖音博主主页，请从对方主页复制分享口令，或输入抖音号。')
}
function searchAccount(user,query){
  const uid=user?.sec_uid, name=user?.nickname?.trim()
  if(typeof uid!=='string'||!/^MS4w[\w-]+$/.test(uid)||!name)return null
  const handle=String(user.unique_id||user.short_id||'')
  return {uid,name,handle,exact:!!handle&&handle.toLowerCase()===query.toLowerCase(),url:'https://www.douyin.com/user/'+uid}
}
module.exports={redirectTarget,shareUrl,resolveShare,searchAccount}
