const fs=require('node:fs/promises'),path=require('node:path'),os=require('node:os')
function parseCodexConfig(text='') {
  const global=text.split(/^\s*\[/m)[0]
  const value=(body,key)=>new RegExp('^\\s*'+key+'\\s*=\\s*["\x27]([A-Za-z0-9_./:\\-]{1,120})["\x27]','m').exec(body)?.[1] || null
  const profile=value(global,'profile')
  let selected=''
  if(profile){const blocks=text.split(/(?=^\s*\[)/m);selected=blocks.find(s=>s.split(/\r?\n/)[0].trim()==='[profiles.'+profile+']') || ''}
  return {model:value(selected,'model') || value(global,'model'),reasoning:value(selected,'model_reasoning_effort') || value(global,'model_reasoning_effort')}
}
async function codexInfo(){
  const home=process.env.CODEX_HOME || path.join(os.homedir(),'.codex')
  let config=''
  try{const file=path.join(home,'config.toml');if((await fs.stat(file)).size<=600000)config=await fs.readFile(file,'utf8')}catch{}
  let installed=false
  try{await require('./author-assist.cjs').binary();installed=true}catch{}
  return {installed,...parseCodexConfig(config),selection:'本机Codex默认配置；发条未固定模型'}
}
module.exports={parseCodexConfig,codexInfo}
