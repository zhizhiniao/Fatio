const path = require('node:path')
const fs = require('node:fs')
const { Readable } = require('node:stream')
function previewMedia(store, root, req, productionRoot) {
  const url = new URL(req.url),
    id = url.pathname.slice(1)
  if (req.method !== 'GET') return new Response(null,{status:404})
  if (productionRoot && url.hostname==='material') {
    const mime={jpg:'image/jpeg',jpeg:'image/jpeg',png:'image/png',webp:'image/webp',gif:'image/gif',mp3:'audio/mpeg',wav:'audio/wav',m4a:'audio/mp4',flac:'audio/flac',ogg:'audio/ogg',mp4:'video/mp4',mov:'video/quicktime',webm:'video/webm',mkv:'video/x-matroska'}
    const ext=path.extname(id).slice(1)
    if(!/^[a-f0-9]{64}\.[a-z0-9]+$/.test(id)||!Object.hasOwn(mime,ext))return new Response(null,{status:404})
    const file=path.join(productionRoot,'materials',id),stat=fs.statSync(file,{throwIfNoEntry:false})
    return stat?.isFile()&&stat.size?videoResponse(file,stat.size,req,mime[ext]):new Response(null,{status:404})
  }
  if (productionRoot && ['production','preview'].includes(url.hostname)) {
    const saved=url.hostname==='production'
    if (!(saved?/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/:/^[0-9a-f]{64}$/).test(id))
      return new Response(null,{status:404})
    const file=saved?path.join(productionRoot,'downloads',id+'.mp4'):path.join(productionRoot,'cache','preview-'+id+'.mp4')
    const stat=fs.statSync(file,{throwIfNoEntry:false})
    if(!stat?.isFile()||!stat.size)return new Response(null,{status:404})
    return videoResponse(file,stat.size,req)
  }
  if (!/^[0-9a-f]{64}$/.test(id))
    return new Response(null, { status: 404 })
  if (url.hostname === 'image') {
    const a = store.asset(id, true)
    return a
      ? new Response(a.bytes, { headers: { 'Content-Type': a.mime } })
      : new Response(null, { status: 404 })
  }
  const row =
    url.hostname === 'video' &&
    store.db.prepare('SELECT filename,size FROM videos WHERE id=?').get(id)
  if (!row || path.basename(row.filename) !== row.filename)
    return new Response(null, { status: 404 })
  const file = path.join(root, row.filename)
  if (!fs.existsSync(file) || fs.statSync(file).size !== row.size)
    return new Response(null, { status: 404 })
  return videoResponse(file,row.size,req)
}
function videoResponse(file,size,req,mime) {
  const headers = {
    'Access-Control-Allow-Origin': '*',
    'Content-Type':
      mime || (path.extname(file) === '.webm'
        ? 'video/webm'
        : path.extname(file) === '.mov'
          ? 'video/quicktime'
          : 'video/mp4'),
    'Accept-Ranges': 'bytes'
  }
  const range = req.headers.get('range')
  let start = 0,
    end = size - 1
  if (range) {
    const m = /^bytes=(\d*)-(\d*)$/.exec(range)
    if (!m || (!m[1] && !m[2]))
      return new Response(null, {
        status: 416,
        headers: { 'Content-Range': 'bytes */' + size }
      })
    start = m[1] ? Number(m[1]) : Math.max(0, size - Number(m[2]))
    end = m[1] && m[2] ? Math.min(Number(m[2]), end) : end
    if (start > end || start >= size)
      return new Response(null, {
        status: 416,
        headers: { 'Content-Range': 'bytes */' + size }
      })
    headers['Content-Range'] = 'bytes ' + start + '-' + end + '/' + size
  }
  headers['Content-Length'] = String(end - start + 1)
  return new Response(
    Readable.toWeb(fs.createReadStream(file, { start, end })),
    { status: range ? 206 : 200, headers }
  )
}
module.exports = { previewMedia }
