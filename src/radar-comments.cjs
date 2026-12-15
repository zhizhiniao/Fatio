'use strict'
// 选题雷达：读取一条作品的公开热评。只读，不点赞、不评论。
const { setTimeout: delay } = require('node:timers/promises')

function likeCount(v) {
  const t = String(v ?? '0').trim()
  const n = parseFloat(t.replace(/[^\d.]/g, '')) || 0
  return Math.round(/万|w/i.test(t) ? n * 1e4 : n)
}

function commentRows(platform, data, videoId) {
  if (platform === 'douyin') {
    if (data?.status_code !== 0 || !Array.isArray(data.comments)) return null
    return data.comments.filter(c => String(c.aweme_id || videoId) === String(videoId) && c.text).map(c => ({ id: String(c.cid), text: c.text, likes: Number(c.digg_count) || 0, url: '' }))
  }
  if (platform === 'xhs') {
    const list = data?.data?.comments
    if (!data?.success || !Array.isArray(list)) return null
    return list.filter(c => c.content && String(c.note_id || videoId) === String(videoId)).map(c => ({ id: String(c.id), text: c.content, likes: likeCount(c.like_count), url: '' }))
  }
  return null
}

function isCommentApi(platform, url, videoId) {
  const u = URL.parse(url)
  if (!u || u.protocol !== 'https:') return false
  if (platform === 'douyin') return /(^|\.)douyin\.com$/.test(u.hostname) && u.pathname === '/aweme/v1/web/comment/list/' && u.searchParams.get('aweme_id') === String(videoId)
  if (platform === 'xhs') return /(^|\.)xiaohongshu\.com$/.test(u.hostname) && u.pathname === '/api/sns/web/v2/comment/page' && u.searchParams.get('note_id') === String(videoId)
  return false
}

async function readComments(win, target, videoId, workUrl, { limit = 100, timeout = 25000 } = {}) {
  if (!['douyin', 'xhs'].includes(target.platform)) throw Error('这个平台暂不支持读取评论')
  const wc = win.webContents, dbg = wc.debugger, pending = new Set(), rows = new Map()
  const onMessage = async (_e, method, params) => {
    if (method === 'Network.responseReceived' && params.response.status === 200 && isCommentApi(target.platform, params.response.url, videoId)) pending.add(params.requestId)
    else if (method === 'Network.loadingFinished' && pending.delete(params.requestId)) {
      try {
        const body = await dbg.sendCommand('Network.getResponseBody', { requestId: params.requestId })
        const data = JSON.parse(body.base64Encoded ? Buffer.from(body.body, 'base64').toString() : body.body)
        for (const r of commentRows(target.platform, data, videoId) || []) rows.set(r.id, { ...r, url: workUrl })
      } catch {}
    }
  }
  try {
    await win.loadURL('about:blank')
    dbg.attach('1.3')
    dbg.on('message', onMessage)
    await dbg.sendCommand('Network.enable')
    void win.loadURL(workUrl).catch(() => {})
    const end = Date.now() + timeout
    let last = 0, still = 0
    while (Date.now() < end && !win.isDestroyed() && rows.size < limit) {
      await delay(1200)
      // 往下滚动评论区，让页面加载下一页评论。
      await wc.executeJavaScript(`(()=>{document.querySelectorAll('video,audio').forEach(v=>{v.muted=true;v.pause()});const box=[...document.querySelectorAll('[data-e2e="comment-list"],.comments-container,.note-scroller,.comment-mainContent')].find(e=>e.scrollHeight>e.clientHeight)||document.scrollingElement;box.scrollBy(0,1600);const b=[...document.querySelectorAll('button,div,span')].find(e=>/^(查看更多评论|展开更多|加载更多)$/.test(e.textContent.trim()));if(b)b.click()})()`).catch(() => {})
      if (rows.size === last) { if (++still >= 4 && rows.size) break } else { still = 0; last = rows.size }
    }
    if (!rows.size) throw Error('没有读到评论，可能需要先在主页登录，或作品关闭了评论')
    return [...rows.values()].sort((a, b) => b.likes - a.likes).slice(0, limit)
  } finally {
    try { dbg.removeListener('message', onMessage); if (dbg.isAttached()) dbg.detach() } catch {}
    if (!win.isDestroyed()) win.destroy()
  }
}

module.exports = { readComments, commentRows, isCommentApi }
