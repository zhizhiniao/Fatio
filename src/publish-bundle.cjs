const fs=require('node:fs/promises'),fss=require('node:fs'),path=require('node:path')
const {createHash,randomUUID}=require('node:crypto')
const {importVideos,verifiedVideo,matches}=require('./videos.cjs'),{importFiles}=require('./media.cjs')
const {videoPlatforms}=require('./publish-time.cjs'),{profiles}=require('./cover-profiles.cjs')
const ratios={'16x9':'wide','9x16':'portrait','4x3':'feed','3x4':'card','16x10':'bili'}
const ratioNames=Object.fromEntries(Object.entries(ratios).map(([a,b])=>[b,a]))
const object=value=>!!value && typeof value==='object' && !Array.isArray(value)
const digest=value=>createHash('sha256').update(value).digest('hex')
const canonical=value=>Array.isArray(value)?'['+value.map(canonical).join(',')+']':object(value)?'{'+Object.keys(value).sort().map(k=>JSON.stringify(k)+':'+canonical(value[k])).join(',')+'}':JSON.stringify(value)
async function safeFile(root,name){
  if(typeof name!=='string' || !name || name.length>500 || /[:\x00]/.test(name) || name.split(/[\\/]/).some(s=>!s || s==='.' || s==='..') || path.isAbsolute(name))throw Error('清单素材必须使用工程内的相对路径')
  const real=await fs.realpath(path.join(root,name)),rel=path.relative(await fs.realpath(root),real)
  if(!rel || path.isAbsolute(rel) || rel==='..' || rel.startsWith('..'+path.sep) || !(await fs.stat(real)).isFile())throw Error('清单素材路径越界或不是文件')
  return real
}
async function fingerprint(file){
  const h=createHash('sha256');let size=0
  for await(const chunk of fss.createReadStream(file)){h.update(chunk);size+=chunk.length}
  return {sha256:h.digest('hex'),size}
}
function text(value,max=150000){if(typeof value!=='string' || value.length>max)throw Error('清单文案类型或长度无效');return value}
function tags(value){if(!Array.isArray(value) || value.length>100 || value.some(t=>typeof t!=='string' || !t.trim() || t.length>100))throw Error('清单话题/标签无效');return [...new Set(value)]}
async function readBundle(file){
  if((await fs.stat(file)).size>600000)throw Error('publish.json 超过600KB')
  const bytes=await fs.readFile(file),raw=JSON.parse(bytes.toString('utf8').replace(/^\uFEFF/,'')),root=path.dirname(await fs.realpath(file))
  if(!object(raw) || raw.version!==1 || !object(raw.platforms) || !object(raw.covers || {}) || Object.keys(raw.platforms).length>32 || Object.keys(raw.covers || {}).length>64)throw Error('不支持的publish.json结构或版本')
  if([...Object.keys(raw.platforms),...Object.keys(raw.covers || {})].some(k=>['__proto__','constructor','prototype'].includes(k)))throw Error('清单键名无效')
  const files=new Map(),warnings=[],platforms=[]
  const add=async(name,kind)=>{
    if(files.has(name)){if(files.get(name).kind!==kind)throw Error('同一路径不能兼作视频和封面');return}
    const p=await safeFile(root,name),info=await fingerprint(p)
    if(kind==='video' && !/\.(mp4|m4v|mov|webm)$/i.test(name))throw Error('视频扩展名不受支持')
    if(kind==='image' && (!/\.(png|jpe?g|webp)$/i.test(name) || info.size>10*1024*1024))throw Error('封面格式或大小不受支持')
    const declared=raw.checksums?.[name]
    if(declared && (!object(declared) || declared.sha256!==info.sha256 || declared.size!==info.size))throw Error('素材摘要与清单不符：'+name)
    files.set(name,{name,file:p,kind,...info})
  }
  await add(raw.video,'video')
  for(const name of Object.values(raw.covers || {}))await add(name,'image')
  for(const [id,p] of Object.entries(raw.platforms)){
    if(!object(p))throw Error('平台条目无效：'+id)
    if(p.video)await add(p.video,'video')
    if(p.covers && (!Array.isArray(p.covers) || p.covers.some(c=>typeof c!=='string' || !Object.hasOwn(raw.covers || {},c))))throw Error('平台引用了未定义封面：'+id)
    const list=tags(p.tags ?? p.topics ?? [])
    const title=text(id==='instagram' && typeof p.caption==='string' && p.title===undefined?'':p.shortTitle ?? p.title ?? raw.name ?? '',300),body=text((id==='instagram'?p.caption:['bilibili','youtube'].includes(id)?p.desc:p.body) ?? p.body ?? p.desc ?? p.caption ?? p.text ?? '')
    const supported=videoPlatforms.has(id) && !p.skip
    if(supported)for(const name of p.covers || [])if(!coverFormat(name))warnings.push(id+'：封面 '+name+' 无法识别比例，保留文件但暂不自动带入')
    if(!supported)warnings.push(id+(p.skip?'：清单标记跳过，保留数据':'：尚未接入视频发布，保留数据'))
    for(const required of tags(raw.requiredTags ?? []))if(supported && !list.includes(required))warnings.push(id+'：缺少清单要求的标签 '+required)
    platforms.push({id,title,body,tags:list,video:p.video || raw.video,covers:p.covers || [],supported,skip:p.skip || ''})
  }
  if([...files.values()].filter(f=>f.kind==='video').length>32)throw Error('清单超过32个视频版本')
  if(raw.subtitle || raw.source_backup)warnings.push('字幕和源文档引用仅保留在原始元数据，本轮不复制或使用')
  if(!raw.checksums)warnings.push('原清单未提供摘要；已计算本次摘要，确认导入时会重新核对')
  if(raw.schedule && (!/(Z|[+-]\d{2}:\d{2})$/.test(raw.schedule) || !Number.isFinite(Date.parse(raw.schedule))))throw Error('清单定时必须含明确时区')
  if(raw.schedule)warnings.push('清单定时仅保留供核对，导入不会预约或创建发布任务')
  const signature=digest(JSON.stringify([digest(canonical(raw)),[...files.values()].map(({name,sha256,size})=>[name,sha256,size]).sort((a,b)=>a[0].localeCompare(b[0]))]))
  return {file:await fs.realpath(file),raw,files,platforms,warnings,signature}
}
function preview(plan,current){
  return {signature:plan.signature,name:plan.raw.name || path.basename(path.dirname(plan.file)),
    files:[...plan.files.values()].map(({name,kind,sha256,size})=>({name,kind,sha256,size})),platforms:plan.platforms,warnings:plan.warnings,
    previous:current?{id:current.id,title:current.title,body:current.body,videos:current.videos || [],variants:current.variants || {}}:null,
    schedule:plan.raw.schedule || '',willCreateNewDraft:true}
}
function ensureImports(store){store.db.exec('CREATE TABLE IF NOT EXISTS publish_imports(signature TEXT PRIMARY KEY,draftId TEXT NOT NULL REFERENCES drafts(id),created INTEGER NOT NULL)')}
function coverFormat(name){const match=/(16x10|16x9|9x16|4x3|3x4)$/.exec(name);return ratios[match?.[1]] || (Object.hasOwn(ratioNames,name)?name:null)}
async function importBundle(store,videoRoot,nativeImage,plan){
  const fresh=await readBundle(plan.file)
  if(fresh.signature!==plan.signature)throw Error('清单或素材在预览后已改变，请重新预览')
  ensureImports(store)
  const old=store.db.prepare('SELECT draftId FROM publish_imports WHERE signature=?').get(fresh.signature)
  if(old)return {draft:store.draft(old.draftId),reused:true}
  const videos=[...fresh.files.values()].filter(f=>f.kind==='video')
  for(const f of videos){const ids=await importVideos(store,videoRoot,[f.file]);if(ids[0]!==f.sha256)throw Error('视频在导入时改变，请重新预览')}
  const images=[...fresh.files.values()].filter(f=>f.kind==='image')
  for(const f of images){const [id]=importFiles(store,[f.file],nativeImage);if(id!==f.sha256)throw Error('封面在导入时改变，请重新预览')}
  return store.atomic(()=>{
    const base=fresh.files.get(fresh.raw.video).sha256,variants={},mapping={},platformCovers={}
    for(const p of fresh.platforms.filter(p=>p.supported)){
      const version=fresh.files.get(p.video).sha256
      if(version!==base)mapping[p.id]=version
      variants[p.id]={title:p.title,body:p.body,tags:p.tags.join(' '),tagList:p.tags,exact:true}
      const covers={}
      for(const name of p.covers){const format=coverFormat(name);if(!format)continue
        const id=fresh.files.get(fresh.raw.covers[name]).sha256;covers[format]=id
        const slot=['wide','feed','bili'].includes(format)?'wide':'portrait'
        if(profiles[p.id]?.[slot] && !covers[slot])covers[slot]=id
      }
      if(Object.keys(covers).length)platformCovers[p.id]=covers
    }
    const first=fresh.platforms.find(p=>p.supported)
    const draft=store.save({kind:'video',title:first?.title || fresh.raw.name || '',body:first?.body || '',xText:'',targets:[],videos:[base],
      videoVersions:{[base]:mapping},platformCovers:{[base]:platformCovers},variants,
      publishMeta:{manifest:fresh.raw,files:[...fresh.files.values()].map(({name,kind,sha256,size})=>({name,kind,id:sha256,size})),base}})
    store.db.prepare('INSERT INTO publish_imports VALUES(?,?,?)').run(fresh.signature,draft.id,Date.now())
    return {draft,reused:false}
  })
}
async function exportBundle(store,videoRoot,root,draftId,base){
  const draft=store.draft(draftId)
  if(draft.kind!=='video' || !draft.videos.includes(base))throw Error('请选择本次导出的主视频')
  const realRoot=await fs.realpath(root)
  if(!(await fs.stat(realRoot)).isDirectory())throw Error('导出位置不是目录')
  const name='fatio-'+Date.now()+'-'+randomUUID().slice(0,8),stage=path.join(realRoot,name+'.partial'),dest=path.join(realRoot,name)
  await fs.mkdir(stage);await fs.mkdir(path.join(stage,'media'))
  const checksums={},copied=new Map(),warnings=[]
  const copy=async(id,kind)=>{
    if(copied.has(kind+id))return copied.get(kind+id)
    let relative
    if(kind==='video'){
      const source=await verifiedVideo(store,videoRoot,id);relative='media/'+id+path.extname(source).toLowerCase()
      await fs.copyFile(source,path.join(stage,relative),fss.constants.COPYFILE_EXCL)
      if(!(await matches(path.join(stage,relative),id)))throw Error('导出视频摘要不一致')
    }else{
      const image=store.asset(id,true);if(!image || digest(image.bytes)!==id)throw Error('导出封面摘要不一致')
      const ext={'image/png':'.png','image/jpeg':'.jpg','image/webp':'.webp'}[image.mime];if(!ext)throw Error('导出封面格式不支持')
      relative='media/'+id+ext;await fs.writeFile(path.join(stage,relative),image.bytes,{flag:'wx'})
    }
    checksums[relative]=await fingerprint(path.join(stage,relative));copied.set(kind+id,relative);return relative
  }
  const meta=draft.publishMeta?.base===base?draft.publishMeta:null
  const out={...(meta?.manifest || {}),version:1,id:name,name:draft.title,video:await copy(base,'video'),covers:{},platforms:{},checksums}
  delete out.source;delete out.source_backup;delete out.subtitle
  if(meta){
    if(meta.manifest.schedule)out.schedule=meta.manifest.schedule
    if(meta.manifest.requiredTags)out.requiredTags=meta.manifest.requiredTags
    if(meta.manifest.subtitle || meta.manifest.source_backup)warnings.push('字幕/源文档未复制，已省略对应路径')
    for(const p of Object.entries(meta.manifest.platforms))out.platforms[p[0]]=JSON.parse(JSON.stringify(p[1]))
    const changedPaths={}
    for(const f of meta.files)changedPaths[f.name]=await copy(f.id,f.kind)
    for(const [k,v] of Object.entries(meta.manifest.covers || {}))out.covers[k]=changedPaths[v]
    for(const p of Object.values(out.platforms))if(p.video)p.video=changedPaths[p.video]
  }
  const targetPlatforms=new Set([...Object.keys(draft.variants || {}),...Object.keys(draft.videoVersions?.[base] || {}),...draft.targets.map(id=>store.account(id).platform)])
  for(const platform of targetPlatforms){
    if(!videoPlatforms.has(platform))continue
    const v=draft.variants?.[platform] || {},title=v.exact?v.title:v.title || draft.title,body=v.exact?v.body:v.body || draft.body
    const p={...(out.platforms[platform] || {}),...(platform==='channels'?{shortTitle:title}:{title}),...(platform==='instagram'?{caption:body}:['bilibili','youtube'].includes(platform)?{desc:body}:{body})}
    p[['bilibili','youtube'].includes(platform)?'tags':'topics']=v.tagList || [...new Set((v.tags || draft.videoTags || '').split(/[\s,#，＃、]+/u).filter(Boolean))]
    const video=draft.videoVersions?.[base]?.[platform] || base;p.video=await copy(video,'video')
    const formats=draft.platformCovers?.[base]?.[platform] || draft.coverFormats?.[video] || draft.coverFormats?.[base] || {}
    p.covers=[]
    for(const [format,id] of Object.entries(formats)){
      if(format==='wide' && ['feed','bili'].some(k=>formats[k]===id) || format==='portrait' && formats.card===id)continue
      const ratio=ratioNames[format];if(!ratio)continue
      const file=await copy(id,'image')
      const key=!out.covers[ratio] || out.covers[ratio]===file?ratio:platform+'-'+ratio
      if(key!==ratio)warnings.push(platform+'的'+ratio+'专用封面与通用封面不同，发条可还原；麦田等外部发布器需手动核对该封面')
      out.covers[key]=file;p.covers.push(key)
    }
    out.platforms[platform]=p
  }
  if(!Object.keys(out.platforms).length)warnings.push('当前未设置平台；清单包含主视频，尚无平台条目')
  await fs.writeFile(path.join(stage,'publish.json'),JSON.stringify(out,null,2)+'\n',{flag:'wx'})
  await fs.rename(stage,dest)
  return {directory:dest,file:path.join(dest,'publish.json'),warnings}
}
module.exports={readBundle,preview,importBundle,exportBundle,safeFile,fingerprint}
