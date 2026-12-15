'use strict'
;(() => {
  const patterns={
    summary:/框架结构|结构框架|结构总结|结构分析|结构拆解|内容框架|文案框架|框架梳理|分析总结|分析报告|拆解报告|框架|总结|outline|summary|framework|structure/i,
    transcript:/逐字稿|转写稿|字幕稿|逐字文稿|原文实录|transcript/i,
    highlights:/高光(?:语句|句子|词语|词汇|金句|摘录|汇总|清单|片段|合集|关键词|[、与和及+])*|金句(?:摘录|汇总)?|关键词摘录|highlights?/i
  }
  const roles={summary:'结构总结',transcript:'逐字稿',highlights:'高光摘录',document:'独立文档'}
  const norm=s=>String(s||'').normalize('NFKC').toLowerCase().replace(/[\s\p{P}\p{S}]+/gu,'')
  const withoutExt=s=>s.replace(/\.[a-z0-9]+$/i,'')
  function identify(d){
    const name=withoutExt(d.title),text=d.text||''
    const heading=text.match(/^#\s+(.+)$/m)?.[1]||''
    const declared=text.match(/^(?:[-*\s]*)(?:文档类型|资料类型|类型|document_type)\s*[:：]\s*(.+)$/im)?.[1]||''
    const roleOf=s=>Object.keys(patterns).find(key=>patterns[key].test(s))
    const role=roleOf(declared)||roleOf(name)||roleOf(heading)||'document'
    const source=text.match(/^(?:[-*#>\s]*)(?:来源作品|原作标题|作品标题|来源标题|原视频标题|原文标题|source_title|work_title|source_id)\s*[:：]\s*([^\r\n]+)/im)?.[1]
    const strip=s=>s.replace(/^\s*(?:第?\d{1,3}[.)、_\-·\s]+)+/,'').replace(/^[·\s_\-—【】()[\]]+|[·\s_\-—【】()[\]]+$/g,'')
    let stem=role==='document'?name:name.replace(patterns[role],'').replace(/^[\s·_／/、\-]*(?:语句|词语|与词语|金句|摘录|汇总)[\s·_／/、\-]*$/,'')
    stem=strip(stem)
    const original=source?.trim().replace(/^["'《](.*)["'》]$/,'$1')||stem||(heading?strip(heading.replace(patterns[role]||/$^/,'')):'')
    const sourceLink=text.match(/^(?:[-*#>\s]*)(?:原作链接|作品链接|原视频链接|来源链接|source_url)\s*[:：]\s*(https?:\/\/[^\s<>]+)/im)?.[1]
    return {role,work:original,key:sourceLink||norm(original)}
  }
  function ingest(form,inputs){
    const docs=form.materials??=[]
    const incoming=[]
    for(const d of inputs){
      const dup=docs.find(v=>v.title===d.title&&((!v.filename&&!d.filename&&(v.text??v.lines?.join('\n'))===d.text)||(v.fingerprint&&v.fingerprint===d.fingerprint)))
      if(!dup) {Object.assign(d,identify(d));docs.push(d);incoming.push(d)}
    }
    const candidates=incoming.filter(d=>d.role!=='document')
    const ambiguous=candidates.filter(d=>!d.key)
    const distinct=new Set(candidates.map(d=>d.key).filter(Boolean))
    const uniqueRoles=new Set(candidates.map(d=>d.role)).size===candidates.length
    const folders=new Set(candidates.map(d=>d.folderId).filter(Boolean))
    if(ambiguous.length&&distinct.size<=1&&folders.size<=1&&uniqueRoles&&candidates.some(d=>d.role==='summary')){
      const identity=candidates.find(d=>d.key)
      const key=identity?.key||(folders.size?'dir:'+candidates.find(d=>d.folderId).folderId:'batch-'+crypto.randomUUID())
      for(const d of ambiguous){d.key=key;d.work=identity?.work||d.folderName||withoutExt(candidates.find(v=>v.role==='summary').title)}
    }
    for(const d of ambiguous.filter(d=>!d.key&&d.folderId)){
      d.key='dir:'+d.folderId;d.work=d.folderName||withoutExt(d.title)
    }
    for(const d of incoming)d.groupId ||= d.key&&d.role!=='document'?'work:'+d.key:'file:'+d.id
    return incoming
  }
  function groups(docs){
    const out=new Map()
    for(const d of docs){
      const id=d.groupId||'file:'+d.id
      if(!out.has(id))out.set(id,{id,docs:[],name:d.work||withoutExt(d.title)})
      out.get(id).docs.push(d)
    }
    const rank={summary:4,document:3,transcript:2,highlights:1}
    return [...out.values()].map(g=>({...g,primary:g.docs.reduce((a,b)=>(rank[b.role]||3)>=(rank[a.role]||3)?b:a)}))
  }
  function outlineOf(doc){
    if(!doc?.analysis)return []
    const a=doc.analysis
    if(a.outline)return a.outline
    const sections=a.sections.filter(s=>!s.manual)
    return sections.length<=5?sections.map(s=>({id:s.id,title:s.title,summary:s.summary||'',sectionIds:[s.id]})):[]
  }
  function adoptionGroup(book,doc){
    let node=book.nodes.find(n=>n.importDoc===doc.id&&n.src?.group&&n.importContainer)
    if(!node){
      const id=crypto.randomUUID()
      node={id,parent:'document',label:doc.work||withoutExt(doc.title),angle:'',importDoc:doc.id,importContainer:true,src:{group:id,originalGroup:true,by:'资料大纲',title:doc.title}}
      const first=book.nodes.findIndex(n=>n.parent==='document'&&n.importDoc===doc.id)
      book.nodes.splice(first<0?book.nodes.length:first,0,node)
    }
    return node
  }
  function migrateAdoptions(form,book){
    if(form.groupedAdoptions)return
    for(const n of [...book.nodes]){
      if(!n.importDoc||!n.importSection||n.parent!=='document')continue
      const doc=form.materials?.find(d=>d.id===n.importDoc)||form.referenceMaterials?.[n.importDoc]
      if(doc)n.parent=adoptionGroup(book,doc).id
    }
    form.groupedAdoptions=true
  }
  function removedNodeIds(book,docId){
    const ids=new Set(book.nodes.filter(n=>n.importDoc===docId||n.src?.topicId===docId).map(n=>n.id))
    for(const n of book.nodes)if(n.src?.citation&&ids.has(n.parent))ids.add(n.id)
    return ids
  }
  function removeSourceNodes(book,docId){
    const ids=removedNodeIds(book,docId),byId=new Map(book.nodes.map(n=>[n.id,n]))
    if(!ids.size)return
    book.nodes=book.nodes.filter(n=>!ids.has(n.id))
    for(const n of book.nodes){
      while(ids.has(n.parent))n.parent=byId.get(n.parent).parent
    }
    if(ids.has(book.active))book.active='document'
    for(const edges of [book.edgeStyles,book.edgeNotes]){
      if(edges)for(const key of Object.keys(edges))if(key.split('>').some(id=>ids.has(id)))delete edges[key]
    }
  }
  const api={identify,ingest,groups,roles,outlineOf,adoptionGroup,migrateAdoptions,removedNodeIds,removeSourceNodes}
  if(typeof module!=='undefined'&&module.exports)module.exports=api
  else window.materialGroups=api
})()
