'use client';
import {useRouter} from 'next/navigation';

type View='sessions'|'history'|'rsvps'|'calendar';
export default function GamesSectionTabs({
 roomId,active,onChoose,counts
}:{roomId:string;active:View;onChoose?:(next:View)=>void;counts?:Partial<Record<View,number>>}){
 const router=useRouter();
 function go(next:View){
  if(onChoose&&next!=='calendar'){onChoose(next);return;}
  if(next==='calendar'){router.push('/schedule'+(roomId?'?room='+encodeURIComponent(roomId):''));return;}
  if(roomId)router.push('/events/'+encodeURIComponent(roomId)+'?tab='+(next==='rsvps'?'night':'games')+(next==='history'?'&gamesView=history':''));
  else router.push('/dashboard');
 }
 const tabs:Array<{id:View;label:string}>=[
  {id:'sessions',label:'Sessions'},
  {id:'history',label:'History'},
  {id:'rsvps',label:'RSVPs & Sharing'},
  {id:'calendar',label:'Calendar'}
 ];
 return <nav className="v5-owned-tabs pkr-section-tabs pkr-ed-game-navigation" data-pkr-v5-owned="games-tabs" aria-label="Games sections">
  {tabs.map(t=><button type="button" className="tab" key={t.id} onClick={()=>go(t.id)}
    aria-current={active===t.id?'page':undefined} aria-label={t.label}>
    <span>{t.id==='rsvps'?'RSVPs':t.label}</span>{counts?.[t.id]!==undefined&&<small className="pkr-game-tab-count">{counts[t.id]}</small>}
   </button>)}
 </nav>;
}
