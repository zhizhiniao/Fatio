'use strict'
;(() => {
  function source(t){
    return {lines:t.analysis.passages.map(p=>p.text),core:t.analysis.core,quote:0,markdown:t.framework}
  }
  // Convert ATX headings and nested Markdown lists into parent/child nodes.
  function parse(markdown){
    const roots=[], headings=[], bullets=[]
    for(const line of markdown.split(/\r?\n/)){
      const heading=line.match(/^\s*(#{1,6})\s+(.+)$/)
      const bullet=line.match(/^(\s*)(?:[-*+]|\d+[.)])\s+(.+)$/)
      if(!heading&&!bullet)continue
      const raw=(heading||bullet)[2].trim(),ref=raw.match(/\s*\[P(\d+)\]\s*$/i)
      const node={label:(ref?raw.slice(0,ref.index):raw).trim(),p:ref?Number(ref[1])-1:null,children:[]}
      if(!node.label)continue
      let parent
      if(heading){
        const depth=heading[1].length
        while(headings.length&&headings.at(-1).level>=depth)headings.pop()
        parent=headings.at(-1)?.node
        headings.push({level:depth,node});bullets.length=0
      }else{
        const level=bullet[1].replace(/\t/g,'    ').length
        while(bullets.length&&bullets.at(-1).level>=level)bullets.pop()
        parent=bullets.at(-1)?.node||headings.at(-1)?.node
        bullets.push({level,node})
      }
      ;(parent?parent.children:roots).push(node)
    }
    return roots
  }
  window.referenceAnalysis={source,parse}
})()
