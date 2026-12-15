const {setTimeout:delay}=require('node:timers/promises')
const {searchAccount}=require('./douyin-profile-input.cjs')

// Runs only on the official user-search page. Match an account number within its own result.
function visibleSearchResults(query){
  const rows=[], nodes=document.querySelectorAll('a[href*="/user/"]')
  for(const a of Array.from(nodes).slice(0,120)){
    const u=new URL(a.href), uid=/^\/user\/(MS4w[\w-]+)\/?$/.exec(u.pathname)?.[1]
    if(u.origin!=='https://www.douyin.com'||!uid)continue
    let parent=a,handle=''
    for(let i=0;parent&&i<6;i++,parent=parent.parentElement){
      if([...parent.querySelectorAll('a[href*="/user/"]')].some(el=>el.pathname!==u.pathname))break
      const m=/抖音号\s*[:：]?\s*([a-z0-9_.-]+)/i.exec(parent.innerText||parent.textContent||'')
      if(m){handle=m[1];break}
    }
    const name=(a.innerText||a.title||a.querySelector('img')?.alt||'').trim().split('\n')[0].slice(0,120)
    if(name)rows.push({uid,name,handle,url:u.origin+u.pathname,exact:!!handle&&handle.toLowerCase()===query.toLowerCase()})
  }
  const body=document.body?.innerText||''
  return {rows,gate:/请完成.{0,6}验证|安全验证|访问频繁/.test(body)?'抖音要求安全验证':/登录后.{0,4}搜索/.test(body)?'抖音要求登录后搜索':''}
}
async function searchDouyin(win,query) {
  const url='https://www.douyin.com/search/'+encodeURIComponent(query)+'?type=user'
  const wc=win.webContents, api=wc.debugger, requests=new Set(), byUid=new Map()
  let received=false, gate='', loadError=''
  function remember(row){
    if(row&&(!byUid.has(row.uid)||row.exact||(!byUid.get(row.uid).handle&&row.handle)))byUid.set(row.uid,row)
  }
  const network=async(_,method,event)=>{
    if(method==='Network.responseReceived'){
      const u=URL.parse(event.response.url)
      if(event.response.status===200&&u?.origin==='https://www.douyin.com'&&u.pathname.includes('/search/')&&
        u.pathname.startsWith('/aweme/')&&u.searchParams.get('keyword')===query)requests.add(event.requestId)
    }else if(method==='Network.loadingFinished'&&requests.delete(event.requestId)&&event.encodedDataLength<8e6){
      try{
        const body=await api.sendCommand('Network.getResponseBody',{requestId:event.requestId})
        const data=JSON.parse(body.base64Encoded?Buffer.from(body.body,'base64').toString():body.body)
        if(data.status_code!==0||!Array.isArray(data.user_list))return
        for(const item of data.user_list)remember(searchAccount(item?.user_info,query))
        received=true
      }catch{}
    }
  }
  try{
    await win.loadURL('about:blank')
    api.attach('1.3');api.on('message',network);await api.sendCommand('Network.enable')
    void win.loadURL(url).catch(()=>{loadError='抖音搜索页加载失败'})
    const deadline=Date.now()+16000
    while(Date.now()<deadline&&!win.isDestroyed()){
      if(loadError)break
      if(wc.getURL().startsWith('https://www.douyin.com/search/')){
        const view=await wc.executeJavaScript('('+visibleSearchResults+')('+JSON.stringify(query)+')').catch(()=>null)
        if(view){view.rows.forEach(remember);gate=view.gate}
      }
      const rows=[...byUid.values()],exact=rows.filter(row=>row.exact)
      if(exact.length)return exact
      if(received||gate)break
      await delay(350)
    }
    const rows=[...byUid.values()]
    if(rows.length)return rows.slice(0,15)
    throw Error((gate||loadError||(received?'抖音搜索没有返回该账号':'抖音搜索页未返回可核对的用户列表'))+'。可以重试，或直接粘贴抖音主页的分享口令。')
  }finally{api.removeListener('message',network)}
}
module.exports={searchDouyin}
