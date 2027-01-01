'use client';
import SectionStrip from '@/components/SectionStrip';
import {useRouter} from 'next/navigation';

type View='sessions'|'history'|'rsvps'|'calendar'|'tools';
export default function GamesSectionTabs({
 roomId,active,onChoose,counts,showTools=false
}:{roomId:string;active:View;onChoose?:(next:View)=>void;counts?:Partial<Record<View,number>>;showTools?:boolean}){
 const router=useRouter();
 function go(next:View){
  if(next==='tools'&&!showTools)return;
  if(onChoose&&next!=='calendar'){onChoose(next);return;}
  if(next==='calendar'){router.push('/schedule'+(roomId?'?room='+encodeURIComponent(roomId):''));return;}
  if(roomId)router.push('/events/'+encodeURIComponent(roomId)+'?tab='+(next==='rsvps'?'night':'games')+(next==='history'?'&gamesView=history':next==='tools'?'&gamesView=tools':''));
  else router.push('/dashboard');
 }
 const tabs:Array<{id:View;label:string}>=[
  {id:'sessions',label:'Overview'},
  {id:'rsvps',label:'RSVPs & Sharing'},
  {id:'calendar',label:'Calendar'},
  {id:'tools',label:'Hosting tools'},
  {id:'history',label:'History'}
 ];
 return <SectionStrip className="v5-owned-tabs pkr-section-tabs pkr-ed-game-navigation" data-pkr-v5-owned="games-tabs" aria-label="Games sections">
  {tabs.filter(t=>(t.id!=='tools'||showTools)&&(t.id!=='history'||active==='history')).map(t=><button type="button" className="tab" key={t.id} onClick={()=>go(t.id)}
    aria-current={active===t.id?'page':undefined} aria-label={t.label}>
    <span title={counts?.[t.id]!==undefined?String(counts[t.id])+' records':undefined}>{t.id==='rsvps'?'RSVPs':t.label}</span>
   </button>)}
 </SectionStrip>;
}
