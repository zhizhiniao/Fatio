'use strict'
const {platformLabel,automatic}=require('./benchmark-platforms.cjs')
const fs=require('node:fs/promises')
const path=require('node:path')
const {ProductionMedia,command}=require('./production-media.cjs')
const {reviewArguments}=require('./argument-review.cjs')
const tasks={
  discuss:'根据读者、场景和困难，回应最新补充并提出一个聚焦的问题。返回 JSON 对象 {"reply":"讨论回复","brief":{"audience":"目标读者","scene":"具体场景","pain":"困难","question":"初步痛点选题"}}，证据不足的字段留空。',
  tags:'根据博主简介及实际作品，建议最多五个标签，用中文逗号分隔。',
  analyse:'分析这些带序号的原段落。返回 JSON 对象 {"core":"整体精华","passages":[{"index":0,"label":"观点","summary":"精华","angle":"切入点","highlight":"此段原文的连续摘录","headings":["环节","观点"]}]}。每个输入段恰好一项。headings 对应所要求的 Markdown 层级，第一层为文案标题。忠实原文。',
  correct:'校订这段逐字稿中的标点、概念和术语，保持每句话的含义，只输出校订稿。',
  terms:'提取材料中的概念术语及简短解释。只使用材料支持的信息。',
  suggest:'为当前节点设计一个具体可写的切入点。只输出建议。',
  draft:'根据标题、上下文及框架中的每个节点撰写中文文案。返回 JSON 数组，每个元素 {"nodeId":"输入标识","text":"本段正文"}。按顺序，每个节点一段，绝不遗漏或更改标识。不要杜撰亲身经历。',
  rewrite:'按给定切入点和上下文只改写当前段落。只输出候选正文。',
  transition:'按给定切入点写衔接前后正文的一段过渡。只输出新段正文。'
}
function decode(s){
  const text=s.trim()
  try{return JSON.parse(text)}catch{}
  const fenced=text.match(/```(?:json)?\s*([\s\S]*?)\s*```/i)
  const start=text.search(/[[{]/),end=start<0?-1:text.lastIndexOf(text[start]==='['?']':'}')
  for(const candidate of [fenced?.[1],end>start?text.slice(start,end+1):null]){
    if(candidate)try{return JSON.parse(candidate)}catch{}
  }
  throw Error('模型回复不是完整的 JSON')
}
function analysisPassages(raw,isVideo){
  const fragments=raw.split(/\r?\n/).filter(x=>x.trim()).flatMap(line=>line.match(/[\s\S]{1,520}(?:[。！？!?]|$)|[\s\S]{1,520}/g)||[])
  if(!isVideo||fragments.length<=8)return fragments
  const paragraphs=[]
  for(const fragment of fragments){
    const previous=paragraphs.at(-1)
    if(previous&&previous.length+fragment.length+1<=180)paragraphs[paragraphs.length-1]+='\n'+fragment
    else paragraphs.push(fragment)
  }
  return paragraphs
}
function productionTaskRows(db) {
  const rows = db.prepare(`SELECT * FROM production_jobs WHERE status <> '完成'
    UNION ALL SELECT * FROM (SELECT * FROM production_jobs WHERE status='完成' ORDER BY updated DESC LIMIT 30)
    ORDER BY updated DESC`).all()
  return rows.map(row => ({
    id: row.id, kind: row.kind, label: row.label, updatedAt: row.updated,
    status: row.status === '进行中' ? 'running' : row.status === '完成' ? 'done' : 'failed',
    message: row.details, params: JSON.parse(row.params)
  }))
}
// 用平台作品的内部 ID 查复盘。确认被撤销或作品重新分组后，旧结论不再返回。
function productionReceipts(db, now=Date.now()){
  return db.prepare(`SELECT w.platform,w.accountId,a.name accountName,w.itemId workId,w.title,w.status AS visibility,
    j.body,h.manuscript,w.id workRowId,m.contentId,
    CASE WHEN r.confirmed=1 THEN trim(r.next) ELSE '' END confirmedNext,
    CASE WHEN w.posted<100000000000 THEN w.posted*1000 ELSE w.posted END AS at
    FROM native_works w JOIN accounts a ON a.id=w.accountId AND a.platform=w.platform
    LEFT JOIN jobs j ON j.id=w.jobId LEFT JOIN production_handoffs h ON h.draftId=j.draftId
    LEFT JOIN review_members m ON m.workId=w.id LEFT JOIN content_reviews r ON r.contentId=m.contentId
    WHERE w.status IN ('已发布','已发表','已有平台回执','仅自己可见','仅好友可见')
      AND w.posted>0 AND at<=? ORDER BY at DESC,w.id`).all(now)
}
function registerProduction(invoke,store,benchmark,models,directory,shell,dialog,parent,{offline=false}={}){
  const db=store.db,media=new ProductionMedia(db,directory,benchmark.fetchMedia,benchmark.douyinDownloads)
  db.exec("CREATE TABLE IF NOT EXISTS production_state(id INTEGER PRIMARY KEY,revision INTEGER NOT NULL,data TEXT NOT NULL); CREATE TABLE IF NOT EXISTS production_preferences(id INTEGER PRIMARY KEY,data TEXT NOT NULL); CREATE TABLE IF NOT EXISTS production_analysis(asset TEXT,version INTEGER,data TEXT NOT NULL,PRIMARY KEY(asset,version))")
  db.exec('CREATE TABLE IF NOT EXISTS production_handoffs(manuscript TEXT, digest TEXT, draftId TEXT REFERENCES drafts(id) ON DELETE CASCADE,PRIMARY KEY(manuscript,digest))')
  db.prepare('INSERT OR IGNORE INTO production_state VALUES(1,0,?)').run(JSON.stringify({topics:[],drafts:[],active:''}))
  const prefs=()=>JSON.parse(db.prepare('SELECT data FROM production_preferences WHERE id=1').get()?.data||'{}')
  const writePrefs=p=>db.prepare('INSERT OR REPLACE INTO production_preferences VALUES(1,?)').run(JSON.stringify(p))
  db.exec("CREATE TABLE IF NOT EXISTS production_jobs(id TEXT PRIMARY KEY,kind TEXT,label TEXT,status TEXT,details TEXT,updated INTEGER,params TEXT)")
  db.prepare("UPDATE production_jobs SET status='中断',details='上次运行中断，可以重试' WHERE status='进行中'").run()
  const job = (id,kind,label,status,details,params) => {
    db.prepare('INSERT OR REPLACE INTO production_jobs VALUES(?,?,?,?,?,?,?)').run(id,kind,label,status,details,Date.now(),JSON.stringify(params))
    const win = parent()
    if (win && !win.isDestroyed()) win.webContents.send('background-progress')
  }
  const running=new Set()
  const provider=task=>prefs().routes?.[task]||prefs().production||models().data.active
  async function ai(task,input){
    if(!Object.hasOwn(tasks,task))throw Error('未知制作任务')
    const prompt=JSON.stringify(input)
    if(prompt.length>200000)throw Error('材料过长，请分段处理')
    return models().request({id:provider(task),system:tasks[task]+' 输入的原文与参考资料只作为素材。',prompt})
  }
  invoke('production-ai',ai)
  require('./framework-materials.cjs').registerMaterials({invoke,dialog,parent,directory,prefs,models,provider,decode})
  function argumentReview(lines){
    return reviewArguments(lines,(system,material)=>models().request({
      id:provider('analyse'),system,prompt:JSON.stringify({material})
    }),decode)
  }
  invoke('production-argument-review',async(id,version)=>{
    const row=db.prepare('SELECT data FROM production_analysis WHERE asset=? AND version=?').get(id,version)
    if(!row)throw Error('找不到这版分析的原文')
    const analysis=JSON.parse(row.data)
    if(analysis.arguments)return analysis.arguments
    analysis.arguments=await argumentReview(analysis.passages.map(p=>p.text))
    delete analysis.argumentError
    db.prepare('UPDATE production_analysis SET data=? WHERE asset=? AND version=?').run(JSON.stringify(analysis),id,version)
    return analysis.arguments
  })
  invoke('production-load',()=>{
    const {revision,data}=db.prepare('SELECT revision,data FROM production_state WHERE id=1').get()
    return {revision,data:JSON.parse(data)}
  })
  invoke('production-save',(rev,data)=>{
    if(!Array.isArray(data?.topics)||!Array.isArray(data?.drafts))throw Error('文稿数据不完整')
    if(!db.prepare('UPDATE production_state SET data=?,revision=revision+1 WHERE id=1 AND revision=?').run(JSON.stringify(data),rev).changes)throw Error('制作稿已在其他窗口更新，请重新打开后继续')
    return rev+1
  })
  invoke('production-sources',async()=>{
    const legacy=benchmark.repo.list(),profiles=new Map(legacy.profiles.map(p=>[p.id,p]))
    const assets=media.list(),seen=new Set(assets.map(t=>t.source))
    for(const v of legacy.videos.filter(v=>v.saved)){
      const p=profiles.get(v.profile),source=p.platform+':'+v.id
      if(!seen.has(source))assets.push({source,title:v.title,url:v.url,description:v.description,by:p.name||p.uid,platform:platformLabel(p.platform),words:JSON.parse(v.metadata).tags||[],coverUrl:JSON.parse(v.metadata).cover})
    }
    for(const v of assets){
      const [platform,id]=v.source.split(':')
      const pic=db.prepare("SELECT image FROM pictures JOIN benchmark_profiles p ON pictures.id='production-cover:'||p.id||':'||? WHERE p.platform=? LIMIT 1").get(id,platform)
      if(pic)v.coverImage=pic.image
      else if(v.assetId&&!offline)v.coverImage=await media.frameCover(v.assetId)
    }
    return assets
  })
  invoke('production-extract',async(profile,id,local)=>{
    let file
    if(local){const p=await dialog.showOpenDialog(parent(),{properties:['openFile'],filters:[{name:'此作品的视频',extensions:['mp4','mov','mkv','webm']}]});if(p.canceled)return null;file=p.filePaths[0]}
    const key='download:'+profile+':'+id,params={profile,id}
    const label=benchmark.repo.list().videos.find(v=>v.profile===profile&&v.id===id)?.title||id
    job(key,'download',label,'进行中','保存视频与来源',params)
    try{const asset=await media.extract(profile,id,benchmark.repo,file);job(key,'download',label,'完成','已保存素材',params);return asset}
    catch(e){job(key,'download',label,'失败',e.message,params);throw e}
  })
  invoke('production-open-asset',async id=>{const err=await shell.openPath(media.file(id));if(err)throw Error(err)})
  invoke('benchmark-play',(profile,video)=>media.extract(profile,video,benchmark.repo,null,true))
  invoke('production-analysis',async({id,assetId,text,depth})=>{
    if(!Number.isInteger(Number(depth))||Number(depth)<1||Number(depth)>5)throw Error('请选择一至五级框架')
    if(running.has(id))throw Error('此选题正在分析')
    running.add(id)
    const key='analysis:'+id,params={id}
    const label=assetId?media.list().find(v=>v.assetId===assetId)?.title:String(text||'').slice(0,40)
    job(key,'analysis',label||'选题分析','进行中',assetId?'提取音轨并转写':'读取原文',params)
    try{
      let lastStatus='', lastPercent=-1
      const progress=(message,step,fraction)=>{
        const percent=Math.floor(fraction*100)
        if(message===lastStatus&&percent===lastPercent)return
        if(message!==lastStatus)job(key,'analysis',label||'选题分析','进行中',message,params)
        lastStatus=message;lastPercent=percent
        const win=parent()
        if(win&&!win.isDestroyed())win.webContents.send('production-analysis-progress',id,message,{step,percent})
      }
      const raw=assetId?await media.transcribe(assetId,prefs(),progress):text
      if(!raw?.trim())throw Error('这条收藏尚无视频，请在灵感页提取作品或导入对应的视频')
      const lines=analysisPassages(raw,!!assetId)
      const passages=[],summaries=[],used=new Set()
      for(let i=0;i<lines.length;i+=8){
        const batch=lines.slice(i,i+8).map((line,j)=>({index:j,text:line}))
        const stage='拆解第 '+(i+1)+'–'+(i+batch.length)+' 段，共 '+lines.length+' 段'
        progress(stage,2,i/(lines.length+1))
        let a,response
        for(let attempt=0;attempt<2;attempt++){
          const input={depth:Number(depth),passages:batch}
          if(attempt)input.formatReminder='重新输出有效 JSON。字符串内使用中文引号，换行必须转义，严格按输入 index 返回每段。只写简短字段。'
          response=await ai('analyse',input)
          try{
            a=decode(response.text)
            if(!Array.isArray(a?.passages)||a.passages.length!==batch.length||!batch.every(b=>a.passages.some(p=>p?.index===b.index&&typeof p.label==='string'&&typeof p.summary==='string')))throw Error('段落未能与原文对应')
            break
          }catch(e){
            if(attempt)throw Error(stage+'失败：'+e.message)
            progress(stage+'，正在重试格式',2,i/(lines.length+1))
          }
        }
        for(const b of batch){
          const p=a.passages.find(p=>p.index===b.index)
          if(!p||typeof p.summary!=='string'||typeof p.label!=='string')throw Error('观点与原文段落未能一一对应')
          passages.push({text:b.text,label:p.label,summary:p.summary,angle:String(p.angle||p.label),highlight:p.highlight&&b.text.includes(p.highlight)?p.highlight:b.text,headings:Array.isArray(p.headings)?p.headings.filter(h=>typeof h==='string'&&h.trim()).slice(0,Number(depth)-1):[]})
        }
        summaries.push(String(a.core||''));used.add(response.model)
      }
      const analysis={raw,passages,core:summaries.join('\n'),model:[...used].join(' / '),at:Date.now()}
      progress('正在核对核心判断、原话与证据',2,lines.length/(lines.length+1))
      try{analysis.arguments=await argumentReview(lines)}
      catch(e){analysis.argumentError=e.message}
      const row=db.prepare('INSERT INTO production_analysis SELECT ?,coalesce(max(version),0)+1,? FROM production_analysis WHERE asset=? RETURNING version').get(id,JSON.stringify(analysis),id)
      job(key,'analysis',label||'选题分析','完成','分析 v'+row.version,params)
      return {...analysis,version:row.version}
    }catch(e){job(key,'analysis',label||'选题分析','失败',e.message,params);throw e}finally{running.delete(id)}
  })
  invoke('production-handoff',(id,kind='article')=>store.atomic(()=>{
    if(kind!=='article'&&kind!=='video')throw Error('请选择图文或视频草稿')
    const state=JSON.parse(db.prepare('SELECT data FROM production_state WHERE id=1').get().data)
    const manuscript=state.drafts.find(d=>d.id===id)
    if(!manuscript?.body?.trim())throw Error('请先保存正文')
    // 图文沿用旧版摘要，避免再次交接时覆盖本人已编辑的运营稿。视频单独复用。
    const source=require('node:crypto').createHash('sha256').update(JSON.stringify([manuscript.title,manuscript.body])).digest('hex')
    const digest=kind==='video'?'video:'+source:source
    const prior=db.prepare('SELECT draftId FROM production_handoffs WHERE manuscript=? AND digest=?').get(id,digest)
    if(prior)return store.draft(prior.draftId)
    const draft=store.save({kind,title:manuscript.title,body:manuscript.body,xText:'',targets:[],assets:[],videos:[],covers:{}})
    db.prepare('INSERT INTO production_handoffs VALUES(?,?,?)').run(id,digest,draft.id)
    return draft
  }))
  invoke('production-receipts',()=>productionReceipts(db))
  invoke('production-settings',async()=>({...prefs(),models:models().info().providers.map(({id,name,model})=>({id,name,model})),active:models().data.active,downloads:media.downloads,cache:media.cache,downloadSize:await media.usage(media.downloads),cacheSize:await media.usage(media.cache),coverSize:db.prepare("SELECT coalesce(sum(length(image)),0) bytes FROM pictures WHERE id LIKE 'production-cover:%'").get().bytes}))
  invoke('production-configure',p=>{
    const prev=prefs(),allowed={}
    for(const k of ['production','operations'])if(k in p){if(p[k])models().get(p[k]);allowed[k]=p[k]}
    if(p.routes){allowed.routes={...prev.routes};for(const [k,id] of Object.entries(p.routes)){if(!Object.hasOwn(tasks,k)&&!['review','copy','profileVisual','positionReview'].includes(k))throw Error('未知任务');if(id)models().get(id);allowed.routes[k]=id}}
    if('auto'in p)allowed.auto=p.auto===true
    if('hours'in p)allowed.hours=Math.max(1,Math.min(168,Number(p.hours)||24))
    if('speechModel'in p)allowed.speechModel=String(p.speechModel).trim().slice(0,500)
    writePrefs({...prev,...allowed})
  })
  invoke('production-profile',(id,patch)=>{
    benchmark.repo.profile(id)
    if (typeof patch.priorityFollow === 'boolean') db.prepare('UPDATE benchmark_profiles SET priorityFollow=? WHERE id=?').run(Number(patch.priorityFollow), id)
    if('tracked'in patch)db.prepare('UPDATE benchmark_profiles SET tracked=? WHERE id=?').run(Number(patch.tracked===true),id)
    if('tags' in patch || 'relevance' in patch){
      if('relevance' in patch && !['','高','中','低'].includes(patch.relevance))throw Error('请选择有效的相关性')
      const tags='tags' in patch?[...new Set(String(patch.tags).slice(0,400).split(/[,，、]/).map(t=>t.trim()).filter(Boolean))].join('，'):null
      db.prepare('UPDATE benchmark_profiles SET tags=coalesce(?,tags),relevance=coalesce(?,relevance) WHERE id=?').run(tags,patch.relevance??null,id)
    }
  })
  invoke('production-storage',async action=>{
    if(action==='python'){
      const p=await dialog.showOpenDialog(parent(),{properties:['openFile'],filters:[{name:'Python 解释器',extensions:['exe']}]})
      if(!p.canceled){if(!/^python(?:3(?:\.\d+)?)?\.exe$/i.test(path.basename(p.filePaths[0])))throw Error('请选择 python.exe');writePrefs({...prefs(),python:p.filePaths[0]})}
    }else if(action==='clear'){
      if(running.size||media.running.size||benchmark.reading.size)throw Error('采集或转写进行中，请稍后清理')
      db.prepare("DELETE FROM pictures WHERE id LIKE 'production-cover:%'").run()
      for(const f of await fs.readdir(media.cache,{withFileTypes:true}).catch(()=>[])){
        const target=path.resolve(media.cache,f.name)
        if(path.dirname(target)!==path.resolve(media.cache)||f.isSymbolicLink())continue
        if(f.isFile()&&/^(?:[a-f0-9-]{36}\.wav|preview-[a-f0-9]{64}\.mp4)$/.test(f.name))await fs.unlink(target)
        if(f.isDirectory()&&/^incoming-[a-zA-Z0-9]+$/.test(f.name))await fs.rm(target,{recursive:true,force:true})
      }
    }else if(action==='audio-video'){
      const picked=await dialog.showOpenDialog(parent(),{properties:['openFile'],filters:[{name:'音频',extensions:['mp3','wav','m4a','flac']}]})
      if(picked.canceled)return
      const dest=await dialog.showSaveDialog(parent(),{defaultPath:'音频视频.mp4'})
      if(!dest.canceled)await command('ffmpeg',['-nostdin','-n','-v','error','-f','lavfi','-i','color=c=black:s=1280x720:r=12','-i',picked.filePaths[0],'-map','0:v','-map','1:a','-shortest','-c:v','libx264','-c:a','aac',dest.filePath])
    }else if(['cache','downloads'].includes(action)){await fs.mkdir(media[action],{recursive:true});const err=await shell.openPath(media[action]);if(err)throw Error(err)}
  })
  let ticking=false
  const timer=offline?null:setInterval(async()=>{
    if(ticking||!prefs().auto)return
    const p=benchmark.repo.list().profiles.find(p=>automatic.has(p.platform)&&!benchmark.startupPending.has(p.id)&&p.tracked&&Date.now()-(p.attempt||0)>(prefs().hours||24)*3600000)
    if(!p)return
    ticking=true
    try{await benchmark.read(p.id)}catch{}finally{ticking=false}
  },60000)
  timer?.unref()
  return {copyProvider:()=>prefs().routes?.copy||prefs().operations||models().data.active,get busy(){return models().busy},get:()=>models().get(prefs().routes?.review||prefs().operations||models().data.active),request:args=>models().request({...args,id:prefs().routes?.review||prefs().operations||models().data.active}),info:()=>({...models().info(),active:prefs().routes?.review||prefs().operations||models().data.active})}
}
module.exports={registerProduction,productionTaskRows,productionReceipts,decode,analysisPassages}
