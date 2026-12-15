'use strict'
;(() => {
  const rootId = 'document'
  const uid = () => crypto.randomUUID()
  const escape = value => esc(String(value ?? ''))

  function own(label, angle) {
    const id = uid()
    return {id, parent:rootId, label, angle, src:{ownId:id}}
  }

  function prepare(t, form) {
    if (form.frame) return form.frame
    const nodes = [{id:rootId, parent:null, label:t.title, angle:'', src:null}]
    if (form.outline?.trim()) nodes.push(own('已有文案提纲',form.outline))
    else {
      if (form.question?.trim()) nodes.push(own('开场提问',form.question))
      if (form.example?.trim()) nodes.push(own('案例演示',form.example))
    }
    return form.frame = {nodes,active:nodes[0].id,tool:'select'}
  }

  function ancestors(book, id) {
    const path = []
    for (let n=book.nodes.find(v=>v.id===id); n && !path.includes(n.id); n=book.nodes.find(v=>v.id===n.parent)) path.push(n.id)
    return path
  }

  function moveTo(book, node, parent) {
    const before = node.parent+'>'+node.id, after = parent+'>'+node.id
    for (const table of [book.edgeNotes,book.edgeStyles]) if (table && Object.hasOwn(table,before)) {
      table[after]=table[before]; delete table[before]
    }
    node.parent=parent; delete node.x; delete node.y
  }

  function grouped(book, members, label) {
    const paths = members.map(n=>ancestors(book,n.parent))
    const parent = paths[0].find(id=>paths.every(p=>p.includes(id))) || rootId
    const id = uid(), group = {id,parent,label,angle:'',src:{group:id,originalGroup:true,by:'我',title:label}}
    const targets = new Set(members.map(n=>n.id))
    const at = book.nodes.findIndex(n=>n.parent===parent && members.some(m=>ancestors(book,m.id).includes(n.id)))
    book.nodes.splice(at<0?book.nodes.length:at,0,group)
    for (const n of members) if (!ancestors(book,n.parent).some(p=>targets.has(p))) moveTo(book,n,id)
    book.active=id
  }

  function frameworkUnits(book) {
    const direct = new Map(remixCanvas.units(book).map(n=>[n.nodeId,n]))
    const rows = remixCanvas.walk(book), merged = new Set(rows.filter(({n})=>n.joined).map(({n})=>n.id))
    const units = []
    for(const {n} of rows){
      if(n.src.citation || n.src.group)continue
      const unit=direct.get(n.id)
      unit.citations=book.nodes.filter(v=>v.parent===n.id&&v.src?.citation).map(v=>({label:v.label,text:v.angle,source:structuredClone(v.src)}))
    }
    for (const {n,number} of rows) {
      if (n.src.citation || ancestors(book,n.parent).some(id=>merged.has(id))) continue
      if (!n.src.group) { units.push(direct.get(n.id)); continue }
      if (!n.joined) continue
      const parts = rows.filter(({n:child})=>!child.src.group && !child.src.citation && ancestors(book,child.parent).includes(n.id)).map(({n})=>direct.get(n.id))
      units.push({id:n.id,nodeId:n.id,parent:n.parent,number,label:n.label,angle:n.angle||n.label,original:true,source:{ownId:n.id},joinedParts:parts,citations:parts.flatMap(p=>p.citations||[])})
    }
    return units
  }

  function manuscript(data,t,form,book,topic) {
    const units = frameworkUnits(book)
    if (!units.length) return null
    const signature = JSON.stringify([t.title,units.map(u=>[u.nodeId,u.parent,u.number,u.label,u.angle,u.relation,u.joinedParts?.map(p=>p.nodeId),...(u.citations?.length?[u.citations]:[])])])
    const previous = data.drafts.find(d=>d.originalTopic===t.id)
    if (previous?.originalSignature===signature) { data.active=previous.id; return previous }
    const oldRows = new Map(previous?.paragraphs?.map(p=>[p.nodeId,p]) || [])
    const paragraphs = units.map((u,i)=>{
      const prior=oldRows.get(u.nodeId), base=[u.angle||u.label,...(u.citations||[]).map(c=>c.text)].join('\n')
      const text=prior && prior.text!==prior.baseText ? prior.text : base
      return {id:uid(),nodeId:u.nodeId,unit:i,text,baseText:base,angle:base,after:i===units.length-1?'':'\n\n'}
    })
    const draft={id:uid(),originalTopic:t.id,originalSignature:signature,title:previous?.title||t.title,angle:form.question||t.title,
      refs:[t.id,...(form.refs||[]).filter(id=>topic(id))],topicIds:[t.id],chosenNodes:units,frameworkTree:structuredClone(book.nodes),
      paragraphs,body:paragraphWriter.join(paragraphs),outline:paragraphWriter.outline(units,topic)}
    data.drafts.unshift(draft);data.active=draft.id
    return draft
  }

  function mount({host,t,form,refs,save,write}) {
    const fresh=!form.frame, book=prepare(t,form)
    if(fresh)save()
    let picked=new Set(),desk,wideShelf=false
    const valid=()=>Boolean(desk?.isConnected)
    const shelf=materialShelf.create({t,form,book,refs,save,refresh:render,valid,formDialog})
    function add(node) {
      const active=book.nodes.find(n=>n.id===book.active)
      node.parent=active?.src?.group?active.id:active?.parent||rootId
      book.nodes.push(node);book.active=node.id;book.reveal=true
    }
    function changed() { save(); render() }
    function formDialog(title, fields, submit, handle) {
      showModal(title,'<form class="of-form">'+fields+'<div class="own-actions"><button type="submit" class="btn accent">'+submit+'</button></div></form>')
      const f=$('modalBody').querySelector('form')
      f.onsubmit=e=>{e.preventDefault();if(handle(new FormData(f))===false)return;$('production-modal').close();changed()}
      f.querySelector('input:not([type=checkbox]),textarea')?.focus()
    }
    function editNode(n) {
      const creating=!n
      formDialog(creating?'加入原创段':'编辑节点','<label>节点标题<input name="label" maxlength="160" required value="'+escape(n?.label)+'"></label><label>这一段怎么讲<textarea name="angle" rows="4">'+escape(n?.angle)+'</textarea></label>',creating?'加入画布':'保存',f=>{
        const label=f.get('label').trim()
        if(!label)return false
        if(creating)add(own(label,f.get('angle')));else {n.label=label;n.angle=f.get('angle')}
      })
    }

    function chooseGroup() {
      const rows=remixCanvas.walk(book).filter(({n})=>!n.src.citation)
      formDialog('将观点编为一组','<label>组名<input name="label" maxlength="160" required></label><fieldset><legend>选择节点</legend>'+rows.map(({n,number})=>'<label class="of-check"><input type="checkbox" name="members" value="'+escape(n.id)+'" '+(picked.has(n.id)?'checked':'')+'>'+escape(number+' '+n.label)+'</label>').join('')+'</fieldset>','加入画布',f=>{
        const ids=new Set(f.getAll('members')),members=rows.map(r=>r.n).filter(n=>ids.has(n.id)),label=f.get('label').trim()
        if(!members.length||!label){toast('请填写组名并选择至少一个节点');return false}
        grouped(book,members,label)
      })
    }
    function render() {
      const oldShelf=desk?.querySelector('.ms-scroll'), scroll=oldShelf?.scrollTop||0
      wideShelf=desk?.querySelector('.ms-panel')?.classList.contains('ms-open')??wideShelf
      picked=new Set()
      const rows=remixCanvas.walk(book),units=frameworkUnits(book),doc=shelf.artwork()
      const selectGraphs=shelf.grouped()
      const graphPicker=selectGraphs.length?'<div class="mb-tabs"><button data-of="mine" aria-pressed="'+!doc+'">我的文案框架</button><button data-of="documents" aria-pressed="'+Boolean(doc)+'">资料画布 · '+selectGraphs.length+' 组</button></div>':''
      host.innerHTML='<section class="of-desk" aria-label="原创选题框架"><header class="of-top"><div><small>文案构思　/　原创选题</small><h2>'+escape(t.title)+'</h2></div><button class="btn" data-edit-idea="'+escape(t.id)+'">‹ 选题池</button></header>'+
        '<div class="of-work"><section class="of-board"><div class="of-tools"><h3><i data-icon="layers-2"></i> '+(doc?'文档大纲':'我的文案框架')+'</h3><span class="of-line"></span><div class="of-controls">'+
        (doc?'':'<button class="btn" data-of="own">＋ 原创段</button><button class="btn" data-of="group">分组</button><button class="btn" data-of="view">'+(form.listView?'切换画布':'成稿顺序')+'</button>')+
        '<button class="btn of-mobile" data-of="materials">资料</button></div></div>'+
        (graphPicker?'<div class="of-switch">'+graphPicker+'</div>':'')+'<div class="of-stage"></div><footer><span>'+ (doc?'当前文档 · '+escape(doc.work||doc.title):units.length+' 个正文段落 · '+book.nodes.filter(n=>n.src?.citation).length+' 条资料引用')+'</span>'+
        (doc?'<button class="btn accent" data-of="adopt" '+(!materialGroups.outlineOf(doc).length?'disabled':'')+'>采用这组大纲</button>':'<button data-of="write" class="btn accent" '+(!units.length?'disabled':'')+'>进入写文案 →</button>')+'</footer></section><aside class="ms-panel '+(wideShelf?'ms-open':'')+'" aria-label="素材与文案"></aside></div></section>'
      desk=host.querySelector('.of-desk')
      desk.onMaterialUpdate=id=>{if(id===t.id)render()}
      const stage=desk.querySelector('.of-stage'),panel=desk.querySelector('.ms-panel')
      shelf.bind(panel);panel.querySelector('.ms-scroll').scrollTop=scroll
      if(doc){
        materialBoard.mount(stage,{form,groups:selectGraphs,selected:selectGraphs.find(g=>g.primary===doc).id,choose:shelf.choose,save,refresh:render})
      }else{
        book.tool='pan'
        remixCanvas.attach(stage,book,{list:Boolean(form.listView),save,refresh:changed,structureOnly:true,workbench:true,onPick:id=>{
          const src=book.nodes.find(n=>n.id===id)?.src;if(src?.citation)shelf.locate(src)
        },onSelection:ids=>{picked=new Set(ids)}})
        const current=book.nodes.find(v=>v.id===book.active)||book.nodes[0]
        if(current.src){
          const detail=stage.querySelector('.rm-detail')
          detail.insertAdjacentHTML('beforeend','<div class="of-node-tools">'+(!current.src.citation?'<button class="btn" data-of="edit">编辑节点</button>':'')+
            (current.src.group?'<button class="btn" data-of="join">'+(current.joined?'恢复逐段写作':'融合为一段')+'</button>':'')+'<button class="btn" data-of="remove">'+(current.src.group?'解散分组':'移出框架')+'</button></div>')
          if(!form.listView){const settings=desk.querySelector('.of-controls');settings.insertAdjacentHTML('afterbegin','<button class="btn" data-of="detail">节点操作</button>')}
        }
      }
      const line=stage.querySelector('.fm-style');if(line)desk.querySelector('.of-line').append(line)
      const n=book.nodes.find(v=>v.id===book.active)||book.nodes[0]
      desk.onclick=ev=>{
        const action=ev.target.closest('[data-of]')?.dataset.of
        if(action==='mine')shelf.selectGraph('')
        if(action==='documents')shelf.selectGraph('all')
        if(action==='adopt'){shelf.useTree();return}
        if(action==='detail')stage.classList.toggle('of-inspecting')
        if(action==='materials')panel.classList.add('ms-open')
        if(action==='own')editNode(null)
        if(action==='edit')editNode(n)
        if(action==='group')chooseGroup()
        if(action==='view'){form.listView=!form.listView;changed()}
        if(action==='write')write(book)
        if(action==='join'){
          if(n.joined){delete n.joined;changed();return}
          const members=rows.filter(({n:m})=>!m.src.group && !m.src.citation && ancestors(book,m.parent).includes(n.id))
          if(members.length<2){toast('先在组内加入至少两个段落');return}
          formDialog('融合为一段','<label>用自己的话把观点连起来<textarea name="angle" rows="6" required>'+escape(n.angle||members.map(({n:m})=>m.angle||m.label).join('\n\n'))+'</textarea></label>','采用这段讲法',f=>{if(!f.get('angle').trim())return false;n.joined=true;n.angle=f.get('angle')})
        }
        if(action==='remove'){
          book.nodes=book.nodes.filter(v=>!(v.parent===n.id&&v.src?.citation))
          const children=book.nodes.filter(v=>v.parent===n.id)
          for(const c of children)moveTo(book,c,n.parent)
          const rest=book.nodes.filter(v=>!children.includes(v))
          rest.splice(rest.indexOf(n),1,...children);book.nodes=rest;book.active=n.parent;changed()
        }
      }
    }
    shelf.resume()
    render()
  }
  window.originalFramework={mount,manuscript}
})()
