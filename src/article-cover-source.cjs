const fs = require('node:fs/promises'), path = require('node:path'), { createHash } = require('node:crypto')
async function within(root, file) {
  const base = await fs.realpath(root), real = await fs.realpath(file), rel = path.relative(base,real)
  if (path.isAbsolute(rel) || rel === '..' || rel.startsWith('..'+path.sep)) throw Error('平台封面超出绑定的制作目录')
  return real
}
async function discover(root, sourcePath, projectRoot) {
  const note = await within(root,path.join(root,sourcePath))
  if ((await fs.stat(note)).size > 600000) throw Error('原稿超过 600 KB')
  const text = await fs.readFile(note,'utf8'), front = text.match(/^---\r?\n([\s\S]*?)\r?\n---/)?.[1] || ''
  const property = key => (front.match(new RegExp('^'+key+':\\s*(.+)$','m'))?.[1] || '').trim().replace(/^["']|["']$/g,'')
  const project = property('production_project'), items = [], warnings = []
  const mapping = {'小红书':'xhs','公众号首图':'wechat','抖音主页':'douyin','抖音全屏':'douyin','视频号主页':'channels','视频号兼容备选':'channels','X':'x'}
  if (project && projectRoot) {
    let real
    try { real = await within(projectRoot,project) } catch(e) { if(e.code==='ENOENT') warnings.push('制作工程不可达，可手动导入封面'); else throw e }
    if (real) {
      try {
        const file = await within(real,path.join(real,'平台封面清单.json'))
        if ((await fs.stat(file)).size > 600000) throw Error('平台封面清单过大')
        const manifest = JSON.parse(await fs.readFile(file,'utf8'))
        if (!Array.isArray(manifest.items) || manifest.items.length > 64) throw Error('平台封面清单格式无效')
        for (const row of manifest.items) {
          const platform = mapping[row.platform]
          if (!platform) continue
          const image = await within(real,path.resolve(real,row.file))
          if (!/\.(png|jpe?g|webp)$/i.test(image)) throw Error('平台封面格式不支持')
          const stat = await fs.stat(image)
          if (!stat.isFile() || stat.size > 10*1024*1024) throw Error('平台封面为空或超过 10 MB')
          if (row.sha256 && createHash('sha256').update(await fs.readFile(image)).digest('hex') !== row.sha256) throw Error('平台封面与清单校验值不同：'+row.platform)
          items.push({platform,file:image,label:row.platform,primary:!['抖音全屏','视频号兼容备选'].includes(row.platform)})
        }
      } catch(e) { if(e.code!=='ENOENT') throw e }
    }
  }
  if (!items.some(i=>i.platform==='wechat') && property('cover')) {
    try {
      const file = await within(root,path.resolve(path.dirname(note),property('cover')))
      if (/\.(png|jpe?g|webp)$/i.test(file)) items.push({platform:'wechat',file,label:'原稿封面',primary:true})
    } catch(e) { if(e.code==='ENOENT') warnings.push('原稿封面路径不可达，可手动导入封面');else throw e }
  }
  return { items, warnings }
}
function assign(draft, rows, ids, platformAssets = {}) {
  const next = structuredClone(draft.articleMedia || {}), all = new Set(ids)
  const common = draft.assets.filter(id=>!all.has(id))
  const scopeKeys = new Set([...Object.keys(platformAssets),...rows.map(r=>r.platform)])
  for (const platform of scopeKeys) {
    const matches = rows.map((r,i)=>({...r,id:ids[i]})).filter(r=>r.platform===platform)
    const old = next[platform] || {}
    const preferred = matches.filter(r=>r.primary)
    const selected = preferred.length===1?preferred[0]:matches.length===1?matches[0]:null
    next[platform] = { ...old, assets:old.assets ?? platformAssets[platform] ?? common, coverCandidates:[...new Set([...(old.coverCandidates || []),...matches.map(r=>r.id)])] }
    if (!Object.hasOwn(old,'coverId') && selected) next[platform].coverId=selected.id
  }
  return next
}
module.exports = { discover, assign }
