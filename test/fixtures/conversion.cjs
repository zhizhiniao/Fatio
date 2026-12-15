function feed(now=Date.now()){
 const from=now-2*86400000,subject='a'.repeat(64),events=[]
 const event=(id,type,n,extra={})=>({id,type,product_id:'mock-course',occurred_at:from+n*1000,subject_id:subject,...extra})
 events.push(event('visit-a','visit',1),event('visit-b','visit',2,{subject_id:'b'.repeat(64)}),event('signup-a','signup',3),event('member-a','membership',4),event('created-a','order_created',5,{order_id:'private-order'}),
  event('paid-a','order_paid',6,{order_id:'private-order',amount_minor:10000,currency:'CNY',attribution:{model:'source_recorded',channel:'douyin',campaign:'test-episode'}}),event('refund-a','refund',7,{order_id:'private-order',amount_minor:2500,currency:'CNY'}))
 return {source_id:'isolated-test',mode:'test',coverage:{from,to:now-1000,stages:['visit','signup','membership','order_created','order_paid','refund']},products:[{id:'mock-course',name:'隔离模拟产品',currency:'CNY',currency_exponent:2,landing_url:'https://example.com/mock-product'}],events}
}
module.exports={feed}
