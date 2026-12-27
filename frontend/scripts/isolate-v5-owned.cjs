// The direct V5 presentation has exclusive ownership of its DOM subtree.
// Preserve legacy pages and dialogs; match target compounds, not ancestors.
const parser=require(require.resolve('postcss-selector-parser',{paths:[require.resolve('tailwindcss')]}));
const guard=parser().astSync(':where(:not([data-pkr-v5-owned],[data-pkr-v5-owned] *))').first.first;
module.exports=()=>({postcssPlugin:'pkr-isolate-v5-owned',OnceExit(root){
 if((root.source?.input?.file||'').endsWith('/pkr-v5-owned.css')||
    root.nodes.some(n=>n.type==='comment'&&n.text.includes('PKR CANONICAL V5 OWNED SURFACE')))return;
 root.walkRules(rule=>{
  let parent=rule.parent;
  while(parent){if(parent.type==='atrule'&&/keyframes$/i.test(parent.name))return;parent=parent.parent;}
  rule.selector=parser(selectors=>selectors.each(sel=>{
   let start=0;
   sel.nodes.forEach((n,i)=>{if(n.type==='combinator')start=i+1;});
   const pseudo=sel.nodes.slice(start).find(n=>n.type==='pseudo'&&(n.value.startsWith('::')||/^:(before|after|first-letter|first-line)$/i.test(n.value)));
   if(pseudo)sel.insertBefore(pseudo,guard.clone());else sel.append(guard.clone());
  })).processSync(rule.selector,{lossless:true});
 });
}});
module.exports.postcss=true;
