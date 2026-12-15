'use strict'
const productionCovers=new Map()
const esc=value=>escape(value)
const productionPages={saved:'shortlist',concept:'concept',drafts:'manuscript','ops-data':'data'}
let productionReady,productionRevision,productionPending,productionSaving,productionSettingsCache
function productionDraftModel(task='draft'){
  const s=productionSettingsCache
  return s?.models.find(m=>m.id===(s.routes?.[task]||s.production||s.active))?.model||'创作默认模型'
}
function showPage(stage,page){return navigate(productionPages[page]||'shortlist')}
function showModal(title,html){
  $('modalTitle').textContent=title
  $('modalBody').innerHTML=html
  if(!$('production-modal').open)$('production-modal').showModal()
}
document.getElementById('prod-close').onclick=()=>$('production-modal').close()
function saveProduction(data){
  productionPending=structuredClone(data)
  void flushProduction().catch(e=>{
    if($('draft-status'))$('draft-status').textContent='保存失败，请保留此窗口'
    toast('制作稿保存失败：'+e.message)
  })
}
async function flushProduction(receipt){
  if(receipt && (productionSaving || productionPending))throw Error('制作稿正在保存，请稍后重试')
  if(productionSaving)return productionSaving
  productionSaving=(async()=>{
    // 关联和编辑共用版本队列。等待回执期间生成的快照需要包含刚落库的关联。
    if(receipt){
      productionRevision=await api['production-save'](productionRevision,receipt.snapshot)
      receipt.apply()
      if(productionPending)productionPending=structuredClone(receipt.data)
    }
    while(productionPending){
      const snapshot=productionPending
      productionPending=null
      try{productionRevision=await api['production-save'](productionRevision,snapshot)}
      catch(e){productionPending??=snapshot;throw e}
    }
  })()
  try{await productionSaving}finally{productionSaving=null}
}
async function initProduction(){
  if(!productionReady)productionReady=api['production-load']().then(({data,revision})=>{
    productionRevision=revision
    return createProductionFlow(data)
  }).catch(e=>{productionReady=null;throw e})
  return productionReady
}
let productionOpening
function openProduction(route){
  productionOpening=renderProductionPage(route)
  return productionOpening
}
async function openShortlistIdea(radarId,localId=false){
  await navigate('shortlist')
  const flow=await productionOpening
  if(screen==='shortlist'&&!flow?.openRadarIdea(radarId,localId))toast('此选题不在当前选题池，请查看制作已发布')
}
async function renderProductionPage(route){
  const flow=await initProduction()
  const [assets,works,settings]=await Promise.all([api['production-sources'](),api['production-receipts'](),api['production-settings']()])
  productionSettingsCache=settings
  flow.sync(assets,works)
  await refreshRadarRecords(flow)
  if(screen===route)flow.open(Object.keys(productionPages).find(p=>productionPages[p]===route))
  return flow
}
async function productionAI(task,input){return api['production-ai'](task,input)}
function productionJSON(text){return JSON.parse(text.trim().replace(/^```(?:json)?\s*|\s*```$/gi,''))}
async function withProductionButton(button,run){
  if(button.disabled)return
  button.disabled=true
  const label=button.textContent
  button.textContent='处理中…'
  try{return await run()}catch(e){toast(e.message)}finally{button.disabled=false;button.textContent=label}
}
document.addEventListener('click',e=>{
  if(e.target.closest('#prod-archive,[data-open-archive]')){
    void openProductionArchive().catch(err=>toast(err.message))
    return
  }
  const link=e.target.closest('[data-link-published]')
  if(link){
    void withProductionButton(link,()=>choosePublished(link.dataset.linkPublished))
    return
  }
  const b=e.target.closest('[data-show-page]')
  if(b)void showPage('make',b.dataset.showPage)
})


function receiptLabel(w){
  return [platforms[w.platform]||w.platform,w.accountName,new Date(w.at).toLocaleString('zh-CN'),w.visibility?.startsWith('仅')?w.visibility:''].filter(Boolean).join(' · ')
}
async function loadArchive(){
  const flow=await initProduction()
  flow.sync([],await api['production-receipts']())
  await refreshRadarRecords(flow)
  return flow
}
async function openProductionArchive(topicId){
  const flow=await loadArchive()
  renderArchive(flow,topicId)
}
function renderArchive(flow,topicId){
  const rows=flow.publications(),pending=flow.unmatched()
  const ideas=new Map(flow.linkTargets().map(s=>[s.id,s]))
  const waiting=pending.length?'<h3>待匹配</h3>'+pending.map(w=>'<p>'+esc(w.accountName+' · '+w.title)+'</p>').join(''):''
  const linked=rows.map((w,i)=>{
    const sources=w.sources.map(s=>'<div class="receipt-source">'+
      (ideas.has(s.id)?'<details><summary>选题 · '+esc(s.title)+'</summary><p>'+esc(ideas.get(s.id).evidence)+'</p></details>':'<span>选题 · '+esc(s.title)+'</span>')+
      (ideas.has(s.id)?'<button class="btn" data-link-published="'+esc(s.id)+'">关联另一条作品</button>':'')+'</div>').join('')
    const focus=topicId&&w.sources.some(s=>s.id===topicId)
    return '<article class="receipt-row'+(focus?' receipt-focus':'')+'"><small>'+esc(receiptLabel(w))+' · '+(w.manual?'手动关联':'自动归档')+'</small><h3>'+esc(w.title||'无标题作品')+'</h3>'+
      (w.draftTitle?'<p>制作稿 · '+esc(w.draftTitle)+'</p>':'')+sources+
      '<div class="receipt-tools">'+(w.workRowId?'<button class="flow-link" data-receipt-review="'+esc(w.workRowId)+'">查看复盘</button>':'')+
      (w.manual?'<button class="flow-link" data-unlink-receipt="'+i+'">撤销关联</button>':'')+'</div></article>'
  }).join('')
  showModal('制作已发布',waiting+linked||'<p>尚未关联已发布作品。在选题池打开原创选题，可关联已同步的本人作品。</p>')
  $('modalBody').querySelector('.receipt-focus')?.scrollIntoView({block:'nearest'})
  bindReceiptReviews()
  for(const button of $('modalBody').querySelectorAll('[data-unlink-receipt]')){
    const w=rows[button.dataset.unlinkReceipt]
    button.onclick=()=>reviewLink(flow,w.sources[0],w,true)
  }
}
async function choosePublished(id){
  const flow=await loadArchive()
  const idea=flow.linkTargets().find(t=>t.id===id)
  if(!idea)throw Error('找不到对应的原创选题')
  const options=flow.linkChoices()
  showModal('关联已发布作品','<p class="receipt-title">选题 · '+esc(idea.title)+'</p>'+
    '<input id="receipt-search" type="search" placeholder="搜索作品标题、账号或平台" aria-label="搜索作品标题、账号或平台"><div id="receipt-options"></div>')
  const input=$('receipt-search'),list=$('receipt-options')
  input.oninput=()=>{
    const q=input.value.trim().toLowerCase()
    list.innerHTML=options.map((w,i)=>{
      const info=receiptLabel(w)
      if(q&&!(info+' '+w.title).toLowerCase().includes(q))return ''
      return '<button class="receipt-choice" data-choose-receipt="'+i+'"><small>'+esc(info)+'</small><strong>'+esc(w.title||'无标题作品')+'</strong></button>'
    }).join('')||'<p>'+(q?'没有符合条件的作品。':'暂无可关联作品。请先在运营数据同步账号作品，已归档的作品不会重复列出。')+'</p>'
  }
  list.onclick=e=>{
    const b=e.target.closest('[data-choose-receipt]')
    if(b)reviewLink(flow,idea,options[b.dataset.chooseReceipt],false)
  }
  input.oninput();input.focus()
}
function bindReceiptReviews(){
  for(const button of $('modalBody').querySelectorAll('[data-receipt-review]')){
    button.onclick=()=>{
      $('production-modal').close()
      void openContentReview({workId:button.dataset.receiptReview}).catch(e=>toast(e.message))
    }
  }
}
async function linkFromWork(workRowId){
  if(!workRowId)throw Error('找不到对应作品')
  const flow=await loadArchive()
  showWorkLink(flow,workRowId)
}
function showWorkLink(flow,workRowId){
  const row=flow.publications().find(w=>w.workRowId===workRowId)
  const work=row||flow.linkChoices().find(w=>w.workRowId===workRowId)
  const ideas=flow.linkTargets()
  const review='<button class="btn" data-receipt-review="'+esc(workRowId)+'">查看复盘</button>'
  const heading=work?'<article class="receipt-row"><small>'+esc(receiptLabel(work))+'</small><h3>'+esc(work.title||'无标题作品')+'</h3></article>':''
  if(row){
    const targets=row.sources.map(s=>ideas.find(t=>t.id===s.id)).filter(Boolean)
    const purpose=targets[0]?.purpose||''
    const origins=row.sources.map(s=>'<div class="receipt-source"><strong>原选题 · '+esc(s.title)+'</strong></div>').join('')
    const note=purpose==='conv'?'咨询或成交需另行核实':purpose==='long'?'按收藏数对照':'阅读或播放量仅供参考'
    showModal('作品与原选题',heading+(origins||'<p>已关联制作稿，未找到可用的原选题。</p>')+
      '<div class="rd-work"><div><small>'+note+'</small></div><button class="btn" data-work="'+esc(workRowId)+'" data-purpose="'+esc(purpose)+'" aria-expanded="false">24 小时 / 7 天</button>'+
      review+'<div class="rd-compare" role="status" hidden></div></div>'+
      (row.confirmedNext?'<p class="receipt-title">已确认的下一步 · '+esc(row.confirmedNext)+'</p>':'')+
      (row.manual&&row.sources.length===1?'<button class="flow-link" data-unlink-receipt>撤销关联</button>':'<small>已按制作稿自动归档</small>'))
    bindReceiptReviews()
    const unlink=$('modalBody').querySelector('[data-unlink-receipt]')
    if(unlink)unlink.onclick=()=>reviewLink(flow,row.sources[0],row,true,workRowId)
    const compare=$('modalBody').querySelector('button[data-work]')
    compare.onclick=()=>void radarFollow.compare(compare).catch(e=>toast(e.message))
    compare.click()
    return
  }
  const empty=work?'暂无可关联的原创选题，可以直接复盘。':'这条作品暂无可用的发布回执或已有制作稿关联，可以直接复盘。'
  showModal('关联原选题',heading+'<div class="receipt-source"><span>'+(work&&ideas.length?'从已有原创选题中选择，确认后才会关联。':empty)+'</span>'+review+'</div>'+
    (work&&ideas.length?'<input id="receipt-search" type="search" aria-label="搜索原选题" placeholder="搜索选题标题或依据"><div id="receipt-options"></div>':''))
  bindReceiptReviews()
  if(!work||!ideas.length)return
  const input=$('receipt-search'),list=$('receipt-options')
  input.oninput=()=>{
    const q=input.value.trim().toLowerCase()
    list.innerHTML=ideas.filter(t=>(t.title+' '+t.evidence).toLowerCase().includes(q)).map(t=>
      '<button class="receipt-choice" data-choose-topic="'+esc(t.id)+'"><small>'+esc(t.origin)+' · '+t.stage+'</small><strong>'+esc(t.title)+'</strong>'+
      (t.evidence!==t.title?'<span>'+esc(t.evidence.replace(t.title+'\n','').slice(0,120))+'</span>':'')+'</button>'
    ).join('')||'<p>没有匹配的原选题。可以清空搜索，或直接查看复盘。</p>'
  }
  list.onclick=e=>{
    const button=e.target.closest('[data-choose-topic]')
    if(button)reviewLink(flow,ideas.find(t=>t.id===button.dataset.chooseTopic),work,false,workRowId)
  }
  input.oninput();input.focus()
}
function reviewLink(flow,idea,work,unlink,workRowId){
  const modal=$('production-modal')
  showModal(unlink?'撤销这条关联？':'确认关联这条作品？',
    '<p class="receipt-title">选题 · '+esc(idea.title)+'</p><article class="receipt-row"><small>'+esc(receiptLabel(work))+'</small><h3>'+esc(work.title||'无标题作品')+'</h3></article>'+
    '<p>'+(unlink?'只解除这条关联。若没有其他关联作品，选题将回到选题池。':'关联后，选题将移到「制作已发布」，可继续关联其他平台作品。')+'不会改动平台上的作品。</p>'+
    '<p id="receipt-error" role="alert"></p><div class="receipt-tools"><button class="btn" id="receipt-back">返回</button><button class="btn accent" id="receipt-confirm">'+(unlink?'确认撤销':'确认关联')+'</button></div>')
  const submit=$('receipt-confirm'),back=$('receipt-back'),error=$('receipt-error')
  back.onclick=()=>{
    if(workRowId)return showWorkLink(flow,workRowId)
    if(unlink)return renderArchive(flow)
    void withProductionButton(back,()=>choosePublished(idea.id))
  }
  submit.onclick=async()=>{
    if(submit.disabled)return
    submit.disabled=back.disabled=true
    try{
      await loadArchive()
      if(!modal.open||!submit.isConnected)return
      if(!unlink){
        const fresh=flow.linkChoices().find(w=>w.key===work.key)
        if(!fresh||fresh.workRowId!==work.workRowId||fresh.title!==work.title||receiptLabel(fresh)!==receiptLabel(work))throw Error('作品记录已变更，请返回重新选择')
      }
      await flow.changeLink(idea.id,work.key,unlink)
      if(modal.open&&submit.isConnected){
        if(workRowId)showWorkLink(flow,workRowId)
        else renderArchive(flow,idea.id)
      }
      if(screen==='radar')void loadRadar().catch(e=>toast(e.message))
      toast(unlink?'已撤销作品关联':'作品已关联，可继续添加其他平台作品')
    }catch(e){
      error.textContent=e.message
    }finally{submit.disabled=back.disabled=false}
  }
}
