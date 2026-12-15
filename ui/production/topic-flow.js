'use strict'
function createProductionFlow(data){
  const uid=()=>crypto.randomUUID()
  for(const t of data.topics){
    if(!t.analysisStatus)t.analysisStatus=t.platform==='我的想法'||Object.keys(t.reviews||{}).length||data.drafts.some(d=>d.refs?.includes(t.id))?'ready':'downloaded'
  }
  data.publications??=[]
  data.referenceGroups??=[]
  let poolTab='全部',historyNote=''
  data.poolEvents??=[]
  let poolKind='all',returnIdea='',choosingRefs=false
  const original=t=>Boolean(t&&!t.assetId&&(t.radar||t.platform==='选题雷达'||t.platform==='我的想法'))
  const available=t=>t&&!t.removed&&!t.publishedKey
  const stage=t=>t.publishedKey?'已发布':t.adopted?'制作中':original(t)?'待构思':'未采用'
  const referenceWorks=()=>data.topics.filter(t=>available(t)&&!original(t))
  const linkedWorks=t=>referenceWorks().filter(r=>t.ideaPlan?.refs?.includes(r.id))
  const ideaFields={audience:'讲给谁',question:'这一期回答什么',example:'用什么例子讲'}
  function ideaPlan(t){
    return t.ideaPlan??={audience:t.brief?.audience||'',question:t.brief?.question||t.title,example:'',outline:'',refs:[]}
  }
  function ideaQuote(t){return (t.text||'').match(/^「(.+)」(?:\s*♡.*)?$/m)?.[1]||''}
  function ideaCard(t){
    const quote=ideaQuote(t),count=linkedWorks(t).length
    return '<article class="original-card pool-tile'+(t.id===detailId?' in-detail':'')+'" data-card-id="'+esc(t.id)+'"><small class="idea-origin">'+esc(t.platform)+'</small><h3>'+esc(t.title)+'</h3>'+
      (quote?'<p class="idea-quote">“'+esc(quote)+'”</p>':'')+'<footer><small>'+stage(t)+(count?' · '+count+' 部参考':'')+'</small><div class="pool-row-actions">'+
      (t.adopted?'<button class="btn idea-action" data-resume-idea="'+esc(t.id)+'">继续构思</button>':'')+
      '<button class="btn'+(t.adopted?'':' idea-action')+'" data-idea-open="'+esc(t.id)+'">'+(t.adopted?'详情':'构思选题')+'</button><button class="btn" data-delete-one="'+esc(t.id)+'">删除</button></div></footer></article>'
  }
  function renderIdea(t,view){
    const form=ideaPlan(t),refs=linkedWorks(t)
    if(view==='history')return reportHTML(t)
    if(view==='evidence'){
      const text=t.text||t.angle||t.title
      return '<h3>选题依据</h3><p class="idea-evidence">'+esc(text.startsWith(t.title+'\n')?text.slice(t.title.length+1):text)+'</p>'
    }
    if(view==='links'){
      const list=choosingRefs?referenceWorks():refs
      return '<div class="idea-links-head"><h3>关联参考</h3><button class="btn" data-choose-refs>'+(choosingRefs?'完成选择':'选择参考作品')+'</button></div>'+
        (!list.length?'<p>暂无关联作品，也可以直接进入文案构思。</p>':'')+
        list.map(r=>'<div class="idea-link"><div><b>'+esc(r.title)+'</b><small>'+esc(r.by)+'</small></div>'+
          (choosingRefs?'<label><input type="checkbox" data-link-work="'+esc(r.id)+'" '+(form.refs.includes(r.id)?'checked':'')+'> 关联</label>':'<button class="btn" data-visit-work="'+esc(r.id)+'">查看</button>')+'</div>').join('')
    }
    const quote=ideaQuote(t)
    return (quote?'<blockquote class="idea-citation"><small>观众原话</small><p>'+esc(quote)+'</p></blockquote>':'')+
      Object.entries(ideaFields).map(([key,label])=>'<label class="idea-field">'+label+'<textarea rows="2" maxlength="4000" data-idea-field="'+key+'">'+esc(form[key])+'</textarea></label>').join('')+
      '<div class="own-actions"><button class="btn" data-pool-tab-view="links">关联参考（'+refs.length+'）</button><button class="btn idea-action" data-compose-idea>'+(t.adopted?'继续':'进入')+'文案构思 →</button></div>'+
      '<div class="receipt-action"><span>已在其他地方发布？</span><button class="btn" data-link-published="'+esc(t.id)+'">关联已发布作品</button></div>'
  }
  function originalDesk(t){
    const form=ideaPlan(t)
    originalFramework.mount({host:$('otherView'),t,form,refs:linkedWorks(t),save,write:book=>{
      if(!originalFramework.manuscript(data,t,form,book,topic))return
      save();showPage('make','drafts')
    }})
  }
  function logPool(t,action){data.poolEvents.unshift({id:uid(),topicId:t.id,title:t.title,action,at:Date.now()})}
  for(const t of data.topics){
    if(t.adopted===undefined)t.adopted=(data.conceptRefs||[]).includes(t.id)||data.drafts.some(d=>d.refs?.includes(t.id))||Object.keys(data.plans||{}).some(k=>k.split(',').includes(t.id))
    delete t.stage
  }

  const selection=new Set((data.conceptRefs||[]).filter(id=>data.topics.some(t=>t.id===id&&!t.removed&&!t.publishedKey&&t.analysisStatus==='ready')))
  const poolPick=new Set()
  const analysisJobs=new Map()
  let detailId='', detailTab='report', dockFraction=.42, dockLeft=false
  const hasReport=t=>Boolean(t.analysis?.passages?.length)
  api.onAnalysisProgress((id,message,progress)=>{
    const job=analysisJobs.get(id)
    if(!job)return
    Object.assign(job,progress,{message})
    if(currentPage==='saved'&&detailId===id&&detailTab==='report')updateMeters(topic(id))
    const caption=$('pool-list')?.querySelector('[data-job-label="'+CSS.escape(id)+'"]')
    if(caption)caption.textContent=message
  })
  const argumentJobs=new Set()
  let currentPage=''
  const ready=t=>t.analysisStatus==='ready'
  let filter='',saveError=false,analysisDepth='3'
  const analysis=window.referenceAnalysis
  const mdEdits=new Map()
  let mode='graph',activeRef='',activeLine=0
  const topic=id=>data.topics.find(t=>t.id===id)
  const current=()=>data.drafts.find(d=>d.id===data.active)||data.drafts[0]
  function save(){saveProduction(data)}
  function sync(assets,works){
    refreshReceipts(works)
    let dirty=false
    for(const {coverImage,...v} of assets){
      if(coverImage)productionCovers.set(v.source,coverImage)
      let t=data.topics.find(t=>t.source===v.source)
      if(!t){t={id:uid(),text:'',angle:'',cover:v.title,color:0,adopted:false,analysisStatus:'downloaded',...v};data.topics.unshift(t);dirty=true}
      else if((v.assetId&&!t.assetId)){Object.assign(t,v);dirty=true}
    }
    for(const work of works)if(reconcile(work))dirty=true
    if(recoverPublicationSources()||dirty)save()
  }
  function matches(d,ids){return d.refs.length===ids.length&&ids.every(id=>d.refs.includes(id))}
  function selectedDraft(){return data.drafts.find(d=>matches(d,[...selection]))}
  const review=window.nodeReview
  let readingTab='frame', assembling=false, mapView='map', assemblyView='map'
  function viewButtons(kind,selected){
    return '<div class="ref-switch switch-presentation" role="group" aria-label="显示方式">'+[['map','思维导图'],['list','目录']].map(([id,label])=>'<button data-layout-'+kind+'="'+id+'" aria-pressed="'+(id===selected)+'">'+label+'</button>').join('')+'</div>'
  }
  function referenceTile(t,multiple){
    const label=esc((t.cover||t.title).replace(/\n/g,''))
    const content=review.cover(t)+'<span class="ref-caption"><b>'+label+'</b><small>'+esc([t.platform,t.by].filter(Boolean).join(' · '))+'</small></span>'
    return multiple
      ? '<button class="ref-tile" data-cover="'+t.id+'" aria-pressed="'+(activeRef===t.id)+'" title="'+esc(t.title)+'">'+content+'</button>'
      : '<div class="ref-tile single" title="'+esc(t.title)+'">'+content+'</div>'
  }
  function checklist(){
    const grouped=groupedMembers()
    return [...selection].flatMap(id=>{
      const t=topic(id)
      return freeMap.parts(t).map(n=>grouped.has(partKey(n))?{...n,state:'grouped'}:n)
    })
  }
  function plan(){
    data.plans??={}
    const scope=[...selection].sort().join(',')
    return data.plans[scope]??={title:'',order:[]}
  }
  function groupsInPlan(){
    return (plan().groupIds||[]).map(id=>data.referenceGroups.find(g=>g.id===id)).filter(Boolean)
  }
  function groupedMembers(){
    return new Set(groupsInPlan().flatMap(g=>g.members.map(n=>g.sourceId+':'+n.nodeId)))
  }
  function addGroup(snapshot){
    const same=data.referenceGroups.find(g=>g.sourceId===snapshot.sourceId&&JSON.stringify(g.members)===JSON.stringify(snapshot.members))
    const group=same||{...snapshot,id:uid(),kind:'group',angle:snapshot.members[0].label}
    if(!same)data.referenceGroups.push(group)
    includeGroup(group)
  }
  function includeGroup(group){
    const work=plan();work.groupIds??=[]
    if(!work.groupIds.includes(group.id)){
      const order=orderedNodes().map(partKey)
      work.groupIds.push(group.id);work.order=[...order,partKey(group)]
    }
    save();assembling=true;assembly()
  }
  function chooseGroup(){
    const ids=plan().groupIds||[],available=data.referenceGroups.filter(g=>!ids.includes(g.id))
    showModal('从其他参考组加入','<div class="saved-groups">'+available.map(g=>'<button class="btn" data-import-group="'+g.id+'"><b>'+esc(g.angle)+'</b><small>'+esc(g.by)+' · 《'+esc(g.title)+'》 · '+g.members.length+' 个节点</small></button>').join('')+'</div>')
  }
  function partKey(n){return n.kind==='group'?'group:'+n.id:n.id+':'+(n.nodeId??n.i)}
  function orderedNodes(){
    const kept=[...checklist().filter(n=>n.state==='keep'),...(plan().own||[]),...groupsInPlan()]
    const order=plan().order
    const rank=new Map(order.map((id,i)=>[id,i]))
    return kept.sort((a,b)=>(rank.get(partKey(a))??Infinity)-(rank.get(partKey(b))??Infinity))
  }
  const roles=['开场','过渡','观点','结尾']
  function ownForm(index,own){
    const def=own?.role||(index===0?'开场':index===orderedNodes().length?'结尾':'过渡')
    showModal(own?'修改我的段落':'插入我的段落','<form id="own-form" data-at="'+index+'" data-existing="'+(own?.id||'')+'"><label>段落用途<select name="role">'+roles.map(r=>'<option '+(r===def?'selected':'')+'>'+r+'</option>').join('')+'</select></label><label>我的文字<textarea name="text" required maxlength="4000" rows="5" placeholder="写下你想在这里说的话……">'+esc(own?.angle||'')+'</textarea></label><div class="own-actions"><button class="btn" type="button" data-own-cancel>取消</button><button class="btn accent">'+(own?'保存修改':'插入框架')+'</button></div></form>')
    $('own-form').elements.text.focus()
  }
  function workingBook(){
    return remixCanvas.sync(plan(),orderedNodes(),topic,partKey)
  }
  function assembly(){
    const book=workingBook(),pending=checklist().filter(n=>n.state==='pending').length
    const count=remixCanvas.units(book).length
    const work=plan(),otherGroups=data.referenceGroups.some(g=>!(work.groupIds||[]).includes(g.id))
    const views=[['map','自由画布'],['list','成稿顺序']]
    $('otherView').innerHTML='<section class="plan-sheet remix-sheet"><header><div><button id="back-review" class="flow-link">‹ 返回筛选观点</button><h2>我的文案框架</h2></div><div class="ref-switch">'+
      views.map(([id,label])=>'<button data-layout-assembly="'+id+'" aria-pressed="'+(assemblyView===id)+'">'+label+'</button>').join('')+'</div></header>'+
      '<div class="plan-name"><label for="plan-title">文案标题</label><input id="plan-title" maxlength="200" value="'+esc(work.title)+'" placeholder="给这篇文案起个标题"><button class="btn" id="rm-add-own">＋ 原创段落</button>'+
      (otherGroups?'<button class="btn" id="choose-group">＋ 其他参考组</button>':'')+'</div><div id="rm-stage"></div>'+
      '<footer class="review-foot"><div><strong>'+count+' 个文案节点</strong><small>父节点在前，同级按编号生成 · '+esc(window.productionDraftModel())+'</small></div>'+
      (pending?'<small>还有 '+pending+' 段待筛选</small>':'')+'<button class="btn accent" id="generate-from-selection" '+(!count||pending?'disabled':'')+'>按当前框架生成初稿 →</button></footer></section>'
    remixCanvas.attach($('rm-stage'),book,{list:assemblyView==='list',save,refresh:assembly})
    save()
  }
  let deleteIds=[]
  function confirmDelete(ids){
    deleteIds=ids.filter(id=>topic(id)&&!topic(id).removed)
    if(!deleteIds.length)return
    showModal('删除 '+deleteIds.length+' 条选题','<p>从选题池和本轮构思中移除以下选题。已生成的文案会保留。</p><ul class="delete-list">'+deleteIds.map(id=>'<li>'+esc(topic(id).title)+'</li>').join('')+'</ul><div class="own-actions"><button class="btn" id="cancel-delete">取消</button><button class="btn accent" id="confirm-delete">删除选题</button></div>')
  }
  function deleteSelected(){
    const oldPlan=selection.size?plan():null
    for(const id of deleteIds){
      const t=topic(id)
      t.removed=true;logPool(t,'从选题池删除');poolPick.delete(id);selection.delete(id);analysisJobs.delete(id)
      for(const other of data.topics)if(other.ideaPlan?.refs?.includes(id))unlinkReference(other.ideaPlan,id)
    }
    if(oldPlan&&oldPlan.own?.length&&selection.size){
      const newScope=[...selection].sort().join(',')
      if(!data.plans[newScope])data.plans[newScope]=structuredClone(oldPlan)
    }
    data.conceptRefs=[...selection];assembling=false
    historyNote='已删除 '+deleteIds.length+' 条。'
    deleteIds=[];save();$('production-modal').close();if(currentPage==='concept')library();else pool()
  }
  function unlinkReference(form,id){
    form.refs=form.refs.filter(v=>v!==id)
    if(form.referenceMaterials)delete form.referenceMaterials[id]
    if(form.frame)materialGroups.removeSourceNodes(form.frame,id)
  }
  const fieldNames={audience:'目标读者',scene:'具体场景',pain:'遇到的困难',question:'初步痛点选题'}
  let talkingId='',resumeConcept=false
  function startingBrief(t){
    if(t.brief)return {...t.brief}
    return {audience:'',scene:'',pain:'',question:''}
  }
  function discussion(t,forward){
    talkingId=t.id;resumeConcept=forward
    t.workingBrief??=startingBrief(t)
    t.talk??=[]
    const b=t.workingBrief
    const html='<div class="pain-dialog"><section><h3>原始记录</h3><p class="idea-original">'+esc(t.text||t.title)+'</p><div id="pain-thread" aria-live="polite">'+t.talk.map(m=>'<div class="pain-msg"><small>'+esc(m.by)+'</small><p>'+esc(m.text)+'</p></div>').join('')+'</div><form id="pain-chat"><label for="pain-reply">补充想法</label><textarea id="pain-reply" rows="2" maxlength="1000" placeholder="说说读者、场景，或他们卡住的地方"></textarea><button class="btn">发送给 AI</button></form></section><section class="pain-brief"><h3>初步痛点选题</h3>'+Object.entries(fieldNames).map(([key,label])=>'<label>'+label+'<textarea data-brief-field="'+key+'" rows="'+(key==='question'?3:2)+'" maxlength="1500">'+esc(b[key]||'')+'</textarea></label>').join('')+'<span id="pain-feedback" role="status"></span></section></div><div class="pain-foot"><button class="flow-link" data-delete-one="'+t.id+'">删除此选题</button><small>讨论与选题自动保存</small><button id="confirm-brief" class="btn">确认选题</button>'+(ready(t)&&poolPick.has(t.id)?'<button id="confirm-concept" class="btn accent">'+(forward?'确认并继续':'确认并进入文案构思')+'</button>':'')+'</div>'
    if(inDockDiscussion(t))$('pool-body').innerHTML=html
    else if($('production-modal').open){$('modalTitle').textContent='和 AI 讨论选题';$('modalBody').innerHTML=html}
    else showModal('和 AI 讨论选题',html)
    const thread=$('pain-thread');thread.scrollTop=thread.scrollHeight
    save()
  }
  function replyToAI(){
    const t=topic(talkingId),value=$('pain-reply').value.trim()
    if(!value){$('pain-reply').focus();return}
    const before={...t.workingBrief}
    t.talk.push({by:'我',text:value});save()
    void withProductionButton($('pain-chat').querySelector('button'),async()=>{
      const result=await productionAI('discuss',{original:t.text||t.description||t.title,brief:t.workingBrief,discussion:t.talk})
      const answer=productionJSON(result.text)
      if(typeof answer.reply!=='string'||!answer.reply.trim())throw Error('讨论回复不完整，可重新发送')
      t.talk.push({by:'AI',text:answer.reply})
      for(const k of Object.keys(fieldNames))if(t.workingBrief[k]===before[k]&&typeof answer.brief?.[k]==='string'&&answer.brief[k].trim())t.workingBrief[k]=answer.brief[k].slice(0,1500)
      save()
      if((inDockDiscussion(t)||$('production-modal').open)&&talkingId===t.id)discussion(t,resumeConcept)
    })
  }
  function acceptBrief(enter){
    const t=topic(talkingId),b=t.workingBrief
    const missing=b.question?.trim()?null:'question'
    if(missing){$('pain-feedback').textContent='请补充'+fieldNames[missing]+'。';document.querySelector('[data-brief-field="'+missing+'"]').focus();return}
    t.brief={...b};logPool(t,'确认痛点选题 · '+b.question);save();if($('production-modal').open)$('production-modal').close()
    if(inDockDiscussion(t))discussion(t,false)
    if(!enter){pool();return}
    if(poolPick.has(t.id))enterConcept();else pool()
  }
  function pool(){
    const live=data.topics.filter(t=>!t.removed&&!t.publishedKey)
    const words=[...new Set(live.flatMap(t=>t.words))]
    const shown=live.filter(t=>(poolTab==='全部'||stage(t)===poolTab)&&(!filter||t.words.includes(filter)))
    const chosen=[...poolPick].map(topic).filter(t=>t&&!t.removed&&!t.publishedKey)
    const waiting=chosen.filter(t=>!hasReport(t)&&!analysisJobs.has(t.id))
    const done=chosen.filter(ready)
    const ideas=shown.filter(original),works=shown.filter(t=>!original(t))
    const workCards=works.map(t=>{
      const running=analysisJobs.has(t.id)
      const state=running?analysisJobs.get(t.id).message:hasReport(t)?(t.analysis.argumentError?'论证检查待重试':'已拆解'):t.analysisError||(t.assetId?'待转写':'待分析')
      const label=running?'查看进度':hasReport(t)?'查看拆解':t.analysisError?'重试拆解':t.assetId?'转写并拆解':'开始拆解'
      const action='<button class="btn pool-primary" '+(running||hasReport(t)?'data-open-report':'data-analyse-one')+'="'+esc(t.id)+'">'+label+'</button>'
      return '<article class="pool-tile'+(detailId===t.id?' in-detail':'')+'" data-selected="'+poolPick.has(t.id)+'"><button data-pool-toggle="'+t.id+'" aria-label="选择 '+esc(t.title)+'" aria-pressed="'+poolPick.has(t.id)+'">'+review.cover(t)+'</button><label class="cover-check"><input type="checkbox" aria-label="选择 '+esc(t.title)+'" data-pool-pick="'+t.id+'" '+(poolPick.has(t.id)?'checked':'')+'></label><div class="pool-caption"><h3>'+esc(t.title)+'</h3><small>'+esc(t.by)+' · <span data-job-label="'+esc(t.id)+'">'+esc(state)+'</span>'+'</small>'+(t.brief?.question&&t.brief.question!==t.title?'<b>'+esc(t.brief.question)+'</b>':'')+'<small class="adoption-mark">'+(t.adopted?'制作中':'未采用')+'</small><div class="pool-row-actions">'+action+'<button class="btn" data-delete-one="'+t.id+'">删除</button></div></div></article>'
    }).join('')
    function group(key,title,items,html){
      return items.length&&(poolKind==='all'||poolKind===key)?'<section class="pool-group '+key+'-group"><h2>'+title+' <small>'+items.length+'</small></h2><div class="group-grid">'+html+'</div></section>':''
    }
    const cards=group('idea','原创选题',ideas,ideas.map(ideaCard).join(''))+group('work','参考作品',works,workCards)
    const tabs=[['all','全部',shown.length],['idea','原创选题',ideas.length],['work','参考作品',works.length]].map(([id,label,count])=>'<button data-pool-kind="'+id+'" aria-pressed="'+(poolKind===id)+'">'+label+' <small>'+count+'</small></button>').join('')
    const statuses=['全部','待构思','未采用','制作中'].map(v=>'<option value="'+v+'" '+(poolTab===v?'selected':'')+'>'+(v==='全部'?'全部进度':v==='未采用'?'未采用参考':v)+'</option>').join('')
    if(!$('pool-shell')){
      $('otherView').innerHTML='<div id="pool-shell"><div id="pool-list"></div><div id="pool-split" role="separator" tabindex="0" aria-label="调整详情栏大小" aria-controls="pool-detail" hidden></div><aside id="pool-detail" hidden></aside></div>'
      setupDock()
    }
    if(detailId&&!live.some(t=>t.id===detailId))detailId=''
    const before=$('pool-list').querySelector('.pool-cards')?.scrollTop||0
    $('pool-list').innerHTML='<section class="pool-stage"><header class="pool-top"><nav aria-label="内容类型">'+tabs+'</nav><div class="receipt-tools"><button class="btn" data-open-archive>制作已发布</button><button class="btn accent" id="note-topic">＋ 记想法</button></div></header>'+
      '<div class="flow-toolbar"><label for="topic-filter">关键词</label><select id="topic-filter"><option value="">全部关键词</option>'+words.map(w=>'<option '+(w===filter?'selected':'')+'>'+esc(w)+'</option>').join('')+'</select><label>进度 <select id="topic-status">'+statuses+'</select></label><label for="analyse-schema" '+(poolKind==='idea'?'hidden':'')+'>拆解层级</label><select id="analyse-schema" '+(poolKind==='idea'?'hidden':'')+'>'+[1,2,3,4,5].map(d=>'<option value="'+d+'" '+(String(d)===analysisDepth?'selected':'')+'>'+d+' 级</option>').join('')+'</select></div><div class="pool-cards">'+(cards||'<p class="pool-empty">此分类下暂无选题。</p>')+'</div><footer class="review-foot" '+(poolKind==='idea'?'hidden':'')+'><div><strong>已选 '+chosen.length+' 条</strong><small>'+esc(historyNote||'勾选参考，选择拆解层级，再转写并分析。')+'</small></div><button id="delete-picks" class="btn" '+(chosen.length?'':'disabled')+'>删除所选'+(chosen.length?' · '+chosen.length:'')+'</button><button id="analyse-picks" class="btn" '+(waiting.length?'':'disabled')+'>转写并分析</button><button class="btn accent" id="use-picks" '+(done.length&&done.length===chosen.length?'':'disabled')+'>用 '+done.length+' 条构思 →</button></footer></section>'
    $('pool-list').querySelector('.pool-cards').scrollTop=before
    if(!detailId){$('pool-detail').hidden=true;$('pool-split').hidden=true;$('pool-detail').replaceChildren()}
    else if($('pool-detail').hidden)openDetail(detailId,detailTab)
  }
  function refreshPool(){
    if(currentPage==='saved'&&!$('otherView').hidden)pool()
  }
  async function analysePicks(ids=poolPick){
    const chosen=[...ids].map(topic).filter(t=>t&&!original(t)&&!hasReport(t)&&!analysisJobs.has(t.id))
    const depth=analysisDepth
    for(const t of chosen)analysisJobs.set(t.id,{step:-1,percent:0,message:'等待分析'})
    refreshPool()
    for(const t of chosen){
      if(t.removed){analysisJobs.delete(t.id);continue}
      t.analysisError=''
      delete t.analysisFailure
      if(detailId===t.id&&detailTab==='report'&&$('pool-body'))renderDetail()

      try{
        const a=await api['production-analysis']({id:t.id,assetId:t.assetId,text:t.text,depth})
        if(t.removed)continue
        t.analysis=a;t.text=a.raw;t.analysisDepth=depth;t.analysisError=''
        t.framework='# '+t.title.replace(/[\r\n]/g,' ')+'\n'+a.passages.map((p,i)=>{
          const names=[...p.headings.slice(0,Number(depth)-1),p.label]
          return names.map((n,j)=>'#'.repeat(j+2)+' '+n.replace(/[\r\n]/g,' ')+(j===names.length-1?' [P'+(i+1)+']':'')).join('\n')
        }).join('\n')
        freeMap.prepare(t);t.analysisStatus='ready';logPool(t,'完成分析 v'+a.version)
      }catch(e){t.analysisError=e.message;t.analysisFailure={...analysisJobs.get(t.id)}}
      finally{
        analysisJobs.delete(t.id);save();refreshPool()
        if(currentPage==='saved'&&detailId===t.id&&detailTab==='report'&&$('pool-body'))renderDetail()
      }
    }
  }
  function publicationPanel(){
    const rows=data.publications.map(w=>'<article class="receipt-item"><div><small>'+esc(w.accountName)+' · '+esc(w.platform)+'</small><h3>'+esc(w.title)+'</h3><p>已发表 · '+esc(new Date(w.at).toLocaleString('zh-CN'))+'</p></div><div><small>关联文案</small><b>'+esc(w.draftTitle)+'</b><small>关联选题</small>'+w.sources.map(s=>'<span>'+esc(s.title)+'</span>').join('')+'</div></article>').join('')
    $('otherView').innerHTML='<section class="receipt-panel"><h2>已发布</h2><p class="dim">根据本人账号已同步的作品自动归集。</p>'+(rows||'<div class="flow-empty">尚未同步到与本期文案匹配的已发表作品。</div>')+'</section>'
  }
  const receiptKey=w=>JSON.stringify([w.platform,w.accountId,w.workId])
  const validReceipt=w=>w.platform&&w.accountId&&w.workId&&w.at
  let receipts=new Map(), linkingKey
  function refreshReceipts(works){
    receipts=new Map(works.filter(validReceipt).map(w=>[receiptKey(w),w]))
  }
  // Confirmation can be revoked or edited in Reviews. Never cache it in production_state.
  function publications(){
    return data.publications.map(row=>{
      const w=receipts.get(row.key)
      return {...row,sources:row.sources||[],workRowId:w?.workRowId,contentId:w?.contentId,visibility:w?.visibility,confirmedNext:w?.confirmedNext||''}
    })
  }
  function radarProgress(){
    const rows=publications(), result=new Map()
    for(const t of data.topics){
      if(!t.radar||t.removed)continue
      result.set(t.radar,{id:t.id,stage:stage(t),publications:rows.filter(w=>w.sources.some(s=>s.id===t.id))})
    }
    return result
  }
  function openRadarIdea(id,localId=false){
    const t=data.topics.find(t=>(localId?t.id===id&&original(t):t.radar===id)&&available(t))
    if(!t||!$('pool-shell'))return false
    if(t.adopted){beginIdea(t);return true}
    filter='';poolKind='idea';poolTab='全部';detailId=''
    pool();openDetail(t.id,'idea')
    $('pool-list').querySelector('.in-detail')?.scrollIntoView({block:'nearest'})
    return true
  }
  function beginIdea(t){
    if(!available(t))return
    if(!t.adopted){t.adopted=true;logPool(t,'开始原创构思')}
    data.conceptIdea=t.id;draftFrame=null;save()
    void showPage('make','concept').catch(e=>toast(e.message))
  }
  function linkTargets(){
    return data.topics.filter(t=>original(t)&&!t.removed).map(t=>({
      id:t.id,title:t.title,evidence:t.text||t.angle||t.title,origin:t.platform,stage:stage(t),
      purpose:t.radar?({'长期内容':'long','涨粉内容':'grow','转化内容':'conv'}[t.words?.[0]]||''):''
    }))
  }
  function linkChoices(){
    const used=new Set(data.publications.map(w=>w.key))
    return Array.from(receipts,([key,w])=>({key,...w})).filter(w=>!used.has(w.key)&&!w.manuscript).sort((a,b)=>b.at-a.at)
  }
  async function changeLink(id,key,unlink){
    const t=topic(id), prior=data.publications.find(row=>row.key===key)
    if(!unlink&&(!t||t.removed||!original(t)))throw Error('此选题已不在制作流程中')
    const w=receipts.get(key)
    if(unlink){
      if(!prior?.manual||prior.sources.length!==1||prior.sources[0].id!==id)throw Error('仅可撤销手动关联的作品')
    }else if(!w||prior||w.manuscript){
      throw Error('作品不再可选，请重新核对已发布记录')
    }
    const rows=unlink?data.publications.filter(row=>row!==prior):[{
      key,manual:true,at:w.at,platform:w.platform,accountName:w.accountName,title:w.title,
      draftId:'',draftTitle:'',sources:[{id,title:t.title}]
    },...data.publications]
    const updated={...t}
    const remaining=rows.find(row=>row.sources?.some(s=>s.id===id))
    if(remaining)updated.publishedKey=remaining.key
    else delete updated.publishedKey
    const event={id:uid(),topicId:id,title:t?.title||prior?.sources[0].title,action:(unlink?'撤销手动关联':'关联已发布作品')+' · '+(prior||w).title,at:Date.now()}
    if(!unlink)rows[0].linkId=event.id
    const patch={publications:rows,poolEvents:[event,...data.poolEvents],
      unmatched:(data.unmatched||[]).filter(row=>row.key!==key),conceptRefs:[...selection].filter(ref=>ref!==id)}
    // Change the live pool only after the existing optimistic revision check passes.
    const snapshot={...data,...patch,topics:data.topics.map(item=>item===t?updated:item)}
    if(linkingKey)throw Error('正在保存上一条关联，请稍后重试')
    linkingKey=key
    try{
      await flushProduction({snapshot,data,apply(){
        // 等待期间可能又归档了其他作品或收入新题，只合并这条关联的变化。
        if(unlink)data.publications=data.publications.filter(row=>row.key!==key)
        else data.publications.unshift(rows[0])
        data.poolEvents.unshift(event)
        data.unmatched=(data.unmatched||[]).filter(row=>row.key!==key)
        const currentLink=data.publications.find(row=>row.sources?.some(s=>s.id===id))
        if(t){
          if(currentLink)t.publishedKey=currentLink.key
          else delete t.publishedKey
        }
        poolPick.delete(id);selection.delete(id)
        data.conceptRefs=[...selection]
        if(detailId===id)detailId=''
      }})
    }finally{linkingKey=undefined}
    if(screen==='shortlist')pool()
  }
  // 选题可能在回执到达前已移出。按稿件 ID 补齐缺失关系，不能按标题恢复或擅自移回池中。
  function recoverPublicationSources(){
    if(!data.publications.length)return false
    const drafts=new Map(data.drafts.map(d=>[d.id,d])),topics=new Map(data.topics.map(t=>[t.id,t]))
    let dirty=false
    for(const row of data.publications){
      if(row.manual||row.key===linkingKey||!row.draftId)continue
      const draft=drafts.get(row.draftId)
      if(!draft)continue
      const primary=draft.originalTopic||draft.ideaId
      const ids=draft.topicIds?.length?draft.topicIds:primary?[primary]:draft.topicIds||draft.refs||[]
      for(const id of new Set(ids)){
        const t=topics.get(id)
        if(!t||t.removed||(!t.adopted&&!draft.topicIds?.includes(id)&&primary!==id))continue
        if(!row.sources?.some(s=>s.id===id)){
          row.sources??=[]
          row.sources.push({id,title:t.brief?.question||t.title})
          dirty=true
        }
        if(!t.publishedKey){
          t.publishedKey=row.key
          poolPick.delete(id);selection.delete(id)
          data.conceptRefs=[...selection]
          if(!selection.size)assembling=false
          dirty=true
        }
      }
    }
    return dirty
  }
  function reconcile(work){
    if(!validReceipt(work))return
    const key=receiptKey(work)
    if(key===linkingKey||data.publications.some(w=>w.key===key))return
    const norm=s=>String(s||'').normalize('NFKC').replace(/\s+/g,'').trim()
    const draft=(work.manuscript&&data.drafts.find(d=>d.id===work.manuscript))||data.drafts.find(d=>d.releaseLink?.workId===work.workId&&d.releaseLink?.accountId===work.accountId&&d.releaseLink?.platform===work.platform)
    const body=norm(work.body), candidates=body.length>=20?data.drafts.filter(d=>norm(d.body)===body):[]
    const matched=draft||(candidates.length===1?candidates[0]:null)
    if(!matched&&((candidates.length>1)||data.drafts.some(d=>norm(d.title)===norm(work.title)))){
      data.unmatched??=[]
      if(!data.unmatched.some(w=>w.key===key)){data.unmatched.push({key,title:work.title,accountName:work.accountName});return true}
    }
    if(!matched)return
    data.unmatched=(data.unmatched||[]).filter(w=>w.key!==key)
    data.publications.unshift({key,at:work.at,platform:work.platform,accountName:work.accountName,title:work.title,draftId:matched.id,draftTitle:draftName(matched),sources:[]})
    return true
  }
  function enterConcept(){
    const picked=[...poolPick].filter(id=>!topic(id).removed&&!topic(id).publishedKey&&ready(topic(id)))
    if(!picked.length||picked.length!==poolPick.size)return
    data.conceptIdea='';selection.clear();picked.forEach(id=>{selection.add(id);const t=topic(id);if(!t.adopted){t.adopted=true;logPool(t,'开始构思')}})
    if(!plan().title)plan().title=topic(picked[0]).brief?.question||''
    activeRef=picked[0];activeLine=0;assembling=false
    data.conceptRefs=picked;save();showPage('make','concept')
  }
  function inDockDiscussion(t){
    return currentPage==='saved'&&detailTab==='talk'&&detailId===t.id&&Boolean($('pool-body'))
  }
  new MutationObserver(()=>{
    if($('production-flow').hidden)$('pool-detail')?.querySelector('video')?.pause()
  }).observe($('production-flow'),{attributes:true,attributeFilter:['hidden']})
  function openDetail(id,view){
    const t=topic(id)
    if(!t||!$('pool-shell'))return
    const idea=original(t)
    if(idea&&view==='report')view='idea'
    if(view!=='links'||id!==detailId)choosingRefs=false
    if(idea||view==='delete')returnIdea=''
    detailId=id;detailTab=view
    for(const card of $('pool-list').querySelectorAll('.pool-tile'))card.classList.toggle('in-detail',(card.dataset.cardId||card.querySelector('[data-pool-toggle]')?.dataset.poolToggle)===id)
    const pane=$('pool-detail')
    $('pool-split').hidden=pane.hidden=false
    const tabs=idea?[['idea','构思'],['links','关联参考'],['evidence','选题依据'],...(hasReport(t)?[['history','历史分析']]:[])]:[['report','拆解'],...(t.assetId?[['video','视频']]:[]),['source','来源与文案'],['talk','讨论']]
    pane.innerHTML='<header><strong data-dock-grip title="拖到另一侧可换边">⠿　'+(idea?'选题构思':'作品详情')+'</strong>'+(returnIdea?'<button class="btn" data-back-idea>‹ 返回原创选题</button>':'')+'<button class="btn" id="pool-close" aria-label="收起详情">×</button></header>'+
      '<div class="pool-info"><small>'+esc([t.by,t.platform].filter(Boolean).join(' · '))+'</small><h2>'+esc(t.title)+'</h2><nav>'+
      tabs.map(([key,label])=>'<button class="btn" data-pool-tab-view="'+key+'" aria-pressed="'+(key===view)+'">'+label+'</button>').join('')+'</nav></div><div id="pool-body"></div>'
    renderDetail()
  }
  function renderDetail(){
    const t=topic(detailId),body=$('pool-body')
    if(!t||!body)return
    if(original(t)&&detailTab!=='delete'&&detailTab!=='talk'){body.innerHTML=renderIdea(t,detailTab);return}
    if(detailTab==='talk'){discussion(t,false);return}
    if(detailTab==='video'){body.innerHTML='<video controls playsinline preload="metadata" src="studio-media://production/'+encodeURIComponent(t.assetId)+'"></video>';return}
    if(detailTab==='source'){body.innerHTML=sourceHTML(t);return}
    if(detailTab==='delete'){body.innerHTML='<h3>从选题池删除？</h3><p>已生成的文案会保留。</p><button class="btn" data-pool-tab-view="report">取消</button> <button class="btn accent" data-pane-delete>确认删除</button>';return}
    const job=analysisJobs.get(t.id)
    const complete=hasReport(t)&&!job
    body.innerHTML='<section class="pool-progress"><strong role="status"></strong>'+['提取音频','转写语音','拆解文案'].map((name,i)=>'<label data-step="'+i+'"><span>'+name+'</span><small></small><progress max="100" value="0"></progress></label>').join('')+'</section>'+
      (complete?reportHTML(t):!job?'<button class="btn" data-analyse-one="'+esc(t.id)+'">'+(t.analysisError?'重试拆解':t.assetId?'转写并拆解':'开始拆解')+'</button>':'')
    updateMeters(t)
  }
  function updateMeters(t){
    const panel=$('pool-body')?.querySelector('.pool-progress')
    if(!panel)return
    const job=analysisJobs.get(t.id),failed=!job&&t.analysisError
    const step=job||t.analysisFailure||{step:-1,percent:0}
    const done=!job&&hasReport(t)
    panel.querySelector('strong').textContent=job?.message||failed||(done?'拆解已完成':'等待开始')
    for(const row of panel.querySelectorAll('[data-step]')){
      const i=Number(row.dataset.step),skip=!t.assetId&&i<2,active=i===step.step
      const value=skip?0:done||i<step.step?100:active?step.percent:0
      const meter=row.querySelector('progress')
      if(job&&active&&!value)meter.removeAttribute('value')
      else meter.value=value
      row.classList.toggle('running',Boolean(job&&active))
      row.querySelector('small').textContent=skip?'无需处理':done||i<step.step?'已完成':active?(failed?'失败':value?value+'%':'进行中'):'等待中'
    }
  }
  function setupDock(){
    const shell=$('pool-shell'),split=$('pool-split')
    const stacked=()=>getComputedStyle(shell).flexDirection==='column'
    function resize(fraction){
      dockFraction=Math.min(.72,Math.max(.26,fraction))
      shell.style.setProperty('--detail-size',(dockFraction*100)+'%')
      split.setAttribute('aria-valuenow',String(Math.round(dockFraction*100)))
    }
    resize(dockFraction);shell.classList.toggle('dock-left',dockLeft)
    split.setAttribute('aria-valuemin','26');split.setAttribute('aria-valuemax','72')
    const syncAxis=()=>split.setAttribute('aria-orientation',stacked()?'horizontal':'vertical')
    syncAxis()
    shell.onpointerdown=e=>{
      const grip=e.target.closest('[data-dock-grip]')
      if(e.button!==0||(!grip&&e.target!==split))return
      e.preventDefault();const el=grip||split;el.setPointerCapture(e.pointerId)
      el.onpointermove=move=>{
        const box=shell.getBoundingClientRect()
        if(grip&&!stacked()){
          dockLeft=move.clientX<box.left+box.width/2;shell.classList.toggle('dock-left',dockLeft)
        }else resize(stacked()?(box.bottom-move.clientY)/box.height:(dockLeft?move.clientX-box.left:box.right-move.clientX)/box.width)
        syncAxis()
      }
      el.onlostpointercapture=()=>{el.onpointermove=null}
    }
    split.ondblclick=()=>resize(.42)
    split.onkeydown=e=>{
      const dir=stacked()?{ArrowUp:1,ArrowDown:-1}:dockLeft?{ArrowLeft:-1,ArrowRight:1}:{ArrowLeft:1,ArrowRight:-1}
      if(dir[e.key]){e.preventDefault();resize(dockFraction+dir[e.key]*.025)}
    }
  }
  function reportHTML(t){
    return '<div data-pool-report="'+esc(t.id)+'">'+argumentPanel(t,true)+
      '<details class="pool-transcript"><summary>完整逐字稿</summary>'+t.analysis.passages.map((p,i)=>'<p data-report-p="'+i+'" tabindex="-1"><b>P'+(i+1)+'</b> '+esc(p.text)+'</p>').join('')+'</details></div>'
  }
  function argumentPanel(t,fold=false){
    const result=t.analysis.arguments
    let content=''
    if(!result){
      const busy=argumentJobs.has(t.id)
      content='<p>'+esc(t.analysis.argumentError||'这份参考还没有做过论证检查。')+'</p><button class="btn" data-argument-review '+(busy?'disabled':'')+'>'+(busy?'正在核对原文…':'根据逐字稿生成')+'</button>'
    }else if(!result.claims.length){
      content='<p>'+esc(result.reason)+'</p>'
    }else{
      const cite=ref=>'<blockquote><button class="flow-link" data-fm-read="full" data-p="'+(ref.p-1)+'" aria-label="查看原文第 '+ref.p+' 段">P'+ref.p+'</button> '+esc(ref.quote)+'</blockquote>'
      content=result.claims.map((c,i)=>(fold?'<details class="pool-claim" '+(i===0?'open':'')+'><summary>':'<article><h3>')+
        '判断 '+(i+1)+' · '+esc(c.judgment)+(fold?'</summary>':'</h3>')+cite(c.source)+
        '<h4>作者给出的证据</h4>'+(c.evidence.length?c.evidence.map(cite).join(''):'<p>逐字稿中未找到直接支持。</p>')+
        '<h4>证据与结论之间</h4><p>'+esc(c.gap)+'</p><h4>可以怎样反驳</h4><p>'+esc(c.challenge)+'</p>'+(fold?'</details>':'</article>')).join('')+
        '<aside><h3>优先追问判断 '+result.priority+'</h3><p>'+esc(result.reason)+'</p></aside>'
    }
    return '<section class="flow-panel argument-review"><h2>论证检查</h2>'+content+'</section>'
  }
  let frameworkWidth = 58
  function attachFrameworkDivider(handle){
    const split = handle.parentElement
    function resize(percent){
      frameworkWidth = Math.max(30, Math.min(72, Math.round(percent)))
      split.style.setProperty('--framework-width', frameworkWidth+'%')
      handle.setAttribute('aria-valuenow', frameworkWidth)
    }
    resize(frameworkWidth)
    handle.onpointerdown = event => {
      if(event.button !== 0 || !event.isPrimary) return
      handle.setPointerCapture(event.pointerId)
    }
    handle.onpointermove = event => {
      if(!handle.hasPointerCapture(event.pointerId)) return
      const bounds = split.getBoundingClientRect()
      resize(100*(event.clientX-bounds.left-handle.offsetWidth/2)/bounds.width)
    }
    handle.onkeydown = event => {
      const widths = {ArrowLeft:frameworkWidth-2, ArrowRight:frameworkWidth+2, Home:30, End:72}
      if(!(event.key in widths)) return
      event.preventDefault()
      resize(widths[event.key])
    }
  }
  function library(){
    const idea=topic(data.conceptIdea)
    if(available(idea)&&original(idea)){originalDesk(idea);return}
    if(assembling){assembly();return}
    const visible=[...selection].map(topic)
    if(!selection.has(activeRef)){activeRef=[...selection][0]||'';activeLine=0}
    if(!selection.size){
      if(data.publications.length){
        $('otherView').innerHTML='<section class="flow-empty"><h2>本期作品已归入运营</h2><p>已同步到本人账号的发表记录。</p><button class="btn" data-group="ops" data-show-page="data">查看运营 · 已发布</button></section>';return
      }
      $('otherView').innerHTML='<section class="flow-empty"><h2>选择本轮参考</h2><p>从选题池挑选已完成分析的内容，再筛选观点、插入原创段落并排序。</p><button class="btn accent" data-group="make" data-show-page="saved">去选题池</button></section>'
      return
    }
    const t=topic(activeRef),all=checklist(),used=all.filter(n=>n.state==='keep')
    const pending=all.filter(n=>n.state==='pending')
    const tabs=[['full','完整旁白稿'],['focus','精华与高光'],['arguments','论证检查'],['frame','框架拆解']]
    const book=freeMap.prepare(t)
    const editor=freeMap.create(t,{save,addGroup,refresh:library,readTab:readingTab,showTab:tab=>{readingTab=tab;mode='graph';library()}})
    let body=readingTab==='arguments'?argumentPanel(t):editor.reading()
    if(readingTab==='full')body+='<section class="flow-panel"><button class="btn" data-text-tool="correct">整理校订稿</button><button class="btn" data-text-tool="terms">提取概念术语</button>'+(t.correct?'<h3>校订稿</h3><pre>'+esc(t.correct)+'</pre>':'')+(t.terms?'<h3>概念术语</h3><pre>'+esc(t.terms)+'</pre>':'')+'</section>'
    if(readingTab==='frame'){
      const heading='<h2 title="'+esc(book.template)+'">参考框架</h2>'+viewButtons('review',mapView)+'<button class="flow-link" data-map-mode="'+(mode==='graph'?'markdown':'graph')+'">'+(mode==='graph'?'Markdown':'返回画布')+'</button>'
      const map=mode==='markdown'?'<div class="frame-toolbar">'+heading+'</div><textarea data-markdown="'+t.id+'" rows="12" aria-label="工作框架 Markdown">'+esc(mdEdits.get(t.id)??freeMap.markdown(book))+'</textarea><button class="btn" id="apply-map">更新工作框架</button><small id="md-error"></small>':editor.panel(mapView,heading)
      body='<div class="node-split"><section class="node-map">'+map+'</section><div class="framework-divider" role="separator" aria-label="调整参考框架和观点的宽度" aria-orientation="vertical" aria-valuemin="30" aria-valuemax="72" tabindex="0"></div>'+editor.detail()+'</div>'
    }
    const draft=data.drafts.find(d=>d.refs.includes(t.id))
    $('otherView').innerHTML=`<div class="concept-desk"><section class="ref-strip" aria-label="本轮参考"><h2>本轮参考 <small>${visible.length}</small></h2>
    <div class="ref-tiles">${visible.map(item=>referenceTile(item,visible.length>1)).join('')}</div>
    <div class="ref-actions">${draft?'<button class="flow-link" data-resume="'+draft.id+'">继续写</button>':''}<button class="flow-link" data-group="make" data-show-page="saved">回选题池挑选</button><button class="flow-link ref-delete" data-delete-one="${t.id}">删除当前选题</button></div></section>
    <section class="review-workspace"><div class="reading-bar"><div class="reading-tabs" role="group" aria-label="阅读视图">${tabs.map(([id,label])=>'<button data-reading="'+id+'" aria-pressed="'+(id===readingTab)+'">'+label+'</button>').join('')}</div></div>
    ${t?.brief?'<div class="concept-brief"><small>本条痛点选题</small><b>'+esc(t.brief.question)+'</b><p>'+[t.brief.audience,t.brief.scene,t.brief.pain].filter(Boolean).map(esc).join(' · ')+'</p></div>':''}${body}<footer class="review-foot"><div><strong>已筛 ${all.length-pending.length} / ${all.length} 段 · 采用 ${used.length} 段</strong><small>制作模型 · ${esc(window.productionDraftModel())}</small></div>
    ${pending.length?'<button class="btn" id="next-pending">下一个待筛节点</button>':''}<button class="btn accent" id="open-assembly" ${selection.size?'':'disabled'}>我的文案框架 · ${used.length} 段${groupsInPlan().length?' · '+groupsInPlan().length+' 组':''} →</button></footer></section></div>`
    const divider = $('otherView').querySelector('.framework-divider')
    if(divider) attachFrameworkDivider(divider)
    editor.attach()
    const strip=document.querySelector('.ref-tiles'),activeTile=strip.querySelector('[aria-pressed=true]')
    if(activeTile&&strip.scrollWidth>strip.clientWidth)strip.scrollLeft=activeTile.offsetLeft-(strip.clientWidth-activeTile.offsetWidth)/2
  }
  function generateFromFramework(){
      const book=workingBook(),units=remixCanvas.units(book)
      if(units.length&&checklist().every(n=>n.state!=='pending')){
        const refs=[...new Set(units.map(n=>n.source.topicId).filter(Boolean))].map(topic)
        const ids=[...new Set([...selection,...refs.map(t=>t.id)])]
        return generateDraft(refs,units[0].angle,null,units,plan().title,ids,book.nodes,[...selection].sort().join(','))

      }
  }
  async function generateDraft(refs,angle,previous,chosenNodes=previous?.chosenNodes,planTitle='',topicIds=previous?.topicIds||refs.map(t=>t.id),tree=previous?.frameworkTree,planKey=previous?.planKey){
    if((!refs.length&&!chosenNodes?.length)||!angle.trim())return
    let d=previous
    if(!d||d.body.trim()){
      d={id:uid(),refs:refs.map(t=>t.id),title:previous?.title||'',body:'',outline:'',angle}

    }
    if(tree)d.frameworkTree=structuredClone(tree)
    if(planKey)d.planKey=planKey
    d.topicIds=[...topicIds];d.angle=angle.trim();d.model=window.productionDraftModel()
    d.title=planTitle.trim()||d.title||d.angle
    if(chosenNodes?.length){
      d.chosenNodes=structuredClone(chosenNodes)
      const units=paragraphWriter.units(d)
      d.outline=paragraphWriter.outline(units,topic)
      const outputs=[]
      for(let i=0;i<units.length;i+=6){
        const batch=units.slice(i,i+6)
        const result=await productionAI('draft',{title:d.title,outline:d.outline,previous:outputs.at(-1)?.text,nodes:batch})
        const parts=productionJSON(result.text)
        if(!Array.isArray(parts)||parts.length!==batch.length)throw Error('初稿缺少节点，请重试')
        for(const u of batch){
          const item=parts.find(p=>p.nodeId===u.nodeId)
          if(typeof item?.text!=='string'||!item.text.trim())throw Error('模型段落未能对应框架，请重试')
          outputs.push({id:uid(),nodeId:u.nodeId,unit:outputs.length,angle:u.note||u.angle||u.label,text:item.text,after:'\n\n'})
        }
        d.model=result.model
      }
      outputs.at(-1).after='';d.paragraphs=outputs
      d.body=paragraphWriter.join(d.paragraphs)
    }else throw Error('请先选择框架节点')
    if(!data.drafts.includes(d))data.drafts.unshift(d)
    data.active=d.id;save();showPage('make','drafts')
    document.querySelector('[data-pw-text],#draft-body')?.focus({preventScroll:true})
  }
  function draftName(d){return d.title.trim()||d.angle.trim()||'未命名文案'}
  function reference(t){showModal(t.title,sourceHTML(t))}
  function sourceHTML(t){
    return '<p>'+esc([t.platform,t.by,t.url].filter(Boolean).join(' · '))+'</p><div class="flow-tags">'+t.words.map(w=>'<span class="flow-chip">'+esc(w)+'</span>').join('')+'</div><p>'+esc(t.description||t.text||t.angle)+'</p>'
  }
  let draftFrame=null,returnToParagraph=false
  function undoControl(d){
    const entry=d.deletedSegments?.at(-1)
    if(entry?.merge)return '<div class="pw-undo" role="status"><span>已合并两段</span><button class="flow-link" data-undo-segment>撤销合并</button></div>'
    return entry?'<div class="pw-undo" role="status"><span title="'+esc(entry.node.label)+'">已删「'+esc(freeMap.titlePreview(entry.node.label))+'」</span><button class="flow-link" data-undo-segment>撤销删除</button></div>':''
  }
  function undoFrameAction(d,restore){
    const entry=d.deletedSegments?.at(-1),first=entry?.merge?.first
    if(first){
      const current=d.paragraphs.find(p=>p.id===first.id)
      if(current&&current.text!==first.text+first.after+entry.row.text){
        showModal('恢复合并前的两段手稿？','<p>合并后你又编辑了这段正文。恢复后，这一段将换回合并前的两段原文。</p><div class="own-actions"><button class="btn" id="pw-keep-merged">继续保留合并稿</button><button class="btn accent" id="pw-split-back">恢复两段原文</button></div>')
        $('pw-keep-merged').onclick=()=>$('production-modal').close()
        $('pw-split-back').onclick=()=>{$('production-modal').close();restore()}
        return
      }
    }
    restore()
  }
  function openDraftFrame(d,nodeId){
    const owner=topic(d.originalTopic), originalBook=owner?.ideaPlan?.frame
    if(available(owner) && originalBook && data.drafts.find(v=>v.originalTopic===owner.id)?.id===d.id){
      owner.ideaPlan.documentView=''
      originalBook.active=originalBook.nodes.some(n=>n.id===nodeId)?nodeId:"document";originalBook.reveal=true
      data.conceptIdea=owner.id;draftFrame=null;save();showPage("make","concept");return
    }
    const us=paragraphWriter.bindNodes(d)
    const book={...(d.frameView||{}),nodes:d.frameworkTree,active:nodeId,reveal:true}
    book.edgeNotes??=Object.fromEntries(us.filter(u=>u.relation).map(u=>[u.parent+'>'+u.nodeId,u.relation]))
    const signature=nodes=>JSON.stringify(nodes.map(n=>[n.id,n.parent]))
    const initial=signature(book.nodes)
    const matches=Object.entries(data.plans||{}).filter(([,p])=>p.remix&&signature(p.remix.nodes)===initial)
    const key=d.planKey||(matches.length===1?matches[0][0]:null)
    const sourcePlan=matches.find(([k])=>k===key)?.[1]
    draftFrame={draft:d,book,list:false,signature,sourcePlan,sourceShape:initial}
    showPage('make','concept')
  }
  function draftFrameView(){
    const context=draftFrame,{draft,book,list}=context
    const pending=book.nodes.filter(n=>n.pendingTransition).length
    $('otherView').innerHTML='<section class="plan-sheet remix-sheet pw-frame"><header><div><small>本稿框架 · '+esc(draft.title)+'</small><h2>调整段落位置</h2></div><div class="pw-frame-tools"><button class="btn" id="pw-add-transition">＋ 过渡</button><div class="ref-switch">'+
      [['map','自由画布'],['list','成稿顺序']].map(([id,label])=>'<button data-pw-view="'+id+'" aria-pressed="'+(list===(id==='list'))+'">'+label+'</button>').join('')+'</div></div></header><div id="pw-frame-stage"></div>'+
      '<footer class="review-foot">'+(undoControl(draft)||'<small>'+(pending?'原创过渡 · '+pending+' 段待生成':'正文随节点排序，手改内容随段落保留。')+'</small>')+'<button class="btn accent" id="pw-return">返回写文案'+(pending?'并生成 '+pending+' 段':'')+' →</button></footer></section>'
    const structure=()=>JSON.stringify([book.nodes.map(n=>[n.id,n.parent]),book.edgeNotes])
    let last=structure()
    function persist(){
      const signature=structure()
      if(signature!==last){
        paragraphWriter.orderedDraft(draft,book,topic);last=signature
        const source=context.sourcePlan?.remix,shape=context.signature(book.nodes)
        // Carry structural edits back only while the originating plan still matches this draft.
        if(source&&shape!==context.sourceShape&&context.signature(source.nodes)===context.sourceShape){
          const byId=new Map(source.nodes.map(n=>[n.id,n]))
          source.nodes=book.nodes.map(n=>{
            const original=byId.get(n.id)
            if(!original){
              const own={id:n.src.ownId,kind:'own',i:0,role:'过渡',label:n.label,angle:n.angle}
              ;(context.sourcePlan.own??=[]).push(own)
              const copy=structuredClone(n);delete copy.pendingTransition
              return copy
            }
            if(original.parent!==n.parent){original.parent=n.parent;delete original.x;delete original.y}
            return original
          })
          context.sourceShape=shape
        }
      }
      const {nodes,...viewState}=book
      draft.frameworkTree=nodes;draft.frameView=viewState;save()
    }
    const tools=$('otherView').querySelector('.pw-frame-tools')
    tools.insertAdjacentHTML('afterbegin','<button class="btn" id="pw-merge" disabled>合并</button>')
    const merge=$('pw-merge')
    let picked=new Set()
    function onSelection(ids){
      picked=ids
      const pair=paragraphWriter.mergePair(draft,book,ids)
      merge.disabled=!pair
      merge.title=pair?'按正文顺序合并这两段':'请选择正文中相邻的两个段落节点'
      const status=$('pw-frame-stage').querySelector('.fm-count,[data-list-selection]')
      if(status)status.textContent=pair?'正文第 '+(draft.paragraphs.indexOf(pair[0])+1)+'、'+(draft.paragraphs.indexOf(pair[1])+1)+' 段':ids.size?'已选 '+ids.size+' 个节点 · 请选择相邻两段':''
    }
    merge.onclick=()=>{
      if(!paragraphWriter.mergeSegments(draft,book,picked,topic))return
      context.sourcePlan=null;persist();draftFrameView()
    }
    remixCanvas.attach($('pw-frame-stage'),book,{list,structureOnly:true,save:persist,refresh:draftFrameView,onSelection})
    onSelection(picked)
    const currentNode=book.nodes.find(n=>n.id===book.active)
    if(currentNode?.src&&!currentNode.src.group){
      const detail=$('pw-frame-stage').querySelector('.rm-detail')
      const hasChildren=book.nodes.some(n=>n.parent===currentNode.id)
      detail.insertAdjacentHTML('beforeend','<div class="pw-remove"><button class="btn" id="pw-remove-segment">删除本段</button>'+(hasChildren?'<small>子节点保留，移至上一级。</small>':'')+'</div>')
      $('pw-remove-segment').onclick=()=>{
        // This cut belongs to the current manuscript. Its collected references remain reusable.
        context.sourcePlan=null
        paragraphWriter.removeFromFrame(draft,book,topic);persist();draftFrameView()
      }
    }
    const undo=$('otherView').querySelector('[data-undo-segment]')
    if(undo)undo.onclick=()=>undoFrameAction(draft,()=>{
      context.sourcePlan=null
      paragraphWriter.undoRemoval(draft,book,topic);persist();draftFrameView()
    })
    function transitionForm(initialGap){
      const order=remixCanvas.units(book)
      const gapLabel=i=>(i?'第 '+i+' 段「'+order[i-1].label+'」之后':'全文开头')+(i<order.length?' ／ 第 '+(i+1)+' 段「'+order[i].label+'」之前':' ／ 全文末尾')
      const gaps=Array.from({length:order.length+1},(_,i)=>'<option value="'+i+'" '+(i===initialGap?'selected':'')+'>'+esc(gapLabel(i))+'</option>')
      showModal('插入原创过渡','<form id="pw-transition-form"><label>正文位置<select name="gap">'+gaps.join('')+'</select></label><label>我的切入点<textarea name="angle" required maxlength="4000" rows="3" placeholder="这两段之间，你想让读者想到什么？"></textarea></label><small class="dim">返回写文案时，按这个切入点生成过渡段。</small><div class="own-actions"><button class="btn" type="button">取消</button><button class="btn accent" type="submit" disabled>加入框架</button></div></form>')
      const form=$('pw-transition-form'),input=form.elements.angle,submit=form.querySelector('[type=submit]')
      input.focus()
      input.oninput=()=>{submit.disabled=!input.value.trim()}
      form.querySelector('[type=button]').onclick=()=>$('production-modal').close()
      form.onsubmit=ev=>{
        ev.preventDefault()
        const angle=input.value.trim()
        if(!angle)return
        const index=Number(form.elements.gap.value),next=order[index],prev=order[index-1]
        const id=uid(),node={id:id+':0',parent:next?.parent||prev?.parent||'document',label:'过渡 · '+freeMap.titlePreview(angle),angle,src:{ownId:id},pendingTransition:true}
        const at=next?book.nodes.findIndex(n=>n.id===next.nodeId):book.nodes.length
        book.nodes.splice(at,0,node);book.active=node.id;book.reveal=true
        persist();$('production-modal').close();draftFrameView()
      }
    }
    const order=remixCanvas.units(book)
    $('pw-add-transition').onclick=()=>transitionForm(Math.max(0,order.findIndex(u=>u.nodeId===book.active)+1))
    if(list){
      $('pw-frame-stage').querySelector('.rm-board').insertAdjacentHTML('afterbegin','<small aria-live="polite" data-list-selection></small>')
      const items=$('pw-frame-stage').querySelectorAll('.rm-order li')
      for(const li of items){
        const i=order.findIndex(u=>u.nodeId===li.querySelector('[data-fm-node]').dataset.fmNode)
        if(i<0)continue
        const id=order[i].nodeId,check=document.createElement('input')
        check.type='checkbox';check.setAttribute('aria-label','合并选择 · '+order[i].label)
        check.onchange=()=>{if(check.checked)picked.add(id);else picked.delete(id);onSelection(picked)}
        li.prepend(check)
        const plus=document.createElement('button')
        plus.className='pw-gap';plus.textContent='＋';plus.title='在第 '+(i+1)+' 段之后插入过渡';plus.setAttribute('aria-label',plus.title)
        plus.onclick=()=>transitionForm(i+1);li.append(plus)
      }
    }
    $('otherView').querySelectorAll('[data-pw-view]').forEach(btn=>btn.onclick=()=>{context.list=btn.dataset.pwView==='list';draftFrameView()})
    $('pw-return').onclick=()=>{persist();showPage('make','drafts')}
  }
  const transitionBusy=new Set()
  function writer(){
    const d=current()
    if(!d){
      $('otherView').innerHTML='<section class="flow-empty"><h2>先搭好第一篇文案的框架</h2><p>在选题池分析参考，再到文案构思里编排段落。</p><button class="btn accent" data-group="make" data-show-page="saved">去选题池</button></section>'
      return
    }
    const refs=d.refs.map(topic).filter(Boolean)
    const linked=paragraphWriter.ensure(d)
    const inserted=linked&&paragraphWriter.insertTransitions(d,topic)
    const pending=d.frameworkTree?.filter(n=>n.pendingTransition)||[]
    if(pending.length&&!transitionBusy.has(d.id)){
      transitionBusy.add(d.id)
      void (async()=>{
        try{
          for(const n of pending){
            const order=remixCanvas.units({nodes:d.frameworkTree}),i=order.findIndex(u=>u.nodeId===n.id)
            const byNode=id=>d.paragraphs.find(p=>p.nodeId===id)?.text||''
            const r=await productionAI('transition',{title:d.title,angle:n.angle,previous:byNode(order[i-1]?.nodeId),next:byNode(order[i+1]?.nodeId)})
            const node=d.frameworkTree.find(v=>v.id===n.id)
            if(node?.pendingTransition){node.transitionText=r.text;paragraphWriter.insertTransitions(d,topic);save()}
          }
          if(currentPage==='drafts'&&current()===d)writer()
        }catch(e){toast('过渡段待重试：'+e.message)}
        finally{transitionBusy.delete(d.id)}
      })()
    }
    const bar=`<div class="flow-editorbar"><label for="prod-draft-list">我的文案</label>
      <select id="prod-draft-list">${data.drafts.map(x=>'<option value="'+x.id+'" '+(x.id===d.id?'selected':'')+'>'+esc(draftName(x)+(x.model?' · 初稿 '+(data.drafts.filter(y=>y.model&&matches(y,x.refs)).slice().reverse().findIndex(y=>y.id===x.id)+1):''))+'</option>').join('')}</select>
      <button class="btn" id="prod-handoff">转图文草稿</button><button class="btn" id="prod-handoff-video">转视频草稿</button>${undoControl(d)}<small id="draft-status" role="status">${saveError?'仅保存在本页':'发条自动保存'}</small></div>`
    if(linked){
      $('otherView').innerHTML=bar+paragraphWriter.render(d)
      const undo=$('otherView').querySelector('[data-undo-segment]')
      if(undo)undo.onclick=()=>undoFrameAction(d,()=>{
        const book={...d.frameView,nodes:d.frameworkTree}
        paragraphWriter.undoRemoval(d,book,topic)
        const {nodes,...viewState}=book
        d.frameView=viewState;save();returnToParagraph=true;writer()
      })
      paragraphWriter.attach(d,{topic,openFrame:id=>openDraftFrame(d,id),returnFocus:returnToParagraph,persist:()=>{save();if($('draft-status'))$('draft-status').textContent=saveError?'仅保存在本页':'发条自动保存'}})
      if(inserted&&!saveError)$('draft-status').textContent='已插入 '+inserted+' 段原创过渡'
      returnToParagraph=false;return
    }
    $('otherView').innerHTML=bar+`<div class="flow-grid writer-grid"><section class="flow-paper"><label for="draft-title">标题</label><input id="draft-title" data-field="title" maxlength="200" value="${esc(d.title)}" placeholder="给这篇文案起个标题">
      <label for="draft-angle">我的切入点</label><textarea id="draft-angle" data-field="angle" rows="2" placeholder="这篇文案想表达什么？">${esc(d.angle)}</textarea>
      <div class="flow-bodyhead"><label for="draft-body">正文</label><span class="writer-model">${esc(d.model?'初稿使用 '+d.model:'制作模型 · '+window.productionDraftModel())}</span><button class="btn" id="generate-in-writer" ${d.angle.trim()?'':'disabled'}>${d.body.trim()?'另生成一版':'生成初稿'}</button>${d.chosenNodes?.length?'':'<button class="flow-link" id="outline">根据切入点列提纲</button>'}</div>
      <div id="outline-box" ${d.outline?'':'hidden'}><small>${d.chosenNodes?.length?'本篇文案框架':'示例提纲'}</small><p>${esc(d.outline)}</p></div>
      <textarea id="draft-body" data-field="body" rows="12" placeholder="从你自己的观察、经历或问题写起……">${esc(d.body)}</textarea></section>
      <aside class="flow-panel"><div class="flow-panel-title"><h2>逐字稿对照</h2><small>${refs.length} 条</small></div>
      ${refs.map((t,i)=>'<details class="flow-reference" '+(i===0?'open':'')+'><summary>'+esc(t.title)+'</summary><p class="flow-by">'+esc([t.platform,t.by,t.url].filter(Boolean).join(' · '))+'</p><h3>'+ (t.platform==='我的想法'?'我的笔记':'逐字稿节选')+'</h3>'+analysis.source(t).lines.map((line,n)=>'<p class="ref-line"><small>P'+(n+1)+'</small><span>'+esc(line)+'</span></p>').join('')+'<button class="flow-link" data-reference="'+t.id+'">查看收藏内容</button></details>').join('')}
      </aside></div>`
  }
  function noteDialog(){
    showModal('记下一个想法','<form id="topic-note"><label>你的文字或灵感<textarea name="idea" rows="5" required maxlength="3000" placeholder="刚刚想到什么？先用自己的话记下来。"></textarea></label><label>关键词（选填）<input name="words" maxlength="90" placeholder="多个词用逗号分开"></label><div class="own-actions"><button class="btn" value="save">先保存</button><button class="btn accent" value="talk">保存并和 AI 讨论</button></div></form>');$('topic-note').elements.idea.focus()
  }

  document.addEventListener('click',e=>{
    const b=e.target.closest('button')
    if(!b||!b.closest('#production-flow,#production-modal'))return
    if(b.id==='prod-handoff'||b.id==='prod-handoff-video')void withProductionButton(b,async()=>{
      const id=current().id, video=b.id==='prod-handoff-video'
      await flushProduction()
      const handed=await api['production-handoff'](id,video?'video':'article')
      await navigate(video?'video':'write')
      setDraft(handed);renderScreen()
    })
    if(b.dataset.ideaOpen)openDetail(b.dataset.ideaOpen,'idea')
    if(b.hasAttribute('data-choose-refs')){choosingRefs=!choosingRefs;renderDetail()}
    if(b.dataset.visitWork){returnIdea=detailId;openDetail(b.dataset.visitWork,topic(b.dataset.visitWork).assetId?'video':'source')}
    if(b.hasAttribute('data-back-idea'))openDetail(returnIdea,'links')
    if(b.hasAttribute('data-compose-idea')||b.dataset.resumeIdea){
      beginIdea(topic(b.dataset.resumeIdea||detailId))
    }
    if(b.dataset.editIdea){
      poolKind='all';poolTab='全部';filter=''
      detailId=b.dataset.editIdea;detailTab='idea';returnIdea=''
      void showPage('make','saved').catch(e=>toast(e.message))
    }
    if(b.dataset.poolKind){poolKind=b.dataset.poolKind;detailId='';returnIdea='';poolPick.clear();pool()}
    if(b.dataset.playAsset)void api['production-open-asset'](b.dataset.playAsset).catch(e=>toast(e.message))
    if(b.dataset.analyseOne){if(detailId!==b.dataset.analyseOne)returnIdea='';openDetail(b.dataset.analyseOne,'report');void analysePicks([b.dataset.analyseOne])}
    if(b.dataset.openReport){returnIdea='';openDetail(b.dataset.openReport,'report')}
    if(b.dataset.poolTabView)openDetail(detailId,b.dataset.poolTabView)
    if(b.id==='pool-close'){detailId='';returnIdea='';pool()}
    if(b.hasAttribute('data-pane-delete')){deleteIds=[detailId];deleteSelected()}
    const report=b.closest('[data-pool-report]')
    if(report&&b.dataset.fmRead){
      report.querySelector('.pool-transcript').open=true
      report.querySelector('[data-report-p="'+Number(b.dataset.p)+'"]')?.focus()
    }
    if(b.dataset.original)reference(topic(b.dataset.original))
    if(b.dataset.editOwn)ownForm(-1,plan().own.find(n=>n.id===b.dataset.editOwn))
    if(b.hasAttribute('data-own-cancel'))$('production-modal').close()
    if(b.dataset.poolTab){poolTab=b.dataset.poolTab;poolPick.clear();historyNote='';pool()}
    if(b.dataset.discuss)discussion(topic(b.dataset.discuss),false)
    if(b.dataset.deleteOne){if(b.closest('#pool-shell'))openDetail(b.dataset.deleteOne,'delete');else confirmDelete([b.dataset.deleteOne])}
    if(b.id==='delete-picks')confirmDelete([...poolPick])
    if(b.id==='confirm-delete')deleteSelected()
    if(b.id==='cancel-delete')$('production-modal').close()
    if(b.id==='confirm-brief'||b.id==='confirm-concept')acceptBrief(b.id==='confirm-concept')
    if(b.id==='analyse-picks')analysePicks()
    if(b.id==='use-picks')enterConcept()
    if(b.dataset.poolToggle){
      const id=b.dataset.poolToggle
      if(poolPick.has(id))poolPick.delete(id);else poolPick.add(id)
      pool()
    }
    if(b.dataset.reference){const t=topic(b.dataset.reference);if(t)reference(t)}
    if(b.dataset.resume){data.active=b.dataset.resume;save();showPage('make','drafts')}
    if(b.hasAttribute('data-evidence')){activeLine=Number(b.dataset.line);readingTab='frame';library()}
    if(b.dataset.layoutReview){mapView=b.dataset.layoutReview;mode='graph';library()}
    if(b.dataset.layoutAssembly){assemblyView=b.dataset.layoutAssembly;assembly()}
    if(b.id==='rm-add-own')ownForm(orderedNodes().length)
    if(b.id==='choose-group')chooseGroup()
    if(b.dataset.importGroup){const g=data.referenceGroups.find(g=>g.id===b.dataset.importGroup);if(g){$('production-modal').close();includeGroup(g)}}
    if(b.dataset.removeGroup){
      const work=plan(),book=workingBook(),groupId='group:'+b.dataset.removeGroup
      const inside=new Set([groupId])
      for(const {n} of remixCanvas.walk(book))if(inside.has(n.parent))inside.add(n.id)
      for(const n of book.nodes)if(n.id.startsWith(groupId+'/'))n.retained=!inside.has(n.id)
      work.groupIds=work.groupIds.filter(id=>id!==b.dataset.removeGroup)
      work.order=work.order.filter(k=>k!=='group:'+b.dataset.removeGroup);save();assembly()
    }
    if(b.id==='open-assembly'){assembling=true;assembly()}
    if(b.id==='back-review'){assembling=false;library()}
    if(b.dataset.mapMode){mode=b.dataset.mapMode;library()}
    if(b.dataset.cover){
      selection.add(b.dataset.cover);if(activeRef!==b.dataset.cover)activeLine=0
      activeRef=b.dataset.cover;library();document.querySelector('.ref-tile[aria-pressed=true]')?.focus({preventScroll:true})
    }
    if(b.dataset.textTool)void withProductionButton(b,async()=>{
      const t=topic(activeRef),key=b.dataset.textTool
      t[key]=(await productionAI(key,{original:t.analysis.raw})).text;save();if(b.isConnected)library()
    })
    if(b.hasAttribute('data-argument-review')){
      const t=topic(report?.dataset.poolReport||activeRef)
      if(argumentJobs.has(t.id))return
      argumentJobs.add(t.id);if(report)renderDetail();else library()
      void (async()=>{
        try{
          t.analysis.arguments=await api['production-argument-review'](t.id,t.analysis.version)
          delete t.analysis.argumentError
        }catch(e){t.analysis.argumentError=e.message}
        finally{
          argumentJobs.delete(t.id);save()
          if(report&&currentPage==='saved'&&detailId===t.id&&['report','history'].includes(detailTab)&&$('pool-body'))renderDetail()
          else if(currentPage==='concept'&&activeRef===t.id&&!$('otherView').hidden)library()
        }
      })()
    }
    if(b.dataset.reading){readingTab=b.dataset.reading;library()}
    if(b.hasAttribute('data-node')||b.hasAttribute('data-jump-node')){
      activeLine=Number(b.dataset.node??b.dataset.jumpNode);readingTab='frame';mode='graph';library()
    }
    if(b.id==='next-pending'){
      const list=checklist(),idx=list.findIndex(n=>n.id===activeRef&&n.nodeId===topic(activeRef).mapBook.active)
      const n=[...list.slice(idx+1),...list.slice(0,idx+1)].find(n=>n.state==='pending')
      if(n){activeRef=n.id;topic(n.id).mapBook.active=n.nodeId;topic(n.id).mapBook.reveal=true;activeLine=n.i;readingTab='frame';mode='graph';library()}
    }
    if(b.id==='apply-map'){
      const t=topic(activeRef),field=document.querySelector('[data-markdown]')
      try{freeMap.applyMarkdown(t.mapBook,field.value);mdEdits.delete(t.id)}catch(err){$('md-error').textContent=err.message;return}
      save();mode='graph';library()
    }
    if(b.id==='generate-from-selection')void withProductionButton(b,generateFromFramework)
    if(b.id==='generate-in-writer'){const d=current();void withProductionButton(b,()=>generateDraft(d.refs.map(topic),d.angle,d))}
    if(b.id==='note-topic')noteDialog()
    if(b.id==='outline'){
      const d=current(),refs=d.refs.map(topic)
      d.outline=['1. 用一个具体场景提出问题：'+(d.angle||d.title||'我为什么注意到这个选题？'),'2. 对照参考《'+refs[0].title+'》'+(refs.length>1?'和《'+refs[1].title+'》':'')+'，挑出一个值得亲自验证的观察。','3. 写下自己的做法、结果，以及还想继续验证的问题。'].join('\n')
      save();$('outline-box').hidden=false;$('outline-box').querySelector('p').textContent=d.outline
    }
  })
  document.addEventListener('change',e=>{
    const el=e.target
    if(el.dataset.linkWork){
      const form=ideaPlan(topic(detailId)),id=el.dataset.linkWork
      if(el.checked){if(!form.refs.includes(id))form.refs.push(id)}
      else unlinkReference(form,id)
      save();pool()
    }
    if(el.id==='topic-status'){poolTab=el.value;detailId='';returnIdea='';poolPick.clear();pool()}
    if(el.dataset.poolPick){
      if(el.checked)poolPick.add(el.dataset.poolPick);else poolPick.delete(el.dataset.poolPick)
      pool()
    }
    if(el.id==='analyse-schema')analysisDepth=el.value
    if(el.id==='topic-filter'){filter=el.value;detailId='';returnIdea='';poolPick.clear();pool();$('topic-filter').focus()}
    if(el.id==='prod-draft-list'){data.active=el.value;save();writer()}
  })
  document.addEventListener('input',e=>{
    const el=e.target
    if(el.dataset.ideaField&&Object.hasOwn(ideaFields,el.dataset.ideaField)){ideaPlan(topic(detailId))[el.dataset.ideaField]=el.value;save()}

    if(el.dataset.briefField){topic(talkingId).workingBrief[el.dataset.briefField]=el.value;save()}
    if(el.id==='plan-title'){plan().title=el.value;const book=plan().remix;if(book){const title=el.value.trim()||'我的文案';book.nodes[0].label=title;const card=document.querySelector('[data-fm-node="document"] b');if(card)card.textContent=title}save();const root=$('plan-root');if(root)root.textContent=el.value.trim()||'我的文案'}
    if(el.dataset.markdown)mdEdits.set(el.dataset.markdown,el.value)
    if(el.dataset.field&&el.closest('.flow-paper')){
      const d=current();d[el.dataset.field]=el.value;save()
      $('generate-in-writer').disabled=!d.angle.trim()
      $('generate-in-writer').textContent=d.body.trim()?'另生成一版':'生成初稿'
      if(el.dataset.field==='title')$('prod-draft-list').selectedOptions[0].textContent=draftName(d)
      $('draft-status').textContent=saveError?'仅保存在本页':'发条自动保存'
    }
  })
  document.addEventListener('submit',e=>{
    if(e.target.id==='pain-chat'){e.preventDefault();replyToAI();return}
    if(e.target.id==='own-form'){
      e.preventDefault();const form=e.target,value=form.elements.text.value.trim()
      if(!value){form.elements.text.focus();return}
      const store=plan();store.own??=[]
      let n=store.own.find(v=>v.id===form.dataset.existing)
      if(!n){
        const order=orderedNodes().map(partKey)
        n={id:uid(),i:0,kind:'own'};store.own.push(n)
        order.splice(Number(form.dataset.at),0,partKey(n));store.order=order
      }
      n.role=form.elements.role.value;n.angle=value
      const book=workingBook(),created=book.nodes.find(v=>v.src?.ownId===n.id),anchor=book.nodes.find(v=>v.id===book.active)
      if(created&&anchor&&anchor!==created){
        created.parent=anchor.src&&!anchor.src.group?anchor.parent:anchor.id
        book.nodes.splice(book.nodes.indexOf(created),1);book.nodes.splice(book.nodes.indexOf(anchor)+1,0,created)
        book.active=created.id;book.reveal=true
      }
      save();$('production-modal').close();assembly();return
    }
    if(e.target.id!=='topic-note')return
    e.preventDefault();const fields=new FormData(e.target),idea=fields.get('idea').trim()
    if(!idea){e.target.elements.idea.focus();return}
    const title=idea.length>32?idea.slice(0,32)+'…':idea,words=fields.get('words').split(/[,，、]/).map(w=>w.trim()).filter(Boolean)
    const item={id:uid(),title,angle:idea,text:idea,platform:'我的想法',by:'我',words:[...new Set(words)],cover:title,color:1,analysisStatus:'downloaded',adopted:false}
    data.topics.unshift(item);logPool(item,'记录文字想法');poolPick.clear();filter='';poolTab='全部';poolKind='all';save();$('production-modal').close();pool()
    if(e.submitter?.value==='talk')openDetail(item.id,'talk')
  })
  function refreshRadarItem(t,v){
    const words=[...new Set(v.words||[])]
    const updated=t.text!==v.text||JSON.stringify(words)!==JSON.stringify(t.words||[])
    if(!updated)return false
    // 原始卡片依据单独更新。构思、手填字段及生成稿件仍属于作者。
    t.text=v.text
    t.words=words
    return true
  }
  function updateRadarEvidence(input){
    const records=new Map((Array.isArray(input)?input:[input]).filter(v=>v.radar).map(v=>[v.radar,v]))
    let changed=false
    for(const t of data.topics){
      const v=records.get(t.radar)
      if(v&&refreshRadarItem(t,v))changed=true
    }
    if(changed)save()
    return changed
  }
  function addIdea(v){
    const matches=v.radar ? data.topics.filter(t=>t.radar===v.radar) : []
    let changed=false
    for(const t of matches)if(refreshRadarItem(t,v))changed=true
    const kept=matches.find(t=>!t.removed)
    if(kept){
      if(recoverPublicationSources()||changed)save()
      return kept.id
    }
    const item=matches[0] || {id:uid(),title:v.title,angle:v.title,text:v.text,platform:'选题雷达',by:'选题雷达',
      words:[...new Set(v.words||[])],cover:v.title,color:1,analysisStatus:'downloaded',adopted:false,radar:v.radar}
    if(matches.length){item.removed=false;recoverPublicationSources()}
    else data.topics.unshift(item)
    logPool(item,item.publishedKey?'恢复已发布选题':matches.length?'重新收入选题池':'从选题雷达采用')
    save()
    return item.id
  }
  function removeRadarIdea(id){
    const matches=data.topics.filter(t=>t.radar===id&&!t.removed)
    if(matches.some(t=>t.adopted||t.publishedKey||selection.has(t.id)||data.drafts.some(d=>d.refs?.includes(t.id)||d.topicIds?.includes(t.id)||d.originalTopic===t.id||d.ideaId===t.id))){
      throw Error('选题已进入制作，请到选题池管理')
    }
    for(const t of matches){
      t.removed=true
      poolPick.delete(t.id)
      logPool(t,'撤销雷达入选')
    }
    if(matches.length)save()
  }
  function radarIds(){return new Set(data.topics.filter(t=>t.radar&&!t.removed).map(t=>t.radar))}
  return {sync,refreshReceipts,publications,linkTargets,linkChoices,changeLink,radarProgress,openRadarIdea,updateRadarEvidence,
    addIdea,removeRadarIdea,radarIds,restoreAsset(id){const t=data.topics.find(t=>t.assetId===id);if(t?.removed&&!t.publishedKey){t.removed=false;logPool(t,'重新收入选题池');save()}},retryAnalysis(id){if(original(topic(id))){openDetail(id,'idea');return}poolPick.clear();if(topic(id)&&!topic(id).removed){poolPick.add(id);pool();openDetail(id,'report');return analysePicks()}},unmatched:()=>data.unmatched||[],open(page){
    if(page!=='saved'){detailId='';returnIdea='';$('pool-detail')?.querySelector('video')?.pause()}
    currentPage=page
    if(draftFrame){
      if(page==='concept'){draftFrameView();return}
      returnToParagraph=page==='drafts'&&current()?.id===draftFrame.draft.id
      draftFrame=null
    }
    if(page==='saved')pool()
    else if(page==='ops-data')publicationPanel()
    else if(page==='concept')library()
    else writer()
  }}
}
