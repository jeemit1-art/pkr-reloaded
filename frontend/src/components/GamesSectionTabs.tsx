'use client';
import {useRouter} from 'next/navigation';
import PkrGlyph,{type PkrGlyphName} from '@/components/PkrGlyph';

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
 const tabs:Array<{id:View;label:string;detail:string;icon:PkrGlyphName}>=[
  {id:'sessions',label:'Sessions',detail:'Upcoming & live',icon:'cards'},
  {id:'history',label:'History',detail:'Past sessions',icon:'history'},
  {id:'rsvps',label:'RSVPs & Sharing',detail:'Seats & reminders',icon:'members'},
  {id:'calendar',label:'Calendar',detail:'All scheduled games',icon:'schedule'}
 ];
 return <nav className="pkr-section-tabs pkr-ed-game-navigation" aria-label="Games sections">
  {tabs.map(t=><button type="button" key={t.id} onClick={()=>go(t.id)}
    aria-current={active===t.id?'page':undefined} aria-label={t.label}>
    <PkrGlyph name={t.icon} size={20}/><span>{t.id==='rsvps'?'RSVPs':t.label}</span>{counts?.[t.id]!==undefined&&<small className="pkr-game-tab-count">{counts[t.id]}</small>}
   </button>)}
 </nav>;
}
