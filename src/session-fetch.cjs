'use strict'
// Electron 的 net.fetch 不支持 redirect:'manual'：遇到跳转会直接报 “Redirect was cancelled”。
// 这里用 net.request 自己处理：遇到跳转就把 3xx 和 location 原样交回给调用方，由调用方逐跳核对地址再决定是否继续。
const { Readable } = require('node:stream')

function sessionFetch(net, ses, url, options = {}) {
  if (options.redirect !== 'manual') return ses.fetch(url, options)
  return new Promise((resolve, reject) => {
    let settled = false
    const done = (fn, v) => { if (!settled) { settled = true; fn(v) } }
    const req = net.request({ url, method: 'GET', session: ses, useSessionCookies: true, redirect: 'manual' })
    if (options.referrer) try { req.setHeader('Referer', String(options.referrer)) } catch {}
    for (const [k, v] of Object.entries(options.headers || {})) try { req.setHeader(k, String(v)) } catch {}
    const signal = options.signal
    const abort = () => { done(reject, signal?.reason || Error('请求已取消')); try { req.abort() } catch {} }
    if (signal) { if (signal.aborted) return abort(); signal.addEventListener('abort', abort, { once: true }) }
    req.on('redirect', (status, _method, location) => {
      done(resolve, new Response(null, { status: status >= 300 && status < 400 ? status : 302, headers: { location: String(location) } }))
      try { req.abort() } catch {}
    })
    req.on('response', res => {
      const headers = new Headers()
      for (const [k, v] of Object.entries(res.headers || {})) try { headers.set(k, Array.isArray(v) ? v.join(', ') : String(v)) } catch {}
      const empty = [204, 205, 304].includes(res.statusCode)
      if (empty) res.resume?.()
      done(resolve, new Response(empty ? null : Readable.toWeb(res), { status: res.statusCode, headers }))
    })
    req.on('error', e => done(reject, e))
    req.on('abort', () => done(reject, Error('请求已取消')))
    req.end()
  })
}

module.exports = { sessionFetch }
