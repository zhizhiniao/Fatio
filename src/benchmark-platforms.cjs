const {platforms} = require('./catalog.cjs')
const {isIP} = require('node:net')

const routes = {
  tiktok: ['www.tiktok.com', /^\/@([\w.]{1,24})\/?$/i, '/@'],
  youtube: ['www.youtube.com', /^\/(@[\p{L}\p{M}\p{N}_.·-]+|channel\/UC[\w-]{22}|(?:user|c)\/[\w.-]+)(?:\/(?:videos|shorts|streams|featured))?\/?$/u, '/'],
  bilibili: ['space.bilibili.com', /^\/(\d+)(?:\/(?:video|upload\/video))?\/?$/, '/'],
  kuaishou: ['www.kuaishou.com', /^\/profile\/([\w-]+)\/?$/, '/profile/'],
  instagram: ['www.instagram.com', /^\/([\w.]+)\/?$/, '/'],
  x: ['x.com', /^\/(\w{1,15})(?:\/media)?\/?$/, '/'],
  weibo: ['weibo.com', /^\/u\/(\d+)\/?$/, '/u/'],
  zhihu: ['www.zhihu.com', /^\/people\/([\p{L}\p{N}_.-]+)\/?$/u, '/people/'],
  toutiao: ['www.toutiao.com', /^\/c\/user\/token\/([\w=-]+)\/?$/, '/c/user/token/'],
  xiaobot: ['xiaobot.net', /^\/p\/([\w-]+)\/?$/, '/p/']
}
const automatic = new Set(['douyin','xhs','tiktok','youtube'])
function platformLabel(key) { return platforms[key]?.label || '其他平台' }
function publicProfile(url, other) {
  let path
  try { path=decodeURI(url.pathname) } catch { return null }
  for(const [key,[host,pattern,prefix]] of Object.entries(routes)){
    const allowed = key==='x' ? ['twitter.com','www.twitter.com','www.x.com',host] : [host,host.replace(/^www\./,'')]
    if(!allowed.includes(url.hostname))continue
    const match=path.match(pattern)
    if(!match)return null
    let uid=match[1]
    if(['instagram','x','tiktok'].includes(key)||key==='youtube'&&uid.startsWith('@'))uid=uid.toLowerCase()
    if(['instagram','x'].includes(key)&&/^(?:home|explore|accounts|reels?|p|i|settings|search|messages|notifications|login|signup|direct|stories)$/i.test(uid))return null
    return {platform:key,uid,url:new URL(prefix+uid,'https://'+host).href}
  }
  if(url.hostname==='mp.weixin.qq.com' && path==='/mp/profile_ext' && url.searchParams.get('__biz')){
    const uid=url.searchParams.get('__biz')
    if(/^[\w+/=-]+$/.test(uid))return {platform:'wechat',uid,url:'https://mp.weixin.qq.com/mp/profile_ext?action=home&__biz='+encodeURIComponent(uid)}
  }
  if(url.hostname==='channels.weixin.qq.com' && /^\/(?:web\/)?pages\/feed\/profile(?:\/|$)/.test(path)){
    const uid=url.searchParams.get('finderUserName')||url.searchParams.get('username')||path.split('/').pop()
    if(uid&&uid!=='profile')return {platform:'channels',uid,url:url.href}
  }
  // Unknown public sites are bookmarks. The application never fetches their URLs in the background.
  if(other && !Object.values(platforms).some(p=>p.domains.some(h=>url.hostname===h||url.hostname.endsWith('.'+h))) &&
    /^[a-z0-9.-]+\.[a-z]{2,}$/i.test(url.hostname)&&!/\.(?:local|internal|localhost|test|invalid)$/i.test(url.hostname)&&!isIP(url.hostname)&&url.pathname!=='/'){
    url.hash=''
    return {platform:'other',uid:url.href,url:url.href}
  }
  return null
}
function fromHandle(platform,raw){
  const r=routes[platform]
  if(!r || !raw || /[\s/?#:\\]/.test(raw))return null
  const handle=raw.replace(/^@/,'')
  const uid=platform==='youtube'?(/^UC[\w-]{22}$/.test(raw)?'channel/'+raw:'@'+handle):handle
  return publicProfile(new URL(r[2]+encodeURI(uid),'https://'+r[0]),false)?.url
}
module.exports={publicProfile,fromHandle,platformLabel,automatic,labels:Object.fromEntries([...Object.keys(platforms),'other'].map(key=>[key,platformLabel(key)]))}
