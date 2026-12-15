'use strict'

function readLocalImage(url) {
  return new Promise((resolve,reject)=>{const img=new Image();img.onload=()=>resolve(img);img.onerror=()=>reject(Error('图片读取失败，请另选图片'));img.src=url})
}
async function positionUpload(file,wide) {
  if(!file||!['image/jpeg','image/png','image/webp'].includes(file.type)||file.size>16*1024*1024)throw Error('请选择 16 MB 以内的 JPG、PNG 或 WebP 图片')
  const url=URL.createObjectURL(file)
  try {
    const im=await readLocalImage(url),canvas=document.createElement('canvas');canvas.width=wide?1560:384;canvas.height=wide?460:384
    const ratio=Math.max(canvas.width/im.width,canvas.height/im.height),ctx=canvas.getContext('2d')
    ctx.drawImage(im,(canvas.width-im.width*ratio)/2,(canvas.height-im.height*ratio)/2,im.width*ratio,im.height*ratio)
    const data=canvas.toDataURL('image/webp',.8);if(data.length>700000)throw Error('图片细节过多，请缩小后重试');return data
  } finally {URL.revokeObjectURL(url)}
}
async function profileComposite(p) {
  const [banner,avatar]=await Promise.all([readLocalImage(p.banner),readLocalImage(p.avatar)])
  const canvas=document.createElement('canvas');canvas.width=1000
  const ctx=canvas.getContext('2d');ctx.font='22px Microsoft YaHei, sans-serif'
  const lines=[];let line=''
  for(const ch of p.bio){if(ch==='\n'||ctx.measureText(line+ch).width>900){lines.push(line);line=''}if(ch!=='\n')line+=ch}
  if(line)lines.push(line)
  canvas.height=480+Math.max(1,lines.length)*32
  ctx.fillStyle=getComputedStyle(document.body).getPropertyValue('--paper').trim()||'#302e2a';ctx.fillRect(0,0,1000,canvas.height)
  ctx.drawImage(banner,0,0,1000,295);ctx.save();ctx.beginPath();ctx.arc(98,306,56,0,Math.PI*2);ctx.clip();ctx.drawImage(avatar,42,250,112,112);ctx.restore()
  ctx.fillStyle=getComputedStyle(document.body).getPropertyValue('--ink').trim()||'#eee7d9';ctx.font='bold 36px Microsoft YaHei, sans-serif';ctx.fillText(p.name,44,418,905)
  ctx.font='22px Microsoft YaHei, sans-serif';lines.forEach((s,i)=>ctx.fillText(s,44,463+i*32))
  return canvas.toDataURL('image/jpeg',.85)
}
