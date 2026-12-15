const links = Object.freeze({
  'postvela-download': 'https://github.com/zhizhiniao/hegaozi/releases/latest',
  'postvela-install': 'https://github.com/zhizhiniao/hegaozi#%E5%AE%89%E8%A3%85%E4%B8%8E%E6%9B%B4%E6%96%B0'
})
function companionLink(key) {
  if(typeof key !== 'string' || !Object.hasOwn(links,key))throw Error('未知的安装链接')
  return links[key]
}
module.exports = { companionLink }
