'use strict'
;(()=>{
let D,selected='';const style='compact',$=id=>document.getElementById(id),esc=s=>escape(s),num=n=>formatNumber(n),sign=n=>signedCount(n),brand=p=>badge(p),chosen=items=>items.find(a=>a.id===selected)||items[0]
function accountRows(){return D.accounts.filter(a=>(!comparisonPlatform||a.platform===comparisonPlatform)&&(!comparisonAccount||a.id===comparisonAccount)).sort((a,b)=>(D.growth.accounts[b.id]?.[trendMetric]?.change??-Infinity)-(D.growth.accounts[a.id]?.[trendMetric]?.change??-Infinity))}
function accountTable(items,a){return '<div class="table-scroll"><table class="data-account-table"><thead><tr><th>平台 / 账号</th>'+['粉丝净增','点赞变化','评论变化','播放 / 阅读变化','作品'].map(n=>'<th>'+n+'</th>').join('')+'</tr></thead><tbody>'+items.map(x=>'<tr><td>'+'<button class="data-account-open" data-action="account-works" data-id="'+escape(x.id)+'">'+badge(x.platform)+'<span>'+escape(platforms[x.platform])+'<small>'+escape(x.name)+'</small></span></button>'+'</td>'+['followers','likes','comments','views'].map(k=>'<td class="'+movement(D.growth.accounts[x.id]?.[k]?.change)+'">'+sign(D.growth.accounts[x.id]?.[k]?.change)+'</td>').join('')+'<td>'+button(x.workCount+' 篇','account-works',x.id,'plain')+'</td></tr>').join('')+'</tbody></table></div>'}
function render(){renderAnalytics()}

const trendMetrics={followers:'粉丝净增',likes:'点赞变化',comments:'评论变化',views:'播放 / 阅读变化'},trendRanges={day:'天',week:'周',month:'月',half:'半年'}
const trendColors={kuaishou:'#f1aa73',xhs:'#ef829e',douyin:'#79c8e2',wechat:'#a3c78f',bilibili:'#aaa2ef',channels:'#e1c16d',tiktok:'#80c8b7'}
let trendMetric='followers',trendRange='week',trendMuted=new Set(),trendResize
const trendTotal=values=>values.some(v=>v!=null)?values.reduce((s,v)=>s+(v??0),0):null
function trendGrowth(){
 const range=D.trends.ranges[trendRange],accounts={}
 for(const [id,a] of Object.entries(range.accounts)){
  accounts[id]={}
  for(const [key,values]of Object.entries(a.metrics)){
   const total=trendTotal(values)
   if(total!=null)accounts[id][key]={change:total,comparable:values.filter(v=>v!=null).length,daily:Object.fromEntries(range.buckets.map((b,i)=>[b.key,values[i]]).filter(([,v])=>v!=null))}
  }
 }
 return {days:range.buckets.map(b=>b.key),accounts}
}
function trendSeries(items){const range=D.trends.ranges[trendRange],platforms=[...new Set(items.map(a=>a.platform))];return platforms.map(p=>{const ids=items.filter(a=>a.platform===p).map(a=>a.id),values=range.buckets.map((b,i)=>{const all=ids.map(id=>range.accounts[id]?.metrics[trendMetric]?.[i]).filter(v=>v!=null);return all.length?all.reduce((s,v)=>s+v,0):null});return {platform:p,color:trendColors[p]||'#c5b5a2',values,total:trendTotal(values)}})}
function renderTrendAccounts(){
 D.growth=trendGrowth();const items=accountRows(),a=chosen(items);if(!a)return empty();selected=a.id
 const range=D.trends.ranges[trendRange],series=trendSeries(items),available=series.filter(s=>s.total!=null).length
 const board='<section class="panel trend-panel"><div class="trend-toolbar"><div class="trend-tabs" role="group" aria-label="趋势指标">'+Object.entries(trendMetrics).map(([k,n])=>'<button data-trend-metric="'+k+'" aria-pressed="'+(k===trendMetric)+'">'+n+'</button>').join('')+'</div><div class="trend-period" role="group" aria-label="趋势时间范围">'+Object.entries(trendRanges).map(([k,n])=>'<button data-trend-range="'+k+'" aria-pressed="'+(k===trendRange)+'">'+n+'</button>').join('')+'</div></div><div class="trend-context"><strong>'+range.label+' · 各平台'+trendMetrics[trendMetric]+'</strong><span>按'+range.unit+'记录 · '+available+' 个平台有可比数据</span></div><div class="trend-legend" aria-label="平台曲线">'+series.map(s=>'<button data-trend-platform="'+s.platform+'" aria-pressed="'+!trendMuted.has(s.platform)+'"><i></i>'+brand(s.platform)+'<span>'+D.labels[s.platform]+'</span><b>'+sign(s.total)+'</b></button>').join('')+'</div><div class="trend-plot" id="trend-plot"><svg class="platform-trend-svg" role="img" tabindex="0" aria-label="'+trendMetrics[trendMetric]+'多平台趋势图；左右方向键查看时段" aria-describedby="trend-note"></svg><div class="trend-tooltip" role="tooltip" hidden></div></div><div class="trend-bottom"><p id="trend-note">'+(trendRange==='day'?'日内按小时展示；仅有日报的平台不拆分成小时。':'只展示有效采样变化；历史缺失留空，月份按已有记录汇总。')+'</p><span>移入看数值 · 点击图例显示 / 隐藏平台</span></div></section>'
 const filters='<div class="data-toolbar"><select id="comparison-platform" aria-label="趋势平台">'+optionsHTML([['','全部平台'],...[...new Set(D.accounts.map(a=>a.platform))].map(p=>[p,platforms[p]])],comparisonPlatform)+'</select><select id="comparison-account" aria-label="趋势账号">'+optionsHTML([['','全部账号'],...D.accounts.filter(a=>!comparisonPlatform||a.platform===comparisonPlatform).map(a=>[a.id,a.name])],comparisonAccount)+'</select><span class="meta">'+D.accounts.length+' 个账号 · '+analyticsData.native.length+' 条作品</span></div>';return filters+board+'<div class="account-lower">'+accountTable(items,a)+'</div>'
}
function paintPlatformTrend(){
 const host=$('trend-plot');trendResize?.disconnect();if(!host)return
 const draw=()=>{
  const svg=host.querySelector('svg'),tooltip=host.querySelector('.trend-tooltip'),range=D.trends.ranges[trendRange],series=trendSeries(accountRows()).filter(s=>!trendMuted.has(s.platform)),width=host.clientWidth,height=host.clientHeight
  if(!width||!height)return
  const left=width<600?46:66,right=width-30,top=27,bottom=height-45,values=series.flatMap(s=>s.values).filter(v=>v!=null)
  const min=Math.min(0,...values),max=Math.max(0,...values),span=max-min||4,rough=span/4,power=10**Math.floor(Math.log10(rough)),factor=rough/power,step=(factor<=1?1:factor<=2?2:factor<=5?5:10)*power,low=Math.floor(min/step)*step,high=Math.max(low+step,Math.ceil(max/step)*step),X=i=>left+i*(right-left)/(range.buckets.length-1),Y=v=>bottom-(v-low)/(high-low)*(bottom-top)
  const axis=v=>Math.abs(v)>=10000?(v/10000).toLocaleString('zh-CN',{maximumFractionDigits:1})+'万':num(Number(v.toFixed(5)))
  let grid='';for(let v=low;v<=high+step*.01;v+=step){const y=Y(v);grid+='<line class="trend-grid '+(Math.abs(v)<1e-8?'zero':'')+'" x1="'+left+'" x2="'+right+'" y1="'+y+'" y2="'+y+'"/><text class="trend-axis" x="'+(left-14)+'" y="'+(y+4)+'" text-anchor="end">'+axis(v)+'</text>'}
  const stride=Math.max(1,Math.ceil((range.buckets.length-1)/(width<600?3:7))),labels=range.buckets.map((b,i)=>i%stride===0||i===range.buckets.length-1?'<text class="trend-axis" x="'+X(i)+'" y="'+(bottom+29)+'" text-anchor="middle">'+esc(b.label)+'</text>':'').join('')
  const lines=series.map(s=>{let path='',connected=false;const points=s.values.map((v,i)=>{if(v==null){connected=false;return ''}path+=(connected?' L':' M')+X(i)+' '+Y(v);connected=true;return '<circle class="trend-dot" cx="'+X(i)+'" cy="'+Y(v)+'" r="'+(range.buckets.length<=7?3.5:2.3)+'" fill="'+s.color+'"/>'}).join('');return '<path class="trend-series" d="'+path+'" stroke="'+s.color+'"/>'+points}).join('')
  svg.setAttribute('viewBox','0 0 '+width+' '+height);svg.setAttribute('preserveAspectRatio','xMidYMid meet');svg.innerHTML=grid+labels+lines+'<g class="trend-hover" visibility="hidden"><line x1="0" x2="0" y1="'+top+'" y2="'+bottom+'"/></g>'+(values.length?'':'<text class="trend-empty" x="'+width/2+'" y="'+height/2+'" text-anchor="middle">此范围暂无有效对照，缺失保留为空</text>')
  let active=range.buckets.length-1;const hover=svg.querySelector('.trend-hover'),line=hover.querySelector('line')
  const show=i=>{active=Math.max(0,Math.min(range.buckets.length-1,i));const x=X(active);hover.setAttribute('visibility','visible');line.setAttribute('x1',x);line.setAttribute('x2',x);tooltip.innerHTML='<strong>'+esc(range.buckets[active].full)+'</strong>'+series.map(s=>'<div data-trend-series="'+s.platform+'"><i></i><span>'+esc(D.labels[s.platform])+'</span><b>'+ (s.values[active]==null?'未采样':sign(s.values[active]))+'</b></div>').join('');tooltip.hidden=false;tooltip.style.left=Math.max(8,Math.min(width-250,x+16))+'px';tooltip.style.top='22px'}
  host.onpointermove=e=>{const rect=host.getBoundingClientRect(),x=e.clientX-rect.left;show(Math.round((x-left)/(right-left)*(range.buckets.length-1)))};host.onpointerleave=()=>{hover.setAttribute('visibility','hidden');tooltip.hidden=true};svg.onkeydown=e=>{if(e.key==='ArrowLeft'||e.key==='ArrowRight'){e.preventDefault();show(active+(e.key==='ArrowLeft'?-1:1))}if(e.key==='Escape')host.onpointerleave()}
 }
 draw();trendResize=new ResizeObserver(draw);trendResize.observe(host)
}
document.addEventListener('click',e=>{const metric=e.target.closest('button[data-trend-metric]'),range=e.target.closest('button[data-trend-range]'),legend=e.target.closest('button[data-trend-platform]');if(metric)trendMetric=metric.dataset.trendMetric;else if(range)trendRange=range.dataset.trendRange;else if(legend){const p=legend.dataset.trendPlatform;if(trendMuted.has(p))trendMuted.delete(p);else trendMuted.add(p)}else return;render()})

comparisonView=function(){D={accounts:activeAccounts().map(a=>({id:a.id,platform:a.platform,name:nickname(a),workCount:analyticsData.native.filter(w=>w.accountId===a.id).length})),labels:platforms,trends:analyticsData.trends};if(!D.trends)return '<p class="empty">趋势数据尚未读取，请刷新。</p>';return renderTrendAccounts()}
window.paintDataTrend=paintPlatformTrend
})()
