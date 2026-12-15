'use strict'
;(() => {
  const uid=()=>crypto.randomUUID()
  const e=s=>esc(String(s??''))
  const template='一级 · 内容环节　/　二级 · 核心观点　/　三级 · 原文依据'
  const stamp=ps=>ps.map(i=>'P'+(i+1)).join('、')
  function prepare(t){
    if(t.mapBook)return t.mapBook
    const a=referenceAnalysis.source(t),parts=nodeReview.sections(t)
    const original=[]
    function add(parent,label,ps,summary,quote=''){
      const id='s'+original.length
      original.push({id,parent,label,ps,summary,quote})
      return id
    }
    const ps=parts.map(n=>n.i)
    const root=add(null,t.title,ps,a.core)
    const prior=t.framework?referenceAnalysis.parse(t.framework):[]
    // Keep an existing hand-edited hierarchy when importing an older preview.
    function importBranch(node,parent){
      const indices=n=>[...new Set([...(Number.isInteger(n.p)&&parts[n.p]?[n.p]:[]),...n.children.flatMap(indices)])]
      const refs=indices(node),first=parts[refs[0]]
      const k=add(parent,node.label,refs,first?.summary||node.label,first?.line||'')
      node.children.forEach(child=>importBranch(child,k))
    }
    if(prior.length)(prior.length===1&&prior[0].children.length?prior[0].children:prior).forEach(n=>importBranch(n,root))
    for(const n of parts){
      if(prior.length&&original.slice(1).some(s=>s.ps.includes(n.i)))continue
      const stage=(parts.length===1?'核心内容':n.i===0?'开场':n.i===parts.length-1?'收束':'展开')
      const group=add(root,stage,[n.i],n.summary)
      const point=add(group,n.label,[n.i],n.summary)
      const branch=t.analysisDepth==='4'?add(point,'旁白 P'+(n.i+1),[n.i],n.summary,n.line):point
      const pieces=n.line.split(/[，、；]/).map(s=>s.trim()).filter(Boolean)
      for(const text of (pieces.length>1&&n.line.length>19?pieces:[n.line])){
        add(branch,text,[n.i],n.summary,text)
      }
    }
    const nodes=original.map(s=>({...s,state:'pending',note:null}))
    // One legacy decision belongs to one point even when several nodes cite the same paragraph.
    for(const n of parts){
      const target=nodes.find(s=>s.label===n.label&&s.ps.includes(n.i))||nodes.find(s=>s.parent!==null&&s.ps.includes(n.i))
      if(target&&t.reviews?.[n.i])Object.assign(target,t.reviews[n.i])
    }
    return t.mapBook={original,nodes,passages:parts.map(n=>({text:n.line,summary:n.summary,angle:n.angle,highlight:n.highlight})),highlight:a.quote,core:a.core,template:prior.length?'沿用已保存的 Markdown 层级':t.analysisDepth==='4'?'一级 · 内容环节　/　二级 · 核心观点　/　三级 · 整段旁白　/　四级 · 关键原句':template,active:nodes[1]?.id||root,pose:null}
  }
  function lineage(nodes,n){
    const path=[]
    while(n){path.unshift(n);n=nodes.find(v=>v.id===n.parent)}
    return path
  }
  function descendants(nodes,id){
    return nodes.filter(n=>lineage(nodes,n).some(v=>v.id===id))
  }
  function parts(t){
    const b=prepare(t)
    return b.nodes.filter(n=>n.parent!==null&&(n.state!=='pending'||!b.nodes.some(s=>s.parent===n.id))).map(n=>({
      id:t.id,nodeId:n.id,i:n.ps[0]??0,sourceTag:n.ps.length?stamp(n.ps):'我的原创',original:!n.ps.length,
      path:lineage(b.original,b.original.find(v=>v.id===n.id)).map(v=>v.label),label:n.label,line:n.quote||n.ps.map(i=>b.passages[i].text).join(' '),note:n.note,angle:n.summary||n.label,state:n.state
    }))
  }
  const graphemes=new Intl.Segmenter('zh',{granularity:'grapheme'})
  function titlePreview(label){
    const chars=Array.from(graphemes.segment(label),s=>s.segment)
    return chars.length>20?chars.slice(0,20).join('')+'…':label
  }
  function arrange(nodes,cards,forestWidth){
    const boxes=new Map(),columns=[],children=new Map()
    for(const n of nodes){
      if(!children.has(n.parent))children.set(n.parent,[])
      children.get(n.parent).push(n)
    }
    function measure(n,depth){
      const card=cards.get(n.id),w=card.offsetWidth,h=card.offsetHeight
      columns[depth]=Math.max(columns[depth]||0,w)
      const branch=children.get(n.id)||[]
      const span=Math.max(h,branch.reduce((sum,child)=>sum+measure(child,depth+1),0)+Math.max(0,branch.length-1)*16)
      boxes.set(n.id,{w,h,span});return span
    }
    const roots=forestWidth?children.get(null):[nodes[0]]
    for(const root of roots)measure(root,0)
    const left=[26]
    columns.forEach((w,i)=>left.push(left[i]+w+38))
    function place(n,depth,top,dx=0,dy=0){
      const box=boxes.get(n.id)
      box.x=forestWidth?left[depth]+dx:n.x??left[depth]
      box.y=forestWidth?top+(box.span-box.h)/2+dy:n.y??(top+(box.span-box.h)/2)
      const branch=children.get(n.id)||[]
      const total=branch.reduce((sum,child)=>sum+boxes.get(child.id).span,0)+Math.max(0,branch.length-1)*16
      let y=top+(box.span-total)/2
      for(const child of branch){place(child,depth+1,y,dx,dy);y+=boxes.get(child.id).span+16}
      const card=cards.get(n.id)
      card.style.left=box.x+'px';card.style.top=box.y+'px'
    }
    const slot=left.at(-1)+34
    const count=forestWidth?Math.max(1,Math.floor(forestWidth/slot)):1
    let top=26,rowHeight=0
    roots.forEach((root,i)=>{
      if(i&&i%count===0){top+=rowHeight+64;rowHeight=0}
      const b=boxes.get(root.id),dx=forestWidth&&root.x!=null?root.x-left[0]:(i%count)*slot
      const dy=forestWidth&&root.y!=null?root.y-top-(b.span-b.h)/2:0
      place(root,0,top,dx,dy);rowHeight=Math.max(rowHeight,b.span)
    })
    return boxes
  }
  const lineStyles={curve:'曲线',rounded:'圆角折线',orthogonal:'直角折线',straight:'直线'}
  function styleOptions(value,inherit=false){
    const options=inherit?{inherit:'跟随画布',...lineStyles}:lineStyles
    return Object.entries(options).map(([id,label])=>'<option value="'+id+'" '+(id===value?'selected':'')+'>'+label+'</option>').join('')
  }
const action=(k,label,disabled=false)=>'<button type="button" data-fm="'+k+'" '+(disabled?'disabled':'')+'>'+label+'</button>'
  let referenceOverviewOpen = false
  function canvasPanel(cards,tools,book,allowGroups,heading=''){
    const modes='<div class="fm-modes" role="group" aria-label="空白拖动方式">'+action('select','框选')+action('pan','平移')+'</div>'
    const line='<select id="fm-style" aria-label="连线样式" title="连线样式">'+styleOptions(book.lineStyle||'curve')+'</select>'
    const viewport='<div class="fm-viewport" tabindex="0" aria-label="思维导图画布"><div class="fm-surface"><div class="fm-plane"><svg class="fm-edges" aria-label="框架连线"></svg>'+cards+'</div></div><div class="fm-marquee" hidden></div></div>'
    const selection='<span class="fm-count" aria-live="polite"></span>'+(allowGroups?'<button data-fm="add-group" hidden>作为一组加入框架</button>':'')
    const viewActions='<output aria-label="缩放比例"></output>'+action('fit','全图')+action('arrange','一键排列')+'<button data-fm="undo-arrange" hidden>撤销排列</button>'
    if(heading){
      const toolbar='<div class="frame-toolbar fm-nav" role="toolbar" aria-label="参考框架工具">'+heading+line+modes+viewActions+action('fullscreen','全屏')+action('overview','小地图')+selection+'</div>'
      return toolbar+viewport
    }
    return '<div class="fm-actions">'+tools+'<label class="fm-style">线型 '+line+'</label>'+modes+'</div>'+viewport+'<div class="fm-nav"><small>拖空白处框选 · 点连线写说明</small>'+selection+viewActions+'</div>'
  }
  function create(t,{save,refresh,readTab,showTab,addGroup}){
    const book=prepare(t),nodes=book.nodes
    const active=()=>nodes.find(n=>n.id===book.active)||nodes[0]
    const children=n=>nodes.filter(s=>s.parent===n.id)
    const orig=n=>book.original.find(s=>s.id===n.id)
    const act=(id)=>{book.active=id;save();refresh()}
    const pick=active(),ps=pick.ps
    function angle(n){
      return n.note??(orig(n)&&n.ps.length?book.passages[n.ps[0]].angle:'')
    }
    function snapshot(ids){
      const members=[]
      function visit(n){
        if(ids.has(n.id)){
          const path=lineage(nodes,n),parent=path.slice(0,-1).reverse().find(v=>ids.has(v.id))
          const chain=parent?path.slice(path.indexOf(parent)+1):n.parent?[n]:[]
          const links=chain.map(v=>{
            const key=v.parent+'>'+v.id
            return {from:v.parent,to:v.id,fromLabel:nodes.find(a=>a.id===v.parent).label,toLabel:v.label,label:book.edgeNotes?.[key]||'',style:lineStyles[book.edgeStyles?.[key]||book.lineStyle||'curve']}
          })
          members.push({nodeId:n.id,parent:parent?.id||null,label:n.label,angle:angle(n),path:lineage(book.original,orig(n)).map(v=>v.label),links,
            ps:[...n.ps],line:n.quote||n.ps.map(i=>book.passages[i].text).join(' '),summary:n.summary})
        }
        children(n).forEach(visit)
      }
      visit(nodes[0])
      addGroup({sourceId:t.id,by:t.by,platform:t.platform,title:t.title,members})
    }
    function buttonsFor(i){
      const leaves=book.original.filter(n=>n.ps.includes(i)&&!book.original.some(s=>s.parent===n.id))
      return leaves.map(n=>'<button class="fm-path" data-fm-jump="'+n.id+'">'+e(lineage(book.original,n).slice(1).map(v=>v.label).join(' › '))+'</button>').join('')
    }
    function reading(){
      const full=readTab==='full'
      return '<section class="fm-reading"><h2>'+e(full?t.title:'精华与高光')+'</h2>'+(full?'':'<p>'+e(book.core)+'</p>')+
        book.passages.map((p,i)=>'<article data-passage="'+i+'" class="'+(ps.includes(i)?'current':'')+'"><small>P'+(i+1)+(i===book.highlight?' · 高光':'')+'</small><div>'+(full?'<p>'+e(p.text)+'</p>':'<b>'+e(p.summary)+'</b><blockquote>'+e(p.highlight||p.text)+'</blockquote>')+
        buttonsFor(i)+'</div></article>').join('')+'</section>'
    }
    function canMove(id,parent){
      return id!==nodes[0].id&&nodes.some(n=>n.id===parent)&&!descendants(nodes,id).some(n=>n.id===parent)&&nodes.find(n=>n.id===id)?.parent!==parent
    }
    function move(id,parent){
      if(!canMove(id,parent))return
      const n=nodes.find(n=>n.id===id)
      const old=n.parent+'>'+id,key=parent+'>'+id
      for(const table of [book.edgeNotes,book.edgeStyles])if(table&&Object.hasOwn(table,old)){table[key]=table[old];delete table[old]}
      n.parent=parent;delete n.x;delete n.y;book.reveal=true;act(id)
    }
    function detail(){
      const path=lineage(nodes,pick),original=orig(pick)
      const links=ps.map(i=>'<button data-fm-read="full" data-p="'+i+'">P'+(i+1)+' · 旁白 ↗</button>').join(' ')
      const source=ps.length?'<h3>对应旁白</h3><blockquote>'+e(pick.quote||ps.map(i=>book.passages[i].text).join(' '))+'</blockquote><div class="fm-links">'+links+' <button data-fm-read="focus" data-p="'+ps[0]+'">精华与高光 ↗</button></div><h3>精华提炼</h3><p>'+e(original?.summary||pick.summary)+'</p>':'<p class="flow-by">我的原创节点</p>'
      return '<section class="node-detail"><small class="node-kicker">'+e(path.slice(1,-1).map(n=>n.label).join(' › ')||'参考框架')+' · '+(path.length===1?'主题':(path.length-1)+' 级')+'</small><h2>'+e(pick.label)+'</h2>'+source+(pick.parent?'<label>当前父节点<select id="fm-parent">'+nodes.filter(n=>n.id===pick.parent||canMove(pick.id,n.id)).map(n=>'<option value="'+e(n.id)+'" '+(n.id===pick.parent?'selected':'')+'>'+e(n.label)+'</option>').join('')+'</select></label>':'')+
        '<label for="fm-angle">我的切入点</label><textarea id="fm-angle" rows="3" placeholder="写下这个节点想表达的观点">'+e(angle(pick))+'</textarea><div class="node-tools"><button class="flow-link" data-fm="suggest">AI 建议与重构</button></div>'+
        (pick.proposal?'<div class="node-suggestion"><p>'+e(pick.proposal)+'</p><button class="btn" data-fm="apply">用这个写法</button></div>':'')+
        (pick.parent!==null?'<div class="node-decisions"><button data-fm="keep" aria-pressed="'+(pick.state==='keep')+'">✓ 采用</button><button data-fm="skip" aria-pressed="'+(pick.state==='skip')+'">不采用</button></div>':'')+'</section>'
    }
    function panel(layout,heading){
      const directory=n=>'<li><button data-fm-node="'+n.id+'" aria-pressed="'+(n.id===pick.id)+'">'+e(n.label)+'</button>'+(children(n).length?'<ul>'+children(n).map(directory).join('')+'</ul>':'')+'</li>'
      if(layout==='list')return '<div class="frame-toolbar">'+heading+'</div><ul class="fm-list">'+directory(nodes[0])+'</ul>'
      const cards=nodes.map(n=>{
        const level=lineage(nodes,n).length-1
        const source=orig(n)
        const excerpt=source?.quote===n.label && source.label===n.label
        const heading=level>=1&&level<=5&&!excerpt
        const label=heading?titlePreview(n.label):n.label
        return '<button class="fm-card'+(heading?' fm-heading':'')+'" data-fm-node="'+n.id+'" aria-pressed="'+(n.id===pick.id)+'" title="'+e(n.label)+'"><small>'+(!level?'主题':level+' 级')+' · '+(n.ps.length?stamp(n.ps):'原创')+(n.state==='keep'?' · 已采用':'')+'</small><b>'+e(label)+'</b></button>'
      }).join('')
      return canvasPanel(cards,'',book,true,heading)
    }
    function attach(){
      const host=document.querySelector('.concept-desk')
      const viewport=host.querySelector('.fm-viewport')
      function bind(sel,fn){host.querySelectorAll(sel).forEach(el=>el.addEventListener('click',()=>fn(el)))}
    function jump(id){
        if(nodes.some(n=>n.id===id)){book.active=id;book.reveal=true;save();showTab('frame');return}
        const missing=lineage(book.original,book.original.find(n=>n.id===id)).filter(n=>!nodes.some(s=>s.id===n.id))
        showModal('恢复参考节点','<p>此节点已从工作画布移除。恢复后可继续编辑对应段落。</p><button class="btn accent" id="fm-restore">恢复到画布</button>')
        $('fm-restore').onclick=()=>{missing.forEach(n=>nodes.push({...n,state:'pending',note:null}));$('production-modal').close();jump(id)}
      }
      bind('[data-fm-jump]',el=>jump(el.dataset.fmJump))
      bind('[data-fm-read]',el=>{showTab(el.dataset.fmRead);const dest=document.querySelector('[data-passage="'+el.dataset.p+'"]');dest?.scrollIntoView({block:'nearest'})})
      bind('[data-fm-node]',el=>{if(!el.dataset.dragged)act(el.dataset.fmNode)})
      const note=host.querySelector('#fm-angle')
      if(note)note.oninput=()=>{pick.note=note.value;delete pick.proposal;host.querySelector('.node-suggestion')?.remove();save()}
      function editor(k,target){
        const rename=k==='rename',remove=k==='remove'
        const branch=descendants(nodes,target.id)
        showModal(remove?'删除画布分支':rename?'修改节点标题':k==='child'?'新增子节点':'新增同级节点',remove?
          '<p>从当前工作画布移除「'+e(target.label)+'」及其子节点，共 '+branch.length+' 个。原始分析和旁白仍可查阅。</p><button class="btn" id="fm-cancel">取消</button> <button class="btn accent" id="fm-commit">删除分支</button>':
          '<form id="fm-form"><label>节点标题<input required maxlength="100" value="'+e(rename?target.label:'')+'" placeholder="这个内容块讲什么？"></label><button class="btn accent">保存节点</button></form>')
        if(remove){
          $('fm-cancel').onclick=()=>$('production-modal').close()
          $('fm-commit').onclick=()=>{book.nodes=nodes.filter(n=>!branch.includes(n));$('production-modal').close();act(target.parent)}
        }else{
          const form=$('fm-form'),input=form.querySelector('input');input.focus()
          form.onsubmit=evt=>{evt.preventDefault();const label=input.value.trim();if(!label)return
            let n=target
            if(rename)n.label=label
            else{n={id:uid(),parent:k==='child'?target.id:target.parent,label,ps:[],summary:label,state:'pending',note:null};nodes.push(n)}
            $('production-modal').close();book.pose=null;act(n.id)
          }
        }
      }
      bind('[data-fm]',el=>{
        const k=el.dataset.fm
        if(k==='keep'||k==='skip'){pick.state=pick.state===k?'pending':k;if(pick.note==null&&note)pick.note=note.value;save();refresh()}
        if(k==='suggest')void withProductionButton(el,async()=>{
          const before=pick.note,answer=await productionAI('suggest',{label:pick.label,summary:pick.summary,quote:pick.quote,angle:pick.note})
          if(pick.note===before){pick.proposal=answer.text;save();if(el.isConnected)refresh()}
        })
        if(k==='apply'){pick.note=pick.proposal;delete pick.proposal;save();refresh()}
      })
      const surface=viewport||host.querySelector('.fm-list')
      if(surface){
        const menu=document.createElement('div')
        menu.className='frame-context';menu.setAttribute('popover','auto')
        menu.setAttribute('role','menu');menu.setAttribute('aria-label','节点操作')
        menu.innerHTML='<small></small>'+['新增子节点','新增同级节点','改名','删除分支'].map((label,i)=>'<button type="button" role="menuitem" data-command="'+['child','sibling','rename','remove'][i]+'">'+label+'</button>').join('')
        surface.parentElement.append(menu)
        let target
        function openMenu(event,keyboard=false){
          if(event.target.closest('.canvas-navigator'))return
          event.preventDefault()
          const card=event.target.closest('[data-fm-node]')
          target=card?nodes.find(n=>n.id===card.dataset.fmNode):active()
          if(!target)return
          menu.querySelector('small').textContent=target.label
          for(const btn of menu.querySelectorAll('button'))btn.disabled=!target.parent&&['sibling','remove'].includes(btn.dataset.command)
          menu.showPopover()
          const anchor=(card||surface).getBoundingClientRect()
          const x=keyboard?anchor.left+12:event.clientX,y=keyboard?anchor.top+12:event.clientY
          menu.style.left=Math.max(4,Math.min(x,innerWidth-menu.offsetWidth-4))+'px'
          menu.style.top=Math.max(4,Math.min(y,innerHeight-menu.offsetHeight-4))+'px'
          menu.querySelector('button').focus()
        }
        surface.oncontextmenu=openMenu
        surface.addEventListener('keydown',event=>{
          if(event.key==='ContextMenu'||(event.shiftKey&&event.key==='F10'))openMenu(event,true)
        })
        menu.onclick=event=>{
          const btn=event.target.closest('button')
          if(!btn||btn.disabled)return
          menu.hidePopover();editor(btn.dataset.command,target)
        }
        menu.onkeydown=event=>{
          if(!['ArrowDown','ArrowUp'].includes(event.key))return
          event.preventDefault()
          const buttons=[...menu.querySelectorAll('button:enabled')]
          buttons[(buttons.indexOf(document.activeElement)+(event.key==='ArrowDown'?1:-1)+buttons.length)%buttons.length].focus()
        }
      }
      const parent=host.querySelector('#fm-parent');if(parent)parent.onchange=()=>move(pick.id,parent.value)
      if(viewport)mountViewport(viewport,book,save,snapshot,{allowed:canMove,move})
    }
    return {reading,detail,panel,attach}
  }
  function mountViewport(view,book,save,snapshot,relink){
    const host=view.parentElement,plane=view.querySelector('.fm-plane')
    const svg=plane.querySelector('svg')
    const cards=new Map([...plane.querySelectorAll('.fm-card')].map(el=>[el.dataset.fmNode,el]))
    const layout=()=>arrange(book.nodes,cards,relink?.forest?view.clientWidth:0)
    let pos=layout()
    let scale=book.pose?.scale||1,tx=0,ty=0
    const selected=new Set(), labelCache=new Map()
    const marquee=view.querySelector('.fm-marquee'), navBar=host.querySelector('.fm-nav')
    const undo=navBar.querySelector('[data-fm="undo-arrange"]')
    const mini=YimuCanvasNavigator.mount(view,{
      getView:()=>({scale,x:tx/scale,y:ty/scale}),
      begin:()=>{},pan:(x,y)=>{tx=x*scale;ty=y*scale;camera()},commit:store
    })
    const lifetime=new MutationObserver(()=>{
      if(!view.isConnected){mini.destroy();lifetime.disconnect()}
    })
    lifetime.observe(document.querySelector('#otherView'),{childList:true})
    const toggleOverview=navBar.querySelector('[data-fm="overview"]')
    if(toggleOverview){
      function syncOverview(){
        mini.enable(referenceOverviewOpen)
        toggleOverview.setAttribute('aria-pressed',String(referenceOverviewOpen))
      }
      toggleOverview.onclick=()=>{referenceOverviewOpen=!referenceOverviewOpen;syncOverview()}
      syncOverview()
      const workspace=$('production-flow'),full=navBar.querySelector('[data-fm="fullscreen"]')
      const syncFull=()=>{full.textContent=document.fullscreenElement===workspace?'退出全屏':'全屏'}
      workspace.onfullscreenchange=syncFull
      syncFull()
      full.onclick=()=>{const change=document.fullscreenElement===workspace?document.exitFullscreen():workspace.requestFullscreen();change.catch(err=>toast(err.message))}
    }else mini.enable(!relink?.workbench)
    let labelBoxes=[],previousLayout=null
    function nodeBoxes(){
      return [...pos].map(([id,b])=>({id,x:b.x,y:b.y,width:b.w,height:b.h}))
    }
    function bounds(){
      const boxes=[...pos.values(),...labelBoxes]
      const left=Math.min(...boxes.map(b=>b.x)),top=Math.min(...boxes.map(b=>b.y))
      const w=Math.max(...boxes.map(b=>b.x+b.w))-left,h=Math.max(...boxes.map(b=>b.y+b.h))-top
      return {left,top,w,h}
    }
    function camera(){
      plane.style.transform='translate('+tx+'px,'+ty+'px) scale('+scale+')'
      host.querySelector('output').textContent=Math.round(scale*100)+'%'
      mini.update()
    }
    function edges(){
      const boxes=nodeBoxes(),byId=new Map(boxes.map(b=>[b.id,b]))
      const routes=book.nodes.filter(n=>n.parent).map(n=>{
        const id=n.parent+'>'+n.id
        const d=YimuCanvasEdges.route({style:book.edgeStyles?.[id]||'inherit'},byId.get(n.parent),byId.get(n.id),book.lineStyle||'curve')
        return {id,node:n,d,text:book.edgeNotes?.[id]||''}
      })
      const rowHTML=r=>'<g data-edge="'+e(r.node.id)+'" class="'+(book.active===r.node.id?'fm-current-edge':'')+'" tabindex="0" role="button" aria-label="'+e('连线说明 · '+r.node.label)+'"><title>'+e(r.text||'点击添加连线说明')+'</title><path class="fm-wire" d="'+r.d+'"/><path class="fm-hit" d="'+r.d+'"/></g>'
      svg.innerHTML=routes.map(rowHTML).join('')
      const rows=[],groups=[...svg.children]
      routes.forEach((r,i)=>{
        if(!r.text)return
        const group=groups[i],line=group.querySelector('.fm-wire')
        const chars=Array.from(graphemes.segment(r.text),s=>s.segment)
        const lines=[]
        for(let j=0;j<chars.length;j+=16)lines.push(chars.slice(j,j+16).join(''))
        group.insertAdjacentHTML('beforeend','<path class="fm-leader"/><circle class="fm-note-anchor" r="2.5"/><g class="fm-edge-label"><rect rx="4"/>'+lines.map((s,j)=>'<text text-anchor="middle" y="'+((j-(lines.length-1)/2)*15+4)+'">'+e(s)+'</text>').join('')+'</g>')
        const label=group.querySelector('.fm-edge-label'),width=Math.ceil(label.getBBox().width)+14,height=lines.length*15+8
        rows.push({id:r.id,width,height,points:YimuCanvasEdges.samplePath(r.d),previous:labelCache.get(r.id),at:f=>{const p=line.getPointAtLength(line.getTotalLength()*f);return {x:p.x,y:p.y}},label,group})
      })
      const positions=YimuCanvasEdges.layoutLabels(rows,boxes)
      labelBoxes=[]
      for(const r of rows){
        const anchor=r.at(.5),p=positions.get(r.id)
        const point=p?.anchor||anchor
        const cx=p&&!p.blocked?p.cx:anchor.x,cy=p&&!p.blocked?p.cy:anchor.y-r.height/2-22
        if(p&&!p.blocked)labelCache.set(r.id,p)
        r.label.setAttribute('transform','translate('+cx+' '+cy+')')
        const rect=r.label.querySelector('rect')
        for(const [k,v] of Object.entries({x:-r.width/2,y:-r.height/2,width:r.width,height:r.height}))rect.setAttribute(k,v)
        r.group.querySelector('.fm-leader').setAttribute('d',p?.leader||'M'+point.x+' '+point.y+' L'+cx+' '+cy)
        const dot=r.group.querySelector('.fm-note-anchor')
        dot.setAttribute('cx',point.x);dot.setAttribute('cy',point.y)
        labelBoxes.push({x:cx-r.width/2,y:cy-r.height/2,w:r.width,h:r.height})
      }
      mini.setItems(boxes)
      relink?.paintGroups?.(svg,byId)
    }
    function editEdge(target){
      const n=book.nodes.find(n=>n.id===target.dataset.edge)
      if(!n)return
      const parent=book.nodes.find(s=>s.id===n.parent),key=n.parent+'>'+n.id
      showModal('连线说明','<p>'+e(parent.label)+' → '+e(n.label)+'</p><form id="fm-edge-form"><label>此连线线型<select name="style">'+styleOptions(book.edgeStyles?.[key]||'inherit',true)+'</select></label><label>关系说明<input maxlength="160" placeholder="例如：用这个例子解释上一段" value="'+e(book.edgeNotes?.[key]||'')+'"></label><button class="btn accent">保存连线</button></form>')
      const form=$('fm-edge-form'),input=form.querySelector('input')
      input.focus();input.select()
      form.onsubmit=ev=>{ev.preventDefault();book.edgeNotes??={};const text=input.value.trim()
        book.edgeStyles??={}
        if(form.elements.style.value==='inherit')delete book.edgeStyles[key]
        else book.edgeStyles[key]=form.elements.style.value
        if(text)book.edgeNotes[key]=text;else delete book.edgeNotes[key]
        $('production-modal').close();edges();store()
      }
    }
    svg.onclick=ev=>{const target=ev.target.closest('[data-edge]');if(target&&!relink?.referenceOnly)editEdge(target)}
    svg.onkeydown=ev=>{if(!relink?.referenceOnly&&(ev.key==='Enter'||ev.key===' ')&&ev.target.dataset.edge){ev.preventDefault();editEdge(ev.target)}}
    function store(){book.pose={scale,tx,ty};save()}
    function fit(initial=false){
      const b=bounds()
      scale=Math.min(1,(view.clientWidth-24)/Math.max(1,b.w),(view.clientHeight-24)/Math.max(1,b.h))
      if(initial)scale=Math.max(.72,scale)
      tx=Math.max(12,(view.clientWidth-b.w*scale)/2)-b.left*scale
      ty=(view.clientHeight-b.h*scale)/2-b.top*scale
      camera()
    }
    function reveal(){
      const b=pos.get(book.active);if(!b)return
      if(tx+b.x*scale<0||tx+(b.x+b.w)*scale>view.clientWidth)tx=view.clientWidth/2-(b.x+b.w/2)*scale
      if(ty+b.y*scale<0||ty+(b.y+b.h)*scale>view.clientHeight)ty=view.clientHeight/2-(b.y+b.h/2)*scale
    }
    edges()
    if(Number.isFinite(book.pose?.tx)){tx=book.pose.tx;ty=book.pose.ty}else{fit(true);reveal()}
    if(book.reveal){reveal();delete book.reveal}
    camera()
    host.querySelector('[data-fm="fit"]').onclick=()=>{fit();store()}
    view.addEventListener('wheel',ev=>{
      ev.preventDefault()
      if(!ev.deltaY)return
      const unit=ev.deltaMode===1?16:ev.deltaMode===2?view.clientHeight:1
      const step=Math.max(-350,Math.min(350,ev.deltaY*unit))
      const next=Math.min(2.5,Math.max(Math.min(.12,scale),scale*Math.exp(-step*.002)))
      const r=view.getBoundingClientRect(),px=ev.clientX-r.left-view.clientLeft,py=ev.clientY-r.top-view.clientTop
      tx=px-(px-tx)*next/scale;ty=py-(py-ty)*next/scale;scale=next;camera();store()
    },{passive:false})
    const join=navBar.querySelector('[data-fm="add-group"]')
    if(join)join.onclick=()=>{if(selected.size>1)snapshot(selected)}
    host.querySelector('#fm-style').onchange=ev=>{book.lineStyle=ev.target.value;edges();store()}
    function syncSelection(){
      if(join)join.hidden=selected.size<2
      for(const [id,card] of cards)card.classList.toggle('fm-picked',selected.has(id))
      navBar.querySelector('.fm-count').textContent=selected.size?'选中 '+selected.size+' 个节点':''
      relink?.onSelection?.(new Set(selected))
      mini.select([...selected])
    }
    function mode(name){
      book.tool=name
      for(const btn of host.querySelectorAll('.fm-modes button'))btn.setAttribute('aria-pressed',String(btn.dataset.fm===name))
      view.dataset.tool=name
      const hint=navBar.querySelector('small')
      if(hint)hint.textContent=name==='pan'?'拖空白处平移 · 滚轮缩放':'拖空白处框选 · 点连线写说明'
    }
    for(const btn of host.querySelectorAll('.fm-modes button'))btn.onclick=()=>{mode(btn.dataset.fm);store()}
    mode(book.tool||'select')
    const coords=()=>book.nodes.map(n=>({id:n.id,x:n.x,y:n.y}))
    function placeAll(){
      pos=layout();edges();fit();store()
    }
    navBar.querySelector('[data-fm="arrange"]').onclick=()=>{
      if(!undo.hidden)return placeAll()
      previousLayout=coords()
      for(const n of book.nodes){delete n.x;delete n.y}
      labelCache.clear();undo.hidden=false;placeAll()
    }
    undo.onclick=()=>{
      for(const v of previousLayout)Object.assign(book.nodes.find(n=>n.id===v.id),v)
      previousLayout=null;undo.hidden=true;placeAll()
    }
    let drag=null
    view.onpointerdown=ev=>{
      if(drag||ev.target.closest('.canvas-navigator,[data-edge],[data-fold]')||![0,1].includes(ev.button))return
      const card=ev.target.closest('.fm-card'),target=card||view,id=card?.dataset.fmNode
      if(card)delete card.dataset.dragged
      const kind=ev.button===1?'pan':card?'move':book.tool==='pan'?'pan':'select'
      if(kind==='move'&&!selected.has(id)){selected.clear();selected.add(id);syncSelection()}
      if(kind==='select'){selected.clear();syncSelection()}
      if(ev.button===1)ev.preventDefault()
      const moving=kind==='move'&&relink?.dragMembers?relink.dragMembers(id):selected
      const start=new Map([...moving].map(k=>[k,{...pos.get(k)}]))
      drag={card,target,id,kind,pointer:ev.pointerId,ox:ev.clientX,oy:ev.clientY,left:tx,top:ty,start,moved:false}
      target.setPointerCapture(ev.pointerId)
    }
    view.onpointermove=ev=>{
      if(!drag||drag.pointer!==ev.pointerId)return
      const dx=ev.clientX-drag.ox,dy=ev.clientY-drag.oy
      if(!drag.moved&&Math.hypot(dx,dy)<3)return
      drag.moved=true
      if(drag.kind==='pan'){tx=drag.left+dx;ty=drag.top+dy;camera();return}
      if(drag.kind==='select'){
        const r=view.getBoundingClientRect(),left=Math.min(drag.ox,ev.clientX)-r.left-view.clientLeft,top=Math.min(drag.oy,ev.clientY)-r.top-view.clientTop
        const w=Math.abs(dx),h=Math.abs(dy)
        Object.assign(marquee.style,{left:left+'px',top:top+'px',width:w+'px',height:h+'px'})
        marquee.hidden=false;selected.clear()
        for(const [id,b] of pos){
          const x=tx+b.x*scale,y=ty+b.y*scale
          if(x<left+w&&x+b.w*scale>left&&y<top+h&&y+b.h*scale>top)selected.add(id)
        }
        syncSelection();return
      }
      if(relink&&drag.start.size===1){
        const hit=document.elementsFromPoint(ev.clientX,ev.clientY).map(el=>el.closest('.fm-card')).find(el=>el&&el!==drag.card&&plane.contains(el))
        const next=hit&&relink.allowed(drag.id,hit.dataset.fmNode)?hit:null
        if(drag.targetParent!==next){
          drag.targetParent?.classList.remove('fm-parent-target')
          drag.targetParent=next;next?.classList.add('fm-parent-target')
        }
      }
      for(const [id,p] of drag.start){
        const b=pos.get(id),card=cards.get(id)
        b.x=p.x+dx/scale;b.y=p.y+dy/scale
        card.style.left=b.x+'px';card.style.top=b.y+'px'
      }
      edges()
    }
    function end(ev){
      if(!drag||drag.pointer!==ev.pointerId)return
      const destination=ev.type==='pointerup'&&drag.targetParent?.dataset.fmNode
      if(destination){
        const id=drag.id
        if(drag.target.hasPointerCapture(ev.pointerId))drag.target.releasePointerCapture(ev.pointerId)
        drag=null;relink.move(id,destination);return
      }
      drag.targetParent?.classList.remove('fm-parent-target')
      if(drag.moved&&drag.kind==='move'){
        for(const id of drag.start.keys()){
          const {x,y}=pos.get(id);Object.assign(book.nodes.find(n=>n.id===id),{x,y})
        }
        undo.hidden=true;previousLayout=null;drag.card.dataset.dragged='true'
      }
      marquee.hidden=true
      if(drag.moved)store()
      if(drag.target.hasPointerCapture(ev.pointerId))drag.target.releasePointerCapture(ev.pointerId)
      drag=null
    }
    view.onpointerup=end;view.onpointercancel=end
  }
  function markdown(book){
    function branch(n,depth){
      const text=(depth?'  '.repeat(depth-1)+'- ':'# ')+n.label+' <!--'+n.id+'-->'
      return [text,...book.nodes.filter(s=>s.parent===n.id).flatMap(s=>branch(s,depth+1))]
    }
    return branch(book.nodes[0],0).join('\n')
  }
  function applyMarkdown(book,value){
    const next=[],stack=[],ids=new Set(),old=book.nodes
    for(const raw of value.split(/\r?\n/).filter(s=>s.trim())){
      const m=raw.match(/^(#{1,5} |( *)- )(.+?)\s*(?:<!--([\w-]+)-->)?\s*$/)
      if(!m)throw Error('使用 # 主题和 - 节点，每两格缩进一级。')
      const depth=m[1].startsWith('#')?m[1].trim().length-1:1+m[2].length/2
      if(!Number.isInteger(depth)||depth>5||depth>stack.length||(!depth&&next.length)||(!next.length&&depth))throw Error('请检查缩进，并保留一个主题。')
      const label=m[3].trim(),id=m[4]||(!depth?old[0].id:uid())
      if(!label||ids.has(id)||(m[4]&&!old.some(n=>n.id===id))||(!depth&&id!==old[0].id))throw Error('节点标记无效或重复。新增节点可只写标题。')
      ids.add(id)
      next.push({...old.find(n=>n.id===id)||{id,ps:[],summary:label,state:'pending',note:null},label,parent:depth?stack[depth-1]:null})
      stack.length=depth;stack.push(id)
    }
    if(!next.length)throw Error('请保留主题节点。')
    book.nodes=next
    if(!ids.has(book.active))book.active=next[0].id
    book.pose=null
  }
  window.freeMap={prepare,parts,create,template,markdown,applyMarkdown,canvasPanel,mountViewport,titlePreview}
})()
