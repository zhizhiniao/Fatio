const fs = require('node:fs/promises'), path = require('node:path'), { createHash, randomUUID } = require('node:crypto')
const START = '<!-- fatio-ai:start -->', END = '<!-- fatio-ai:end -->', H = 3600000
const fields = ['views', 'likes', 'comments', 'collects', 'shares']
const hash = s => createHash('sha256').update(s).digest('hex')
function scalar(s = '') { s = s.trim(); if (s.startsWith('"')) { try { return JSON.parse(s) } catch {} } return s.replace(/^'(.*)'$/, (_, v) => v.replace(/''/g, "'")) }
function props(text) {
  const front = /^\uFEFF?---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/.exec(text)?.[1] || '', out = {}
  for (const match of front.matchAll(/^([\w-]+):[ \t]*(.*)$/gm)) out[match[1]] = scalar(match[2])
  const links = /^published_links:[ \t]*(.*)(?:\r?\n((?:[ \t]+-[^\n]*(?:\r?\n|$))*))?/m.exec(front)
  try { out.links = links?.[1]?.trim().startsWith('[') ? JSON.parse(links[1]) : [...(links?.[2] || '').matchAll(/^[ \t]+-[ \t]+(.+)$/gm)].map(m => scalar(m[1])) } catch { out.links = [] }
  if (!Array.isArray(out.links)) out.links = []
  return out
}
function validId(value) { return typeof value === 'string' && value.length > 0 && value.length <= 180 && !/[<>:"/\\|?*\x00-\x1f]/.test(value) && !/[. ]$/.test(value) && !/^\./.test(value) && !/^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(value) }
function urlKey(value) { try { const u = new URL(value); if (!['https:', 'http:'].includes(u.protocol)) return ''; u.hash = ''; u.searchParams.sort(); return u.href } catch { return '' } }
function blocks(text, start, end) {
  const a = [...text.matchAll(new RegExp(start.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'g'))], b = [...text.matchAll(new RegExp(end.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'g'))]
  if (a.length !== b.length || a.length > 1 || (a.length && a[0].index >= b[0].index)) throw Error('复盘自动区块不完整，未写入')
  return a.length ? [a[0].index, b[0].index + end.length] : null
}
function section(text, title) {
  const protectedAreas = [blocks(text, '<!-- fatio-auto:start -->', '<!-- fatio-auto:end -->'), blocks(text, START, END)].filter(Boolean)
  const headers = [...text.matchAll(/^## +(.+?)\r?$/gm)].filter(m => !protectedAreas.some(([a, b]) => m.index >= a && m.index < b))
  const index = headers.findIndex(m => m[1].trim() === title)
  if (index < 0) return null
  const start = headers[index].index + headers[index][0].length
  let end = headers[index + 1]?.index ?? text.length
  const comment = text.indexOf('<!--', start); if (comment >= start && comment < end) end = comment
  return { start, end, text: text.slice(start, end).trim() }
}
function edit(text, reason, next, confirmed) {
  for (const [title, value] of [['可能的原因', reason], ['下次试什么', next]]) {
    if (typeof value !== 'string' || value.length > 30000 || /<!--|^---\s*$|^#{1,2}\s/m.test(value)) throw Error('请只填写本节正文，不加入属性、标题或自动区块标记')
    const area = section(text, title)
    text = area ? text.slice(0, area.start) + '\n\n' + value.trim() + '\n\n' + text.slice(area.end) : text + '\n## ' + title + '\n\n' + value.trim() + '\n'
  }
  if (confirmed) {
    const fm = /^---\r?\n[\s\S]*?\r?\n---/.exec(text)
    if (!fm) throw Error('复盘缺少属性区')
    const front = /^review_status:/m.test(fm[0]) ? fm[0].replace(/^review_status:.*$/m, 'review_status: confirmed') : fm[0].replace(/^---\r?\n/, '---\nreview_status: confirmed\n')
    text = front + text.slice(fm[0].length)
  }
  return text
}
async function inside(root, file) {
  const realRoot = await fs.realpath(root), real = await fs.realpath(file), rel = path.relative(realRoot, real)
  if (!rel || path.isAbsolute(rel) || rel === '..' || rel.startsWith('..' + path.sep)) throw Error('复盘路径不在仓库内')
  return real
}
async function read(file) { const stat = await fs.stat(file); if (!stat.isFile() || stat.size > 600000) throw Error('复盘或主稿超过600KB'); return fs.readFile(file, 'utf8') }
class ObsidianReview {
  constructor(store, root, generate) {
    Object.assign(this, { store, db: store.db, root, generate })
    this.db.exec('CREATE TABLE IF NOT EXISTS obsidian_review_links(workId TEXT PRIMARY KEY REFERENCES native_works(id),contentId TEXT NOT NULL,root TEXT)')
    if(!this.db.prepare('PRAGMA table_info(obsidian_review_links)').all().some(c=>c.name==='root'))this.db.exec('ALTER TABLE obsidian_review_links ADD COLUMN root TEXT')
  }
  async catalog() {
    const root = this.root(); if (!root) throw Error('请先在设置中绑定 Obsidian 仓库')
    const base = path.join(root, '04_图文工作台'), found = []
    for (const stage of ['02 制作中', '03已发布', '03', '05 归档']) {
      const folder = path.join(base, stage)
      for (const entry of await fs.readdir(folder, { withFileTypes: true }).catch(e => { if (e.code === 'ENOENT') return []; throw e })) {
        if (!entry.isDirectory() || /^[._]/.test(entry.name)) continue
        const dir = await inside(root, path.join(folder, entry.name))
        for (const name of await fs.readdir(dir, { withFileTypes: true })) {
          if (!name.isFile() || !/\.md$/i.test(name.name) || /^[._]/.test(name.name)) continue
          const file = await inside(root, path.join(dir, name.name)), p = props(await read(file))
          if (p.type !== 'content' || !validId(p.content_id)) continue
          found.push({ id: p.content_id, title: String(p.title || path.basename(file, '.md')), file, relative: path.relative(root, file).replaceAll('\\', '/'), links: p.links.filter(u => typeof u === 'string') })
          if (found.length > 2000) throw Error('内容项目超过2000份，请缩小绑定范围')
        }
      }
    }
    return found
  }
  work(workId) { const w = this.db.prepare('SELECT * FROM native_works WHERE id=?').get(workId); if (!w) throw Error('作品不存在'); return w }
  async setupStatus(){
    const root=this.root(),reviewDir=root?path.join(root,'04_图文工作台','04 临时复盘'):''
    try{if(!root)throw Error('尚未选择复盘仓库');if(!(await fs.stat(reviewDir)).isDirectory())throw Error('未找到复盘文件夹');const projects=await this.catalog();return {root,reviewDir,ready:true,projectCount:projects.length}}
    catch(e){return {root,reviewDir,ready:false,projectCount:0,message:e.code==='ENOENT'?'没有找到复盘目录，请选择正确的Obsidian仓库':e.message}}
  }
  async context(workId) {
    const work = this.work(workId), items = await this.catalog(), saved = this.db.prepare('SELECT contentId FROM obsidian_review_links WHERE workId=? AND root=?').get(workId,this.root())?.contentId
    const matched = saved ? items.filter(i => i.id === saved) : items.filter(i => i.links.some(u => urlKey(u) === urlKey(work.url) && urlKey(u)))
    if (matched.length !== 1) return { root: this.root(), items: items.map(({ id, title, relative }) => ({ id, title, relative })), content: null, linkState:matched.length>1?'ambiguous':'unlinked', message:matched.length>1?'匹配到多份主稿，请手动确认。':'' }
    const content = matched[0]
    if (items.filter(i => i.id === content.id).length !== 1) throw Error('这份主稿有重复记录，暂时无法关联')
    const folder = await inside(this.root(), path.join(this.root(), '04_图文工作台', '04 临时复盘')), file = path.join(folder, content.id + '.md')
    let text = '', exists = false
    try { await inside(this.root(), file); text = await read(file); exists = true } catch (e) { if (e.code !== 'ENOENT') throw e }
    if (exists && (props(text).content_id !== content.id || props(text).type !== 'content-review')) throw Error('复盘记录与主稿的content_id不匹配')
    if (!exists) text = `---\ntype: content-review\ncontent_id: ${content.id}\nreview_status: draft\n---\n\n# 复盘：${content.title.replace(/[\r\n]/g, ' ')}\n\n对应项目：[[${content.relative.replace(/\.md$/i, '')}]]\n\n## 可能的原因\n\n## 下次试什么\n`
    return { root: this.root(), content, file, exists, text, etag: exists ? hash(text) : null, status: props(text).review_status, reason: section(text, '可能的原因')?.text || '', next: section(text, '下次试什么')?.text || '' }
  }
  async link(workId, contentId) {
    this.work(workId);if(!contentId)throw Error('请先选择主稿'); const items = await this.catalog()
    if (items.filter(i => i.id === contentId).length !== 1) throw Error('这份主稿不存在或有重复记录，请在 Obsidian 中核对')
    this.db.prepare('INSERT OR REPLACE INTO obsidian_review_links(workId,contentId,root) VALUES(?,?,?)').run(workId, contentId, this.root())
    return this.context(workId)
  }
  async commit(context, text) {
    if(Buffer.byteLength(text,'utf8')>600000)throw Error('写回后复盘将超过600KB，请先精简已有内容')
    if (this.root() !== context.root) throw Error('仓库绑定已改变，请重新打开复盘')
    await inside(context.root, path.dirname(context.file))
    const lockFile = context.file + '.fatio-lock', temp = path.join(path.dirname(context.file), '.' + context.content.id + '-' + randomUUID() + '.tmp')
    let lock
    try {
      lock = await fs.open(lockFile, 'wx')
      let current = null
      try { await inside(context.root, context.file); current = hash(await read(context.file)) } catch (e) { if (e.code !== 'ENOENT') throw e }
      if (current !== context.etag) throw Error('Obsidian复盘已被其他操作修改，请重新读取后再保存；本次没有覆盖')
      await fs.writeFile(temp, text, { flag: 'wx' }); await fs.rename(temp, context.file)
    } catch (e) { if (e.code === 'EEXIST' && !lock) throw Error('复盘正在被另一写入操作使用，请稍后重试'); throw e }
    finally { await fs.unlink(temp).catch(() => {}); if (lock) { await lock.close(); await fs.unlink(lockFile) } }
    return { file: context.file, contentId: context.content.id }
  }
  async save(workId, input) {
    const c = await this.context(workId); if (!c.content) throw Error(c.message)
    if (c.etag !== input.etag) throw Error('Obsidian复盘已改变，请重新读取')
    return this.commit(c, edit(c.text, input.reason, input.next, input.confirmed === true))
  }
  evidence(context, workId) {
    const data = require('./nas-export.cjs').collect(this.db)
    const current = this.work(workId), ids = new Set(this.db.prepare('SELECT workId FROM obsidian_review_links WHERE contentId=? AND root=?').all(context.content.id,this.root()).map(r => r.workId))
    const works = data.works.filter(w => w.fatio_id === workId || ids.has(w.fatio_id) || context.content.links.some(u => urlKey(u) && urlKey(u) === urlKey(w.url)))
    const rows = works.map(w => {
      const samples = data.metrics.filter(s => s.work_id === w.id)
      const pick = (low, high, target) => !w.posted_at ? null : samples.filter(s => s.t - w.posted_at >= low * H && s.t - w.posted_at <= high * H).sort((a, b) => Math.abs(a.t - w.posted_at - target * H) - Math.abs(b.t - w.posted_at - target * H))[0] || null
      return { ...w, latest: samples.at(-1) || null, at24h: pick(20, 30, 24), at7d: pick(144, 192, 168) }
    })
    const same = require('./same-age-review.cjs').readSameAge(this.db, { accountId: current.accountId, ageHours: 24 })
    return { generatedAt: Date.now(), rows, sameAge: same.rows.filter(w => w.workId === workId), notes: same.notes }
  }
  async analyze(workId, update = () => {}) {
    const c = await this.context(workId); if (!c.content) throw Error(c.message)
    const evidence = this.evidence(c, workId)
    update('正在用本机 Codex 分析采样、对照和已有复盘；可继续使用发条')
    const answer = await this.generate({ title: c.content.title, body: JSON.stringify({ evidence, existingReview: c.text.slice(0, 60000) }), field: '作品复盘', images: [], kind: 'review' })
    if (typeof answer.text !== 'string' || !answer.text.trim() || answer.text.length > 60000 || /<!--\s*fatio-|^---\s*$/m.test(answer.text)) throw Error('AI返回的复盘格式无效，未写入')
    const ai = `${START}\n## AI 分析候选（待本人审阅）\n\n生成于 ${new Date().toISOString()}；数据仅含本机采样，未观看完整作品。\n\n${answer.text.trim()}\n\n证据与限制：${String(answer.reason || '').replace(/<!--/g, '').slice(0, 6000)}\n${END}`
    const range = blocks(c.text, START, END)
    let text = range ? c.text.slice(0, range[0]) + ai + c.text.slice(range[1]) : c.text.trimEnd() + '\n\n' + ai + '\n'
    const table = evidence.rows.flatMap(w => [['当前累计', w.latest], ['约24小时', w.at24h], ['约7天', w.at7d]].map(([label, s]) => {
      const count = k => s && (!s.observed_at?.[k] || s.observed_at[k] === s.t) && s[k] != null ? s[k] : '—'
      return '| ' + [w.platform, label, s ? new Date(s.t).toISOString() : '无有效采样', ...fields.map(count)].join(' | ') + ' |'
    })).join('\n')
    const facts = `<!-- fatio-auto:start -->\n## 数据\n\n来自发条本机采样；当前累计与发布后24小时/7天分别列出，缺失不补零。\n\n| 平台 | 时点 | 实际采样时间（UTC） | 播放或阅读 | 点赞 | 评论 | 收藏 | 分享 |\n|---|---|---|---|---|---|---|---|\n${table}\n\n${evidence.rows.map(w => '作品链接：' + w.url).join('\n\n')}\n<!-- fatio-auto:end -->`
    if (c.status !== 'confirmed') {
      const area = blocks(text, '<!-- fatio-auto:start -->', '<!-- fatio-auto:end -->')
      text = area ? text.slice(0, area[0]) + facts + text.slice(area[1]) : text + '\n' + facts + '\n'
    }
    update('分析完成，正在核对文件并写回 Obsidian')
    return this.commit(c, text)
  }
}
module.exports = { ObsidianReview, props, edit, blocks, validId, urlKey }
