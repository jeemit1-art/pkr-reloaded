// Native static faces derived from the exact reference Inter variable font.
// The protected palette and explicitly requested monospace/other families are
// never changed. Style data, rather than global defaultProps, owns typography.
export const fontWeights=[400,500,550,600,650,700,720,740,750,800,900] as const;
const semantic:Record<string,number>={title:740,v5PageTitle:740,headline:740,heroTitle:750,heroState:750,statValue:720,metricValue:720,buttonLabel:650,actionText:650,navLabel:650,sideNavLabel:600,statLabel:550};
export function referenceFace(weight:unknown,name=''){
 const value=semantic[name]??(weight==='bold'?700:weight==='normal'||weight===undefined?400:Number(weight));
 const n=Number.isFinite(value)?value:400;
 const selected=fontWeights.reduce((a,b)=>Math.abs(b-n)<Math.abs(a-n)?b:a,400 as number);
 return 'PKRReference'+selected;
}
export function applyReferenceFonts<S>(styles:S,enabled:boolean):S{
 if(!enabled||!styles||typeof styles!=='object'||Array.isArray(styles))return styles;
 return Object.fromEntries(Object.entries(styles as Record<string,unknown>).map(([key,value])=>{
  if(!value||typeof value!=='object'||Array.isArray(value))return [key,value];
  const style=value as Record<string,unknown>;
  if(style.fontFamily||!('fontSize'in style||'fontWeight'in style||'lineHeight'in style))return [key,value];
  return [key,{...style,fontFamily:referenceFace(style.fontWeight,key),fontWeight:'normal'}];
 })) as S;
}
