'use strict'
let composePane = 'content', composeKind = ''
function prepareComposeWorkbench() {
  const editor = document.querySelector('#write > .editor'), settings = document.querySelector('#write > .settings')
  if (!editor.querySelector('.compose-workspace')) {
    const workspace = document.createElement('div'), copy = document.createElement('div'), media = document.createElement('div')
    workspace.className = 'compose-workspace'; copy.className = 'compose-copy'; media.className = 'compose-media-scroll'
    const label = id => document.querySelector('label[for="'+id+'"]').closest('.field-line')
    copy.append(label('title'),$('title'),label('body'),$('body'),$('video-tag-field'),editor.querySelector('.editor-foot'))
    media.append($('article-art'),$('video-panel'))
    workspace.append(copy,media)
    const toolbar = document.createElement('div');toolbar.className='compose-mobile-tools'
    toolbar.innerHTML='<div class="compose-pane-switch"><button data-compose-pane="content">标题与正文</button><button data-compose-pane="media">素材与封面</button></div><button class="outline compose-settings-trigger" data-compose-settings>发布设置</button>'
    editor.append(toolbar,workspace)
    const head = document.createElement('div'), scroll = document.createElement('div')
    head.className='compose-settings-head';scroll.className='compose-settings-scroll'
    head.append($('assist-tabs'))
    head.insertAdjacentHTML('beforeend','<button class="compose-settings-close icon" data-compose-settings-close aria-label="关闭发布设置">'+icon('x')+'</button>')
    scroll.append($('assist-pane'),$('pub-options'))
    settings.append(head,scroll,document.querySelector('#write > .publish-bar'))
  }
  if (composeKind !== screen) {composeKind=screen;composePane=screen==='video'?'media':'content'}
  document.body.dataset.composePane=composePane
  document.querySelectorAll('button[data-compose-pane]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.composePane===composePane)))
}
document.addEventListener('click',e=>{
  const pane=e.target.closest('button[data-compose-pane]')
  if(pane){composePane=pane.dataset.composePane;document.body.dataset.composePane=composePane;document.querySelectorAll('button[data-compose-pane]').forEach(b=>b.setAttribute('aria-pressed',String(b===pane)));return}
  if(e.target.closest('[data-compose-settings]'))document.body.classList.add('compose-settings-open')
  if(e.target.closest('[data-compose-settings-close]'))document.body.classList.remove('compose-settings-open')
})
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&!document.getElementById('dialog').open)document.body.classList.remove('compose-settings-open')})
