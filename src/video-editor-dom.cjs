// Serialized into the official editor, including the WebView2 host.
function editorRoot(platform) {
  if(platform==='instagram'){
    const nodes=[...document.querySelectorAll('[role=dialog][data-fatio-reels=active]')].filter(n=>n.getClientRects().length&&!n.closest('[hidden],[aria-hidden=true]'))
    return nodes.length===1?nodes[0]:document.createDocumentFragment()
  }
  if (platform === 'youtube') {
    const nodes = [...document.querySelectorAll('ytcp-uploads-dialog,ytcp-uploads-file-picker')].filter(n =>
      n.getClientRects().length && !n.closest('[hidden],[aria-hidden=true]'))
    const outer = nodes.filter(n => !nodes.some(p => p !== n && p.contains(n)))
    return outer.length === 1 ? outer[0] : document.createDocumentFragment()
  }
  if (platform === 'channels') {
    const app = document.querySelector('wujie-app')?.shadowRoot
    if (app) return app
    for (const frame of document.querySelectorAll('iframe')) {
      const doc = frame.contentDocument
      if (doc && doc.location.origin === location.origin && doc.location.pathname === '/micro/content/post/create') return doc
    }
  }
  return document
}
function editorExpression(platform, href, action, ...args) {
  return 'location.href === ' + JSON.stringify(href) + ' ? (' + action + ')((' +
    editorRoot + ')(' + JSON.stringify(platform) + '),...' + JSON.stringify(args) + ') : null'
}
module.exports = { editorRoot, editorExpression }
