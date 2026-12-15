const origin = 'https://studio.youtube.com'
const manager = origin + '/'
const channelPattern = /^UC[\w-]{22}$/
const videoPattern = /^[\w-]{11}$/

// Executed only in Studio. A route is not proof of the signed-in channel.
function channelIdentity() {
  if (location.origin !== 'https://studio.youtube.com') throw Error('请在 YouTube Studio 登录频道')
  const cfg = window.ytcfg
  const get = key => cfg?.get?.(key) ?? cfg?.data_?.[key]
  const app = document.querySelector('ytcp-app')
  const ids = [...new Set([get('CHANNEL_ID'), app?.channelId, app?.channel?.channelId].filter(Boolean))]
  if (get('LOGGED_IN') !== true || ids.length !== 1 || !/^UC[\w-]{22}$/.test(ids[0]))
    throw Error('YouTube 尚未返回可核对的已登录频道，请在 Studio 完成登录与频道选择')
  const route = location.pathname.match(/^\/channel\/([^/]+)/)?.[1]
  if (route && route !== ids[0]) throw Error('YouTube 页面频道与登录频道不符')
  const name = app?.channel?.displayName || document.querySelector('#channel-name')?.textContent?.trim() || ids[0]
  const avatarUrl = app?.channel?.avatar?.thumbnails?.at(-1)?.url || document.querySelector('ytcp-navigation-drawer #entity-thumbnail img')?.src || ''
  const subscribers=app?.channel?.subscriberCount
  const followers=/^\d{1,12}$/.test(subscribers) ? Number(subscribers) : null
  return { uid: ids[0], handle: app?.channel?.handle || ids[0], name, avatarUrl, followers }
}
function client(wc) {
  return { self: async () => {
    const result = await wc.executeJavaScript('(()=>{try{return {user:(' + channelIdentity + ')()}}catch(e){return {error:String(e.message)}}})()')
    if (result?.error) throw Error(result.error)
    if (!channelPattern.test(result?.user?.uid || '')) throw Error('YouTube 频道身份返回无效')
    return result.user
  } }
}

// Read exact visible values only. Abbreviations and calendar dates are not exact measurements.
function readRows() {
  const rows = [...document.querySelectorAll('ytcp-video-row')]
  const text = (n, s) => n.querySelector(s)?.innerText?.trim() || ''
  const next = document.querySelector('ytcp-table-footer #navigate-after')
  const previous = document.querySelector('ytcp-table-footer #navigate-before')
  const enabled = n => !!n && !n.disabled && n.getAttribute('aria-disabled') !== 'true' && !n.hasAttribute('disabled')
  return {
    ready: rows.length > 0 && !!next && !!previous || !!document.querySelector('ytcp-video-section .no-videos,ytcp-video-section #empty-state'),
    previous: enabled(previous), more: enabled(next),
    rows: rows.map(r => ({
      href: r.querySelector('a[href*="/video/"]')?.href || '',
      title: text(r, '#video-title'), visibility: text(r, '.tablecell-visibility'),
      date: text(r, '.tablecell-date'),
      exactTime: r.querySelector('.tablecell-date time[datetime]')?.getAttribute('datetime') || '',
      views: text(r, '.tablecell-views'), comments: text(r, '.tablecell-comments'),
      likes: text(r, '.tablecell-likes .likes-count'),
      coverUrl: r.querySelector('img')?.currentSrc || ''
    }))
  }
}
function count(value) {
  const raw = String(value ?? '').trim()
  if (!/^(?:\d+|\d{1,3}(?:,\d{3})+)$/.test(raw)) return null
  const s = raw.replace(/,/g, '')
  return /^\d+$/.test(s) && Number.isSafeInteger(Number(s)) ? Number(s) : null
}
function works(raw, user, cursor = '0') {
  if (!channelPattern.test(user?.uid || '') || !raw?.ready || !Array.isArray(raw.rows))
    throw Error('YouTube 作品列表尚未就绪')
  const seen = new Set()
  const items = raw.rows.map(row => {
    let u
    try { u = new URL(row.href) } catch { throw Error('YouTube 视频链接缺失') }
    const id = u.pathname.match(/^\/video\/([\w-]{11})(?:\/edit)?\/?$/)?.[1]
    if (u.origin !== origin || u.username || u.password || !id || seen.has(id))
      throw Error('YouTube 视频编号未能唯一核对')
    seen.add(id)
    const words = row.visibility + '\n' + row.date
    const status = /草稿|Draft/i.test(words) ? '草稿' : /预定|安排|Scheduled/i.test(words) ? '定时待发布' :
      /私享|私密|Private/i.test(row.visibility) ? '私密' : /不公开|Unlisted/i.test(row.visibility) ? '不公开' :
      /^(公开|Public)$/i.test(row.visibility.trim()) ? '已发布' : '状态待核对'
    let exact = /^\d{4}-\d\d-\d\dT(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d+)?)?(?:Z|[+-]\d\d:\d\d)$/.test(row.exactTime || '') ? Date.parse(row.exactTime) : NaN
    if (Number.isFinite(exact) && new Date(row.exactTime.slice(0,10)+'T00:00:00Z').toISOString().slice(0,10)!==row.exactTime.slice(0,10)) exact=NaN
    return { itemId: id, title: row.title, url: 'https://www.youtube.com/watch?v=' + id,
      coverUrl: row.coverUrl, status,
      publishedAt: status === '已发布' && Number.isFinite(exact) && exact <= Date.now() ? Math.floor(exact / 1000) : null,
      views: count(row.views), comments: count(row.comments), likes: count(row.likes), shares: null, collects: null }
  })
  return { items, next: raw.more ? String(Number(cursor) + 1) : null }
}
async function readPublished(win, account, cursor, itemId, validate) {
  if (!channelPattern.test(account.identity) || !/^\d{1,3}$/.test(String(cursor)) || Number(cursor) > 99 || (itemId && !videoPattern.test(itemId)))
    throw Error('YouTube 频道、视频编号或页码无效')
  const wc = win.webContents
  const bounded = async promise => {
    let timer
    try { return await Promise.race([promise, new Promise((_, reject) => { timer = setTimeout(() => reject(Error('YouTube 页面读取超时')), 20000) })]) }
    finally { clearTimeout(timer) }
  }
  await bounded(win.loadURL(origin + '/channel/' + account.identity + '/videos/upload'))
  const initial = await bounded(client(wc).self()); validate(initial)
  const read = async () => {
    for (let i = 0; i < 25; i++) {
      const raw = await bounded(wc.executeJavaScript('(' + readRows + ')()'))
      if (raw.ready) return raw
      await new Promise(r => setTimeout(r, 200))
    }
    throw Error('YouTube 未显示作品或明确的空列表，请在 Studio 核对')
  }
  let raw = await read()
  if (raw.previous) throw Error('YouTube 初始页码不明确，请在 Studio 核对')
  for (let pageNo = 0; pageNo < 100; pageNo++) {
    const page = works(raw, initial, String(pageNo))
    if ((itemId && page.items.some(w => w.itemId === itemId)) || (!itemId && pageNo === Number(cursor))) {
      const user = await bounded(client(wc).self())
      if (user.uid !== initial.uid) throw Error('YouTube 频道已切换')
      validate(user)
      return { user, page }
    }
    if (!raw.more) break
    const before = raw.rows.map(r => r.href).join('|')
    const moved = await bounded(wc.executeJavaScript(`(()=>{const n=document.querySelector('ytcp-table-footer #navigate-after');if(!n||n.disabled||n.hasAttribute('disabled')||n.getAttribute('aria-disabled')==='true')return false;n.click();return true})()`))
    if (!moved) throw Error('YouTube 翻页状态已改变')
    let changed = false
    for (let i = 0; i < 25; i++) {
      await new Promise(r => setTimeout(r, 200)); raw = await read()
      if (raw.rows.map(r => r.href).join('|') !== before) { changed = true; break }
    }
    if (!changed) throw Error('YouTube 翻页未得到新数据')
  }
  throw Error('没有在该频道找到此视频或页码，未认领同名作品')
}
module.exports = { origin, manager, client, channelIdentity, readRows, works, readPublished, channelPattern, videoPattern }
