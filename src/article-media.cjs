const { platforms } = require('./catalog.cjs')
const imageId = id => typeof id === 'string' && /^[a-f0-9]{64}$/.test(id)
function clean(raw) {
  const articleCover = raw.articleCover || ''
  if (articleCover && !imageId(articleCover)) throw Error('图文封面无效')
  const articleMedia = {}
  for (const [platform, value] of Object.entries(raw.articleMedia || {})) {
    if (!Object.hasOwn(platforms, platform) || !value || typeof value !== 'object' || Array.isArray(value)) throw Error('平台配图无效')
    const next = {}
    for (const key of ['assets','coverCandidates']) {
      if (value[key] === undefined) continue
      if (!Array.isArray(value[key]) || value[key].length > 64 || value[key].some(id => !imageId(id))) throw Error('平台配图无效或超过 64 张')
      next[key] = [...new Set(value[key])]
    }
    if (value.coverId !== undefined) {
      if (value.coverId !== '' && !imageId(value.coverId)) throw Error('平台封面无效')
      next.coverId = value.coverId
    }
    articleMedia[platform] = next
  }
  return { articleCover, articleMedia }
}
function resolve(draft, platform = '') {
  const variant = draft.articleMedia?.[platform] || {}
  const assets = [...(variant.assets ?? draft.assets ?? [])]
  const coverId = Object.hasOwn(variant,'coverId') ? variant.coverId : draft.articleCover || ''
  const ordered = coverId ? [coverId, ...assets.filter(id => id !== coverId)] : assets
  if (ordered.length > 64) throw Error('图文封面与配图合计超过 64 张')
  return { assets: ordered, coverId: coverId || null }
}
function references(draft) {
  return [...new Set([draft.articleCover,...Object.values(draft.articleMedia || {}).flatMap(v=>[v.coverId,...v.assets || [],...v.coverCandidates || []])].filter(Boolean))]
}
module.exports = { clean, resolve, references }
