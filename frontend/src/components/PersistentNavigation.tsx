'use client';

import {useEffect,useState} from 'react';
import {usePathname,useRouter} from 'next/navigation';
import {api,type Event,getToken} from '@/lib/api';
import {scrollPageTo} from '@/lib/page-scroll';
import {clubDestination} from '@/lib/workspace-route';
import PkrGlyph,{type PkrGlyphName} from '@/components/PkrGlyph';
import ClubhouseBrand from '@/components/ClubhouseBrand';
import NotificationCentre from '@/components/NotificationCentre';

import './PrimaryNavigation.css';
import {usePersonalAppearance} from '@/components/PersonalAppearance';

type Area='Home'|'Games'|'Players'|'Results'|'Payments';
const destinations:Array<{name:Area;icon:PkrGlyphName}>=[
 {name:'Home',icon:'home'},
 {name:'Games',icon:'games'},
 {name:'Players',icon:'members'},
 {name:'Results',icon:'insights'},
 {name:'Payments',icon:'settle'},
];

/** Single navigation architecture for hosts and players.
 * Existing room and result URLs remain supported; this only changes discovery. */
export default function PersistentNavigation(){
 const pathname=usePathname()||'';
 const router=useRouter();
 const {preference,choose:chooseAppearance}=usePersonalAppearance();
 const resolvedMode=preference==='system'?'system':preference;
 const modeLabel=resolvedMode==='dark'?'Dark':resolvedMode==='light'?'Light':'Follow device';
 const nextMode=resolvedMode==='dark'?'light':resolvedMode==='light'?'system':'dark';
 const [rooms,setRooms]=useState<Event[]>([]);
 const [hasSession,setHasSession]=useState(false);
 const [accountInitials,setAccountInitials]=useState('');
 const [gameRoomId,setGameRoomId]=useState<string|null>(null);
 const [preferredRoom,setPreferredRoom]=useState('');
 const [roomTab,setRoomTab]=useState('games');
 const [legacyHash,setLegacyHash]=useState('');

 const inGameplay=/^\/games\/[^/]+\/(play|tv)\/?$/.test(pathname);
 const allowed=/^\/(instant|dashboard|results|payments|account|insights|schedule|events\/[^/]+|games\/[^/]+|install)(\/|$)/.test(pathname)
   && !/^\/games\/live\//.test(pathname)&&!inGameplay;
 useEffect(()=>{setHasSession(Boolean(getToken()));},[pathname]);
 useEffect(()=>{
  const sync=()=>{try{setPreferredRoom(localStorage.getItem('pkr_preferred_room')||'')}catch{}};
  sync();window.addEventListener('pkr:room-changed',sync);
  return()=>window.removeEventListener('pkr:room-changed',sync);
 },[]);
 useEffect(()=>{
  const fromPath=pathname.match(/^\/events\/([^/]+)/)?.[1];
  if(fromPath){
   setPreferredRoom(fromPath);
   try{localStorage.setItem('pkr_preferred_room',fromPath);}catch{}
  }
 },[pathname]);
 useEffect(()=>{
  const sync=()=>{
   setRoomTab(new URLSearchParams(window.location.search).get('tab')||'games');
   setLegacyHash(window.location.hash);
  };
  sync();window.addEventListener('popstate',sync);
  const changed=(event:globalThis.Event)=>{
   const next=(event as CustomEvent<string>).detail;
   if(['games','night','leaderboard','history','members'].includes(next))setRoomTab(next);
  };
  window.addEventListener('pkr:select-room-tab',changed);
  return()=>{window.removeEventListener('popstate',sync);window.removeEventListener('pkr:select-room-tab',changed)};
 },[pathname]);
 useEffect(()=>{
  if(!allowed||!hasSession)return;
  let alive=true;
  api.events.list().then(list=>{if(alive)setRooms(list)}).catch(()=>{});
  api.auth.me().then(person=>{if(alive)setAccountInitials((person.name||'').trim().split(/\s+/).filter(Boolean).slice(0,2).map(n=>n.charAt(0).toUpperCase()).join(''));}).catch(()=>{});
  return()=>{alive=false};
 },[allowed,hasSession,pathname]);
 useEffect(()=>{
  const match=pathname.match(/^\/games\/([^/]+)/);
  setGameRoomId(null);
  if(!hasSession||!match||['live','results'].includes(match[1]))return;
  let alive=true;
  api.games.get(match[1]).then(game=>{if(alive)setGameRoomId(game.event_id)}).catch(()=>{});
  return()=>{alive=false};
 },[pathname,hasSession]);

 if(!allowed||!hasSession)return null;
 const pathRoom=pathname.match(/^\/events\/([^/]+)/)?.[1]||'';
 const params=typeof window==='undefined'?new URLSearchParams():new URLSearchParams(window.location.search);
 const queryRoom=params.get('room')||'';
 const validRoom=(id:string)=>rooms.find(r=>r.id===id);
 const selectedRoom=validRoom(pathRoom)||validRoom(gameRoomId||'')||validRoom(queryRoom)||
  validRoom(preferredRoom)||rooms.find(r=>r.status!=='ended')||rooms[0];
 const roomId=selectedRoom?.id||'';
 const roomChoices=rooms.filter(r=>r.status!=='ended'||r.id===roomId);
 const paymentLegacy=pathname==='/insights'&&legacyHash==='#pkr-settlement';
 const currentArea:Area|''=pathname==='/account'||pathname==='/install'?'':(pathname==='/dashboard'||pathname==='/instant')?'Home':
  pathname==='/payments'||paymentLegacy?'Payments':
  pathname==='/results'||pathname.startsWith('/results/')||pathname==='/insights'||
    (pathname.startsWith('/events/')&&['leaderboard','history'].includes(roomTab))||
    pathname.startsWith('/games/results/')?'Results':
  (pathname.startsWith('/events/')&&roomTab==='members')?'Players':'Games';

 // Next scrolls the document on a same-URL tap. The installed shell owns a
 // body scroller, so repeated Home/Account/section taps use that surface too.
 function navigate(target:string){
  if(new URL(target,window.location.href).href===window.location.href){
   if(window.location.hash){
    let id=window.location.hash.slice(1);try{id=decodeURIComponent(id);}catch{}
    document.getElementById(id)?.scrollIntoView({block:'start',behavior:'instant'});
   }else scrollPageTo({left:0,top:0,behavior:'instant'});
  }else router.push(target);
 }
 function choose(area:Area){
  if(area==='Home'){navigate('/dashboard');return;}
  if(area==='Results'){navigate('/results'+(roomId?'?room='+encodeURIComponent(roomId):''));return;}
  if(area==='Payments'){navigate('/payments'+(roomId?'?room='+encodeURIComponent(roomId):''));return;}
  if(!roomId){navigate('/dashboard');return;}
  const tab=area==='Players'?'members':'games';
  const target='/events/'+encodeURIComponent(roomId);
  if(pathname===target){
   setRoomTab(tab);
   const u=new URL(window.location.href);u.searchParams.set('tab',tab);
   u.searchParams.delete('view');u.searchParams.delete('game');u.searchParams.delete('newGame');u.searchParams.delete('gamesView');
   window.history.replaceState(window.history.state,'',u.pathname+u.search+u.hash);
   window.dispatchEvent(new CustomEvent('pkr:select-room-tab',{detail:tab}));
   scrollPageTo({top:0,behavior:'instant'});
  }else navigate(target+'?tab='+tab);
 }
 function chooseRoom(id:string){
  if(!validRoom(id))return;
  setPreferredRoom(id);
  try{localStorage.setItem('pkr_preferred_room',id);}catch{}
  window.dispatchEvent(new CustomEvent('pkr:room-changed',{detail:id}));
  navigate(clubDestination(currentArea,id,pathname,roomTab,window.location.search));
 }
 const member=selectedRoom?.role==='member';
 const roomLabel=selectedRoom?.name||'Select your club';
 const areaLabel=member?'Player navigation':'PKR main navigation';
 const initials=roomLabel.split(/\s+/).filter(Boolean).slice(0,2).map(n=>n[0].toUpperCase()).join('');
 const today=new Date().toLocaleDateString('en-AU',{weekday:'long',day:'numeric',month:'long',timeZone:'Australia/Brisbane'});
 return <>
  <header className="pkr-clubhouse-top pkr-primary-sidebar pkr-primary-mobile-utility" aria-label={areaLabel}>
   <div className="pkr-ch-top-inner">
    <ClubhouseBrand/>
    <nav className="pkr-ch-global-nav" aria-label="Primary sections">
     {destinations.map(item=><button key={item.name} type="button" onClick={()=>choose(item.name)} className={currentArea===item.name?'active':''} aria-current={currentArea===item.name?'page':undefined}><PkrGlyph name={item.icon}/><span>{item.name}</span></button>)}
    </nav>
    <div className="pkr-ch-top-right">
     <NotificationCentre placement="inline"/>
     <button type="button" className="pkr-ch-iconbtn pkr-primary-colour-mode" onClick={()=>chooseAppearance(nextMode)} aria-label={'Display mode: '+modeLabel+'. Switch to '+(nextMode==='system'?'Follow device':nextMode)} title={'Colour mode: '+modeLabel}><PkrGlyph name={preference==='dark'?'sun':'moon'} size={20}/></button>
     <button type="button" className="pkr-ch-account pkr-primary-account" onClick={()=>navigate('/account')} aria-label="Account and notification settings" aria-current={pathname==='/account'?'page':undefined}>{accountInitials||<PkrGlyph name="account" size={20}/>}</button>
    </div>
   </div>
  </header>
  <div className="pkr-primary-header-space" aria-hidden="true"/>
  <div className="pkr-ch-context"><div className="pkr-ch-club"><span className="pkr-ch-club-avatar" aria-hidden="true">{initials}</span><div className="pkr-ch-club-copy">
    {roomChoices.length>1?<select aria-label="Switch poker club" value={roomId} onChange={e=>chooseRoom(e.target.value)}>{roomChoices.map(room=><option key={room.id} value={room.id}>{room.name}</option>)}</select>:<button type="button" onClick={()=>navigate('/dashboard#pkr-rooms')} aria-label="View poker clubs">{roomLabel}<PkrGlyph name="chevron-right" size={15}/></button>}
    <button type="button" className="pkr-ch-all-clubs" onClick={()=>navigate('/dashboard#pkr-rooms')}>Private club · {selectedRoom?(member?'Player':selectedRoom.role==='cohost'?'Co-host':'Host'):'All clubs'}</button>
   </div></div><time className="pkr-ch-date-stamp">{today}</time></div>
  <nav className="pkr-universal-bottom-nav pkr-primary-bottom-nav pkr-ch-mobile-nav" aria-label={areaLabel}>
   {destinations.map(item=><button key={item.name} type="button" onClick={()=>choose(item.name)} className={currentArea===item.name?'active':''} aria-current={currentArea===item.name?'page':undefined}><PkrGlyph name={item.icon}/><small>{item.name}</small></button>)}
  </nav>
 </>;
}
