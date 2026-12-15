const fs = require('node:fs/promises')
const path = require('node:path')
const { createHash } = require('node:crypto')

const platforms = { xiaohongshu: '小红书', channels: '视频号', douyin: '抖音', 'x-post': 'X' }
const draftsPath = '.postvela/xiaohongshu-drafts'
async function inside(root, relative) {
  if (typeof relative !== 'string' || !relative || path.isAbsolute(relative) || relative.split(/[\\/]/).includes('..')) throw Error('禾高子素材路径无效')
  const real = await fs.realpath(path.join(root, relative))
  const rel = path.relative(await fs.realpath(root), real)
  if (!rel || path.isAbsolute(rel) || rel === '..' || rel.startsWith('..' + path.sep)) throw Error('禾高子素材不在仓库内')
  return real
}
async function read(root, name) {
  if (!/^[a-f0-9]{64}\.json$/.test(name)) throw Error('禾高子稿件无效')
  const file = await inside(root, draftsPath + '/' + name)
  if ((await fs.stat(file)).size > 4 * 1024 * 1024) throw Error('禾高子稿件超过 4 MB')
  return JSON.parse(await fs.readFile(file, 'utf8'))
}
function describe(d, name, platform) {
  const set = d.quickTransform?.articleCards?.[platform]
  if (!platforms[platform] || !set?.pages?.length || set.contentHash !== d.contentHash || typeof d.sourcePath !== 'string') return null
  const title = path.posix.basename(d.sourcePath.replaceAll('\\', '/'), '.md')
  const body = typeof set.caption === 'string' ? set.caption : ''
  const revision = createHash('sha256').update(JSON.stringify([title, body, set.pages])).digest('hex')
  return { key: name + ':' + platform, label: title, platform, platformLabel: platforms[platform], count: set.pages.length, ratio: set.ratio, updatedAt: d.updatedAt, identity: d.sourcePath + '#' + platform, revision, body, sourcePath: d.sourcePath }
}
async function list(root) {
  let files
  try { files = await fs.readdir(await inside(root, draftsPath)) } catch (e) { if (e.code === 'ENOENT') return { items: [], warnings: 0 }; throw e }
  const latest = new Map()
  let warnings = 0
  const names = files.filter(n => /^[a-f0-9]{64}\.json$/.test(n))
  for (let start = 0; start < names.length; start += 12) {
    const batch = names.slice(start, start + 12)
    const results = await Promise.allSettled(batch.map(name => read(root, name)))
    for (const [index, result] of results.entries()) {
      if (result.status === 'rejected') { warnings++; continue }
      const name = batch[index], d = result.value
      for (const platform of Object.keys(platforms)) {
        const item = describe(d, name, platform)
        if (item && (!latest.has(item.identity) || Date.parse(item.updatedAt) > Date.parse(latest.get(item.identity).updatedAt))) latest.set(item.identity, item)
      }
    }
  }
  return { items: [...latest.values()].sort((a,b) => (Date.parse(b.updatedAt) || 0) - (Date.parse(a.updatedAt) || 0)), warnings }
}
async function inspect(root, key) {
  const [name, platform, extra] = key.split(':')
  if (extra || !platforms[platform]) throw Error('禾高子稿件无效')
  const d = await read(root, name), item = describe(d, name, platform)
  if (!item) throw Error('图片尚未保存，请回禾高子点击「保存图片供发条使用」')
  await inside(root, d.sourcePath)
  if (item.count > 64) throw Error('当前稿件超过发条单稿 64 张图片容量，请先在禾高子按批次导出')
  const pages = [...d.quickTransform.articleCards[platform].pages].sort((a,b) => a.pageNumber - b.pageNumber)
  const verified = []
  for (const [i, p] of pages.entries()) {
    if (p.pageNumber !== i + 1 || !/\.png$/i.test(p.vaultPath)) throw Error('禾高子页码或格式无效，请重新保存图片')
    const image = await inside(root, p.vaultPath), stat = await fs.stat(image)
    if (!stat.isFile() || !stat.size) throw Error('禾高子分页图片为空')
    verified.push({ number: i + 1, image, kind: 'static' })
  }
  return { ...item, title: item.label, folder: path.dirname(verified[0].image), pages: verified }
}
async function related(root, key, selected) {
  const name = key.split(':')[0], d = await read(root,name)
  return Promise.all(Object.keys(platforms).filter(p=>describe(d,name,p)).map(p=>p===selected.platform?selected:inspect(root,name+':'+p)))
}
module.exports = { list, inspect, related }
