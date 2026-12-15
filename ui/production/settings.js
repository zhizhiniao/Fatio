'use strict'
async function productionSettingsPanel(){
  const s=await api['production-settings']()
  const labels={profileVisual:'账号主页评价（识图）',positionReview:'定位与栏目评价',discuss:'选题讨论',tags:'博主标签',analyse:'精华与框架拆解',correct:'逐字稿校订',terms:'概念术语',suggest:'节点建议',draft:'生成初稿',rewrite:'单段改写',transition:'原创过渡',review:'运营复盘',copy:'运营发布文案'}
  const options=(value,inherit)=>'<option value="">'+inherit+'</option>'+s.models.map(m=>'<option value="'+esc(m.id)+'" '+(value===m.id?'selected':'')+'>'+esc(m.name+' · '+m.model)+'</option>').join('')
  const route=(key,label,group=false)=>'<label>'+label+'<select data-prod-route="'+key+'">'+options(group?s[key]:s.routes?.[key],group?'沿用当前 AI 服务':'跟随'+(['review','copy'].includes(key)?'运营':'创作')+'默认')+'</select></label>'
  const size=n=>(n/1048576).toFixed(1)+' MB'
  const storage = (action,label) => '<button class="outline" data-prod-storage="'+action+'">'+label+'</button>'
  const counts = backgroundCounts(unreadTaskNotices())
  return `<div class="prod-config">
    <section class="preference-section"><h2>采集管理</h2>
      <label>运行期间定时更新<input type="checkbox" data-prod-pref="auto" ${s.auto?'checked':''}></label>
      <label id="prod-interval" ${s.auto?'':'hidden'}>更新间隔（小时）<input type="number" min="1" max="168" data-prod-pref="hours" value="${Number(s.hours)||24}"></label>
      <div class="prod-setting-line"><span>博主与作品</span><button class="outline" data-prod-creators>管理跟踪博主</button></div>
      <div class="prod-setting-line"><span>后台任务</span><div class="prod-task-links">
        <button data-open-tasks="running">进行中 <b data-task-count="running">${counts.running}</b></button>
        <button data-open-tasks="failed">失败 <b data-task-count="failed">${counts.failed}</b></button>
      </div></div>
    </section>
    <section class="preference-section"><h2>下载与转写</h2>
      <div class="prod-setting-line"><span>下载素材 <small>${size(s.downloadSize)}</small></span>${storage('downloads','管理下载')}</div>
      <div class="prod-setting-line"><span>缓存 <small>${size(s.cacheSize+s.coverSize)}</small></span>${storage('cache','打开缓存')}</div>
      <label>本机转写模型<input data-prod-pref="speechModel" value="${esc(s.speechModel||'small')}"></label>
      <details class="prod-advanced"><summary>高级设置</summary>
        <dl><dt>下载目录</dt><dd>${esc(s.downloads)}</dd><dt>缓存目录</dt><dd>${esc(s.cache)}</dd>
        <dt>缓存占用</dt><dd>临时文件 ${size(s.cacheSize)} · 封面 ${size(s.coverSize)}</dd>
        <dt>转写引擎</dt><dd>faster-whisper</dd><dt>Python 解释器</dt><dd>${esc(s.python||'系统 Python')}</dd></dl>
        <div class="actions">${storage('python','选择 Python 解释器')}${storage('clear','清理制作缓存')}${storage('audio-video','将音频转为视频')}</div>
      </details>
    </section>
    <section class="preference-section"><h2>模型分工</h2>${route('operations','运营默认',true)}${route('production','创作默认',true)}
      ${Object.entries(labels).map(([k,v])=>route(k,v)).join('')}
    </section></div>`
}
document.addEventListener('change',async e=>{
  const el=e.target,k=el.dataset.prodRoute,pref=el.dataset.prodPref,id=el.dataset.prodTrack
  if(!k&&!pref&&!id)return
  try{
    if(k)await api['production-configure'](['production','operations'].includes(k)?{[k]:el.value}:{routes:{[k]:el.value}})
    if(pref){
      if(pref==='auto')$('prod-interval').hidden=!el.checked
      await api['production-configure']({[pref]:el.type==='checkbox'?el.checked:el.value})
    }
    if(id){
      el.disabled=true
      await api['production-profile'](id,{tracked:el.checked})
      await loadBenchmarks()
    }
  }catch(err){toast(err.message);if(id)await loadBenchmarks();else if(screen==='settings')void renderPreferences('production')}
})
document.addEventListener('click',e=>{
  if(e.target.closest('[data-prod-creators]')){benchmarkView='list';void navigate('benchmarks');return}
  const b=e.target.closest('[data-prod-storage],[data-prod-download],[data-prod-analysis]')
  if(b)void withProductionButton(b,async()=>{
    if(b.dataset.prodAnalysis){closeBackgroundPanel();await navigate('shortlist');await (await initProduction()).retryAnalysis(b.dataset.prodAnalysis);return}
    if(b.dataset.prodDownload){await api['production-extract'](b.dataset.profile,b.dataset.prodDownload);return}
    await api['production-storage'](b.dataset.prodStorage)
    if(b.dataset.prodStorage==='clear')productionCovers.clear()
    if(screen==='settings'&&preferenceCategory==='production'&&['clear','python'].includes(b.dataset.prodStorage)){
      await renderPreferences()
      const advanced=document.querySelector('.prod-advanced')
      if(advanced)advanced.open=true
    }
  })
})
function editProductionTags(profile){
  showModal('设置博主标签','<p>'+esc(benchmarkName(profile))+'</p><label>赛道标签（多个用逗号分隔）<input id="prod-tags" value="'+esc(profile.tags)+'"></label><label>与我的选题相关性<select id="prod-relevance"><option value="">未标记</option><option>高</option><option>中</option><option>低</option></select></label><button id="prod-tag-suggest">根据简介及作品建议</button><button class="primary" id="prod-tag-save">保存</button>')
  $('prod-relevance').value=profile.relevance||''
  $('prod-tag-suggest').onclick=e=>withProductionButton(e.target,async()=>{
    const r=await productionAI('tags',{bio:profile.bio,titles:benchmarkData.videos.filter(v=>v.profile===profile.id).slice(0,10).map(v=>v.title)})
    $('prod-tags').value=r.text
  })
  $('prod-tag-save').onclick=e=>withProductionButton(e.target,async()=>{
    await api['production-profile'](profile.id,{tags:$('prod-tags').value,relevance:$('prod-relevance').value})
    $('production-modal').close();await loadBenchmarks()
  })
}
