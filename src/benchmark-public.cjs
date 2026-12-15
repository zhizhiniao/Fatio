const {videoLink,profileLink} = require('./benchmarks.cjs')

function douyinPublicAuthor(scripts, uid) {
  // A profile page can contain both the visitor and the creator. Match the complete author object.
  function inspect(value,depth) {
    if(!value||depth>18)return null
    if(typeof value==='object'){
      if((value.secUid===uid||value.sec_uid===uid) && (value.followerCount!=null||value.follower_count!=null))
        return {name:value.nickname,handle:value.uniqueId||value.unique_id||value.shortId||value.short_id,followers:value.followerCount??value.follower_count,workCount:value.awemeCount??value.aweme_count,
          avatar:(value.avatarMedium?.urlList||value.avatar_medium?.url_list||value.avatarThumb?.urlList)?.[0]}
      for(const entry of Object.values(value)){const author=inspect(entry,depth+1);if(author)return author}
    }else if(typeof value==='string' && value.includes(uid)){
      let raw=value.trim()
      if(raw.includes('%22')){try{raw=decodeURIComponent(raw)}catch{}}
      const parse=text=>{try{return JSON.parse(text)}catch{return null}}
      const payload=parse(raw)??parse(raw.match(/\.push\((\[[\s\S]*\])\)\s*;?\s*$/)?.[1])
      if(payload && payload!==value){const found=inspect(payload,depth+1);if(found)return found}
      // Streamed page data can prefix each JSON record with a sequence number.
      for(const line of raw.split('\n')){
        const body=line.match(/^[\da-z]+:\s*([\[{].*)$/i)?.[1]
        if(body){const found=inspect(parse(body),depth+1);if(found)return found}
      }
    }
    return null
  }
  for(const script of scripts){
    if(script.length>9e6||!script.includes(uid))continue
    const author=inspect(script,0)
    if(author)return author
  }
  return null
}

function count(value) {
  const match=String(value??'').trim().replace(/,/g,'').match(/^(\d+(?:\.\d+)?)\s*(万|亿|[kmb])?$/i)
  if(!match)return null
  const scale={万:1e4,亿:1e8,k:1e3,m:1e6,b:1e9}
  const n=Math.round(Number(match[1])*(scale[match[2]?.toLowerCase()]||1))
  return Number.isSafeInteger(n)?n:null
}
function youtubePage(target,data) {
  const meta=data?.metadata?.channelMetadataRenderer
  const ownerUrls=[meta?.channelUrl,meta?.vanityChannelUrl,...(meta?.ownerUrls||[])].filter(Boolean)
  const match=target.uid.startsWith('channel/') ? target.uid==='channel/'+meta?.externalId :
    ownerUrls.some(u=>{try{return profileLink(String(u).replace(/^http:/,'https:')).uid===target.uid}catch{return false}})
  if(!meta?.externalId || !match)
    throw Error('YouTube 未返回与主页一致的频道资料。')
  const header=data.header||{}, profile={avatar:meta.avatar?.thumbnails?.at(-1)?.url}
  function headerCounts(node) {
    if(!node||typeof node!=='object')return
    for(const [k,v] of Object.entries(node)) {
      if(typeof v==='string' && ['content','simpleText','text'].includes(k)){
        const m=/^([\d.,]+\s*[KMB万亿]?)\s*(subscribers?|videos?|位订阅者|位訂閱者|个视频|部影片)$/i.exec(v)
        if(m)profile[/videos?|视频|影片/i.test(m[2])?'workCount':'followers']=count(m[1])
      }else if(typeof v==='object')headerCounts(v)
    }
  }
  headerCounts(header)
  const tabs=data.contents?.twoColumnBrowseResultsRenderer?.tabs||[]
  const tab=tabs.find(t=>t.tabRenderer?.selected)?.tabRenderer
  const tabUrl=tab?.endpoint?.commandMetadata?.webCommandMetadata?.url||''
  const grid=/\/videos\/?(?:\?|$)/.test(tabUrl)&&tab?.content?.richGridRenderer
  const rows=[]
  for(const wrapper of (grid?.contents||[]).slice(0,100)){
    const item=wrapper.richItemRenderer?.content, lock=item?.lockupViewModel, video=item?.videoRenderer
    if(lock && lock.contentType!=='LOCKUP_CONTENT_TYPE_VIDEO')continue
    const id=lock?.contentId||video?.videoId, url=id&&videoLink('youtube',id)
    const title=lock?.metadata?.lockupMetadataViewModel?.title?.content||video?.title?.runs?.map(r=>r.text).join('')
    if(!url||!title)continue
    const cover=lock?.contentImage?.thumbnailViewModel?.image?.sources?.[0]?.url||video?.thumbnail?.thumbnails?.at(-1)?.url
    rows.push({id,url,title,description:'',published:null,likes:null,metadata:{cover}})
  }
  const handle=ownerUrls.map(u=>{try{
    const link=new URL(u)
    if(['www.youtube.com','youtube.com'].includes(link.hostname)){
      const path=decodeURIComponent(link.pathname).replace(/\/$/,'')
      if(/^\/@[^/]+$/.test(path))return path.slice(1)
    }
  }catch{} }).find(Boolean)
  return {name:meta.title,handle,profile,rows,warning:rows.length||profile.workCount===0?'':'频道资料已读取，公开视频列表暂未返回。'}
}
function tiktokRows(target,items){
  const rows=[]
  for(const item of (Array.isArray(items)?items:[]).slice(0,100)){
    const handle=typeof item.author==='string'?item.author:item.author?.uniqueId
    if(handle?.toLowerCase()!==target.uid||!item.video||item.imagePost)continue
    const id=String(item.id||''),url=videoLink('tiktok',id,null,target.uid)
    if(!url)continue
    const stats=item.statsV2||item.stats||{}
    rows.push({id,url,title:String(item.desc||'无标题视频').slice(0,500),description:String(item.desc||'').slice(0,10000),
      published:count(item.createTime)?Number(item.createTime)*1000:null,likes:count(stats.diggCount),
      metadata:{comments:count(stats.commentCount),shares:count(stats.shareCount),collects:count(stats.collectCount),cover:item.video.cover}})
  }
  return rows
}
function tiktokPage(target,data){
  const scope=data?.__DEFAULT_SCOPE__,detail=scope?.['webapp.user-detail'],info=detail?.userInfo
  if(info?.user?.uniqueId?.toLowerCase()!==target.uid)throw Error('TikTok 未返回该账号的公开资料'+(detail?.statusMsg?'（'+String(detail.statusMsg).slice(0,100)+'）':'')+'。')
  const user=info.user,stats=info.statsV2||info.stats||{}
  const profile={avatar:user.avatarMedium||user.avatarThumb,followers:count(stats.followerCount),workCount:count(stats.videoCount)}
  return {name:user.nickname||user.uniqueId,profile,rows:tiktokRows(target,scope?.['webapp.user-post']?.itemList)}
}
async function pageHtml(url,fetcher,signal=AbortSignal.timeout(16000)){
  const response=await fetcher(url,{signal,redirect:'error'})
  if(!response.ok)throw Error('平台主页返回 HTTP '+response.status)
  const chunks=[];let size=0
  for await(const part of response.body){
    size+=part.length
    if(size>12*1024*1024)throw Error('主页返回数据过大')
    chunks.push(part)
  }
  return Buffer.concat(chunks).toString()
}
async function tiktokEmbed(target,fetcher){
  const route='/embed/@'+target.uid
  const html=await pageHtml('https://www.tiktok.com'+route,fetcher)
  const match=/<script\b[^>]*\bid=["']__FRONTITY_CONNECT_STATE__["'][^>]*>([\s\S]*?)<\/script>/i.exec(html)
  const page=match&&JSON.parse(match[1]).source?.data?.[route]
  const user=page?.userInfo
  if(user?.uniqueId?.toLowerCase()!==target.uid||page.isError)throw Error('TikTok 未返回该作者的公开作品。')
  const items=(page.videoList||[]).filter(v=>!v.privateItem).map(v=>({...v,author:v.authorUniqueId,video:{cover:v.coverUrl}}))
  return {name:user.nickname,profile:{avatar:user.avatarThumbUrl,followers:count(user.followerCount)},rows:tiktokRows(target,items)}
}
async function tiktokMetrics(target,rows,fetcher,recent){
  const signal=AbortSignal.timeout(14000)
  const missing=rows.filter(row=>row.likes==null && !recent.has(row.id)).slice(0,16)
  let index=0
  async function worker(){
    while(index<missing.length&&!signal.aborted){
      const row=missing[index++]
      try{
        const html=await pageHtml(row.url,fetcher,signal)
        const match=/<script\b[^>]*\bid=["']__UNIVERSAL_DATA_FOR_REHYDRATION__["'][^>]*>([\s\S]*?)<\/script>/i.exec(html)
        const item=match&&JSON.parse(match[1]).__DEFAULT_SCOPE__?.['webapp.video-detail']?.itemInfo?.itemStruct
        const [detail]=tiktokRows(target,[item].filter(Boolean))
        if(detail?.id===row.id && detail.likes!=null){
          Object.assign(row,{likes:detail.likes,published:detail.published||row.published})
          Object.assign(row.metadata,{comments:detail.metadata.comments,shares:detail.metadata.shares,collects:detail.metadata.collects,statsRead:Date.now()})
        }
      }catch{ /* Keep the profile result when individual post metrics aren't public. */ }
    }
  }
  await Promise.all(Array.from({length:Math.min(3,missing.length)},worker))
}
async function publicPage(target,fetcher){
  const yt=target.platform==='youtube'
  const html=await pageHtml(yt?target.url+'/videos?hl=en':target.url,fetcher)
  const match=yt?/\bvar ytInitialData\s*=\s*(\{[\s\S]*?\})\s*;\s*<\/script>/i.exec(html):
    /<script\b[^>]*\bid=["']__UNIVERSAL_DATA_FOR_REHYDRATION__["'][^>]*>([\s\S]*?)<\/script>/i.exec(html)
  if(!match)throw Error('平台未提供公开主页资料，可打开主页确认访问状态。')
  const data=JSON.parse(match[1])
  if(yt)return youtubePage(target,data)
  const page=tiktokPage(target,data)
  if(!page.rows.length&&page.profile.workCount!==0){
    try{page.rows=(await tiktokEmbed(target,fetcher)).rows}catch{ /* The regular profile window can still read public posts. */ }
  }
  return page
}
module.exports={douyinPublicAuthor,publicPage,tiktokMetrics,tiktokEmbed,tiktokRows,tiktokPage,youtubePage,count}
