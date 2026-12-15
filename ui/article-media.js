'use strict'
let articleScope = '', articleMedia = {}, articleCover = '', draggedArticleImage = ''
function articleSelection(scope = articleScope) {
  const item = articleMedia[scope] || {}
  const assets = [...(item.assets ?? imageIds)]
  const coverId = scope && Object.hasOwn(item,'coverId') ? item.coverId : articleCover
  return { assets, coverId:coverId || '', candidates:item.coverCandidates || [] }
}
function articlePublishIds(value, platform) {
  const item = value.articleMedia?.[platform] || {}, assets = item.assets ?? value.assets ?? []
  const cover = Object.hasOwn(item,'coverId') ? item.coverId : value.articleCover
  return cover ? [cover,...assets.filter(id=>id!==cover)] : [...assets]
}
function setArticleSelection(assets, coverId) {
  if (assets.length + (coverId && !assets.includes(coverId) ? 1 : 0) > 64) throw Error('封面与配图合计最多 64 张')
  if (articleScope) articleMedia[articleScope] = { ...articleMedia[articleScope], assets:[...assets], coverId }
  else { imageIds = [...assets]; articleCover = coverId }
  renderImages(); dirty()
}
function renderArticleImages() {
  let tools = $('article-media-tools')
  if (!tools) { tools = document.createElement('div'); tools.id='article-media-tools'; $('article-art').insertBefore(tools,$('art-host')) }
  const value = articleSelection(), cover = data.assets.find(a=>a.id===(value.coverId || value.assets[0]))
  const scopes = Object.keys(catalog).filter(p=>catalog[p].article || articleMedia[p])
  tools.innerHTML = '<div class="article-media-toolbar"><label>配图版本 <select id="article-scope"><option value="">通用配图</option>'+scopes.map(p=>'<option value="'+p+'" '+(articleScope===p?'selected':'')+'>'+escape(platforms[p])+(articleMedia[p]?' · 独立版本':' · 沿用通用')+(!catalog[p].article?'（仅备稿）':'')+'</option>').join('')+'</select></label>'+deskButton('读取项目封面','article-source-covers','','outline')+(articleScope && articleMedia[articleScope]?deskButton('恢复沿用通用','article-media-reset','','plain'):'')+'</div>'+
    '<div class="article-cover-row">'+(cover?'<img alt="当前封面" src="'+mediaUrl('image',cover.id)+'">':'')+'<div><strong>'+escape(articleScope?platforms[articleScope]+'封面':'通用封面')+'</strong><p>'+escape(cover?.name || '尚未选择')+'</p><small>'+(value.coverId?'发布时作为第 1 张，同一张图只上传一次。':'未单独指定，默认使用第 1 张配图。')+'</small></div>'+deskButton('导入封面','article-cover-import','','outline')+'</div>'+
    (value.candidates.length?'<div class="article-cover-candidates" aria-label="项目封面候选">'+value.candidates.map(id=>{const a=data.assets.find(a=>a.id===id);return a?'<button data-desk="article-cover" data-key="'+id+'" aria-pressed="'+(value.coverId===id)+'"><img alt="" src="'+mediaUrl('image',id)+'"><span>'+escape(a.name)+'</span></button>':''}).join('')+'</div>':'')+
    '<p class="article-media-hint">'+(articleScope?'只调整'+escape(platforms[articleScope])+'的版本。':'通用设置供尚未单独调整的平台使用。')+'拖动图片调整顺序，也可用左右按钮；点击「设为封面」。已入队任务保留原快照。</p>'
  $('article-scope').onchange = e => { articleScope=e.target.value; renderImages() }
  $('images').innerHTML = value.assets.map((id,index)=>{
    const a=data.assets.find(a=>a.id===id); if(!a)return ''
    const isCover=id===(value.coverId || value.assets[0])
    return '<div class="art-tile '+(isCover?'is-article-cover':'')+'" draggable="true" data-art-id="'+id+'"><span class="art-position">'+(isCover?'封面':String(index+1))+'</span><span class="art-drag-handle" draggable="true" title="拖动调整顺序">⠿</span><button class="thumb" data-desk="art" data-key="'+index+'"><img draggable="false" alt="'+escape(a.name)+'" src="'+mediaUrl('image',a.id)+'"></button><button class="remove-art" data-action="remove-image" data-id="'+a.id+'" aria-label="移除 '+escape(a.name)+'">×</button><small title="'+escape(a.name)+'">'+escape(a.name)+'</small><div class="art-order-actions"><button data-desk="article-left" data-key="'+id+'" aria-label="前移第 '+(index+1)+' 张" '+(!index?'disabled':'')+'>←</button><button data-desk="article-cover" data-key="'+id+'">'+(isCover?'已作封面':'设为封面')+'</button><button data-desk="article-right" data-key="'+id+'" aria-label="后移第 '+(index+1)+' 张" '+(index===value.assets.length-1?'disabled':'')+'>→</button></div></div>'
  }).join('')
}
function moveArticleImage(id, target) {
  const value=articleSelection(), from=value.assets.indexOf(id)
  if(from<0 || target<0 || target>=value.assets.length || from===target)return
  value.assets.splice(from,1);value.assets.splice(target,0,id)
  setArticleSelection(value.assets,value.coverId)
}
function removeArticleImage(id) {
  const value=articleSelection()
  setArticleSelection(value.assets.filter(x=>x!==id),value.coverId===id?'':value.coverId)
}
async function articleMediaAction(cmd,id) {
  if(cmd==='article-left' || cmd==='article-right') { const value=articleSelection();moveArticleImage(id,value.assets.indexOf(id)+(cmd==='article-left'?-1:1));return true }
  if(cmd==='article-cover') { const value=articleSelection();setArticleSelection(value.assets,id);return true }
  if(cmd==='article-media-reset') { delete articleMedia[articleScope];renderImages();dirty();return true }
  if(cmd==='article-cover-import') {
    const scope=articleScope, owner=coverOwner, ids=await api['pick-images']()
    if(!ids.length)return true
    await sync()
    if(scope!==articleScope || owner!==coverOwner)throw Error('稿件或配图版本已切换，未改动封面')
    const value=articleSelection()
    if(scope)articleMedia[scope]={...articleMedia[scope],coverCandidates:[...new Set([...value.candidates,...ids])]}
    setArticleSelection(value.assets,ids[0]);return true
  }
  if(cmd==='article-source-covers') {
    await save();const owner=coverOwner, result=await api['article-source-covers'](draft.id,draft.revision)
    if(owner!==coverOwner) return true
    await sync();setDraft(result.draft);renderScreen();toast('已读取 '+result.count+' 张项目封面，切换平台即可查看；原文案和通用配图保留');return true
  }
  return false
}
document.getElementById('images').addEventListener('dragstart',e=>{
  const tile=e.target.closest('[data-art-id]');if(!tile || e.target.closest('button.remove-art'))return
  draggedArticleImage=tile.dataset.artId;e.dataTransfer.effectAllowed='move';e.dataTransfer.setData('text/plain',draggedArticleImage);tile.classList.add('dragging')
})
document.getElementById('images').addEventListener('dragover',e=>{
  if(!draggedArticleImage)return;e.preventDefault();e.dataTransfer.dropEffect='move'
  const host=$('images'),rect=host.getBoundingClientRect()
  if(e.clientX<rect.left+50)host.scrollLeft-=25;else if(e.clientX>rect.right-50)host.scrollLeft+=25
  const column=host.closest('.compose-media-scroll')
  if(column){const bounds=column.getBoundingClientRect();if(e.clientY<bounds.top+50)column.scrollTop-=25;else if(e.clientY>bounds.bottom-50)column.scrollTop+=25}
})
document.getElementById('images').addEventListener('drop',e=>{if(!draggedArticleImage)return;e.preventDefault();const tile=e.target.closest('[data-art-id]');if(tile)moveArticleImage(draggedArticleImage,articleSelection().assets.indexOf(tile.dataset.artId));draggedArticleImage=''})
document.getElementById('images').addEventListener('dragend',()=>{draggedArticleImage='';document.querySelectorAll('.art-tile.dragging').forEach(el=>el.classList.remove('dragging'))})
