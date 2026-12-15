'use strict'

// 评价、选题池进度和真实作品是三种独立记录。此处只按雷达 ID 和已确认的作品关系汇总。
const radarFollow = (() => {
  const groups = ['待补证据', '可构思', '制作中', '待构思', '已发布']
  const actionLabels = { '待构思':'开始构思', '制作中':'继续构思', '已发布':'查看关联' }
  const target = {
    grow:'核对新增关注，播放量只作参考',
    long:'核对收藏和实际复用情况',
    conv:'核对咨询或成交，不能用播放量推算'
  }
  let items = [], notes = new Map(), rejected = new Map()
  function wanted(c) {
    return c.status==='later' ? (c.feedbackReasons||[]).filter(v=>['要先实测','还缺素材'].includes(v)) : []
  }
  function evidenceGap(c) {
    return wanted(c).filter(v=>!c.evidenceNotes?.[v==='要先实测'?'test':'material']?.trim()).join(' · ')
  }
  function currentStage(c,progress) {
    if(progress?.stage==='已发布')return '已发布'
    if(evidenceGap(c))return '待补证据'
    return progress?.stage || (wanted(c).length?'可构思':'')
  }
  function referenceKeys(c) {
    const keys=[], e=c.evidence
    if(e?.profile && e.video) keys.push(JSON.stringify(['work',e.profile,e.video]))
    if(/^(主推|储备) · .+ · .+/.test(c.node))keys.push(JSON.stringify(['node',c.purpose,c.node]))
    return keys
  }
  function index() {
    const cards = ['grow','long','conv','bench'].flatMap(k=>radar.today[k]).concat(...Object.values(radar.lists))
    items=[];notes=new Map();rejected=new Map()
    for(const c of radar.lists.rejected){
      if(!c.feedbackReasons?.length)continue
      for(const key of referenceKeys(c))if(!rejected.has(key))rejected.set(key,c)
    }
    for(const c of cards) {
      const progress=radar.progress.get(c.id)
      const stage=currentStage(c,progress)
      if(!stage)continue
      items.push({c,stage,works:progress?.publications||[]})
      for(const w of progress?.publications||[]) {
        if(!w.confirmedNext || !w.workRowId)continue
        for(const k of referenceKeys(c)) {
          if(!notes.has(k)||notes.get(k).at<w.at)notes.set(k,w)
        }
      }
    }
  }
  function context(c) {
    const created=c.created?new Date(c.created).toLocaleDateString('zh-CN',{month:'numeric',day:'numeric'})+' 出卡':''
    const reason=evidenceGap(c) || currentStage(c,radar.progress.get(c.id)) || c.selectionReason
    const parts=[c.freshness==='today' && reason==='今日新题'?'':created,reason].filter(Boolean)
    return parts.length?'<p class="rd-origin">'+rEsc(parts.join(' · '))+'</p>':''
  }
  function action(c) {
    const p=radar.progress.get(c.id)
    if(!p)return wanted(c).length && !evidenceGap(c) ? '<button class="primary" data-rd="compose" data-idea="'+rEsc(c.id)+'">开始构思</button>' : ''
    return '<button class="outline" data-rd="'+(p.stage==='已发布'?'archive':'continue')+'" data-idea="'+rEsc(c.id)+'" data-topic="'+rEsc(p.id)+'">'+actionLabels[p.stage]+'</button>'
  }
  function prior(c) {
    if(radar.progress.get(c.id)?.stage==='已发布')return ''
    for(const k of referenceKeys(c)) {
      const w=notes.get(k)
      if(w || c.usedPrior){
        const chosen=c.usedPrior, id=rEsc(chosen?.workRowId || w.workRowId)
        const label=chosen?'本期已采用':(JSON.parse(k)[0]==='work'?'同一原作':'同一课纲节点')+' · 上次确认'
        return '<div class="rd-step"><span><b>'+label+'</b>　'+rEsc(chosen?.text || w.confirmedNext)+'</span>'+
          '<button class="outline" data-rd="review" data-work="'+id+'">看上期复盘</button>'+
          '<button class="outline" data-rd="prior" data-idea="'+rEsc(c.id)+'" data-work="'+(chosen?'':id)+'">'+(chosen?'撤销采用':'这次采用')+'</button></div>'
      }
    }
    return ''
  }
  function next(c,inspected) {
    const p=radar.progress.get(c.id)
    const step=p && (!inspected || p.stage==='待构思') ? '<div class="rd-step"><span>'+rEsc(p.stage==='已发布'?'已关联 '+p.publications.length+' 条作品':c.acceptedAdvice || '已在选题池，可从这里继续')+'</span>'+action(c)+'</div>' : ''
    const previous=referenceKeys(c).map(k=>rejected.get(k)).find(v=>v&&v.id!==c.id)
    const history=previous&&['today','later'].includes(c.status)&&p?.stage!=='已发布'?
      '<div class="rd-step"><span><b>上次没选</b>　《'+rEsc(previous.title)+'》 · '+rEsc(previous.feedbackReasons.join('、'))+'</span>'+
      '<button class="outline" data-rd="locate" data-idea="'+rEsc(previous.id)+'">看当时的题</button></div>':''
    return prior(c)+step+history+(p?.stage==='已发布'?'':notesHTML(c,true))
  }
  function notesHTML(c,withButton) {
    const notes=c.evidenceNotes||{}
    if(!wanted(c).length && !notes.test && !notes.material)return ''
    const lines=[['实测',notes.test],['素材',notes.material]].filter(([,v])=>v).map(([name,text])=>'<p><b>'+name+'</b>　'+rEsc(text)+'</p>').join('')
    return '<div class="rd-notes">'+lines+(withButton?editButton(c):'')+'</div>'
  }
  function editButton(c) {
    const gap=evidenceGap(c)
    return '<button class="'+(gap?'primary':'outline')+'" data-rd="evidence" data-idea="'+rEsc(c.id)+'">'+(gap.includes('实测')?'记下实测':gap?'补素材':'编辑记录')+'</button>'
  }
  function workRow(c,w) {
    const label=[platforms[w.platform]||w.platform,w.accountName,new Date(w.at).toLocaleDateString('zh-CN'),w.visibility?.startsWith('仅')?w.visibility:''].filter(Boolean).join(' · ')
    return '<div class="rd-work"><div><small>'+rEsc(label)+'</small><strong>'+rEsc(w.title || '无标题作品')+'</strong></div>'+
      (w.workRowId?'<div class="rd-follow-buttons"><button class="outline" data-rd="compare" data-purpose="'+rEsc(c.purpose)+'" data-work="'+rEsc(w.workRowId)+'" aria-expanded="false">24 小时 / 7 天</button><button class="outline" data-rd="review" data-work="'+rEsc(w.workRowId)+'">查看复盘</button></div>':'<small>当前未找到对应作品</small>')+
      (w.confirmedNext?'<p><b>已确认的下一步</b>　'+rEsc(w.confirmedNext)+'</p>':'')+
      '<div class="rd-compare" role="status" hidden></div></div>'
  }
  function row({c,stage,works}) {
    const gap=evidenceGap(c)
    const progress=radar.progress.get(c.id)
    const todo=works.length?target[c.purpose]:gap ? [progress?.stage,gap].filter(Boolean).join(' · ') : (c.usedPrior?'':c.acceptedAdvice||c.opportunity?.next||c.quotes[0]?.[0])
    const edit=stage!=='已发布' && (wanted(c).length || c.evidenceNotes?.test || c.evidenceNotes?.material)
    return '<article class="rd-follow-row" data-follow="'+rEsc(c.id)+'"><header><div><small>'+RPUR[c.purpose].s+' · '+rEsc((c.evidence?.by||'选题雷达').replace(/ · (\w+)$/,(_,id)=>' · '+(platforms[id]||id)))+'</small>'+
      '<h3>'+rEsc(c.title)+'</h3>'+(todo?'<p>'+rEsc(todo)+'</p>':'')+'</div><div class="rd-follow-buttons">'+
      (edit?editButton(c):'')+'<button class="outline" data-rd="locate" data-idea="'+rEsc(c.id)+'">'+(stage==='待补证据'?'回看原话':'看原卡')+'</button>'+action(c)+'</div></header>'+
      notesHTML(c,false)+prior(c)+works.map(w=>workRow(c,w)).join('')+'</article>'
  }
  function html() {
    if(!items.length)return '<div class="rd-empty">入选后在这里继续构思、关联作品和查看复盘。选择「稍后」并标记缺素材或待实测的题也会保留在这里。</div>'
    return groups.map(stage=>{
      const rows=items.filter(x=>x.stage===stage)
      if(!rows.length)return ''
      if(stage==='已发布')rows.sort((a,b)=>Math.max(...b.works.map(w=>w.at),0)-Math.max(...a.works.map(w=>w.at),0))
      return '<section class="rd-follow"><h2>'+stage+' <small>'+rows.length+'</small></h2>'+rows.map(row).join('')+'</section>'
    }).join('')
  }
  async function compare(button) {
    const host=button.closest('.rd-work').querySelector('.rd-compare')
    const expanded=button.getAttribute('aria-expanded')==='true'
    button.setAttribute('aria-expanded',String(!expanded))
    host.hidden=expanded
    if(expanded)return
    const {purpose,work}=button.dataset
    const metric=purpose==='long'?'collects':'views'
    const label=metric==='collects'?'收藏':'阅读或播放'
    button.disabled=true
    host.textContent='正在核对历史采样…'
    try{
      const results=[]
      for(const ageHours of [24,168]){
        const report=await api['same-age-review']({ageHours,metric})
        const r=report.rows.find(row=>row.workId===work)
        let message=r?.reason || '没有可核对的采样'
        if(r?.status==='ready'){
          message=label+' '+r.metrics[metric]+'（发布后 '+Number(r.sampleAgeHours.toFixed(1))+' 小时采样）'
          message+=r.baseline?' · 同口径前作《'+r.baseline.title+'》 '+r.baseline.value:' · 暂无可比前作'
        }
        results.push('<p><b>'+(ageHours===24?'24 小时':'7 天')+'</b>　'+rEsc(message)+'</p>')
      }
      host.innerHTML=results.join('')
    }catch(e){host.textContent='读取采样失败，请重试。';throw e}
    finally{button.disabled=false}
  }
  return {index,count:()=>items.length,context,action,next,html,compare,evidenceGap,wanted,currentStage,referenceKeys}
})()
