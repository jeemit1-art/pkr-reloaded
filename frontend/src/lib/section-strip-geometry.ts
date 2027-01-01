// Shared pre-game navigation geometry, with no financial or game state.
export function revealSectionOffset(current:number,viewport:number,content:number,start:number,width:number,gutter=4){
 if(![current,viewport,content,start,width,gutter].every(Number.isFinite)||viewport<=0||content<=0||width<=0)return null;
 const max=Math.max(0,content-viewport),left=Math.max(0,start-gutter),right=Math.min(content,start+width+gutter);
 const target=right-left>viewport?left:left<current?left:right>current+viewport?right-viewport:current;
 return Math.max(0,Math.min(max,target));
}
