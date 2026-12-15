const { BrowserWindow, session, net, dialog } = require('electron')
const { setTimeout: delay } = require('node:timers/promises')
const { accountSession } = require('./account-session.cjs')
const { sessionFetch } = require('./session-fetch.cjs')
const { installAccountNavigation } = require('./account-navigation.cjs')
const { profileLink, videoRow } = require('./benchmarks.cjs')

const {labels,automatic,platformLabel} = require('./benchmark-platforms.cjs')
const {douyinPublicAuthor,publicPage,tiktokMetrics,tiktokEmbed,tiktokRows,tiktokPage,count} = require('./benchmark-public.cjs')

function profileWindow(parent, target, show, partition) {
  const win = new BrowserWindow({ parent, show, width: 1080, height: 800,
    title: '发条 · 对标博主主页', webPreferences: {
      session: accountSession(session, partition),
      sandbox: true, contextIsolation: true, nodeIntegration: false, backgroundThrottling: false
    } })
  win.setMenuBarVisibility(false)
  // 后台读取（主页、评论、下载地址）的窗口不显示，页面里的视频会自动播放，必须静音，否则会听到别的视频声音。
  if (!show) win.webContents.setAudioMuted(true)
  installAccountNavigation(win.webContents, target.platform, win)
  return win
}

// This function executes inside the public profile. Read only the posts tab.
function readPage(platform, uid, findAuthor, history) {
  const text = document.body?.innerText || ''
  const warning = /请完成.{0,6}验证|访问频繁|安全验证|验证后继续/.test(text) ? '平台要求验证' :
    /登录后查看|登录后看更多|登录后即可/.test(text) ? '平台要求登录' : ''
  let items = [], empty = false, name = '', profile={}
  if (platform === 'douyin') {
    const list = document.querySelector('[data-e2e="user-post-list"]')
    const links=Array.from(list?.querySelectorAll('a[href]') || [])
    for (const a of (history?links:links.slice(0,100))) {
      const url = new URL(a.href, location.href)
      const match = /^\/video\/(\d+)\/?$/.exec(url.pathname)
      if (url.origin !== location.origin || !match) continue
      const caption = a.querySelector('img[alt]')?.alt || a.getAttribute('title') || a.innerText
      if (caption?.trim()){
        const image=a.querySelector('img')
        const likes=a.querySelector('.author-card-user-video-like')?.textContent.trim().replace(/,/g,'')
        items.push({aweme_id:match[1],author:{sec_uid:uid},video:{cover:{url_list:[image?.currentSrc||image?.src]}},statistics:{digg_count:likes},desc:caption.trim()})
      }
    }
    name = document.querySelector('[data-e2e="user-info"] h1, h1[data-e2e="user-title"]')?.textContent || ''
    const header=document.querySelector('[data-e2e="user-info"]')||document.querySelector('[data-e2e="user-title"]')?.parentElement?.parentElement
    const value=(el,label)=>el?.innerText?.match(new RegExp(label+'\\s*([\\d,.]+(?:万|亿)?)'))?.[1] ??
      el?.innerText?.match(new RegExp('([\\d,.]+(?:万|亿)?)\\s*'+label))?.[1]
    profile.avatar=document.querySelector('[data-e2e="user-avatar"] img,img[data-e2e="user-avatar"]')?.src || header?.querySelector('img')?.src
    profile.followers=value(document.querySelector('[data-e2e="user-info-fans"]')||header,'粉丝')
    const tabs=[...document.querySelectorAll('[role="tab"],[data-e2e="user-tab-count"],[data-e2e="user-post-tab"]')]
    profile.workCount=tabs.map(el=>value(el,'作品')).find(v=>v!=null)
    const owner=findAuthor(Array.from(document.scripts,s=>s.textContent),uid)
    if(owner){name=owner.name||name;for(const k of ['avatar','followers','workCount','handle'])if(owner[k]!=null)profile[k]=owner[k]}
    empty = !!list && /暂无作品|还没有发布/.test(list.innerText)
  } else if(platform==='tiktok'){
    let data
    try{data=JSON.parse(document.querySelector('#__UNIVERSAL_DATA_FOR_REHYDRATION__')?.textContent||'{}')}catch{}
    const list=document.querySelector('[data-e2e="user-post-item-list"]')
    for(const a of Array.from(list?.querySelectorAll('a[href]')||[]).slice(0,100)){
      const link=new URL(a.href),m=/^\/@([\w.]+)\/video\/(\d+)$/.exec(link.pathname)
      if(link.origin!==location.origin||m?.[1]?.toLowerCase()!==uid)continue
      const img=a.querySelector('img')
      items.push({id:m[2],author:m[1],desc:img?.alt||a.title||'',video:{cover:img?.src}})
    }
    return {items,data,warning,empty:false,name:'',profile:{}}
  } else {
    const user = window.__INITIAL_STATE__?.user
    const data=user?.userPageData?._rawValue||user?.userPageData
    const userInfo=data?.basicInfo||data?.basic_info
    if(userInfo){
      name=userInfo.nickname||''
      const followers=data.interactions?.find(i=>i.type==='fans'||i.name==='粉丝')?.count
      profile={bio:userInfo.desc||'',avatar:userInfo.images||userInfo.imageb,followers,workCount:data.interactions?.find(i=>i.name==='笔记'||i.name==='作品')?.count}
    }
    const notes = user?.notes?._rawValue ?? user?.notes
    const posted = Array.isArray(notes?.[0]) ? notes[0] : notes
    if (Array.isArray(posted)) items = posted.slice(0,100).map(n => {
      const c = n?.noteCard || n?.note_card || n || {}, u = c.user || {}
      return { id:n?.id, note_id:n?.note_id, xsecToken:n?.xsecToken || n?.xsec_token,
        noteCard:{type:c.type, displayTitle:c.displayTitle || c.display_title, desc:c.desc,time:c.time,publishTime:c.publishTime||c.publish_time,
        interactInfo:c.interactInfo || c.interact_info, cover:c.cover,video:c.video,
        user:{userId:u.userId || u.user_id, nickname:u.nickname || u.nickName}} }
    })
    empty = !!document.querySelector('#userPostedFeeds') && /还没有发布笔记|暂无笔记/.test(text)
  }
  return { items, empty, name, warning, profile }
}

function scrollPostedWorks(){
  const list=document.querySelector('[data-e2e="user-post-list"]')
  if(!list)return
  const cards=list.querySelectorAll('a[href]')
  cards[cards.length-1]?.scrollIntoView({block:'end'})
  for(let node=list;node;node=node.parentElement){
    if(node.scrollHeight>node.clientHeight+1 && /auto|scroll/.test(getComputedStyle(node).overflowY)){
      node.scrollTop=node.scrollHeight
      return
    }
  }
  window.scrollTo(0,document.documentElement.scrollHeight)
}

async function readProfile(parent, target, partition, history=false) {
  let publicResult
  if(target.platform==='youtube'||target.platform==='tiktok'){
    const s=accountSession(session,partition)
    try { publicResult=await publicPage(target,(url,opts)=>s.fetch(url,opts)) }
    catch(e){if(target.platform==='youtube')throw e;publicResult=await tiktokEmbed(target,(u,o)=>s.fetch(u,o)).catch(()=>null)}
    if(publicResult&&(target.platform==='youtube'||publicResult.rows.length||publicResult.profile.workCount===0))return publicResult
  }
  const win = profileWindow(parent, target, false, partition)
  const wc = win.webContents, debuggerApi = wc.debugger
  const pending = new Set(), rows = new Map()
  let ended=false,lastPageAt=0
  let confirmed = false, name = publicResult?.name||'', warning = ''
  const info={...publicResult?.profile}
  function mergeInfo(fields) {
    for(const [k,v] of Object.entries(fields||{})){
      const value=['followers','workCount'].includes(k)?count(v):v
      if(value!=null&&value!=='')info[k]=value
    }
  }
  function douyinAuthor(a){
    if(a?.sec_uid!==target.uid)return
    name=a.nickname||name
    mergeInfo({handle:a.unique_id||a.short_id,followers:a.follower_count,workCount:a.aweme_count,avatar:a.avatar_medium?.url_list?.[0]||a.avatar_thumb?.url_list?.[0],bio:a.signature})
  }
  const collect = items => {
    if(target.platform==='tiktok'){
      for(const row of tiktokRows(target,items))if(!rows.has(row.id)||row.likes!=null)rows.set(row.id,row)
      return
    }
    for (const item of (history?items:items.slice(0,100))) {
      if(target.platform==='douyin')douyinAuthor(item.author)
      const row = videoRow(target,item)
      if (row) {
        const previous = rows.get(row.id)
        if (!previous || (!previous.published && row.published) || (!previous.name && row.name)) rows.set(row.id,row)
        name ||= row.name
      } else {
        const card = item?.noteCard || item?.note_card || item
        if (target.platform === 'xhs' && card?.type === 'normal' &&
            (card.user?.userId || card.user?.user_id) === target.uid) confirmed = true
        if (target.platform === 'douyin' && item?.images?.length && item.author?.sec_uid === target.uid) confirmed = true
      }
    }
  }
  const isProfile = () => {
    try { const p = profileLink(wc.getURL()); return p.uid === target.uid && p.platform === target.platform } catch { return false }
  }
  const onMessage = async (_event, method, params) => {
    const id = params.requestId
    if (method === 'Network.responseReceived') {
      const u = URL.parse(params.response.url)
      if (!u || u.protocol !== 'https:' || params.response.status !== 200) return
      const matches = target.platform === 'douyin'
        ? ['www.douyin.com','www-hj.douyin.com'].includes(u.hostname) && u.pathname === '/aweme/v1/web/aweme/post/' && u.searchParams.get('sec_user_id') === target.uid
        : /^(?:[\w-]+\.)*xiaohongshu\.com$/.test(u.hostname) && u.pathname === '/api/sns/web/v1/user_posted' && u.searchParams.get('user_id') === target.uid
      const author = target.platform==='douyin' && u.hostname==='www.douyin.com' && u.pathname==='/aweme/v1/web/user/profile/other/' && u.searchParams.get('sec_user_id')===target.uid
      const posts = target.platform==='tiktok' && u.hostname==='www.tiktok.com' && u.pathname==='/api/post/item_list/'
      if (matches||author||posts) pending.add(id)
    } else if (method === 'Network.loadingFinished' && pending.delete(id) && params.encodedDataLength < 8e6) {
      try {
        const body = await debuggerApi.sendCommand('Network.getResponseBody', { requestId:id })
        const data = JSON.parse(body.base64Encoded ? Buffer.from(body.body,'base64').toString() : body.body)
        if(target.platform==='douyin'&&data.status_code===0)douyinAuthor(data.user)
        const items = target.platform==='tiktok'?data.itemList:target.platform === 'douyin' ? data.status_code === 0 && data.aweme_list : data.success && data.data?.notes
        if (Array.isArray(items)) {
          collect(items)
          if(history){
            lastPageAt=Date.now()
            if(data.has_more===0 || data.has_more===false)ended=true
          }
          if (!items.length && (data.has_more === 0 || data.data?.has_more === false)) confirmed = true
        }
      } catch { /* DOM fallback also covers a response evicted by Chromium. */ }
    }
  }
  const timeoutMessage = () => (warning || '未读到可核对的公开视频列表') + '。可先打开博主主页确认登录和作品可见性，再重新读取。'
  const snapshot=()=>({rows:[...rows.values()],name,profile:info,ended})
  let timer
  async function collectProfile() {
    // Chromium needs a committed document before the Network domain can be enabled.
    await win.loadURL('about:blank')
    debuggerApi.attach('1.3')
    debuggerApi.on('message', onMessage)
    await debuggerApi.sendCommand('Network.enable')
    let loadError
    void win.loadURL(profileLink(target.url).url).catch(() => { loadError = '主页加载失败，请检查网络或重新打开主页。' })
    const deadline = Date.now() + (history?55000:22000)
    let firstResult=0,lastSize=0,lastGrowth=0
    while (Date.now() < deadline && !win.isDestroyed()) {
      if (loadError) throw Error(loadError)
      if (isProfile()) {
        const view = await wc.executeJavaScript('(' + readPage + ')(' + JSON.stringify(target.platform) + ',' + JSON.stringify(target.uid) + ',' + douyinPublicAuthor + ',' + Boolean(history) + ')')
        if (!isProfile()) continue
        if(view.data){try{const page=tiktokPage(target,view.data);name=page.name;mergeInfo(page.profile);for(const r of page.rows)rows.set(r.id,r)}catch{}}
        mergeInfo(view.profile)
        collect(view.items)
        name ||= view.name.trim().slice(0,120)
        warning ||= view.warning
        if (rows.size || confirmed || (view.empty && !warning)) {
          firstResult ||= Date.now()
          if(history){
            if(ended||view.empty)return snapshot()
            if(rows.size>lastSize){lastGrowth=Date.now();lastSize=rows.size}
            if(Date.now()-Math.max(lastGrowth,lastPageAt,firstResult)>6500)return snapshot()
            await wc.executeJavaScript('('+scrollPostedWorks+')()')
          }else if(target.platform!=='douyin'||(info.avatar&&info.followers!=null&&info.workCount!=null)||Date.now()-firstResult>3200)return snapshot()
        }
      }
      await delay(350)
    }
    throw Error(timeoutMessage())
  }
  try {
    const timeout = new Promise((_,reject) => { timer = setTimeout(() => reject(Error(timeoutMessage())),history?58000:24000) })
    try{return await Promise.race([collectProfile(),timeout])}
    catch(e){
      if(target.platform==='tiktok' && name)return {...snapshot(),warning:rows.size?'':'已读取 TikTok 博主资料，平台暂未返回公开视频列表。'}
      if(rows.size)return snapshot()
      if(name && info.avatar)return {...snapshot(),warning:'博主资料已读取，平台暂未返回公开视频列表。'}
      throw e
    }
  } finally {
    clearTimeout(timer)
    debuggerApi.removeListener('message', onMessage)
    if (!win.isDestroyed()) win.destroy()
  }
}

function registerBenchmarks(invoke, store, parent, shell) {
  const { Benchmarks } = require('./benchmarks.cjs')
  const repo = new Benchmarks(store), reading = new Map()
  function partition(p) {
    const accounts = store.db.prepare("SELECT id FROM accounts WHERE platform=? AND mode='web' AND archived=0 LIMIT 2").all(p.platform)
    return accounts.length === 1 ? 'persist:ja-' + accounts[0].id : 'persist:fatio-benchmark-' + p.platform
  }
  invoke('benchmark-list', () => {
    const list=repo.list(),covers=new Map(repo.db.prepare("SELECT id,image FROM pictures WHERE id LIKE 'production-cover:%'").all().map(x=>[x.id,x.image]))
    for(const v of list.videos)v.coverImage=covers.get('production-cover:'+v.profile+':'+v.id)
    const avatars=new Map(repo.db.prepare("SELECT id,image FROM pictures WHERE id LIKE 'production-avatar:%'").all().map(x=>[x.id,x.image]))
    for(const p of list.profiles)p.avatarImage=avatars.get('production-avatar:'+p.id)
    return {...list,labels,readable:[...automatic]}
  })
  invoke('benchmark-add', async (input,platform) => {
    const {shareUrl,resolveShare,redirectTarget}=require('./douyin-profile-input.cjs')
    const link=shareUrl(input)
    const url=link?await resolveShare(link,u=>redirectTarget(u,opts=>net.request(opts))):input
    return repo.add(url,platform)
  })
  invoke('benchmark-lookup',async(platform,query)=>{
    if(!['xhs','douyin'].includes(platform)||typeof query!=='string'||!query.trim()||query.length>100)throw Error('请输入平台账号或主页链接')
    const p={platform},win=profileWindow(parent(),p,false,partition(p)),q=encodeURIComponent(query.trim())
    if(platform==='douyin'){
      try{return await require('./douyin-account-search.cjs').searchDouyin(win,query.trim())}
      catch(err){
        const local=repo.db.prepare("SELECT uid,url,name,handle FROM benchmark_profiles WHERE platform='douyin' AND handle=? COLLATE NOCASE AND checked IS NOT NULL").all(query.trim())
        if(local.length)return local.map(row=>({...row,name:row.name+'（本机曾核对）',exact:false}))
        throw err
      }finally{if(!win.isDestroyed())win.destroy()}
    }
    const url='https://www.xiaohongshu.com/search_result?keyword='+q+'&type=54'
    let timer
    try{
      const find=async()=>{
        await win.loadURL(url)
        for(let i=0;i<10;i++){
          const links=await win.webContents.executeJavaScript("Array.from(document.querySelectorAll('a[href]')).filter(a=>a.pathname.startsWith('/user/')).map(a=>({url:a.href,name:(a.innerText||a.getAttribute('title')||'').trim().slice(0,100)})).slice(0,80)")
          const results=new Map()
          for(const a of links){try{const target=profileLink(a.url);if(target.platform===platform&&a.name)results.set(target.uid,{url:target.url,name:a.name,uid:target.uid})}catch{}}
          if(results.size)return [...results.values()].slice(0,15)
          await delay(600)
        }
        return []
      }
      return await Promise.race([find(),new Promise(resolve=>{timer=setTimeout(()=>resolve([]),14000)})])
    }finally{clearTimeout(timer);if(!win.isDestroyed())win.destroy()}
  })
  invoke('benchmark-pick-douyin',async query=>{
    if(typeof query!=='string'||!query.trim()||query.length>100)throw Error('请输入抖音号')
    const platform='douyin',win=profileWindow(parent(),{platform},true,partition({platform}))
    const wc=win.webContents
    win.setTitle('选择要跟踪的抖音博主')
    return new Promise((resolve,reject)=>{
      let prompting=false,lastUrl=''
      win.once('closed',()=>resolve(null))
      const offer=async()=>{
        if(win.isDestroyed()||prompting)return
        let target
        try{target=profileLink(wc.getURL())}catch{lastUrl='';return}
        if(target.platform!==platform||target.url===lastUrl)return
        prompting=true;lastUrl=target.url
        try{
          const title=await wc.executeJavaScript("document.querySelector('[data-e2e=user-title],h1')?.textContent?.trim().slice(0,100)||document.title.slice(0,100)")
          if(win.isDestroyed()||profileLink(wc.getURL()).uid!==target.uid)return
          const choice=await dialog.showMessageBox(win,{message:'添加当前打开的抖音博主？',detail:[title,'搜索词：'+query,target.url].filter(Boolean).join('\n'),buttons:['添加并读取','继续选取'],defaultId:1,cancelId:1})
          if(choice.response===0&&!win.isDestroyed()&&profileLink(wc.getURL()).uid===target.uid){resolve(target.url);win.destroy()}
        }catch{}finally{prompting=false}
      }
      wc.on('did-finish-load',offer)
      wc.on('did-navigate-in-page',(_event,_url,mainFrame)=>{if(mainFrame)void offer()})
      void win.loadURL('https://www.douyin.com/search/'+encodeURIComponent(query.trim())+'?type=user').catch(e=>{
        if(!win.isDestroyed() && e.code!=='ERR_ABORTED'){reject(Error('抖音搜索页未能打开'));win.destroy()}
      })
    })
  })
  invoke('benchmark-save', (id, video, saved) => repo.save(id, video, saved))
  invoke('benchmark-remove', id => repo.remove(id))
  invoke('benchmark-open', async (id, video) => {
    if (video) {
      // 抖音、小红书等能自动读取的平台，在发条里用已登录的窗口打开作品页，直接在线看、看评论。
      const w = repo.profile(id), url = repo.workUrl(id,video)
      if (!automatic.has(w.platform)) return shell.openExternal(url)
      const win = profileWindow(parent(),w,true,partition(w))
      try { await win.loadURL(url) }
      catch (e) { if (e.code==='ERR_ABORTED') return; if (!win.isDestroyed()) win.destroy(); throw Error('作品页打开失败，请检查网络。') }
      return
    }
    const p = repo.profile(id)
    if(!automatic.has(p.platform))return shell.openExternal(profileLink(p.url,p.platform).url)
    const win = profileWindow(parent(),p,true,partition(p))
    try { await win.loadURL(profileLink(p.url).url) }
    catch { if (!win.isDestroyed()) win.destroy(); throw Error('主页打开失败，请检查网络。') }
  })
  const historyTasks=new Map()
  function read(id,history=false) {
    if (!reading.has(id)) {
      const target = repo.profile(id)
      if(!automatic.has(target.platform))throw Error(platformLabel(target.platform)+'主页已保存，当前仅支持打开主页。')
      repo.db.prepare("UPDATE benchmark_profiles SET attempt=?,error='' WHERE id=?").run(Date.now(),id)
      const task = readProfile(parent(),target,partition(target),history).then(async result => {
        if(target.platform==='tiktok'){
          const recent=new Set(repo.db.prepare("SELECT id FROM benchmark_videos WHERE profile=? AND json_extract(metadata,'$.statsRead')>?").all(id,Date.now()-86400000).map(v=>v.id))
          const s=accountSession(session,partition(target))
          await tiktokMetrics(target,result.rows,(u,o)=>s.fetch(u,o),recent)
        }
        const count=repo.merge(id,result)
        const {picture}=require('./pictures.cjs')
        if(result.warning)repo.db.prepare('UPDATE benchmark_profiles SET error=? WHERE id=?').run(result.warning,id)
        if(result.profile?.avatar)await picture(repo.db,'production-avatar:'+id,result.profile.avatar,112,parent()?.webContents)
        for(let i=0;i<result.rows.length;i+=6)await Promise.all(result.rows.slice(i,i+6).filter(r=>r.metadata?.cover).map(r=>picture(repo.db,'production-cover:'+id+':'+r.id,r.metadata.cover,220,parent()?.webContents)))
        return history?{count,ended:result.ended}:count
      }).catch(e=>{
        repo.db.prepare('UPDATE benchmark_profiles SET error=? WHERE id=?').run('主页已保存。'+e.message,id)
        throw e
      }).finally(() => reading.delete(id))
      reading.set(id,task)
    }
    const task=reading.get(id)
    return history?task:task.then(result=>result?.count??result)
  }
  invoke('benchmark-read',id=>read(id))
  invoke('benchmark-history',id=>{
    if(repo.profile(id).platform!=='douyin')throw Error('该平台暂不支持历史补读')
    if(historyTasks.has(id))return historyTasks.get(id)
    const task=(async()=>{
      const active=reading.get(id)
      if(active)await active.catch(()=>{})
      const tally=()=>repo.db.prepare('SELECT count(*) AS total FROM benchmark_videos WHERE profile=?').get(id).total
      const before=tally(), result=await read(id,true)
      return {added:tally()-before,ended:result.ended}
    })().finally(()=>historyTasks.delete(id))
    historyTasks.set(id,task)
    return task
  })
  function douyinDownloads(target,video){
    const workUrl=repo.workUrl(target.id,video)
    const win=profileWindow(parent(),target,false,partition(target))
    return require('./douyin-download.cjs').resolveDouyinDownload(win,target,video,workUrl)
  }
  async function readComments(profileId,video){
    const target=repo.profile(profileId)
    const win=profileWindow(parent(),target,false,partition(target))
    return require('./radar-comments.cjs').readComments(win,target,video,repo.workUrl(profileId,video))
  }
  return {repo,read,reading,startupPending:new Set(),douyinDownloads,readComments,fetchMedia:(p,url,options)=>sessionFetch(net,accountSession(session,partition(p)),url,{...options,referrer:p.url})}
}
module.exports = { registerBenchmarks, readProfile }
