'use client';

import {useEffect,useState,type ReactNode} from 'react';
import {usePathname,useRouter} from 'next/navigation';
import {api,type Event,type User,getToken} from '@/lib/api';
import {scrollPageTo} from '@/lib/page-scroll';
import {clubDestination} from '@/lib/workspace-route';
import NotificationCentre from '@/components/NotificationCentre';
import PkrGlyph,{type PkrGlyphName} from '@/components/PkrGlyph';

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


function V5ShellGlyph({name,size=19}:{name:PkrGlyphName;size?:number}){
 const shapes:Partial<Record<PkrGlyphName,ReactNode>>={
  home:<path d="m3 10 9-7 9 7v10a1 1 0 0 1-1 1h-5v-7H9v7H4a1 1 0 0 1-1-1z"/>,
  games:<><rect x="6" y="3" width="13" height="18" rx="2"/><path d="M3 6v13a2 2 0 0 0 2 2m7-13 3 4-3 4-3-4z"/></>,
  members:<><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2m20 0v-2a4 4 0 0 0-3-3.87M15 3.13a4 4 0 0 1 0 7.75"/><circle cx="9" cy="7" r="4"/></>,
  insights:<path d="M3 3v18h18M8 16v-4m5 4V7m5 9v-7"/>,
  settle:<><rect x="3" y="5" width="18" height="15" rx="2"/><path d="M3 9h18m-5 4h5v4h-5a2 2 0 0 1 0-4z"/></>,
  sun:<><circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l2 2m10 10 2 2M5 19l2-2M17 7l2-2"/></>,
  moon:<path d="M20.9 13.35A9 9 0 1 1 10.65 3.1a7 7 0 0 0 10.25 10.25z"/>,
  spade:<path d="M12 2c-2.5 4-8 7.2-8 11a4 4 0 0 0 7 2.5L9 21h6l-2-5.5a4 4 0 0 0 7-2.5C20 9.2 14.5 6 12 2z"/>,
  'chevron-right':<path d="m9 18 6-6-6-6"/>
 };
 return shapes[name]?<svg className="ico" viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{shapes[name]}</svg>:<PkrGlyph name={name} size={size}/>;
}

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
 const [account,setAccount]=useState<User|null>(null);
 const [hasSession,setHasSession]=useState(false);
 useEffect(()=>{let active=true;if(!hasSession){setAccount(null);return;}api.auth.me().then(user=>{if(active)setAccount(user)}).catch(()=>{if(active)setAccount(null)});return()=>{active=false};},[hasSession,pathname]);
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
 const currentArea:Area|''=pathname.startsWith('/account')||pathname==='/install'?'':(pathname==='/dashboard'||pathname==='/instant')?'Home':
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
 const roleLabel=selectedRoom?.role==='cohost'?'Co-host':member?'Player':selectedRoom?.role==='host'?'Host':'Member';
 const accountInitials=(account?.name||'Account').trim().split(/\s+/).slice(0,2).map(x=>x[0]).join('').toUpperCase();
 const themeLabel='Display mode: '+modeLabel+'. Switch to '+(nextMode==='system'?'Follow device':nextMode);
 const logo=(mobile=false)=><><img src="/brand/pkr-powerplay-wordmark-compact.svg" width={1110} height={385} className={'pkr-powerplay-lockup '+(mobile?'pkr-powerplay-lockup--mobile':'pkr-powerplay-lockup--sidebar')+' pkr-powerplay-on-dark'} alt="PKR Power Play"/><img src="/brand/pkr-powerplay-wordmark-compact-light.svg" width={1110} height={385} className={'pkr-powerplay-lockup '+(mobile?'pkr-powerplay-lockup--mobile':'pkr-powerplay-lockup--sidebar')+' pkr-powerplay-on-light'} alt="PKR Power Play"/></>;
 const accountButton=(mobile=false)=><button type="button" className={mobile?'pkr-primary-account v5-account':'v5-account'} aria-label={mobile?'Account, notifications and installation':'Open my account'} aria-current={pathname==='/account'?'page':undefined} onClick={()=>navigate('/account')}>
  <span className="v5-account-avatar" aria-hidden="true">{account?.avatar_url?<img src={account.avatar_url} alt="" referrerPolicy="no-referrer" onError={e=>{e.currentTarget.style.display='none'}}/>:null}<span>{accountInitials}</span></span>
  {!mobile&&<span className="v5-account-copy"><strong>{account?.name||'Account'}</strong><small>{roleLabel} account</small></span>}
 </button>;
 return <>
  <aside className="pkr-persistent-nav pkr-primary-sidebar v5-side" data-pkr-reference-shell="true" data-pkr-v5-owned="shell-sidebar" aria-label={areaLabel}>
   <div className="v5-brand-block"><button type="button" className="v5-brand pkr-persistent-brand" onClick={()=>choose('Home')} aria-label="PKR Home">{logo()}</button><span className="v5-brandline">THE NIGHT IS ON</span></div>
   <div className="pkr-persistent-room v5-club">
    <span className="v5-club-icon"><V5ShellGlyph name="spade" size={19}/></span>
    <div className="v5-club-copy"><strong title={roomLabel}>{roomLabel}</strong><small>Private club · {roleLabel}</small>
     {roomChoices.length>1&&<select id="pkr-desktop-club" className="pkr-room-switcher" aria-label="Switch poker club" value={roomId} onChange={e=>chooseRoom(e.target.value)}>{roomChoices.map(room=><option key={room.id} value={room.id}>{room.name}</option>)}</select>}
    </div><button type="button" className="pkr-primary-view-clubs v5-club-open" aria-label="View all clubs" onClick={()=>navigate('/dashboard?home=full#pkr-rooms')}><V5ShellGlyph name="chevron-right" size={15}/></button>
   </div>
   <nav aria-label="Primary sections"><span className="v5-navlabel">WORKSPACE</span><div className="v5-navgroup">{destinations.map(item=><button key={item.name} type="button" onClick={()=>choose(item.name)} className={currentArea===item.name?'active':''} aria-current={currentArea===item.name?'page':undefined}><V5ShellGlyph name={item.icon}/><span>{item.name}</span></button>)}</div></nav>
   <div className="pkr-primary-sidebar-footer v5-side-foot"><button type="button" className={pathname==='/account'||pathname==='/install'?'active':''} onClick={()=>navigate('/account')} aria-label="Account and notification settings">Account &amp; settings</button><span className="v5-side-note">Private poker club<br/>Your saved PKR records.</span></div>
  </aside>
  <header className="v5-desktop-topbar" data-pkr-v5-owned="shell-header" aria-label="Workspace header"><div className="v5-crumb"><span>{roomLabel}</span><V5ShellGlyph name="chevron-right" size={14}/><strong>{pathname==='/account/notifications'?'Notifications':currentArea||'Account'}</strong></div><div className="v5-top-actions"><button type="button" className="pkr-primary-colour-mode v5-icon-btn" title={'Colour mode: '+modeLabel} onClick={()=>chooseAppearance(nextMode)} aria-label={themeLabel}><V5ShellGlyph name={preference==='dark'?'sun':'moon'} size={19}/></button><span className="v5-shell-inbox-slot" data-pkr-inbox-slot="desktop"/>{accountButton()}</div></header>
  <div className="pkr-primary-mobile-utility v5-mobile-topbar" data-pkr-v5-owned="shell-mobile" aria-label="Poker club and account"><div className="v5-mobile-brand"><button type="button" className="pkr-primary-mobile-mark v5-brand" aria-label="PKR Home" onClick={()=>choose('Home')}>{logo(true)}</button>
   {roomChoices.length>1?<select aria-label="Switch poker club" value={roomId} onChange={e=>chooseRoom(e.target.value)}>{roomChoices.map(room=><option key={room.id} value={room.id}>{room.name}</option>)}</select>:<button type="button" className="pkr-primary-club-name" onClick={()=>navigate('/dashboard?home=full#pkr-rooms')} aria-label="View poker clubs">{roomLabel} <span aria-hidden="true">⌄</span></button>}
   </div><div className="v5-top-actions"><button type="button" className="pkr-primary-colour-mode pkr-mobile-colour-mode v5-icon-btn" onClick={()=>chooseAppearance(nextMode)} aria-label={themeLabel}><V5ShellGlyph name={preference==='dark'?'sun':'moon'} size={19}/></button><span className="v5-shell-inbox-slot" data-pkr-inbox-slot="mobile"/>{accountButton(true)}</div>
  </div>
  {pathname!=='/account/notifications'&&<NotificationCentre/>}
  <div className="pkr-primary-header-space v5-header-space" data-pkr-v5-owned="shell-spacer" aria-hidden="true"/>
  <nav className="pkr-universal-bottom-nav pkr-primary-bottom-nav v5-bottomnav" data-pkr-v5-owned="shell-bottom" aria-label={areaLabel}>{destinations.map(item=><button key={item.name} type="button" onClick={()=>choose(item.name)} className={currentArea===item.name?'active':''} aria-current={currentArea===item.name?'page':undefined}><V5ShellGlyph name={item.icon}/><small>{item.name}</small></button>)}</nav>
 </>;
}
