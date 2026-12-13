// A foreground change invalidates an outstanding response. Coalesce all
// intervening refresh requests into a single fresh read when it completes.
export function liveRefresh<T>(read:()=>Promise<T>,show:(record:T)=>void,
 fail:(error:unknown,delay:number)=>void,schedule=(run:()=>void,ms:number)=>{
  const timer=setTimeout(run,ms);
  return ()=>clearTimeout(timer);
 }){
 let active=false,disposed=false,busy=false,pending=false,version=0,delay=15000;
 let cancel:()=>void=()=>{};
 async function refresh(){
  if(disposed||!active)return;
  cancel();
  if(busy){pending=true;return}
  busy=true;
  const current=version;
  try{
   const record=await read();
   if(current===version){delay=15000;show(record)}
  }catch(e){
   if(current===version){delay=Math.min(delay*2,120000);fail(e,delay)}
  }finally{
   busy=false;
   if(active&&!disposed){
    if(pending){pending=false;void refresh()}
    else cancel=schedule(()=>void refresh(),delay);
   }
  }
 }
 return {refresh,foreground(next:boolean){
  if(disposed||active===next)return;
  active=next;version++;pending=false;cancel();
  if(active)void refresh();
 },stop(){disposed=true;version++;cancel()}};
}
