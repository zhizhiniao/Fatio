'use strict'

// 首页和运营跟进共用同一张选题、同一份发布归档。这里只生成操作入口。
const dailyDesk=(()=>{
  const day=86400000
  let seq=0, state=null, opening='', expanded=false, editing=null
  const byId=id=>state?.cards.find(c=>c.id===id)
  const stamp=j=>Math.max(Number(j.created)||0,Number(j.due)||0)
  const historical=j=>['failed','uncertain','needs_fix','waiting'].includes(j.status)&&Date.now()-stamp(j)>30*day
  function priority(j) {
    if(historical(j))return 5
    if(j.status==='waiting' && j.due<=Date.now())return 0
    if(groups.attention.includes(j.status))return 1
    return j.status==='waiting'?2:3
  }
  function tasks(ids){
    return data.jobs.filter(j=>ids.has(j.accountId)&&(groups.pending.includes(j.status)||groups.attention.includes(j.status)))
      .sort((a,b)=>priority(a)-priority(b)||stamp(a)-stamp(b))
  }
  async function refresh(){
    const turn=++seq
    await flushProduction()
    const [flow,works,later,today,adopted]=await Promise.all([initProduction(),api['production-receipts'](),
      api['radar-candidates']('later'),api['radar-today'](),api['radar-candidates']('adopted')])
    if(turn!==seq||screen!=='home')return
    flow.sync([],works)
    const cards=[...later,...today.grow,...today.long,...today.conv,...today.bench,...adopted]
    await refreshRadarRecords(flow,cards)
    if(turn!==seq||screen!=='home')return
    state={cards,flow,today}
    render()
  }
  function actions(ids){
    const list=[], backlog=[]
    for(const j of tasks(ids)){
      if(priority(j)>1&&!historical(j))continue
      const item={kind:'job',id:j.id,label:j.status==='waiting'?'核对发布':'查看任务',title:j.title||j.body||'未命名稿件',
        hint:[states[j.status],platforms[accountById(j.accountId)?.platform],new Date(stamp(j)).toLocaleDateString('zh-CN')].filter(Boolean).join(' · ')}
      if(historical(j))backlog.push(item)
      else list.push(item)
    }
    if(!state)return {list,backlog}
    const {flow,cards,today}=state
    const progress=flow.radarProgress()
    // 账号筛选不把全局选题或其他账号的内容混进来。
    if(!homePlatform&&!homeAccount){
      const open=cards.map(c=>({c,stage:radarFollow.currentStage(c,progress.get(c.id))})).filter(x=>x.stage&&x.stage!=='已发布')
      for(const {c,stage} of open){
        const gap=radarFollow.evidenceGap(c)
        const kind=gap?'note':stage==='可构思'?'compose':'continue'
        const label=gap?(gap.includes('实测')?'记下实测':'补素材'):stage==='制作中'?'继续构思':'开始构思'
        const hint=gap ? [gap,c.acceptedAdvice||c.opportunity?.next].filter(Boolean).join('　') :
          c.evidenceNotes?.test||c.acceptedAdvice||c.opportunity?.next||stage
        list.push({kind,id:c.id,label,title:c.title,hint})
      }
      for(const t of flow.linkTargets().filter(t=>t.origin==='我的想法'&&t.stage!=='已发布')){
        list.push({kind:'idea',id:t.id,label:'回到选题',title:t.title,hint:t.stage+' · 我的想法'})
      }
    }
    const works=flow.linkChoices().filter(w=>ids.has(w.accountId)&&Date.now()-w.at<=7*day)
    for(const w of works){
      list.push({kind:'work',id:w.workRowId,label:'关联原题',title:w.title||'无标题作品',
        hint:platforms[w.platform]+' · '+new Date(w.at).toLocaleDateString('zh-CN')+' 已同步，尚未关联原题'})
    }
    if(!homePlatform&&!homeAccount){
      for(const c of [...today.grow,...today.long,...today.conv]){
        if(!progress.has(c.id))list.push({kind:'radar',id:c.id,label:'查看选题',title:c.title,hint:c.usedPrior?.text||c.opportunity?.next||c.selectionReason})
      }
    }
    return {list,backlog}
  }
  // 已确认的行动只提示给同一原作或相同内容目的的同一课纲节点。
  function previousAction(top){
    if(!['note','compose','continue','radar'].includes(top.kind))return ''
    const card=byId(top.id)
    if(!card)return ''
    const progress=state.flow.radarProgress()
    const matches=state.cards.filter(c=>c.id!==card.id&&progress.get(c.id)?.publications.length)
    let next=card.usedPrior
    for(const key of radarFollow.referenceKeys(card)){
      if(next)break
      const [work]=matches.filter(c=>radarFollow.referenceKeys(c).includes(key))
        .flatMap(c=>progress.get(c.id).publications)
        .filter(w=>w.confirmedNext&&w.workRowId).sort((a,b)=>b.at-a.at)
      if(work)next={workRowId:work.workRowId,text:work.confirmedNext}
    }
    if(!next)return ''
    return '<div class="day-prior"><span><b>'+(card.usedPrior?'本期已采用':'上次确认')+'</b>　'+escape(next.text)+
      '</span><button class="outline" data-daily="prior" data-key="'+escape(card.id)+'" data-source="'+
      (card.usedPrior?'':escape(next.workRowId))+'">'+(card.usedPrior?'撤销采用':'这次采用')+'</button></div>'
  }
  function render(){
    const host=$('today-action')
    if(!host||screen!=='home')return
    const ids=new Set(homeAccounts().map(a=>a.id))
    const {list,backlog}=actions(ids), top=list[0]
    const trial=location.hash==='#daily-trial'
    const action=(a,primary=false)=>'<button class="'+(primary?'primary':'outline')+'" data-daily="'+a.kind+'" data-key="'+escape(a.id)+'">'+escape(a.label)+'</button>'
    const row=a=>'<div class="day-row"><div><strong>'+escape(a.title)+'</strong><small>'+escape(a.hint)+'</small></div>'+action(a)+'</div>'
    const extra=list.slice(1)
    const historicalRows=backlog.length?'<details class="day-history"><summary>历史待核对 · '+backlog.length+'</summary>'+backlog.map(row).join('')+'</details>':''
    host.innerHTML=(location.hash==='#personal-trial'?'<div class="day-demo">真实数据副本 · 仅本地保存，已暂停同步与发布</div>':trial?'<div class="day-demo">本地试用 · 示例数据</div>':'')+
      (top?'<section class="day-focus"><div class="day-main"><div><strong class="day-kicker">'+
      ({job:'优先处理',note:'接着上次',work:'发布之后',radar:'今日选题',idea:'继续创作',compose:'资料已补齐',continue:'继续创作'})[top.kind]+
      '</strong><h2>'+escape(top.title)+'</h2><p>'+escape(top.hint)+'</p></div><div class="day-cta">'+action(top,true)+
      (extra.length?'<button class="outline" data-daily="more" aria-expanded="'+expanded+'">'+(expanded?'收起':'其他事项 · '+extra.length)+'</button>':'')+
      '</div></div>'+previousAction(top)+(expanded?'<div class="day-list">'+extra.map(row).join('')+'</div>':'')+'</section>':'')+historicalRows
  }
  function afterRadarLoad(){
    if(!opening||screen!=='radar')return
    const c=radarFind(opening)
    opening=''
    if(c)radarOpportunity.locate(c)
  }
  async function compose(c){
    if(!c||radarFollow.evidenceGap(c))throw Error('请先核对缺少的材料')
    await radarPoolSelection(c,true)
    await openShortlistIdea(c.id)
  }
  function edit(c){
    if(!c)throw Error('选题已更新，请刷新后重试')
    const form=$('evidence-form'), modal=$('evidence-editor')
    const source=screen==='home'?state.cards:[...Object.values(radar.lists),radar.today.grow,radar.today.long,radar.today.conv,radar.today.bench].flat()
    const keys=new Set(radarFollow.referenceKeys(c))
    const related=source.filter(v=>v.id!==c.id&&(v.evidenceNotes?.test||v.evidenceNotes?.material)&&
      radarFollow.referenceKeys(v).some(k=>keys.has(k))).slice(0,3)
    editing=c
    $('evidence-heading').textContent=c.title
    $('evidence-quote').textContent=c.quotes?.[0]?.[0]?'“'+c.quotes[0][0]+'”':''
    $('evidence-status').textContent=radarFollow.evidenceGap(c)||'保留原题与观众原话'
    for(const key of ['test','material'])form.elements[key].value=c.evidenceNotes?.[key]||''
    $('evidence-related').innerHTML=related.length?'<details><summary>相关选题里的记录 · '+related.length+'</summary>'+
      related.map((v,i)=>'<div><strong>'+escape(v.title)+'</strong><p>'+escape([v.evidenceNotes.test,v.evidenceNotes.material].filter(Boolean).join(' · '))+'</p><button type="button" class="outline" data-reference="'+i+'">引用到素材</button></div>').join('')+'</details>':''
    $('evidence-related').onclick=e=>{
      const button=e.target.closest('[data-reference]')
      if(!button)return
      const v=related[Number(button.dataset.reference)],input=form.elements.material
      const ref=[input.value,'《'+v.title+'》',v.evidenceNotes.test,v.evidenceNotes.material].filter(Boolean).join('\n')
      if(ref.length>input.maxLength){$('evidence-status').textContent='引用过长，请选取需要的部分';return}
      input.value=ref;button.disabled=true
    }
    modal.showModal()
    form.elements[radarFollow.evidenceGap(c)==='还缺素材'?'material':'test'].focus()
  }
  const form=document.getElementById('evidence-form')
  form.querySelector('[data-ev-close]').onclick=()=>document.getElementById('evidence-editor').close()
  form.onsubmit=async e=>{
    e.preventDefault()
    const c=editing, submit=form.querySelector('[type=submit]'),dialog=$('evidence-editor')
    if(!c||submit.disabled)return
    const patch={}
    for(const k of ['test','material']){
      const value=form.elements[k].value.trim()
      if(value!==(c.evidenceNotes?.[k]||''))patch[k]=value
    }
    if(!Object.keys(patch).length){$('evidence-status').textContent='请填写实测结果或素材';return}
    const controls=[...form.elements]
    controls.forEach(el=>el.disabled=true)
    dialog.oncancel=e=>e.preventDefault()
    let saved=false
    try{
      c.evidenceNotes=await api['radar-evidence'](c.id,patch)
      saved=true
      await syncRadarRecord(c)
      if(screen==='home')await refresh()
      else await loadRadar()
      dialog.close()
      const gap=radarFollow.evidenceGap(c)
      toast(gap?'记录已保存 · '+gap:'记录已保存，可以开始构思')
    }catch(err){
      $('evidence-status').textContent=(saved?'原卡已保存，请刷新后核对选题池。':'')+err.message
    }finally{
      controls.forEach(el=>el.disabled=false)
      dialog.oncancel=null
    }
  }
  document.getElementById('today-action').addEventListener('click',async e=>{
    const b=e.target.closest('[data-daily]')
    if(!b||b.disabled)return
    const {daily,key}=b.dataset
    b.disabled=true
    try{
      if(daily==='more'){expanded=!expanded;render()}
      if(daily==='note')edit(byId(key))
      if(daily==='prior'){
        const c=byId(key)
        c.usedPrior=await api['radar-use-prior'](key,b.dataset.source)
        await syncRadarRecord(c)
        await refresh()
      }
      if(daily==='job')details(key)
      if(daily==='work')await linkFromWork(key)
      if(daily==='radar'){opening=key;radar.tab='today';await navigate('radar')}
      if(daily==='continue')await openShortlistIdea(key)
      if(daily==='compose')await compose(byId(key))
      if(daily==='idea')await openShortlistIdea(key,true)
    }catch(err){opening='';toast(err.message)}
    finally{b.disabled=false}
  })
  document.getElementById('production-modal').addEventListener('close',()=>{
    if(screen==='home')void refresh().catch(e=>toast(e.message))
    if(screen==='radar')void loadRadar().catch(e=>toast(e.message))
  })
  return {edit,compose,render,refresh,tasks,historical,afterRadarLoad}
})()
