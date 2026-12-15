'use strict'
;(() => {
  const e=s=>esc(String(s??''))
  const uid=()=>crypto.randomUUID()
  const jobs=new Set()
  let tail=Promise.resolve()
  const icon=name=>'<i aria-hidden="true" data-icon="'+name+'"></i>'
  const btn=(action,title,ico='')=>'<button type="button" class="btn" data-ms="'+action+'">'+(ico?icon(ico):'')+title+'</button>'
  function create({t,form,book,refs,save,refresh,valid,formDialog}){
    form.materials??=[];form.referenceMaterials??={}
    materialGroups.migrateAdoptions(form,book)
    for(const ref of refs){
      const text=ref.analysis?.passages?.map(p=>p.text).join('\n')||ref.text||''
      const d=form.referenceMaterials[ref.id]??={id:ref.id,role:'document',kind:'text',title:ref.title}
      if(d.text!==text){d.text=text;delete d.analysis;delete d.diagram}
    }
    const all=()=>[...form.materials,...refs.filter(r=>form.refs?.includes(r.id)).map(r=>form.referenceMaterials[r.id])]
    const grouped=()=>materialGroups.groups(all())
    const selected=()=>all().find(d=>d.id===form.materialId)||all()[0]
    const group=d=>d&&grouped().find(g=>g.docs.includes(d))
    const artwork=()=>form.documentView?group(selected())?.primary:null
    const originalTarget=()=>{
      const n=book.nodes.find(n=>n.id===book.active)
      return n?.src?.citation?book.nodes.find(v=>v.id===n.parent):n?.src&&!n.src.group?n:null
    }
    const status=msg=>{if(valid())toast(msg)}
    const redraw=()=>{save();if(valid())refresh();else document.querySelector('.of-desk')?.onMaterialUpdate?.(t.id)}
    const key=d=>t.id+'/'+d.id
    function queue(d){
      if(!d||(d.analysis&&!d.analysis.manual&&materialGroups.outlineOf(d).length)||jobs.has(key(d)))return
      jobs.add(key(d));delete d.error
      tail=tail.then(async()=>{
        try{
          if(group(d)?.primary!==d)return
          if(d.analysis&&!d.analysis.manual){
            const input=d.analysis.sections.filter(s=>!s.manual).map(s=>({id:s.id,title:s.title,summary:s.summary||s.points.map(p=>p.title).join('、')}))
            const outline=await api['framework-outline'](input)
            if(group(d)?.primary===d){d.analysis.outline=outline;delete d.diagram}
            return
          }
          const result=await api['framework-organize']({title:d.title,text:d.text??d.lines?.join('\n')??'',kind:d.kind||'text',filename:d.filename})
          if(group(d)?.primary!==d)return
          const manual=d.analysis?.sections.filter(s=>s.manual)||[]
          d.analysis=result.analysis;d.analysis.sections.push(...manual);delete d.diagram
          if(result.text&&!d.text)d.text=result.text
        }catch(err){if(group(d)?.primary===d)d.error=err.message}
        finally{jobs.delete(key(d));if(group(d)?.primary===d)redraw()}
      })
    }
    function ingest(docs,errors=[]){
      const incoming=materialGroups.ingest(form,docs)
      if(incoming.length){
        const groups=[...new Set(incoming.map(d=>group(d).id))].map(id=>grouped().find(g=>g.id===id))
        const first=groups[0]
        form.materialId=first.primary.id;form.documentView=first.id;form.materialTab='analysis'
        form.materialBeat='';if(form.materialBoard)delete form.materialBoard.pose
        for(const g of groups)queue(g.primary)
        redraw()
      }
      if(errors.length)status(errors.join('；'))
      else if(docs.length&&!incoming.length)status('这些资料已在本选题中')
    }
    async function pick(files){
      try{const r=files?await api.frameworkDrop(files):await api['framework-pick']();ingest(r.docs,r.errors)}
      catch(err){status(err.message)}
    }
    function paste(){
      formDialog('粘贴文案','<label>资料标题<input name="name" required maxlength="200"></label><label>文案原文<textarea name="body" rows="9" required></textarea></label>','导入并用 AI 整理',f=>{
        const title=f.get('name').trim(),text=f.get('body').trim()
        if(!title||!text)return false
        ingest([{id:uid(),title,text,kind:'text',ext:'文案'}])
      })
    }
    function source(d,p){
      return {citation:true,topicId:d.id,pointId:p.id,title:d.title,by:'资料引用',platform:d.ext||'文档',line:p.quote||'',ps:p.quote?[0]:[],paragraphs:p.quote?[{i:0,text:p.quote}]:[]}
    }
    function attach(d,p,target){
      if(!target)return false
      const exists=book.nodes.some(n=>n.parent===target.id&&n.src?.topicId===d.id&&n.src?.pointId===p.id)
      if(!exists)book.nodes.push({id:uid(),parent:target.id,label:p.title,angle:p.text,src:source(d,p)})
      return !exists
    }
    function useTree(){
      const d=artwork()
      if(!d?.analysis)return
      let first
      const outline=materialGroups.outlineOf(d)
      if(!outline.length)return
      const container=materialGroups.adoptionGroup(book,d)
      for(const section of outline){
        let n=book.nodes.find(n=>n.importSection===section.id&&n.importDoc===d.id)
        if(!n){
          const id=uid();n={id,parent:container.id,label:section.title,angle:section.summary||'',src:{ownId:id,topicId:d.id,by:'资料大纲',title:d.title,platform:d.ext||'文档',ps:[]},importDoc:d.id,importSection:section.id};book.nodes.push(n)
        }
        first??=n
      }
      book.active=first?.id||'document';book.reveal=true;form.documentView='';redraw()
    }
    function deleteDocument(d){
      if(!d)return
      const formerGroup=group(d)
      const count=materialGroups.removedNodeIds(book,d.id).size
      formDialog('删除资料','<p>从本选题删除「'+e(d.title)+'」及其资料画布节点。'+(count?'我的文案框架中也会移除 '+count+' 个关联节点。':'')+'已保存的稿件版本和磁盘原文件会保留。</p>','删除资料',()=>{
        materialGroups.removeSourceNodes(book,d.id)
        form.materials=form.materials.filter(v=>v.id!==d.id)
        delete form.referenceMaterials[d.id]
        form.refs=(form.refs||[]).filter(id=>id!==d.id)
        if(form.materialBoard){delete form.materialBoard.positions[d.id];delete form.materialBoard.folds[d.id];delete form.materialBoard.pose}
        const survivor=grouped().find(g=>g.id===formerGroup.id)?.primary
        if(survivor&&!survivor.analysis&&d===formerGroup.primary)survivor.deferAnalysis=true
        const next=survivor||all()[0]
        if(form.materialId===d.id||!all().some(v=>v.id===form.materialId))form.materialId=next?.id||''
        form.materialBeat=''
        if(form.documentView)form.documentView=group(selected())?.id||''
      })
    }
    function manage(d){
      const gg=group(d)
      formDialog('资料归属','<label>这份文件的用途<select name="role">'+Object.entries(materialGroups.roles).map(([k,v])=>'<option value="'+k+'" '+(k===(d.role||'document')?'selected':'')+'>'+v+'</option>').join('')+'</select></label><label>对应作品<select name="family"><option value="">单独成图</option>'+grouped().map(g=>'<option value="'+e(g.id)+'" '+(g.id===gg.id?'selected':'')+'>'+e(g.name)+'</option>').join('')+'</select></label>','应用',f=>{
        const old=gg.id;d.role=f.get('role');d.groupId=f.get('family')||'file:'+d.id
        const next=group(d)
        form.documentView=next.id;form.materialId=d.id
        for(const g of grouped().filter(g=>g.id===old||g.id===next.id))queue(g.primary)
        redraw()
      })
    }
    function editPoint(d,point){
      formDialog(point?'编辑要点':'手动记要点','<label>要点标题<input name="title" maxlength="160" required value="'+e(point?.title)+'"></label><label>要点内容<textarea name="text" rows="4" required>'+e(point?.text)+'</textarea></label>','保存要点',f=>{
        const title=f.get('title').trim(),text=f.get('text').trim()
        if(!title||!text)return false
        if(point)Object.assign(point,{title,text,edited:true})
        else{
          const a=d.analysis??={title:d.title,model:'手动整理',sections:[],at:Date.now(),manual:true}
          let section=a.sections.find(s=>s.manual)
          if(!section){section={id:uid(),title:'我的补充',manual:true,points:[]};a.sections.push(section)}
          section.points.push({id:uid(),title,text,quote:'',edited:true})
        }
        delete d.diagram;redraw()
      })
    }
    function html(){
      const docs=all(),d=selected(),g=group(d),primary=g?.primary
      const sourceTab=form.materialTab==='raw'
      let body=''
      if(d){
        const text=d.text??d.lines?.join('\n')??''
        const tag=d.kind==='image'?'img':d.kind==='audio'?'audio':d.kind==='video'?'video':null
        const src=d.filename?'studio-media://material/'+encodeURIComponent(d.filename):''
        if(sourceTab)body=(tag&&src?'<'+tag+' class="ms-media" '+(tag==='img'?'alt="导入的图片"':'controls')+' src="'+e(src)+'">'+(tag==='img'?'':'</'+tag+'>'):'')+'<pre class="ms-raw">'+e(text||(!tag?'暂无原文':''))+'</pre>'
        else{
          if(d!==primary)body+='<p class="ms-note">同一作品以「'+e(primary.title)+'」生成框架。</p>'
          if(primary.analysis){
            const target=originalTarget(),a=primary.analysis
            body+='<div class="ms-by"><span>'+e(a.manual?'手动整理':'AI 整理 · '+a.model)+'</span>'+btn('docgraph','在画布中查看')+'</div><label class="ms-target">加入段落<select data-ms-target><option value="">选择我的正文段落</option>'+remixCanvas.walk(book).filter(({n})=>!n.src.group&&!n.src.citation).map(({n,number})=>'<option value="'+e(n.id)+'" '+(target?.id===n.id?'selected':'')+'>'+e(number+' '+n.label)+'</option>').join('')+'</select></label>'
            const outline=materialGroups.outlineOf(primary)
            if(!outline.length&&!a.manual)body+='<p class="ms-note">'+(primary.error?e(primary.error):'AI 正在合并旧资料的大纲…')+'</p>'+(!jobs.has(key(primary))?btn('analyze','提炼大纲'):'')
            const beats=[...outline,...a.sections.filter(s=>s.manual).map(s=>({id:s.id,title:s.title,sectionIds:[s.id]}))]
            body+=beats.map(beat=>{
              const points=a.sections.filter(s=>beat.sectionIds.includes(s.id)).flatMap(s=>s.points)
              const open=form.materialBeat===beat.id
              return '<details class="ms-points" data-outline="'+e(beat.id)+'" '+(open?'open':'')+'><summary>'+e(beat.title)+'<small>'+points.length+' 条要点</small></summary>'+(beat.summary?'<p class="ms-intent">'+e(beat.summary)+'</p>':'')+points.map(p=>{
              const used=target&&book.nodes.some(n=>n.parent===target.id&&n.src?.topicId===primary.id&&n.src.pointId===p.id)
              return '<article data-point="'+e(p.id)+'"><button class="ms-edit" data-ms="editpoint" aria-label="编辑要点">编辑</button><b>'+e(p.title)+'</b><p>'+e(p.text)+'</p>'+(p.quote?'<details><summary>原文依据</summary><blockquote>'+e(p.quote)+'</blockquote></details>':'')+'<button type="button" class="btn" data-attach="'+e(p.id)+'" '+(!target||used?'disabled':'')+'>'+ (used?'✓ 已加入本段':'＋ 加入本段')+'</button></article>'
            }).join('')+'</details>'}).join('')
            body+=btn('newpoint','＋ 手动记要点')+(a.manual?(jobs.has(key(primary))?'　AI 整理中…':btn('analyze','AI 分析整理')):'')
            if(primary.error)body+='<p class="ms-note">'+e(primary.error)+'</p>'
          }else body+='<p class="ms-note" role="status">'+e(jobs.has(key(primary))?'AI 正在分析并搭建文档框架…':primary.error||'可根据这份资料整理要点并生成框架。')+'</p>'+(!jobs.has(key(primary))?btn('analyze',primary.error?'重新分析':'AI 分析整理')+btn('newpoint','手动记要点'):'')
        }
      }
      return '<header class="ms-head"><h3>'+icon('layers-2')+' 素材与文案</h3><small>'+docs.length+' 份</small>'+btn('close','收起')+'</header><div class="ms-scroll"><div class="ms-intake">'+btn('pick','导入文件','upload')+btn('paste','粘贴文案','file-input')+'</div>'+
      (!docs.length?'<p class="ms-note">导入资料后，AI 会提炼大纲，每份独立文档在画布上单独成组。</p>':docs.map(v=>'<div class="ms-file"><button class="ms-doc" type="button" data-doc="'+e(v.id)+'" aria-pressed="'+(v===d)+'">'+icon('file-text')+'<span><b>'+e(v.title)+'</b><small>'+e(materialGroups.roles[v.role]||'关联参考')+' · '+e(v.ext?.toUpperCase()||v.platform||'资料')+'</small></span></button><button type="button" class="ms-delete" data-delete-doc="'+e(v.id)+'" aria-label="删除资料 '+e(v.title)+'" title="删除资料">'+icon('trash-2')+'</button></div>').join(''))+
      (d?'<div class="ms-reader"><div class="ms-tabs"><button data-ms="analysis" aria-pressed="'+!sourceTab+'">分析整理</button><button data-ms="raw" aria-pressed="'+sourceTab+'">原文 / 素材</button><button data-ms="manage">资料归属</button></div>'+body+'</div>':'')+'</div>'
    }
    function bind(el){
      el.innerHTML=html()
      el.onclick=evt=>{
        const heading=evt.target.closest('.ms-points>summary')
        if(heading){
          evt.preventDefault()
          const details=heading.parentElement
          form.materialBeat=details.open?'':details.dataset.outline
          for(const section of el.querySelectorAll('.ms-points'))section.open=section.dataset.outline===form.materialBeat
          save();return
        }
        const b=evt.target.closest('button');if(!b)return
        const d=selected(),g=group(d)
        if(b.dataset.deleteDoc){deleteDocument(all().find(v=>v.id===b.dataset.deleteDoc));return}
        if(b.dataset.doc){choose(b.dataset.doc,'',Boolean(form.documentView));return}
        if(b.dataset.attach){
          const p=g.primary.analysis.sections.flatMap(s=>s.points).find(p=>p.id===b.dataset.attach)
          if(p&&attach(g.primary,p,originalTarget())){form.documentView='';redraw();status('要点已加入所选段落')}
          return
        }
        switch(b.dataset.ms){
          case 'pick':void pick();break
          case 'paste':paste();break
          case 'manage':manage(d);break
          case 'newpoint':editPoint(g.primary);break
          case 'editpoint':editPoint(g.primary,g.primary.analysis.sections.flatMap(s=>s.points).find(p=>p.id===b.closest('[data-point]').dataset.point));break
          case 'analysis':case 'raw':form.materialTab=b.dataset.ms;redraw();break
          case 'analyze':form.documentView=g.id;queue(g.primary);redraw();break
          case 'docgraph':choose(g.primary.id);break
          case 'close':el.classList.remove('ms-open');break
        }
      }
      el.onchange=evt=>{if(evt.target.hasAttribute('data-ms-target')){book.active=evt.target.value||'document';redraw()}}
      el.ondragover=evt=>{evt.preventDefault();el.classList.add('ms-drop')}
      el.ondragleave=evt=>{if(!el.contains(evt.relatedTarget))el.classList.remove('ms-drop')}
      el.ondrop=evt=>{evt.preventDefault();el.classList.remove('ms-drop');void pick([...evt.dataTransfer.files])}
    }
    function choose(id,beat='',showBoard=true){
      const doc=all().find(d=>d.id===id)
      if(!doc)return
      form.materialId=id;form.materialBeat=beat;form.materialTab='analysis'
      if(showBoard){form.documentView=group(doc).id;if(form.materialBoard)form.materialBoard.reveal=true}
      redraw()
      if(beat){
        if(matchMedia('(max-width:900px)').matches)document.querySelector('.of-desk .ms-panel')?.classList.add('ms-open')
        document.querySelector('.ms-points[data-outline="'+CSS.escape(beat)+'"]')?.scrollIntoView({block:'nearest'})
      }
    }
    function resume(){
      for(const g of grouped()){
        const d=g.primary
        if(!d.error&&((d.analysis&&!d.analysis.manual&&!materialGroups.outlineOf(d).length)||(!d.analysis&&form.materials.includes(d)&&!d.deferAnalysis)))queue(d)
      }
    }
    return {bind,artwork,useTree,grouped,choose,resume,selectGraph(id){if(!id){form.documentView='';redraw()}else choose(id==='all'?(selected()||all()[0]).id:grouped().find(g=>g.id===id).primary.id)},
      locate(src){const d=all().find(v=>v.id===src.topicId);if(!d)return;const section=d.analysis?.sections.find(s=>s.points.some(p=>p.id===src.pointId));form.materialBeat=materialGroups.outlineOf(d).find(b=>b.sectionIds.includes(section?.id))?.id||'';form.materialId=d.id;form.materialTab=group(d).primary===d?'analysis':'raw';redraw();if(src.pointId)document.querySelector('.ms-reader [data-point="'+CSS.escape(src.pointId)+'"]')?.scrollIntoView({block:'nearest'})}}
  }
  window.materialShelf={create}
})()
