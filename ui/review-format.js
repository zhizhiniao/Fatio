'use strict';
(function(root){
 const labels={observations:'事实观察',reason:'可能原因（假设）',next:'下一次只改一件事',limits:'证据限制'}
 const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))
 const plain=s=>String(s??'').replace(/!\[([^\]]*)\]\([^)]*\)/g,'$1').replace(/\[([^\]]+)\]\(([^)]+)\)/g,'$1（$2）').replace(/^\s{0,3}#{1,6}\s+/gm,'').replace(/\*\*([^*]+)\*\*|__([^_]+)__/g,(_,a,b)=>a||b).replace(/`([^`]+)`/g,'$1').trim()
 const value=x=>typeof x==='string'?x.trim():Array.isArray(x)?x.filter(x=>typeof x==='string').join('\n'):''
 function readable(text){return String(text||'').replace(/\b\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?Z\b/g,s=>s.slice(0,16).replace('T',' ')+' UTC').replace(/\b(suspect_floor|zero_then_jump|no_sample)\b/g,s=>({suspect_floor:'疑似占位值',zero_then_jump:'先零后跳',no_sample:'缺少采样'}[s])).replace(/([。；])\s*((?:微信公众号|公众号|小红书|快手|抖音|哔哩哔哩|视频号|TikTok|YouTube)[：:])/g,'$1\n\n$2')}
 function answer(raw){let text=String(raw||''),hidden=false;text=text.replace(/<(think|thinking|reasoning)\b[^>]*>[\s\S]*?(?:<\/\1\s*>|$)/gi,()=>{hidden=true;return ''}).replace(/<\/(?:think|thinking|reasoning)\s*>/gi,'').trim();return {text,hidden}}
 function object(text){const candidates=[text.trim().replace(/^```(?:json)?\s*\n?/i,'').replace(/\n?```\s*$/,'')];let start=-1,depth=0,quoted=false,escaped=false;for(let i=0;i<text.length;i++){const ch=text[i];if(quoted){if(escaped)escaped=false;else if(ch==='\\')escaped=true;else if(ch==='"')quoted=false;continue}if(ch==='"'&&depth){quoted=true;continue}if(ch==='{'){if(depth===0)start=i;depth++}else if(ch==='}'&&depth&&--depth===0)candidates.push(text.slice(start,i+1))}for(const s of candidates){try{const data=JSON.parse(s);if(data&&typeof data==='object'&&!Array.isArray(data)&&Object.keys(labels).some(k=>value(data[k])))return data}catch{}}return null}
 function parse(raw){
  const final=answer(raw);raw=final.text;const out={observations:'',reason:'',next:'',limits:'',experience:{},raw,structured:false,reasoningOnly:final.hidden&&!raw}
  const data=object(raw);if(data){for(const k of Object.keys(labels))out[k]=value(data[k]);for(const k of ['title','reason','boundary','counterexample','evidence'])out.experience[k]=value(data.experience?.[k]);out.structured=true;return out}
  let active='';const patterns=[['observations',/^事实观察|^数据观察/],['reason',/^可能(?:的)?原因/],['next',/^下一次只改(?:一件事|什么)|^下次只改(?:一件事|什么)/],['limits',/^证据限制|^证据(?:与|和)局限/]]
  for(const line of raw.split(/\r?\n/)){const clean=line.trim().replace(/^#{1,6}\s*/,'').replace(/\*\*|__/g,'').replace(/^[一二三四五六七八九十\d]+\s*[、.．)）]\s*/,'');const entry=patterns.find(([,re])=>re.test(clean));if(entry){active=entry[0];const heading=clean.match(/^(事实观察|数据观察|可能(?:的)?原因(?:[（(][^）)]*[）)])?|下[一次]+只改(?:一件事|什么)|证据限制|证据[与和]局限)\s*[：:]?\s*(.*)$/);if(heading)out[active]+=(out[active]?'\n':'')+heading[2];else active=''}else if(active)out[active]+=(out[active]?'\n':'')+line}
  for(const k of Object.keys(labels))out[k]=out[k].trim();out.structured=Object.keys(labels).some(k=>out[k]);return out
 }
 function inline(raw){
  const tokens=[];const token=html=>'\u0000'+(tokens.push(html)-1)+'\u0000'
  let s=String(raw).replace(/\u0000/g,'').replace(/`([^`]+)`/g,(_,s)=>token('<code>'+esc(s)+'</code>'))
  s=s.replace(/!?\[([^\]]*)\]\(([^\s)]+)\)/g,(whole,label,url)=>{if(whole[0]==='!')return token(esc(label));let safe=false;try{safe=['https:','http:'].includes(new URL(url).protocol)}catch{}return token(safe?'<a href="'+esc(url)+'" target="_blank" rel="noopener noreferrer">'+esc(label)+'</a>':esc(label))})
  s=esc(s).replace(/\*\*([^*]+)\*\*|__([^_]+)__/g,(_,a,b)=>'<strong>'+(a||b)+'</strong>').replace(/\*([^*\n]+)\*/g,'<em>$1</em>').replace(/~~([^~]+)~~/g,'<del>$1</del>')
  return s.replace(/\u0000(\d+)\u0000/g,(_,i)=>tokens[Number(i)])
 }
 function markdown(raw){
  const lines=String(raw||'').split(/\r?\n/),out=[];let paragraph=[],list='',code=null
  const flush=()=>{if(paragraph.length){out.push('<p>'+paragraph.map(inline).join('<br>')+'</p>');paragraph=[]}if(list){out.push('</'+list+'>');list=''}}
  const cells=s=>s.trim().replace(/^\|/,'').replace(/\|$/,'').split('|').map(s=>s.trim())
  for(let i=0;i<lines.length;i++){const line=lines[i];if(/^\s*```/.test(line)){flush();if(code){out.push('<pre><code>'+esc(code.join('\n'))+'</code></pre>');code=null}else code=[];continue}if(code){code.push(line);continue}if(!line.trim()){flush();continue}
   if(line.includes('|')&&i+1<lines.length&&/^\s*\|?\s*:?-{3,}/.test(lines[i+1])&&cells(lines[i+1]).every(s=>/^:?-{3,}:?$/.test(s))){flush();const heads=cells(line);out.push('<div class="review-table"><table><thead><tr>'+heads.map(s=>'<th>'+inline(s)+'</th>').join('')+'</tr></thead><tbody>');i++;while(i+1<lines.length&&lines[i+1].includes('|')&&lines[i+1].trim()){const row=cells(lines[++i]);out.push('<tr>'+heads.map((_,j)=>'<td>'+inline(row[j]||'')+'</td>').join('')+'</tr>')}out.push('</tbody></table></div>');continue}
   const heading=/^\s{0,3}(#{1,6})\s+(.+?)(?:\s+#+)?$/.exec(line),item=/^\s*(?:([-+*])|\d+[.)、])\s+(.+)$/.exec(line)
   if(heading){flush();const level=Math.min(6,heading[1].length+2);out.push('<h'+level+'>'+inline(heading[2])+'</h'+level+'>')}
   else if(item){if(paragraph.length){out.push('<p>'+paragraph.map(inline).join('<br>')+'</p>');paragraph=[]}const type=item[1]?'ul':'ol';if(list!==type){if(list)out.push('</'+list+'>');out.push('<'+type+'>');list=type}out.push('<li>'+inline(item[2].replace(/^\[[ xX]\]\s*/,''))+'</li>')}
   else if(/^\s*>/.test(line)){flush();out.push('<blockquote>'+inline(line.replace(/^\s*>\s?/,''))+'</blockquote>')}
   else if(/^\s*(?:---+|\*\*\*+)\s*$/.test(line)){flush();out.push('<hr>')}
   else{if(list){out.push('</'+list+'>');list=''}paragraph.push(line)}
  }
  flush();if(code)out.push('<pre><code>'+esc(code.join('\n'))+'</code></pre>');return out.join('')
 }
 function render(raw){const data=parse(raw);if(data.reasoningOnly)return '<p class="review-output-empty" role="status">本次仅返回思考过程，没有生成有效复盘。请重新分析或切换模型。</p>';return data.structured?Object.entries(labels).filter(([k])=>data[k]).map(([k,label])=>'<section class="review-section" data-review-section="'+k+'"><h4>'+label+'</h4>'+markdown(readable(data[k]))+'</section>').join(''):markdown(readable(data.raw))}
 function drafts(raw,title){const data=parse(raw);return {reason:plain(data.reason),next:plain(data.next),experience:Object.fromEntries(['title','reason','boundary','counterexample','evidence'].map(k=>[k,plain(data.experience[k]||(k==='title'&&data.structured?title:k==='reason'?data.reason:k==='boundary'?data.limits:''))]))}}
 const api={answer,readable,parse,plain,markdown,render,drafts};if(typeof module==='object'&&module.exports)module.exports=api;else root.ReviewFormat=api
})(typeof globalThis==='object'?globalThis:this)
