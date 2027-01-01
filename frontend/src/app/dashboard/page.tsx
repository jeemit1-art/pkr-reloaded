'use client';
import InvitationInbox from '@/components/InvitationInbox';
import {scrollPageTo} from '@/lib/page-scroll';
import RecordMetric from '@/components/RecordMetric';
import PkrGlyph from '@/components/PkrGlyph';
import AppDialog from '@/components/AppDialog';

// Responsive site navigation is provided by PersistentNavigation.
// Account, subscription management and Sign Out remain available in /account.
import { useEffect, useState, Suspense, useRef } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { api, User, Event, Game, EventMember, fmt, fmtDate, fmtSign, saveToken, clearToken, getToken, rememberApprovedDevice, renewApprovedDevice, ensureApprovedDevice, hasApprovedDeviceCredential } from '@/lib/api';
import UpgradeModal from '@/components/UpgradeModal';
import BillingReturnNotice from '@/components/BillingReturnNotice';
import HostLaunchGuide from '@/components/HostLaunchGuide';
import {takePlanIntent,returnKind,withoutQueryKeys} from '@/lib/billing-journey';
import PkrMobileNav from '@/components/PkrMobileNav';
import CasinoArtwork from '@/components/CasinoArtwork';
import RoomOutstandingCard from '@/components/RoomOutstandingCard';
import RoomDashboardDual from '@/components/RoomDashboardDual';
import HomeNotificationStatus from '@/components/HomeNotificationStatus';
import PlayerRoomDashboard from '@/components/PlayerRoomDashboard';
import './command-centre.css';
import {playPkrSound} from '@/lib/sounds';
import {isPWAInstalled} from '@/lib/push';
import {isCurrentGame,isUnfinishedGame,isLiveGame} from '@/lib/game-status';
import {refreshGate,reuseRecords,subscribeClubRefresh} from '@/lib/club-refresh';

function DashboardInner() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [user, setUser]   = useState<User|null>(null);
  const [events, setEvents] = useState<Event[]>([]);
  const [loading, setLoading] = useState(true);
  const [accessError, setAccessError] = useState('');
  const [showCreate, setShowCreate] = useState(false);
  const [savedHomeMode,setSavedHomeMode]=useState<'night'|'full'>('night');
  const [legacyRoomsLink,setLegacyRoomsLink]=useState(false);
  useEffect(()=>{const sync=()=>{try{setSavedHomeMode(localStorage.getItem('pkr_home_view:v2')==='full'?'full':'night');}catch{}setLegacyRoomsLink(window.location.hash==='#pkr-rooms');};sync();window.addEventListener('pkr:home-view-preference',sync);window.addEventListener('hashchange',sync);return()=>{window.removeEventListener('pkr:home-view-preference',sync);window.removeEventListener('hashchange',sync);};},[]);
  const [form, setForm]   = useState({name:'',description:'',buy_in:'',master_password:''});
  const [saving, setSaving] = useState(false);
  const creatingRoom=useRef(false);
  const [createError,setCreateError]=useState('');
  const [roomCheckRequired,setRoomCheckRequired]=useState(false);
  const roomsBeforeCreate=useRef<Set<string>>(new Set());
  const [installPrompt, setInstallPrompt] = useState<any>(null);
  const [showInstallBanner, setShowInstallBanner] = useState(false);
  const [showScanner, setShowScanner] = useState(false);
  const [confirmEndEventId, setConfirmEndEventId] = useState<string|null>(null);
  const [endingEvent, setEndingEvent] = useState(false);
  const [scanStatus, setScanStatus] = useState('');
  const [scanning, setScanning] = useState(false);
  const [manageLoading, setManageLoading] = useState(false);
  const [rawFeaturedGames,setFeaturedGames]=useState<Game[]>([]);
  const [featuredRefresh,setFeaturedRefresh]=useState(0);
  const [featuredRefreshing,setFeaturedRefreshing]=useState(false);
  const [featuredRefreshError,setFeaturedRefreshError]=useState('');
  const loadedFeaturedRoom=useRef('');
  const [featuredDataScope,setFeaturedDataScope]=useState('');
  const [preferredRoomId,setPreferredRoomId]=useState('');
  const [rawFeaturedHistory,setFeaturedHistory]=useState<Game[]>([]);
  const [rawFeaturedMembers,setFeaturedMembers]=useState<EventMember[]>([]);
  const [rawFeaturedLeaders,setFeaturedLeaders]=useState<import('@/lib/api').LeaderboardEntry[]>([]);
  const [search,setSearch]=useState('');
  const [showArchivedRooms,setShowArchivedRooms]=useState(false);
  const [reopeningRoomId,setReopeningRoomId]=useState<string|null>(null);
  const [pendingByRoom,setPendingByRoom]=useState<Record<string,number|null>>({});
  const previousPendingTotal=useRef<number|null>(null);

  useEffect(()=>{
    try{setPreferredRoomId(localStorage.getItem('pkr_preferred_room')||'');}catch{}
  },[]);

  // A visitor selecting Starter/Pro on a public page should find that
  // exact plan after Google sign-in, without an automatic charge.
  useEffect(()=>{
    if(loading||!user)return;
    let plan:'starter'|'pro'|null=null;
    try{
      const query=new URLSearchParams(window.location.search);
      plan=takePlanIntent(sessionStorage,query);
      if(query.has('subscribe'))window.history.replaceState(window.history.state,'',withoutQueryKeys(window.location.href,['subscribe']));
    }catch{}
    if(!plan||user.plan==='lifetime')return;
    const selected=plan;
    const timeout=window.setTimeout(()=>{
      window.dispatchEvent(new CustomEvent('pkr:upgrade_required',{detail:{
        preferredPlan:selected,
        error:'You selected the '+(selected==='pro'?'Pro':'Starter')+' host plan. Review the terms and then select Subscribe to open secure Stripe checkout.'
      }}));
    },150);
    return()=>window.clearTimeout(timeout);
  },[loading,user?.id]);

  useEffect(()=>{
    const handler = (e:any) => { e.preventDefault(); setInstallPrompt(e); setShowInstallBanner(true); };
    window.addEventListener('beforeinstallprompt', handler);
    return ()=>window.removeEventListener('beforeinstallprompt', handler);
  },[]);

  async function installApp() {
    if (!installPrompt) return;
    installPrompt.prompt();
    const { outcome } = await installPrompt.userChoice;
    if (outcome==='accepted') setShowInstallBanner(false);
  }

  const [dismissedReturn,setDismissedReturn]=useState(false);
  const checkoutReturn=dismissedReturn?null:returnKind(searchParams);
  const dismissCheckoutReturn=()=>{
    const clean=withoutQueryKeys(window.location.href,['upgraded','upgrade_cancelled']);
    // Remove the return markers before hiding the notice, including on an
    // immediate reload. The local dismissal handles a lagging router snapshot.
    try{window.history.replaceState(window.history.state,'',clean);}
    catch{router.replace(clean,{scroll:false});}
    setDismissedReturn(true);
  };

  useEffect(()=>{
    async function init() {
      const code = searchParams.get('code');
      if (code) {
        try {
          const apiUrl = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:8787';
          const res = await fetch(`${apiUrl}/auth/token?code=${code}`, { credentials:'include' });
          if (res.ok) { const { token } = await res.json(); if (token) { saveToken(token); void rememberApprovedDevice().catch(()=>{}); } }
          else { router.push('/'); return; }
        } catch(e) { console.error('Token exchange failed', e); router.push('/'); return; }
        window.history.replaceState(window.history.state,'',withoutQueryKeys(window.location.href,['code']));
      } else if (!getToken() && !(await renewApprovedDevice())) {
        // A Home Screen app has its own storage on iOS. Take previously
        // approved players to the secure transfer-code recovery screen,
        // rather than looping them back to the public marketing page.
        router.replace('/mobile-login?help=recover'); return;
      }
      try {
        const [u,e] = await Promise.all([api.auth.me(), api.events.list()]);
        setUser(u); setEvents(e.sort((a:any,b:any) => (a.status==='ended'?1:-1) - (b.status==='ended'?1:-1)));
        // Existing signed-in members predate renewable device sessions.
        // Register the approved account after authentication succeeds, without
        // asking them to join the poker room again or blocking their dashboard.
        void ensureApprovedDevice().catch(()=>{});
      } catch (error) {
        if(!getToken()&&!hasApprovedDeviceCredential())
          router.replace('/mobile-login?help=recover');
        else setAccessError(error instanceof Error?error.message:'Unable to reach PKR. Please try again.');
      }
      finally { setLoading(false); }
    }
    init();
  },[]);

  const viewerRef=useRef(user?.id||'');viewerRef.current=user?.id||'';
  useEffect(()=>{if(!user?.id)return;const owner=user.id,gate=refreshGate(()=>viewerRef.current);
    const refresh=async()=>{const valid=gate.begin(owner);try{const [person,list]=await Promise.all([api.auth.me(),api.events.list()]);if(!valid())return;if(person.id!==owner||!Array.isArray(list))throw Error('Account changed. Reopen your verified account.');setEvents(previous=>reuseRecords(previous,list.sort((a,b)=>(a.status==='ended'?1:-1)-(b.status==='ended'?1:-1))));setAccessError('');setFeaturedRefresh(n=>n+1)}catch(error){if(valid()){setEvents([]);setFeaturedDataScope('');setAccessError(error instanceof Error?error.message:'Club access could not be verified.')}}};
    const off=subscribeClubRefresh(()=>void refresh());return()=>{gate.dispose();off()};
  },[user?.id]);

  async function startScan() {
    setShowScanner(true);
    setScanStatus('');
    setScanning(true);
  }

  useEffect(()=>{
    const onScan=()=>{void startScan();};
    window.addEventListener('pkr:scan-invite',onScan);
    if(searchParams.get('scanInvite')==='1'){
      window.history.replaceState(window.history.state,'',withoutQueryKeys(window.location.href,['scanInvite']));
      void startScan();
    }
    return()=>window.removeEventListener('pkr:scan-invite',onScan);
  },[searchParams]);

  async function doEndEvent(eventId: string) {
    setEndingEvent(true);
    try {
      await api.events.end(eventId);
      setEvents(es => es.map(e => e.id===eventId ? {...e, status:'ended'} : e));
      setConfirmEndEventId(null);
    } catch(e) { alert('Failed to end event'); }
    finally { setEndingEvent(false); }
  }

  async function reopenArchivedRoom(eventId: string) {
    setReopeningRoomId(eventId);
    try {
      await api.events.reopen(eventId);
      setEvents(es => {
        const room=es.find(e=>e.id===eventId);
        return room ? [{...room,status:'active'},...es.filter(e=>e.id!==eventId)] : es;
      });
    } catch(e) { alert('Failed to reopen poker room'); }
    finally { setReopeningRoomId(null); }
  }

  async function initCamera() {
    if (!(window as any).jsQR) {
      await new Promise<void>((res,rej) => {
        const s = document.createElement('script');
        s.src = 'https://cdn.jsdelivr.net/npm/jsqr@1.4.0/dist/jsQR.min.js';
        s.onload = () => res(); s.onerror = () => rej();
        document.head.appendChild(s);
      });
    }
    const jsQR = (window as any).jsQR;
    try {
      let constraints: any = { video: { facingMode: 'environment' } };
      let stream: MediaStream;
      try { stream = await navigator.mediaDevices.getUserMedia(constraints); }
      catch { stream = await navigator.mediaDevices.getUserMedia({ video: true }); }
      const video = document.getElementById('scanVideo') as HTMLVideoElement;
      if (!video) { stream.getTracks().forEach(t=>t.stop()); return; }
      video.setAttribute('playsinline', 'true');
      video.setAttribute('autoplay', 'true');
      video.setAttribute('muted', 'true');
      video.srcObject = stream;
      await new Promise<void>((res) => {
        video.onloadedmetadata = () => { video.play().then(res).catch(res); };
      });
      const canvas = document.createElement('canvas');
      const ctx = canvas.getContext('2d')!;
      let found = false;
      const tick = async () => {
        if (!scanning || found) { stream.getTracks().forEach(t=>t.stop()); return; }
        if (video.readyState === video.HAVE_ENOUGH_DATA) {
          canvas.width = video.videoWidth;
          canvas.height = video.videoHeight;
          ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
          const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
          const code = jsQR(imageData.data, imageData.width, imageData.height);
          if (code?.data) {
            found = true;
            stream.getTracks().forEach(t=>t.stop());
            const value = code.data.trim();
            try {
              const parsed = new URL(value,window.location.origin);
              if(parsed.origin!==window.location.origin)throw new Error('Not a PKR invitation');
              const phone=parsed.pathname.match(/^\/phone-invite\/([a-zA-Z0-9_-]+)\/?$/);
              const email=parsed.pathname.match(/^\/invite\/([a-zA-Z0-9_-]+)\/?$/);
              if(phone){
                // Personal QR codes must go through the explicit host-approval
                // flow, never the legacy immediate membership redemption API.
                setScanStatus('Opening your private join request…');
                setShowScanner(false);setScanning(false);
                router.push('/phone-invite/'+encodeURIComponent(phone[1]));
              }else if(email){
                setScanStatus('Checking the invited account…');
                try{
                  const result=await api.events.redeemInvite(email[1]);
                  if(result?.event?.id){
                    setScanStatus('Invite accepted. Opening your poker room…');
                    setTimeout(()=>{setShowScanner(false);router.push('/events/'+result.event.id);},800);
                  }else{setScanStatus('Invitation unavailable.');setScanning(false);}
                }catch{setScanStatus('This invite is expired or for another account.');setScanning(false);}
              }else throw new Error('Not a supported PKR invite');
            }catch{
              setScanStatus('Not a valid PKR invitation QR. Ask your host for a personal invite.');
              setScanning(false);
            }
            return;
          }
        }
        requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    } catch(e:any) { setScanStatus('Camera access denied: ' + (e?.message||e)); setScanning(false); }
  }

  useEffect(() => {
    if (!showScanner) return;
    const timer = setTimeout(() => { initCamera(); }, 300);
    return () => clearTimeout(timer);
  }, [showScanner]);

  async function create() {
    if (!form.name.trim()||creatingRoom.current||roomCheckRequired) return;
    const buyIn=form.buy_in.trim()===''?0:Math.round(Number(form.buy_in)*100);
    if(!Number.isSafeInteger(buyIn)||buyIn<0){setCreateError('Enter a valid non-negative buy-in.');return;}
    roomsBeforeCreate.current=new Set(events.map(room=>room.id));
    creatingRoom.current=true;setSaving(true);setCreateError('');
    try {
      const evt = await api.events.create({
        name: form.name.trim(),
        description: form.description||undefined,
        buy_in: buyIn,
        master_password: form.master_password||undefined,
      });
      setEvents(e=>[evt,...e.filter(room=>room.id!==evt.id)]);
      setPreferredRoomId(evt.id);
      try{localStorage.setItem('pkr_preferred_room',evt.id)}catch{}
      setShowCreate(false);
      setForm({name:'',description:'',buy_in:'',master_password:''});
    } catch(e:any) {
      // A lost response may follow a successful create. Never automatically
      // submit another room. A 402 opens the existing subscription modal.
      setCreateError(e.message||'Room creation could not be confirmed.');
      setRoomCheckRequired(true);
    }
    finally {creatingRoom.current=false;setSaving(false);}
  }
  async function checkSavedRooms(){
    if(creatingRoom.current)return;
    creatingRoom.current=true;setSaving(true);
    try{
      const saved=await api.events.list();
      setEvents(saved);
      const possible=saved.filter(room=>room.role==='host'&&!roomsBeforeCreate.current.has(room.id)&&room.name.trim()===form.name.trim());
      if(possible.length===1){
        setPreferredRoomId(possible[0].id);
        try{localStorage.setItem('pkr_preferred_room',possible[0].id)}catch{}
        setShowCreate(false);setForm({name:'',description:'',buy_in:'',master_password:''});setRoomCheckRequired(false);setCreateError('');
      }else if(possible.length>1){
        setCreateError('More than one matching saved room exists. Review your rooms rather than creating another.');
      }else{
        setRoomCheckRequired(false);
        setCreateError('No new matching room was returned. Check the room list before choosing whether to submit again.');
      }
    }catch{setCreateError('Could not verify saved rooms. Retry this check before creating another room.');}
    finally{creatingRoom.current=false;setSaving(false);}
  }

  async function openBillingPortal() {
    if(manageLoading)return;
    setManageLoading(true);
    try {
      const { url } = await api.billing.portal();
      window.location.href = url;
    } catch(e:any) {
      alert(e.message || 'Could not open billing portal.');
    } finally { setManageLoading(false); }
  }

  const needsUpgrade = user && !user.is_active;
  const onTrial = user && user.plan === 'trial' && user.trial_active;
  const activeRooms = events.filter(evt => evt.status !== 'ended');
  const playerOnly = activeRooms.length>0 && activeRooms.every(evt=>evt.role==='member');
  const ownedForApprovals=activeRooms.filter(room=>room.role==='host');
  const totalPending=ownedForApprovals.reduce((sum,room)=>sum+(pendingByRoom[room.id]??0),0);
  const approvalsUnavailable=ownedForApprovals.some(room=>pendingByRoom[room.id]==null);
  // Only hosts can read the private approval queue. The backend enforces host access.
  useEffect(()=>{
    const ownedRooms=events.filter(evt=>evt.status!=='ended' && evt.role==='host');
    let active=true,sequence=0;
    previousPendingTotal.current=null;setPendingByRoom({});
    const refresh=async()=>{const run=++sequence;
      const counts=await Promise.all(ownedRooms.map(async room=>{
        try{if(!user?.id)return [room.id,null] as const;const result=await api.events.approvalQueue(room.id,user.id);return [room.id,result.count] as const;}
        catch{return [room.id,null] as const;}
      }));
      if(active&&run===sequence){
        const complete=counts.every(([,n])=>n!==null),total=counts.reduce((sum,[,n])=>sum+(n??0),0);
        if(complete&&previousPendingTotal.current!==null&&total>previousPendingTotal.current)playPkrSound('new-request');
        previousPendingTotal.current=complete?total:null;
        setPendingByRoom(Object.fromEntries(counts));
      }
    };
    void refresh();
    const timer=window.setInterval(()=>void refresh(),15000);
    const changed=()=>void refresh();window.addEventListener('pkr:approval-queue-changed',changed);window.addEventListener('focus',changed);
    return()=>{active=false;window.clearInterval(timer);window.removeEventListener('pkr:approval-queue-changed',changed);window.removeEventListener('focus',changed)};
  },[events,user?.id]);
  const archivedRooms = events.filter(evt => evt.status === 'ended');
  // Exclude ended rooms from active/featured dashboard content by default.
  // A legacy PKR Instant or WhatsApp member link selects only an authorised room.
  const requestedRoomId=searchParams.get('room')||'';
  const featuredRoom=activeRooms.find(room=>room.id===requestedRoomId)
    ||activeRooms.find(room=>room.id===preferredRoomId)||activeRooms[0]||null;
  const requestedHome=searchParams.get('home');
  const homeMode: 'night'|'full'=showCreate||legacyRoomsLink?'full':requestedHome==='full'?'full':requestedHome==='night'?'night':savedHomeMode;
  const focused=!!featuredRoom&&homeMode==='night';
  const changeHomeMode=(mode:'night'|'full')=>{setSavedHomeMode(mode);setLegacyRoomsLink(false);const url=new URL(window.location.href);url.hash='';url.searchParams.set('home',mode);router.push(url.pathname+url.search);};
  const previewPlayer=!!featuredRoom&&featuredRoom.role!=='member'&&searchParams.get('view')==='player';
  useEffect(()=>{
    if(!requestedRoomId||!events.some(room=>room.id===requestedRoomId&&room.status!=='ended'))return;
    setPreferredRoomId(requestedRoomId);
    try{localStorage.setItem('pkr_preferred_room',requestedRoomId);}catch{}
    // Clear temporary room selector, allowing normal room switching.
    const url=new URL(window.location.href);
    if(url.searchParams.get('room')===requestedRoomId){
      url.searchParams.delete('room');
      window.history.replaceState(window.history.state,'',url.pathname+url.search+url.hash);
    }
  },[events,requestedRoomId]);
  const featuredScope=featuredRoom&&user?JSON.stringify([user.id,featuredRoom.id,featuredRoom.role]):'';
  const featuredScopeRef=useRef(featuredScope);featuredScopeRef.current=featuredScope;
  const featuredGames=featuredDataScope===featuredScope?rawFeaturedGames:[];
  const featuredHistory=featuredDataScope===featuredScope?rawFeaturedHistory:[];
  const featuredMembers=featuredDataScope===featuredScope?rawFeaturedMembers:[];
  const featuredLeaders=featuredDataScope===featuredScope?rawFeaturedLeaders:[];
  const totalGames = events.reduce((sum, evt) => sum + (Number(evt.game_count) || 0), 0);
  useEffect(()=>{
    if(!featuredRoom?.id||!featuredScope){setFeaturedDataScope('');setFeaturedGames([]);setFeaturedHistory([]);setFeaturedMembers([]);setFeaturedLeaders([]);setFeaturedRefreshing(false);return;}
    const gate=refreshGate(()=>featuredScopeRef.current),valid=gate.begin(featuredScope);
    if(loadedFeaturedRoom.current!==featuredRoom.id||featuredDataScope!==featuredScope){
      setFeaturedGames([]);setFeaturedHistory([]);setFeaturedMembers([]);setFeaturedLeaders([]);
      loadedFeaturedRoom.current=featuredRoom.id;
    }
    setFeaturedRefreshing(true);setFeaturedRefreshError('');
    Promise.allSettled([api.games.list(featuredRoom.id),api.events.history(featuredRoom.id),api.events.get(featuredRoom.id),api.events.leaderboard(featuredRoom.id)]).then(items=>{
      if(!valid())return;
      const id=featuredRoom.id;
      if(items[0].status==='fulfilled'&&Array.isArray(items[0].value)&&items[0].value.every(g=>g.event_id===id))setFeaturedGames(items[0].value);else setFeaturedGames([]);
      if(items[1].status==='fulfilled'&&Array.isArray(items[1].value)&&items[1].value.every(g=>g.event_id===id))setFeaturedHistory(items[1].value);else setFeaturedHistory([]);
      if(items[2].status==='fulfilled'&&items[2].value.id===id)setFeaturedMembers(items[2].value.members||[]);else setFeaturedMembers([]);
      if(items[3].status==='fulfilled'&&Array.isArray(items[3].value))setFeaturedLeaders(items[3].value);else setFeaturedLeaders([]);
      setFeaturedDataScope(featuredScope);
      if(items.some(item=>item.status==='rejected'))setFeaturedRefreshError('Some club information is unavailable. Refresh again to check the latest records.');
      setFeaturedRefreshing(false);
    });
    return()=>gate.dispose();
  },[featuredScope,featuredRefresh]);
  const upcomingGames=featuredGames.filter(g=>isCurrentGame(g)).sort((a,b)=>a.scheduled_at-b.scheduled_at);
  const unfinishedGames=featuredGames.filter(g=>isUnfinishedGame(g)).sort((a,b)=>b.scheduled_at-a.scheduled_at);
  const nextGame=upcomingGames[0];
  const recentResults=featuredHistory.slice().sort((a,b)=>b.scheduled_at-a.scheduled_at).slice(0,4);
  const searchedRooms=activeRooms.filter(room=>room.name.toLowerCase().includes(search.toLowerCase().trim()));
  const searchedArchivedRooms=archivedRooms.filter(room=>room.name.toLowerCase().includes(search.toLowerCase().trim()));
  const openCreate = () => {
    setShowCreate(true);
    document.getElementById('pkr-rooms')?.scrollIntoView({ behavior: 'smooth' });
  };

  const renderRoomCard = (evt: Event) => {
    const archived=evt.status==='ended';
    return (
      <article key={evt.id} className={'pkr-room-card'+(archived?' pkr-room-archived':'')}>
        <button type="button" className="pkr-room-main" onClick={() => {try{localStorage.setItem('pkr_preferred_room',evt.id);}catch{} setPreferredRoomId(evt.id);router.push('/events/' + evt.id);}}
          aria-label={(archived?'View archived poker room ':'Open poker room ') + evt.name}>
          <span className="pkr-room-icon" aria-hidden="true">♠</span>
          <span className="pkr-room-copy">
            <span className="pkr-room-name" style={{display:'block'}}>{evt.name}</span>
            <span className="pkr-room-meta">
              <span>{evt.game_count || 0} games</span>
              <span>{evt.member_count || 1} members</span>
              {evt.buy_in > 0 && <span>{fmt(evt.buy_in)} buy-in</span>}
              {archived && <span>Ended</span>}
            </span>
            {evt.role && <span className={'badge badge-' + evt.role} style={{marginTop:9}}>{evt.role}</span>}
          </span>
          <span className="pkr-room-arrow" aria-hidden="true">↗</span>
        </button>
        {evt.role === 'host' && (archived ?
          <button type="button" className="pkr-room-end pkr-room-reopen"
            disabled={reopeningRoomId===evt.id}
            onClick={() => reopenArchivedRoom(evt.id)}
            aria-label={'Reopen poker room ' + evt.name}>
            {reopeningRoomId===evt.id?'Reopening…':'Reopen'}
          </button> :
          <button type="button" className="pkr-room-end"
            onClick={() => setConfirmEndEventId(evt.id)} aria-label={'End poker room ' + evt.name}>
            End
          </button>)}
      </article>
    );
  };

  if (loading) return (
    <div style={{minHeight:'100vh',background:'var(--bg)',display:'flex',alignItems:'center',justifyContent:'center'}}>
      <div className="display" style={{fontSize:48,color:'var(--gold)',opacity:0.6}}>PKR</div>
    </div>
  );

  if (!user && accessError) return (
    <main style={{minHeight:'100vh',display:'grid',placeItems:'center',padding:22,background:'var(--bg)'}}>
      <section role="alert" style={{maxWidth:450,width:'100%',border:'1px solid var(--border-hi)',borderRadius:12,padding:24,background:'var(--bg2)',color:'var(--ivory)'}}>
        <h1 style={{fontSize:25,color:'var(--gold)'}}>PKR could not open your account</h1>
        <p>{accessError}</p>
        <p>Your existing membership, games and payments have not been removed.</p>
        <button type="button" className="btn btn-primary" onClick={()=>window.location.reload()}>Try again</button>
        <a href="/mobile-login?help=recover" style={{display:'block',marginTop:16,color:'var(--gold)'}}>Help me get back into PKR</a>
      </section>
    </main>
  );

  return (
    <div className={"pkr-app pkr-dashboard pkr-casino pkr-premium-shell"+(playerOnly?" pkr-player-mode":"")} style={{minHeight:'100vh',paddingBottom:80}}>
      <div style={{position:'fixed',bottom:-60,right:-40,fontSize:420,opacity:0.018,
        color:'var(--gold)',lineHeight:1,userSelect:'none',pointerEvents:'none',fontFamily:'serif',zIndex:0}}>♠</div>

      {/* Install banner */}
      {showInstallBanner && (
        <div className="pkr-install-prompt" style={{background:'var(--bg3)',borderBottom:'1px solid var(--border)',
          padding:'10px 20px',display:'flex',alignItems:'center',justifyContent:'space-between',gap:12}}>
          <div>
            <span style={{fontSize:13,color:'var(--ivory)',fontWeight:500}}>Optional phone shortcut</span>
            <span style={{fontSize:12,color:'var(--muted)',marginLeft:8}}>PKR works without installation</span>
          </div>
          <div style={{display:'flex',gap:8}}>
            <button className="btn btn-primary" style={{fontSize:11,padding:'5px 12px'}} onClick={()=>router.push('/install')}>Set up on phone</button>
            <button className="btn btn-ghost" style={{fontSize:11,padding:'5px 10px'}} onClick={()=>setShowInstallBanner(false)}>✕</button>
          </div>
        </div>
      )}

      {/* Trial expiry banner */}
      {onTrial && !playerOnly && user.trial_days_left <= 2 && (
        <div style={{background:'var(--pkr-personal-warning-surface)',borderBottom:'1px solid var(--pkr-personal-warning-line)',
          padding:'10px 20px',display:'flex',alignItems:'center',justifyContent:'space-between',gap:12}}>
          <div style={{fontSize:12,color:'var(--pkr-personal-warning)',fontFamily:'var(--font-body),sans-serif'}}>
            ⏱ Your free trial ends in <strong>{user.trial_days_left} day{user.trial_days_left!==1?'s':''}</strong>
          </div>
          <button
            className="btn btn-primary"
            style={{fontSize:11,padding:'5px 14px'}}
            onClick={() => window.dispatchEvent(new CustomEvent('pkr:upgrade_required', {detail:{error:'Choose a paid host subscription.'}}))}
          >
            Upgrade
          </button>
        </div>
      )}

      {/* Expired trial banner */}
      {user?.free_game_in_progress&&!playerOnly&&(
        <div className="pkr-unfinished-note" style={{marginBottom:14}} role="status">
          Your free first cash game is saved. You can finish and settle it using the usual
          game controls. A paid host plan is needed to schedule another session.
        </div>
      )}
      {user?.free_game_available&&!playerOnly&&(
        <div className="pkr-unfinished-note" style={{marginBottom:14}} role="status">
          Your first cash-game night is included at no charge. One group,
          up to nine seats, and no automatic subscription. Tournaments and
          further games require an appropriate paid host plan.
        </div>
      )}
      {needsUpgrade && !checkoutReturn && !user?.free_game_in_progress && !playerOnly && (
        <div style={{background:'var(--pkr-personal-loss-surface)',borderBottom:'1px solid var(--pkr-personal-loss-line)',
          padding:'10px 20px',display:'flex',alignItems:'center',justifyContent:'space-between',gap:12}}>
          <div style={{fontSize:12,color:'var(--pkr-personal-loss)',fontFamily:'var(--font-body),sans-serif'}}>
            A paid host plan is required to create more groups and games.
          </div>
          <button
            className="btn btn-primary"
            style={{fontSize:11,padding:'5px 14px'}}
            onClick={() => window.dispatchEvent(new CustomEvent('pkr:upgrade_required', {detail:{error:'Choose a plan to continue.'}}))}
          >
            Upgrade Now
          </button>
        </div>
      )}

      {/* The global club/Account header is rendered once by PersistentNavigation.
          The desktop sidebar and accessible /account settings retain all controls. */}

      <div className={focused?'v5-owned-home-frame':'pkr-content'} style={focused?{position:'relative',zIndex:1}:{maxWidth:1600,margin:'0 auto',padding:'22px 22px 45px',position:'relative',zIndex:1}}>
        {checkoutReturn&&user&&<BillingReturnNotice key={user.id+checkoutReturn} kind={checkoutReturn} user={user} onUpdate={setUser} onDismiss={dismissCheckoutReturn}/>}
        {!focused&&(totalPending>0||approvalsUnavailable) && (
          <section className="pkr-approval-alert" aria-label="Pending membership approvals" role="status"
            style={{padding:'14px 17px',marginBottom:17,border:'1px solid var(--gold)',
              background:'var(--pkr-personal-accent-surface)',borderRadius:10,color:'var(--ivory)'}}>
            <strong style={{color:'var(--gold)'}}><PkrGlyph name="bell"/> {approvalsUnavailable?'Approval records unavailable for one or more clubs':totalPending+' requests waiting for your approval'}</strong>
            <div style={{display:'flex',gap:9,flexWrap:'wrap',marginTop:10}}>
              {ownedForApprovals.filter(room=>pendingByRoom[room.id]==null||(pendingByRoom[room.id]??0)>0).map(room=>(
                <button key={room.id} type="button" className="btn btn-primary"
                  onClick={()=>router.push('/events/'+room.id+'?tab=members&view=requests')}>
                  Review {room.name} ({pendingByRoom[room.id]??'Unavailable'})
                </button>
              ))}
            </div>
          </section>
        )}
        {!focused&&featuredRoom && activeRooms.every(room=>room.role!=='host') && !playerOnly && (
          <section className="pkr-player-setup-card" style={{marginBottom:17,border:'1px solid var(--pkr-personal-line)',
            borderRadius:12,background:'var(--pkr-personal-surface)',
            padding:'17px 19px',display:'flex',gap:15,justifyContent:'space-between',alignItems:'center',flexWrap:'wrap'}}>
            <div>
              <h2 style={{margin:'4px 0',fontSize:20,fontFamily:'var(--font-display),serif',color:'var(--white)'}}>Finish device setup</h2>
              <p style={{margin:0,fontSize:12,color:'var(--muted)',maxWidth:440}}>
                Install PKR, enable game alerts and check your RSVP in one place.</p>
            </div>
            <button type="button" className="btn btn-primary"
              onClick={()=>router.push('/install?group='+encodeURIComponent(featuredRoom.id))}>
              Finish phone setup →
            </button>
          </section>
        )}
        {!focused&&featuredRoom&&user&&!previewPlayer&&loadedFeaturedRoom.current===featuredRoom.id&&!featuredRefreshing&&!featuredRefreshError&&featuredGames.length===0&&<HostLaunchGuide room={featuredRoom} user={user} onInvite={()=>router.push('/events/'+encodeURIComponent(featuredRoom.id)+'?tab=members&view=invite')} onSchedule={()=>router.push('/events/'+encodeURIComponent(featuredRoom.id)+'?newGame=1')} onPlans={()=>window.dispatchEvent(new CustomEvent('pkr:upgrade_required',{detail:{error:'Review your host subscription before scheduling.'}}))}/>}
        {featuredRoom&&user&&<HomeNotificationStatus key={featuredScope} roomId={featuredRoom.id} memberId={user.id}/>}
        {featuredRoom&&(featuredRoom.role==='member'||previewPlayer
          ?<PlayerRoomDashboard key={featuredScope+':player'} focused={focused} room={featuredRoom} games={featuredGames.filter(g=>g.event_id===featuredRoom.id)} history={featuredHistory.filter(g=>g.event_id===featuredRoom.id)}
            leaders={loadedFeaturedRoom.current===featuredRoom.id?featuredLeaders:[]} memberId={user?.id} memberName={user?.name}/>
          :<RoomDashboardDual key={featuredScope+':host'}
          room={featuredRoom} rooms={activeRooms} games={featuredGames.filter(g=>g.event_id===featuredRoom.id)} homeMode={homeMode} onHomeModeChange={changeHomeMode}
          pendingApprovals={pendingByRoom[featuredRoom.id]??null} onApprovals={()=>router.push('/events/'+encodeURIComponent(featuredRoom.id)+'?tab=members&view=requests')}
          history={featuredHistory.filter(g=>g.event_id===featuredRoom.id)} members={loadedFeaturedRoom.current===featuredRoom.id?featuredMembers:[]} leaders={loadedFeaturedRoom.current===featuredRoom.id?featuredLeaders:[]}
          viewerIsHost={featuredRoom.role==='host'}
          viewerCanManageGames={featuredRoom.role==='host'||featuredRoom.role==='cohost'}
          userName={user?.name} viewerId={user?.id}
          planName={user?.plan==='trial'?'TRIAL':user?.plan==='lifetime'?'LIFETIME':(user?.plan||'').toUpperCase()}
          searchValue={search} onSearchChange={setSearch}
          onRefreshData={()=>setFeaturedRefresh(v=>v+1)} refreshing={featuredRefreshing} refreshError={featuredRefreshError}
          onPlan={()=>{if(user?.plan==='lifetime'){router.push('/account#settings-profile');}else if(user?.billing_portal_available||user?.has_payment){void openBillingPortal();}else{
            window.dispatchEvent(new CustomEvent('pkr:upgrade_required',{detail:{error:'Select a host plan.'}}));}}}
          onSignOut={()=>{clearToken();void api.auth.logout().finally(()=>router.push('/'));}}
          onRoomSelect={roomId=>{
            if(!activeRooms.some(r=>r.id===roomId))return;
            setPreferredRoomId(roomId);
            router.push('/dashboard?room='+encodeURIComponent(roomId));
            try{localStorage.setItem('pkr_preferred_room',roomId);}catch{}
            window.dispatchEvent(new CustomEvent('pkr:room-changed',{detail:roomId}));
          }}
          onCreateGame={()=>router.push('/events/'+featuredRoom.id+'?newGame=1')} onScan={startScan}
          onInvite={()=>router.push('/events/'+featuredRoom.id+'?tab=members&view=invite')}
          onMembers={()=>router.push('/events/'+featuredRoom.id+'?tab=members')}
          onHistory={()=>router.push('/events/'+featuredRoom.id+'?tab=history')}
        />)}
        {previewPlayer&&<div className="pkr-player-preview-notice" role="status">
          <span><strong>Player preview</strong><small>Viewing this club as an approved player. Your host permissions are unchanged.</small></span>
          <button type="button" onClick={()=>router.push('/dashboard?room='+encodeURIComponent(featuredRoom!.id))}>Return to host view</button>
        </div>}
        {!featuredRoom&&<section className="pkr-dual-no-room" aria-label="Create your poker room">
          
          <h1>Home</h1><h2>Create or join a club</h2>
          <p>Hosting? Create a private room, invite your players and schedule your first game. Invited players join free using their host’s invitation.</p>
          <div><button type="button" className="btn btn-primary" onClick={openCreate}>+ Create a poker room</button>
            <button type="button" className="btn btn-ghost" onClick={startScan}>Scan an invitation</button><a className="btn btn-ghost" href="/support">How PKR works</a></div>
        </section>}

        {/* Invitations remain accessible without moving the approved V5 Home hero. */}
        {user&&<div id="my-invitations" className="pkr-home-invitation-inbox" style={focused?{maxWidth:1440,margin:'0 auto',paddingInline:'clamp(16px,2.6vw,36px)'}:undefined}><InvitationInbox key={user.id} accountId={user.id} compact={!!featuredRoom}/></div>}
        {!focused&&<section className="pkr-list-head" id="pkr-rooms" aria-label="Your poker rooms">
          <div>
            
            <h2>Poker rooms <span style={{fontSize:13,color:'var(--muted)',fontWeight:600}}>({activeRooms.length} active)</span></h2>
          </div>
          <div className="pkr-list-head-actions">
            <label className="pkr-room-list-search">
              <span className="sr-only">Search poker rooms</span>
              <input type="search" aria-label="Search poker rooms"
                placeholder="Search your clubs…" value={search}
                onChange={e=>setSearch(e.target.value)}/>
            </label>
            {archivedRooms.length>0&&
              <button type="button" className="btn btn-ghost" aria-expanded={showArchivedRooms}
                aria-controls="pkr-archived-rooms" onClick={()=>setShowArchivedRooms(show=>!show)}>
                {showArchivedRooms?'Hide archived rooms':`Show archived rooms (${archivedRooms.length})`}
              </button>}
            <button type="button" className="btn btn-ghost" onClick={startScan}>Scan invite</button>
            {!playerOnly&&<button type="button" className="btn btn-primary" onClick={openCreate}>+ New room</button>}
          </div>
        </section>}

        {/* QR Scanner Modal */}
        {showScanner && (
          <AppDialog viewportSafe style={{position:'fixed',inset:0,background:'rgba(0,0,0,0.92)',zIndex:1000,display:'flex',flexDirection:'column',alignItems:'center',justifyContent:'center',padding:24}} aria-label="Scan invite" onDismiss={()=>{setShowScanner(false);setScanning(false);}}>
            <div style={{width:'100%',maxWidth:360,background:'var(--pkr-personal-surface)',borderRadius:12,border:'1px solid var(--pkr-personal-control)',overflow:'hidden'}}>
              <div style={{display:'flex',alignItems:'center',justifyContent:'space-between',padding:'16px 20px',borderBottom:'1px solid var(--pkr-personal-line)'}}>
                <div style={{fontFamily:"'Playfair Display',serif",fontSize:16,color:'var(--gold)',fontWeight:600}}>Scan Invite QR</div>
                <button onClick={()=>{setShowScanner(false);setScanning(false);}} style={{background:'none',border:'none',color:'var(--muted)',fontSize:20,cursor:'pointer',padding:4}}>✕</button>
              </div>
              <div style={{padding:20}}>
                <video id="scanVideo" style={{width:'100%',borderRadius:8,background:'#000',display:'block'}} playsInline autoPlay muted/>
                {scanStatus && (
                  <div style={{marginTop:12,textAlign:'center',fontSize:13,color:scanStatus.includes('Invalid')||scanStatus.includes('denied')||scanStatus.includes('Not a')?'var(--red)':'var(--green)',fontFamily:'var(--font-body),sans-serif'}}>
                    {scanStatus}
                  </div>
                )}
                {!scanStatus && (
                  <div style={{marginTop:12,textAlign:'center',fontSize:12,color:'var(--muted)',fontFamily:'var(--font-body),sans-serif'}}>
                    Point camera at the invite QR code
                  </div>
                )}
              </div>
            </div>
          </AppDialog>
        )}

        {/* Create form */}
        {showCreate && !playerOnly && (
          <div id="pkr-create-form" className="card-gold animate-up" style={{padding:'28px',marginBottom:24}}>
            <div style={{fontSize:16,color:'var(--white)',marginBottom:20,
              fontFamily:'var(--font-display),serif',fontWeight:500}}>
              New Table
            </div>
            <div style={{display:'grid',gap:14}}>
              <div>
                <div className="lbl" style={{marginBottom:6}}>Table Name *</div>
                <input className="inp" placeholder="e.g. Friday Night Poker"
                  value={form.name} onChange={e=>setForm(p=>({...p,name:e.target.value}))}
                  autoFocus/>
              </div>
              <div style={{display:'grid',gridTemplateColumns:'1fr 1fr',gap:12}}>
                <div>
                  <div className="lbl" style={{marginBottom:6}}>Default Buy-in ($)</div>
                  <input className="inp" type="number" placeholder="20"
                    value={form.buy_in} onChange={e=>setForm(p=>({...p,buy_in:e.target.value}))}/>
                </div>
                <div>
                  <div className="lbl" style={{marginBottom:6}}>Master Password</div>
                  <input className="inp" placeholder="Optional"
                    value={form.master_password} onChange={e=>setForm(p=>({...p,master_password:e.target.value}))}/>
                </div>
              </div>
              <div>
                <div className="lbl" style={{marginBottom:6}}>Description</div>
                <input className="inp" placeholder="Optional"
                  value={form.description} onChange={e=>setForm(p=>({...p,description:e.target.value}))}/>
              </div>
            </div>
            <div style={{display:'flex',gap:8,marginTop:20}}>
              <button className="btn btn-primary" disabled={!form.name.trim()||saving||roomCheckRequired} onClick={create} style={{flex:1}}>
                {saving ? 'Checking…' : 'Create Table'}
              </button>
              <button className="btn btn-ghost" disabled={saving} onClick={()=>setShowCreate(false)}>Cancel</button>
            </div>
            {createError&&<p role="status" style={{marginTop:10,overflowWrap:'anywhere'}}>{createError}</p>}
            {roomCheckRequired&&<button type="button" className="btn btn-ghost" disabled={saving} onClick={()=>void checkSavedRooms()}>Check saved rooms before retrying</button>}
          </div>
        )}

        {/* Events list */}
        {events.length===0 && !showCreate && (
          <div className="empty-state">
            <div className="empty-state-icon">♠</div>
            <div className="empty-state-text">No tables yet.</div>
            <div style={{fontSize:12,color:'var(--faint)',marginTop:6}}>
              Create your first table to get started.
            </div>
          </div>
        )}

        {!focused&&<><div className="pkr-room-grid" id="pkr-active-rooms">
          {searchedRooms.map(renderRoomCard)}
        </div>
        {playerOnly&&featuredRoom&&<p className="pkr-player-install-link">
          Want alerts and app shortcuts? <button type="button"
            onClick={()=>router.push('/install?group='+encodeURIComponent(featuredRoom.id))}>Set up PKR →</button>
        </p>}
        {activeRooms.length===0&&events.length>0&&
          <p className="pkr-pro-empty">No active rooms. Create a room or open Archived rooms to view previous ones.</p>}
        {activeRooms.length>0&&searchedRooms.length===0&&
          <p className="pkr-pro-empty">No active rooms match your search.</p>}
        {showArchivedRooms&&archivedRooms.length>0&&
          <section className="pkr-archived-rooms" id="pkr-archived-rooms" aria-label="Archived poker rooms">
            <div className="pkr-archived-room-head">
              <h3>Archived rooms</h3>
              <p>Ended rooms are hidden from the active list. Their game history and financial records are preserved.</p>
            </div>
            <div className="pkr-room-grid">
              {searchedArchivedRooms.map(renderRoomCard)}
            </div>
            {searchedArchivedRooms.length===0&&<p className="pkr-pro-empty">No archived rooms match your search.</p>}
          </section>}

        </>}

        {/* End event confirm modal */}
        {confirmEndEventId && (
          <AppDialog viewportSafe aria-label="Confirm end of club" className="modal-overlay" onClick={()=>setConfirmEndEventId(null)}>
            <div className="modal animate-up" onClick={e=>e.stopPropagation()} style={{maxWidth:360}}>
              <div style={{padding:'24px 24px 16px',borderBottom:'1px solid var(--border-sub)'}}>
                <div style={{fontSize:16,color:'var(--white)',fontFamily:"'Playfair Display',serif",fontWeight:600,marginBottom:8}}>End Event?</div>
                <div style={{fontSize:13,color:'var(--muted)',fontFamily:'var(--font-body),sans-serif',lineHeight:1.6}}>
                  This will archive the event. All game history and leaderboard data will be preserved. Members will lose access and no new games can be created.
                </div>
              </div>
              <div style={{padding:'16px 24px',display:'flex',gap:8,justifyContent:'flex-end'}}>
                <button className="btn btn-ghost" style={{fontSize:12}} onClick={()=>setConfirmEndEventId(null)}>Cancel</button>
                <button className="btn btn-danger" style={{fontSize:12}} disabled={endingEvent}
                  onClick={()=>doEndEvent(confirmEndEventId)}>
                  {endingEvent ? 'Ending...' : 'End Event'}
                </button>
              </div>
            </div>
          </AppDialog>
        )}
      </div>

      <PkrMobileNav items={[
        {id:'home',label:'Home',icon:'home',active:true,onSelect:()=>scrollPageTo({top:0,behavior:'smooth'})},
        {id:'rooms',label:'Rooms',icon:'rooms',onSelect:()=>document.getElementById('pkr-rooms')?.scrollIntoView({behavior:'smooth'})},
        {id:'scan',label:'Scan',icon:'scan',onSelect:startScan},
        ...(playerOnly&&featuredRoom
          ? [{id:'standings',label:'Standings',icon:'standings' as const,onSelect:()=>router.push('/events/'+featuredRoom.id+'?tab=leaderboard')}]
          : [{id:'new',label:'New room',icon:'plus' as const,onSelect:openCreate}])
      ]} />

      {/* Global upgrade modal — catches all 402s from this page */}
      <UpgradeModal />
    </div>
  );
}

export default function Dashboard() {
  return <Suspense><DashboardInner/></Suspense>;
}
