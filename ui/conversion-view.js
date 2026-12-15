;(function(root){
 const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))
 const number=v=>v==null?'—':v.toLocaleString('zh-CN'),rate=v=>v==null?'—':(Math.round(v*10000)/100)+'%'
 function money(value,p){if(value==null)return '—';let n=BigInt(value),sign=n<0n?'-':'';if(n<0n)n=-n;const digits=n.toString().padStart(p.currency_exponent+1,'0'),ex=p.currency_exponent
  const whole=ex?digits.slice(0,-ex):digits,fraction=ex?'.'+digits.slice(-ex):'';return p.currency+' '+sign+whole.replace(/\B(?=(\d{3})+(?!\d))/g,',')+fraction}
 function html(report){
  if(!report||report.state!=='connected')return '<p class="notice">'+esc(report?.message || '尚未接入转化数据')+'</p><p class="hint">以后有订单文件或只读数据接口时再接入。没有来源时，成交、收入和转化率均为未知。</p>'
  let out=(report.mode==='test'?'<p class="notice">隔离测试数据，不代表真实成交或收入。</p>':'')+(report.sync_failed?'<p class="notice">来源读取失败，以下保留此前有效快照。</p>':'')+
   '<p class="meta">来源 '+esc(report.source_id)+' · '+esc(new Date(report.period.from).toISOString())+' 至 '+esc(new Date(report.period.to).toISOString())+'（UTC，结束时刻不含）</p>'+
   (report.period.complete?'':'<p class="notice">所选时段未被来源完整覆盖，汇总与转化率保持未知。</p>')+
   '<p class="hint">期间记录与同一批访客漏斗分别统计。净收款为收款减退款，不等于利润；来源标记不证明因果。</p>'
  for(const p of report.products){const q=p.quality
   out+='<section class="conversion-product"><h3>'+esc(p.name)+'</h3><div class="conversion-numbers"><p>付款订单 <strong>'+number(p.counts.paid_orders)+'</strong></p><p>收款 <strong>'+money(p.money.gross_minor,p)+'</strong></p><p>退款 <strong>'+money(p.money.refund_minor,p)+'</strong></p><p>当期净收款 <strong>'+money(p.money.net_received_minor,p)+'</strong></p></div>'+
    '<p class="meta">期间记录：访问 '+number(p.counts.visit_records)+' · 注册 '+number(p.counts.signup_records)+' · 会员生效 '+number(p.counts.membership_records)+' · 创建订单 '+number(p.counts.orders_created)+'</p>'+
    '<h4>同一批访客的转化</h4><p>访问者 '+number(p.funnel.visitors)+' → 后续注册 '+number(p.funnel.signup_from_visit)+'；注册后会员生效 '+number(p.funnel.membership_from_signup)+'，付款 '+number(p.funnel.paid_from_signup)+'</p>'+
    '<p class="meta">访问→注册 '+rate(p.funnel.visit_to_signup)+' · 注册→会员 '+rate(p.funnel.signup_to_membership)+' · 注册→付款 '+rate(p.funnel.signup_to_paid)+'</p>'+
    (q.missing_subjects||q.unreconciled_refunds||q.duplicate_payments_ignored?'<p class="notice">缺匿名身份关联 '+q.missing_subjects+' 条 · 未匹配付款的退款 '+q.unreconciled_refunds+' 条 · 重复付款已忽略 '+q.duplicate_payments_ignored+' 条</p>':'')+
    '<p class="meta">未记录渠道来源的付款 '+q.unattributed_paid_orders+' 笔。没有渠道或期数标记时不猜归因。</p>'
   for(const [name,rows] of [['渠道',p.channels],['期数/活动',p.campaigns]]){out+='<h4>'+name+'来源记录</h4>';out+=rows.length?'<table><thead><tr><th>'+name+'</th><th>付款订单</th><th>收款</th><th>退款</th></tr></thead><tbody>'+rows.map(r=>'<tr><td>'+esc(r.key==='unattributed'?'来源未知':r.key)+'</td><td>'+number(r.paid_orders)+'</td><td>'+money(r.gross_minor,p)+'</td><td>'+money(r.refund_minor,p)+'</td></tr>').join('')+'</tbody></table>':'<p class="meta">没有可用记录。</p>'}
   out+='</section>'
  }return out
 }
 const api={html,money};if(typeof module!=='undefined')module.exports=api;else root.FatioConversions=api
})(typeof window!=='undefined'?window:globalThis)
