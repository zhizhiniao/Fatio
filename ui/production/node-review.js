"use strict"
window.nodeReview={
  sections:t=>t.analysis.passages.map((p,i)=>({...p,i,line:p.text})),
  cover:t=>'<div class="pool-cover">'+(productionCovers.get(t.source)?'<img alt="" src="'+esc(productionCovers.get(t.source))+'">':'')+'<b>'+esc(t.title)+'</b></div>'
}
