'use strict'
;(() => {
  const e=value=>esc(String(value??''))
  function mount(stage,{form,groups,selected,choose,save,refresh}){
    const state=form.materialBoard??={positions:{},folds:{}}
    const nodes=[],members=new Map(),cards=[]
    groups.forEach((g,index)=>{
      const d=g.primary,root='doc:'+d.id,outline=materialGroups.outlineOf(d)
      const folded=state.folds[d.id]??(index>=3),current=selected===g.id
      const meta=outline.length?outline.length+' 段大纲':d.error?'整理未完成':d.analysis?'待提炼大纲':'待整理'
      const title=d.analysis?.title||g.name
      nodes.push({id:root,parent:null,label:title,...state.positions[d.id]})
      const ids=[root];members.set(root,ids)
      cards.push('<div class="fm-card mb-root" data-fm-node="'+e(root)+'" data-kind="document" data-focus-doc="'+e(d.id)+'" aria-pressed="'+current+'"><button class="mb-name" title="'+e(title)+'"><small>文档组 · '+meta+'</small><b>'+e(title)+'</b></button>'+
        (outline.length?'<button class="mb-fold" data-fold="'+e(d.id)+'" aria-label="'+(folded?'展开':'收起')+'文档组" aria-expanded="'+!folded+'">'+(folded?'＋':'−')+'</button>':'')+'</div>')
      if(folded)return
      for(const [i,beat] of outline.entries()){
        const id=root+'/'+beat.id
        nodes.push({id,parent:root,label:beat.title});ids.push(id);members.set(id,ids)
        cards.push('<button type="button" class="fm-card mb-beat" data-kind="outline" title="'+e(beat.title)+'" data-fm-node="'+e(id)+'" data-focus-doc="'+e(d.id)+'" data-beat="'+e(beat.id)+'" aria-pressed="'+(current&&form.materialBeat===beat.id)+'"><small>大纲 '+(i+1)+'</small><b>'+e(beat.title)+'</b></button>')
      }
    })
    const activeDoc=groups.find(g=>g.id===selected)?.primary||groups[0].primary
    const book={nodes,active:'doc:'+activeDoc.id,tool:'pan',lineStyle:state.lineStyle,pose:state.pose,reveal:state.reveal}
    delete state.reveal
    stage.innerHTML='<div class="rm-layout"><section class="rm-board mb-board">'+freeMap.canvasPanel(cards.join(''),'',book,false)+'</section></div>'
    const viewport=stage.querySelector('.fm-viewport')
    const store=()=>{
      state.lineStyle=book.lineStyle;state.pose=book.pose
      for(const n of nodes.filter(n=>!n.parent)){
        const id=n.id.slice(4)
        if(Number.isFinite(n.x))state.positions[id]={x:n.x,y:n.y}
        else delete state.positions[id]
      }
      save()
    }
    freeMap.mountViewport(viewport,book,store,null,{forest:true,referenceOnly:true,workbench:true,allowed:()=>false,
      dragMembers:id=>members.get(id),
      paintGroups(svg,boxes){
        const frames=nodes.filter(n=>!n.parent).map(n=>{
          const rects=members.get(n.id).map(id=>boxes.get(id))
          const x=Math.min(...rects.map(r=>r.x))-12,y=Math.min(...rects.map(r=>r.y))-12
          const width=Math.max(...rects.map(r=>r.x+r.width))-x+12,height=Math.max(...rects.map(r=>r.y+r.height))-y+12
          return '<rect class="mb-bound" x="'+x+'" y="'+y+'" width="'+width+'" height="'+height+'" rx="12"/>'
        })
        svg.insertAdjacentHTML('afterbegin',frames.join(''))
      }
    })
    stage.addEventListener('click',ev=>{
      const fold=ev.target.closest('[data-fold]')
      if(fold){state.folds[fold.dataset.fold]=fold.getAttribute('aria-expanded')==='true';save();refresh();return}
      const focus=ev.target.closest('[data-focus-doc]')
      if(focus&&!focus.closest('.fm-card')?.dataset.dragged)choose(focus.dataset.focusDoc,focus.dataset.beat||'')
    })
  }
  window.materialBoard={mount}
})()
