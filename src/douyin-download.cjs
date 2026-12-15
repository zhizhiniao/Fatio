'use strict'

function workMediaUrls(item, target, video) {
  if (String(item?.aweme_id) !== video || item?.author?.sec_uid !== target.uid)
    throw Error('抖音未返回与这位博主匹配的作品详情')
  if (item.status?.is_delete || Number(item.status?.private_status) > 0 || item.video_control?.allow_play === false)
    throw Error('当前作品未公开或无法播放')
  const media = item.video || {}
  if (Number(media.is_drm) > 0) throw Error('该作品使用受保护的媒体格式')
  const variants = Array.isArray(media.bit_rate) ? [...media.bit_rate].sort((a,b)=>b.bit_rate-a.bit_rate) : []
  const addresses = []
  if ([true,1].includes(item.video_control?.allow_download)) addresses.push(media.download_addr)
  for (const variant of [...variants,media]) {
    if (Number(variant.is_drm) > 0) continue
    addresses.push(variant.play_addr)
  }
  const urls = addresses.flatMap(addr => Array.isArray(addr?.url_list) ? addr.url_list : []).filter(raw => {
    const u = typeof raw === 'string' && URL.parse(raw)
    return u?.protocol === 'https:' && !u.username && !u.password && !u.port &&
      /(^|\.)(douyin\.com|douyinvod\.com|douyincdn\.com|bytecdn\.cn)$/.test(u.hostname)
  })
  if (!urls.length) throw Error('当前作品页未提供可保存的视频文件，请在博主主页核对播放状态')
  return [...new Set(urls)].slice(0,18)
}

async function resolveDouyinDownload(win, target, video, workUrl) {
  const wc = win.webContents, inspector = wc.debugger, pending = new Set()
  let timer, onMessage
  try {
    await win.loadURL('about:blank')
    inspector.attach('1.3')
    await inspector.sendCommand('Network.enable')
    return await new Promise((resolve,reject) => {
      const unavailable = () => reject(Error('抖音暂未返回这条作品的详情，请先在博主主页确认登录或验证状态'))
      timer = setTimeout(unavailable,18000)
      win.once('closed', unavailable)
      onMessage = async (_event, method, p) => {
        if (method === 'Network.responseReceived') {
          const u = URL.parse(p.response.url)
          if (u?.origin === 'https://www.douyin.com' && u.pathname === '/aweme/v1/web/aweme/detail/' &&
              u.searchParams.get('aweme_id') === video && p.response.status === 200) pending.add(p.requestId)
        } else if (method === 'Network.loadingFinished' && pending.delete(p.requestId) && p.encodedDataLength < 8e6) {
          try {
            const body = await inspector.sendCommand('Network.getResponseBody',{requestId:p.requestId})
            const detail = JSON.parse(body.base64Encoded ? Buffer.from(body.body,'base64').toString() : body.body)
            if (detail.status_code !== 0 || !detail.aweme_detail) return unavailable()
            resolve(workMediaUrls(detail.aweme_detail,target,video))
          } catch (error) { reject(error instanceof SyntaxError ? Error('抖音未返回可核对的作品详情') : error) }
        }
      }
      inspector.on('message',onMessage)
      void win.loadURL(workUrl).catch(unavailable)
    })
  } finally {
    clearTimeout(timer)
    if (onMessage) inspector.removeListener('message',onMessage)
    if (!win.isDestroyed()) win.destroy()
  }
}

module.exports = {resolveDouyinDownload, workMediaUrls}
