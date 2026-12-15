const fs=require('node:fs/promises'),path=require('node:path'),{createHash,randomUUID}=require('node:crypto')
const {visibleMarkdown}=require('./sources.cjs'),{xPostTextError}=require('./platforms.cjs'),{verifiedVideo}=require('./videos.cjs')
const hash=value=>createHash('sha256').update(value).digest('hex')
function xUrl(raw,kind,owner){
  let u;try{u=new URL(raw)}catch{throw Error('X链接无效')}
  if(u.protocol!=='https:' || !['x.com','www.x.com','twitter.com'].includes(u.hostname) || u.username || u.password || u.port || u.hash || u.search)throw Error('请使用不带附加参数的X官方链接')
  const m=(kind==='draft'?/^\/compose\/articles\/edit\/([1-9]\d*)\/?$/:/^\/([A-Za-z0-9_]{1,15})\/status\/([1-9]\d*)\/?$/).exec(u.pathname)
  if(!m || kind!=='draft' && owner && m[1].toLowerCase()!==owner.toLowerCase())throw Error('链接类型或作者与目标X账号不符')
  return kind==='draft'?{id:m[1],url:'https://x.com/compose/articles/edit/'+m[1]}:{id:m[2],owner:m[1].toLowerCase(),url:'https://x.com/'+m[1].toLowerCase()+'/status/'+m[2]}
}
function normalize(value){return String(value || '').normalize('NFC').replace(/\u200b/g,'').replace(/\s+/g,' ').trim()}
function manuscript(raw){
  let body=visibleMarkdown(raw.replace(/^\uFEFF/,'').replace(/\r\n/g,'\n'))
  const front=/^---\n([\s\S]*?)\n---\n/.exec(body);if(front)body=body.slice(front[0].length)
  const heading=/^\s*#\s+(.+)\n/.exec(body),title=front?.[1].match(/^title:\s*["']?(.+?)["']?\s*$/m)?.[1] || heading?.[1]
  if(!title)throw Error('原稿需要一级标题或frontmatter title')
  if(heading)body=body.slice(heading[0].length)
  const warnings=[],media=[...body.matchAll(/!\[\[[^\]]+\]\]|!\[[^\]]*\]\([^\n]+?\)/g)].map(m=>m[0])
  if(media.length)warnings.push('媒体、GIF、链接和版式请在禾高子及X逐项核对，文字检查不证明媒体保真')
  if(/!\[[^\]]*\]\[[^\]]*\]|<\/?(?:table|iframe)|\[\^[^\]]+\]/i.test(body))warnings.push('含引用式图片、HTML或脚注，需人工补充核对')
  let code=false
  const plain=body.split('\n').map(line=>{
    if(/^\s*```|^\s*~~~/.test(line)){code=!code;return ''}
    if(code)return line
    return line.replace(/!\[\[[^\]]+\]\]|!\[[^\]]*\]\([^\n]+?\)/g,'').replace(/\[([^\]]+)\]\([^\n]+?\)/g,'$1')
      .replace(/^\s*(?:#{1,6}\s+|>\s*|[-*+]\s+|\d+\.\s+)/,'').replace(/[*_`~]/g,'')
  }).join('\n')
  const paragraphs=plain.split(/\n\s*\n/).map(normalize).filter(Boolean)
  if(!paragraphs.length)throw Error('长文正文为空')
  return {title:title.trim(),body,paragraphs,mediaCount:media.length,warnings}
}
class XFlows{
  constructor(store,videoRoot){this.store=store;this.db=store.db;this.videoRoot=videoRoot;this.db.exec('CREATE TABLE IF NOT EXISTS x_article_flows(id TEXT PRIMARY KEY,fingerprint TEXT UNIQUE NOT NULL,draftId TEXT NOT NULL REFERENCES drafts(id),revision INTEGER NOT NULL,accountId TEXT NOT NULL REFERENCES accounts(id),videoId TEXT NOT NULL REFERENCES videos(id),source TEXT NOT NULL,sourceHash TEXT NOT NULL,payload TEXT NOT NULL,state TEXT NOT NULL,created INTEGER NOT NULL)')}
  list(){return this.db.prepare('SELECT id FROM x_article_flows ORDER BY created DESC').all().map(r=>this.get(r.id))}
  get(id){const r=this.db.prepare('SELECT * FROM x_article_flows WHERE id=?').get(id);if(!r)throw Error('X衔接不存在');return {...r,...JSON.parse(r.payload),state:JSON.parse(r.state)}}
  update(id,patch){const f=this.get(id);this.db.prepare('UPDATE x_article_flows SET state=? WHERE id=?').run(JSON.stringify({...f.state,...patch}),id);return this.get(id)}
  async create({accountId,videoId,source,caption}){
    const a=this.store.account(accountId)
    if(a.archived || a.platform!=='x' || a.mode!=='web')throw Error('请选择X网页账号，最终发布由本人完成')
    const real=await fs.realpath(source);if(!/\.md$/i.test(real) || (await fs.stat(real)).size>600000)throw Error('请选择600KB以内的Markdown长文')
    const bytes=await fs.readFile(real),article=manuscript(bytes.toString('utf8'))
    if(typeof caption!=='string' || caption.length>10000)throw Error('引用帖文案无效')
    const issue=xPostTextError(caption.trim()+'\nhttps://x.com/'+a.identity+'/status/1');if(issue)throw Error(issue)
    await verifiedVideo(this.store,this.videoRoot,videoId)
    const sourceHash=hash(bytes),fingerprint=hash(JSON.stringify([accountId,videoId,sourceHash,caption.trim()])),old=this.db.prepare('SELECT id FROM x_article_flows WHERE fingerprint=?').get(fingerprint)
    if(old)return this.get(old.id)
    return this.store.atomic(()=>{
      const id=randomUUID(),d=this.store.save({kind:'article',title:article.title,body:article.body,xText:caption.trim(),targets:[],publishMeta:{type:'x-article-workflow',flowId:id}})
      this.db.prepare('INSERT INTO x_article_flows VALUES(?,?,?,?,?,?,?,?,?,?,?)').run(id,fingerprint,d.id,d.revision,accountId,videoId,real,sourceHash,JSON.stringify({...article,caption:caption.trim()}),JSON.stringify({stage:'source_ready'}),Date.now())
      return this.get(id)
    })
  }
  async valid(id){const f=this.get(id),a=this.store.account(f.accountId)
    if(a.archived || a.platform!=='x' || this.store.draft(f.draftId).revision!==f.revision)throw Error('账号或交接稿已改变，请新建衔接版本')
    if(hash(await fs.readFile(f.source))!==f.sourceHash)throw Error('原稿已改变，请新建衔接版本；未覆盖远端长文')
    await verifiedVideo(this.store,this.videoRoot,f.videoId);return f
  }
  attachDraft(id,url){const f=this.get(id),d=xUrl(url,'draft');if(f.state.draftUrl && f.state.draftUrl!==d.url)throw Error('已有长文草稿关联，请新建衔接版本');return this.update(id,{draftUrl:d.url,articleId:d.id,stage:f.state.stage==='source_ready'?'draft_linked':f.state.stage})}
}
// Purely observes a single X account and article/post. It never publishes or rewrites Articles.
function inspectX(kind,want){
  const visible=n=>n && n.getClientRects().length && getComputedStyle(n).visibility!=='hidden'
  const all=(root,css)=>[...root.querySelectorAll(css)].filter(visible)
  const flat=s=>String(s || '').normalize('NFC').replace(/\u200b/g,'').replace(/\s+/g,' ').trim()
  const profiles=all(document,'[data-testid=AppTabBar_Profile_Link]').map(n=>/^\/([\w]+)\/?$/.exec(new URL(n.href).pathname)?.[1]?.toLowerCase()).filter(Boolean)
  const switcher=document.querySelector('[data-testid=SideNav_AccountSwitcher_Button]')
  const handle=[...(switcher?.querySelectorAll('span') || [])].map(n=>n.textContent.trim()).find(s=>/^@[\w]+$/.test(s))?.slice(1).toLowerCase()
  const identities=[...new Set([...profiles,...(handle?[handle]:[])])]
  if(identities.length!==1 || identities[0]!==want.owner)return {conflict:'未核对当前X账号，或当前账号与绑定不符'}
  if(kind==='article'){
    if(location.href!==want.draftUrl)return {conflict:'长文草稿页面已改变'}
    const titles=all(document,'textarea[placeholder="Add a title"],textarea[placeholder="添加标题"],input[aria-label="Article title"],textarea[aria-label="文章标题"]')
    const editors=all(document,'[data-testid=longformRichTextComponent] [contenteditable=true],.DraftEditor-root [contenteditable=true]')
    if(titles.length!==1 || editors.length!==1)return {pending:'未识别唯一长文标题和正文，请在禾高子/X核对'}
    const actual=flat(editors[0].innerText),expected=want.paragraphs.join(' '),matches=[],blocks=all(editors[0],'[data-block=true],p,h1,h2,h3,li,blockquote,pre')
    let cursor=0
    for(const p of want.paragraphs){const start=actual.indexOf(p,cursor);matches.push(start>=cursor);if(start>=cursor)cursor=start+p.length}
    return {verified:flat(titles[0].value)===flat(want.title) && actual===expected && matches.every(Boolean),paragraphs:matches,titleMatches:flat(titles[0].value)===flat(want.title),blockCount:blocks.length,mediaCount:all(editors[0],'img,video').length,
      pending:actual!==expected?'正文与交接稿不同，未重写远端正文':''}
  }
  if(kind==='post'){
    if(location.href!==want.url)return {conflict:'作品页面已改变'}
    const outsideQuote=n=>!n.closest('[data-testid=quoteTweet],[data-testid=quotedTweet]')
    const posts=all(document,'article[data-testid=tweet]').filter(n=>all(n,'a[href]').filter(outsideQuote).some(a=>new URL(a.href).pathname===want.path && a.querySelector('time')))
    if(posts.length!==1)return {pending:'未识别唯一目标帖子，不能按相似文案猜测'}
    const post=posts[0],author=all(post,'[data-testid=User-Name] a[href]').filter(outsideQuote).some(a=>new URL(a.href).pathname.toLowerCase()==='/'+want.owner)
    if(!author)return {conflict:'帖子作者未核对'}
    if(want.articleId){
      const link=all(post,'a[href]').filter(outsideQuote).some(a=>/^\/i\/articles?\//.test(new URL(a.href).pathname) && new URL(a.href).pathname.split('/').pop()===want.articleId)
      return {verified:link,pending:link?'':'未读到对应Articles文章引用，普通帖子链接不算长文回执'}
    }
    const quotes=all(post,'[data-testid=quoteTweet],[data-testid=quotedTweet]')
    const quoted=quotes.length===1 && quotes.some(q=>all(q,'a[href]').some(a=>new URL(a.href).pathname===want.quotePath))
    const ownVideos=all(post,'video').filter(v=>!v.closest('[data-testid=quoteTweet],[data-testid=quotedTweet]'))
    const texts=all(post,'[data-testid=tweetText]').filter(n=>!n.closest('[data-testid=quoteTweet],[data-testid=quotedTweet]'))
    const content=texts.length===1?flat(texts[0].innerText):''
    return {verified:quoted && ownVideos.length===1 && content===flat(want.caption),quoted,video:ownVideos.length===1,textMatches:content===flat(want.caption),pending:'需同时核对正文、视频及对应长文引用'}
  }
  const composers=all(document,'[data-testid=tweetTextarea_0][contenteditable=true]')
  if(composers.length!==1)return {pending:'未识别唯一X发帖框'}
  const n=composers[0],root=n.closest('[role=dialog]') || n.closest('form') || n.parentElement.parentElement
  const quotes=all(root,'[data-testid=quoteTweet],[data-testid=quotedTweet]')
  const quoted=quotes.length===1 && quotes.some(q=>all(q,'a[href]').some(a=>new URL(a.href).pathname===want.quotePath))
  const value=flat(n.innerText),expected=flat(want.caption+'\n'+want.articleUrl)
  if(value && value!==expected && !(quoted && value===flat(want.caption)))return {conflict:'发帖框已有其他内容，未覆盖'}
  if(kind==='fill' && !value){n.focus();n.ownerDocument.execCommand('insertText',false,want.caption+'\n'+want.articleUrl);return {filled:true}}
  const inputs=[...root.querySelectorAll('input[type=file]')].filter(n=>!n.disabled && /video|mp4/i.test(n.accept))
  const videos=all(root,'video').filter(v=>!v.closest('[data-testid=quoteTweet],[data-testid=quotedTweet]')),busy=all(root,'[role=progressbar],[aria-busy=true]')
  const button=all(root,'[data-testid=tweetButton],[data-testid=tweetButtonInline]').find(n=>!n.disabled && n.getAttribute('aria-disabled')!=='true')
  return {quoted,captionMatches:value===expected || quoted && value===flat(want.caption),inputCount:inputs.length,files:inputs[0]?Array.from(inputs[0].files,f=>f.name):[],videoSrc:videos.length===1?videos[0].currentSrc || videos[0].src:'',videoReady:videos.length===1 && videos[0].readyState>=2 && !busy.length && !!button}
}
async function prepareQuote({wc,flow,owner,file,save,runScript,runCommand}){
  const href=wc.getURL(),time=await (runScript?runScript('performance.timeOrigin'):wc.executeJavaScript('performance.timeOrigin'))
  if(href!=='https://x.com/compose/post')throw Error('请使用X新建发帖页')
  const state=flow.state
  if(state.videoAttempt && state.documentTime!==time)throw Error('上次已尝试选入视频，请先核对X草稿；不会自动重新上传')
  const quote=xUrl(state.articleUrl,'post',owner),want={owner,caption:flow.caption,articleUrl:quote.url,quotePath:'/'+quote.owner+'/status/'+quote.id}
  const script=kind=>'performance.timeOrigin === '+JSON.stringify(time)+' && location.href === '+JSON.stringify(href)+' ? ('+inspectX+')('+JSON.stringify(kind)+','+JSON.stringify(want)+') : null'
  const evaluate=async kind=>{const r=await(runScript?runScript(script(kind)):wc.executeJavaScript(script(kind),true));if(!r || wc.getURL()!==href)throw Error('发帖页已改变，请先核对');if(r.conflict)throw Error(r.conflict);return r}
  let read=await evaluate('inspect')
  if(read.pending)return read
  const issue=xPostTextError(flow.caption+'\n'+quote.url);if(issue)throw Error(issue)
  if(!read.captionMatches){await evaluate('fill');read=await evaluate('inspect')}
  if(!read.captionMatches)return {pending:'文案尚未回读一致'}
  if(!state.videoAttempt){
    if(read.inputCount!==1 || read.files.length)throw Error('未找到唯一空视频输入，或已有其他素材')
    save({videoAttempt:true,documentTime:time,stage:'video_attempted'})
    const dbg=wc.debugger,owns=!dbg.isAttached();if(owns)dbg.attach('1.3')
    const command=(m,a)=>runCommand?runCommand(m,a):dbg.sendCommand(m,a)
    let objectId
    try{
      const expr='performance.timeOrigin === '+JSON.stringify(time)+' && location.href === '+JSON.stringify(href)+' ? (()=>{const n=document.querySelector(\'[data-testid=tweetTextarea_0]\');const r=n.closest(\'[role=dialog]\')||n.closest(\'form\')||n.parentElement.parentElement;const a=[...r.querySelectorAll(\'input[type=file]\')].filter(i=>!i.disabled && /video|mp4/i.test(i.accept));return a.length===1 && !a[0].files.length?a[0]:null})() : null'
      objectId=(await command('Runtime.evaluate',{expression:expr})).result.objectId
      if(!objectId)throw Error('视频输入已改变，选入结果需核对')
      await command('DOM.setFileInputFiles',{objectId,files:[file]})
    }finally{if(objectId)await dbg.sendCommand('Runtime.releaseObject',{objectId}).catch(()=>{});if(owns && dbg.isAttached())dbg.detach()}
    return {pending:'视频已选入，等待处理与真正引用卡片'}
  }
  if(read.files.length && read.files[0]!==path.basename(file))throw Error('视频已被更换，请在X核对')
  if(state.videoSrc && state.videoSrc!==read.videoSrc)throw Error('视频预览已改变，请在X核对')
  if(!read.quoted || !read.videoReady)return {pending:!read.quoted?'尚未读到对应长文的真正引用卡片':'等待视频处理完成，未点击发布'}
  save({stage:'quote_ready',videoSrc:read.videoSrc});return {verified:true,quoted:true,videoReady:true}
}
module.exports={XFlows,xUrl,manuscript,inspectX,prepareQuote}
