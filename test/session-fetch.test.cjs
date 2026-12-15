const test = require('node:test')
const assert = require('node:assert/strict')
const { EventEmitter } = require('node:events')
const { Readable } = require('node:stream')
const { sessionFetch } = require('../src/session-fetch.cjs')

function fakeNet(script) {
  const made = []
  return {
    made,
    request(opts) {
      const req = new EventEmitter()
      req.headers = {}
      req.setHeader = (k, v) => { req.headers[k] = v }
      req.abort = () => { req.aborted = true; req.emit('abort') }
      req.end = () => setImmediate(() => script(req, opts))
      made.push({ opts, req })
      return req
    }
  }
}

test('跳转时把 3xx 和地址交回调用方，不报 Redirect was cancelled', async () => {
  const net = fakeNet(req => req.emit('redirect', 302, 'GET', 'https://v3-web.douyinvod.com/a.mp4'))
  const r = await sessionFetch(net, {}, 'https://www.douyin.com/aweme/v1/play/?x=1', { redirect: 'manual', referrer: 'https://www.douyin.com/user/x' })
  assert.equal(r.status, 302)
  assert.equal(r.headers.get('location'), 'https://v3-web.douyinvod.com/a.mp4')
  assert.equal(net.made[0].opts.redirect, 'manual')
  assert.equal(net.made[0].req.headers.Referer, 'https://www.douyin.com/user/x')
  assert.ok(net.made[0].req.aborted)
})

test('正常响应带上状态、响应头和视频内容', async () => {
  const net = fakeNet(req => {
    const res = Readable.from([Buffer.from('abc'), Buffer.from('def')])
    res.statusCode = 200
    res.headers = { 'content-type': ['video/mp4'], 'content-length': '6' }
    req.emit('response', res)
  })
  const r = await sessionFetch(net, {}, 'https://v3-web.douyinvod.com/a.mp4', { redirect: 'manual' })
  assert.equal(r.status, 200)
  assert.equal(r.headers.get('content-type'), 'video/mp4')
  assert.equal(Buffer.from(await r.arrayBuffer()).toString(), 'abcdef')
})

test('超时会取消请求；不是 manual 时仍走原来的 fetch', async () => {
  const net = fakeNet(() => {})
  const c = new AbortController()
  const p = sessionFetch(net, {}, 'https://www.douyin.com/x', { redirect: 'manual', signal: c.signal })
  c.abort(Error('超时'))
  await assert.rejects(p, /超时/)
  let used = null
  await sessionFetch(net, { fetch: (u, o) => { used = [u, o.redirect]; return 'ok' } }, 'https://a.douyin.com', { redirect: 'follow' })
  assert.deepEqual(used, ['https://a.douyin.com', 'follow'])
})
