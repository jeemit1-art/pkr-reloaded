// @refresh
'use client';
import SectionStrip from '@/components/SectionStrip';
import {scrollPageTo,type PageScrollPosition} from '@/lib/page-scroll';
import {rememberDirectoryReturn,consumeDirectoryReturn,restoreDirectoryPosition} from '@/lib/directory-return';
import {lockPageScroll} from '@/lib/overlay-scroll';
import RecordMetric from '@/components/RecordMetric';
import {profileHref} from '@/lib/player-profile';
import PkrGlyph from '@/components/PkrGlyph';
import AppDialog from '@/components/AppDialog';
import SwipeDismissHandle from '@/components/SwipeDismissHandle';

import { useEffect, useState, useMemo, useRef } from 'react';
import {refreshGate,subscribeClubRefresh} from '@/lib/club-refresh';
import { useParams, useRouter } from 'next/navigation';
import { api, EventDetail, Game, LeaderboardEntry, fmtDate, fmt, fmtSign, type RoomPlayerProfile, type RoomPlayerProfileInput } from '@/lib/api';
import {playerCountLabel} from '@/lib/game-player-count';
import RoomPlayerProfileEditor from '@/components/RoomPlayerProfileEditor';
import GameNightTools from '@/components/GameNightTools';
import GamesSectionTabs from '@/components/GamesSectionTabs';
import GamesEmptyArena from '@/components/GamesEmptyArena';
import PrivateClubGamesLobby from '@/components/PrivateClubGamesLobby';
import StartGameButton,{isStartableGame} from '@/components/StartGameButton';
import GameTemplates from '@/components/GameTemplates';
import HostPlanningTools from '@/components/HostPlanningTools';
import PrivateClubMembersHero from '@/components/PrivateClubMembersHero';
import PlayerInvitationMetric from '@/components/PlayerInvitationMetric';
import {WorkspaceAction,WorkspaceEmpty} from '@/components/ProductWorkspace';
import ms from '@/components/PlayersWorkspace.module.css';
import { subscribePush, unsubscribePush, ensurePushForRoom, canUsePush, isPWAInstalled, isIOS, isSafari } from '@/lib/push';
import PkrMobileNav from '@/components/PkrMobileNav';
import './room-dashboard-polish.css';
import InviteQRCode from '@/components/InviteQRCode';
import InvitationCentre from '@/components/InvitationCentre';
import {approvalScope,approvalSource,approvalOutcome,type ApprovalRequest} from '@/lib/approval-queue-contract';
import ForegroundSoundToggle from '@/components/ForegroundSoundToggle';
import {playPkrSound} from '@/lib/sounds';
import StandingsBoard from '@/components/StandingsBoard';
import {isCurrentGame,isLiveGame,isUnfinishedGame,gameStatusLabel} from '@/lib/game-status';

type Tab = 'games' | 'night' | 'leaderboard' | 'history' | 'members';
type InviteRole = 'cohost' | 'member';

export default function EventPage() {
  const _p = useParams(); const id = (Array.isArray(_p.id) ? _p.id[0] : _p.id) as string;
  const router  = useRouter();
  const [event, setEvent]     = useState(null as any);
  const [games, setGames]     = useState([] as any[]);
  const [history, setHistory] = useState([] as any[]);
  const [leaders, setLeaders] = useState([] as any[]);
  const [tab, setTab]         = useState<Tab>('games');
  const [gamesView,setGamesView]=useState<'current'|'history'|'tools'>('current');
  const [gamesLoading,setGamesLoading]=useState(true);
  const [gamesError,setGamesError]=useState('');
  const [gamesRefresh,setGamesRefresh]=useState(0);
  const [templateOpen,setTemplateOpen]=useState(false);
  const [initialHostTool,setInitialHostTool]=useState<'chips'|'practice'|null>(null);
  const [repeatNotice,setRepeatNotice]=useState('');
  // Global navigation can switch tabs without a full page reload.
  useEffect(()=>{
    const open=(e:globalThis.Event)=>{
      const next=(e as CustomEvent<string>).detail;
      if(next==='games'||next==='night'||next==='leaderboard'||next==='history'||next==='members'){
        setTab(next);
        if(next==='games'){const view=new URLSearchParams(window.location.search).get('gamesView');setGamesView(view==='history'?'history':view==='tools'?'tools':'current');}
        scrollPageTo({top:0,left:0,behavior:'instant'});
      }
    };
    window.addEventListener('pkr:select-room-tab',open);
    return()=>window.removeEventListener('pkr:select-room-tab',open);
  },[]);
  const [isHost, setIsHost]   = useState(false);
  const [user, setUser]       = useState(null as any);
  const [showCreate, setShowCreate] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(null as any);
  const [selectedPlayer, setSelectedPlayer] = useState<string|null>(null); // Open Standings player profile
  const [showInvite, setShowInvite] = useState(false);
  const [showInstall, setShowInstall] = useState(false);
  useEffect(()=>{
    const open=()=>setShowInstall(true);
    window.addEventListener('pkr:share-room',open);
    return()=>window.removeEventListener('pkr:share-room',open);
  },[]);
  const [showQuickSeat, setShowQuickSeat] = useState(false);
  const [quickSeatGameId, setQuickSeatGameId] = useState('');
  const [showMerge, setShowMerge] = useState(false);
  const [mergeFrom, setMergeFrom] = useState('');
  const [mergeTo, setMergeTo] = useState('');
  const [merging, setMerging] = useState(false);
  const [mergeMsg, setMergeMsg] = useState('');
  const [mergeConfirmed,setMergeConfirmed]=useState(false);
  const [mergeLinks,setMergeLinks]=useState([] as import('@/lib/api').RoomPlayerMerge[]);
  const mergeSource=leaders.find((p:any)=>p.user_id===mergeFrom);
  const mergeTarget=leaders.find((p:any)=>p.user_id===mergeTo);
  const mergeOverlaps=!!mergeSource&&!!mergeTarget&&
    (mergeSource.source_game_players||[]).some((p:{game_id:string})=>
      (mergeTarget.source_game_players||[]).some((q:{game_id:string})=>q.game_id===p.game_id));
  const mergeBlocked=mergeOverlaps||!!mergeSource?.identity_review_required||
    !!mergeTarget?.identity_review_required;
  const [inviteUrl, setInviteUrl]   = useState('');
  const [inviteRole, setInviteRole] = useState('member');
  const [isGroupOwner,setIsGroupOwner]=useState(false);
  const [joinRequests,setJoinRequests]=useState<ApprovalRequest[]>([]);
  const [joinRequestsLoading,setJoinRequestsLoading]=useState(true);
  const [joinRequestsError,setJoinRequestsError]=useState('');
  const [joinRequestRefresh,setJoinRequestRefresh]=useState(0);
  const previousRequestCount=useRef<number|null>(null);
  const [joinDecisionNotice,setJoinDecisionNotice]=useState('');
  const [joinBusy,setJoinBusy]=useState(false),joinLock=useRef(false),joinScope=useRef('');joinScope.current=isGroupOwner&&user?.id?user.id+':'+id:'';
  const memberDeepLinkScroll=useRef(false);
  const [memberSection,setMemberSection]=useState<'invite'|'requests'|'roster'>('roster');
  const [phoneContacts,setPhoneContacts]=useState([] as Array<{id:string;display_name:string;phone:string;status:string;user_id?:string|null;returning?:boolean}>);
  const [contactToLink,setContactToLink]=useState<{id:string;name:string}|null>(null);
  const [linkMemberId,setLinkMemberId]=useState('');
  const [linkBusy,setLinkBusy]=useState(false);
  const [linkError,setLinkError]=useState('');
  const [phoneName,setPhoneName]=useState('');
  const [memberQuery,setMemberQuery]=useState('');
  const [expandedMemberId,setExpandedMemberId]=useState<string|null>(null);
  const [roomProfiles,setRoomProfiles]=useState<Record<string,RoomPlayerProfile>>({});
  const [knownRoomPlayers,setKnownRoomPlayers]=useState<Array<{display_name:string;games_played:number}>>([]);
  const [hiddenHistoricalNames,setHiddenHistoricalNames]=useState<string[]>([]);
  const [historicalVisibilityLoaded,setHistoricalVisibilityLoaded]=useState(false);
  const [historicalVisibilityError,setHistoricalVisibilityError]=useState('');
  const [archivePending,setArchivePending]=useState<string|null>(null);
  const [roomProfileError,setRoomProfileError]=useState('');
  const [editingRoomProfile,setEditingRoomProfile]=useState<{key:string;name:string;avatarUrl:string|null}|null>(null);
  const [memberFilter,setMemberFilter]=useState<'all'|'admins'|'players'>('all');
  const returnPosition=useRef<PageScrollPosition|null>(null);
  useEffect(()=>{
    if(!event||tab!=='members'||!returnPosition.current)return;
    const position=returnPosition.current;returnPosition.current=null;
    return restoreDirectoryPosition(position);
  },[event,tab]);
  function openDirectoryProfile(playerId:string){
    const target=profileHref(id,playerId,'players');
    if(user?.id)rememberDirectoryReturn(user.id,id,playerId,target,memberQuery,memberFilter,expandedMemberId);
    router.push(target);
  }
  const [phoneNumber,setPhoneNumber]=useState('');
  const [phoneRole,setPhoneRole]=useState<'member'|'cohost'>('member');
  const [phoneBusy,setPhoneBusy]=useState(false);
  const [phoneError,setPhoneError]=useState('');
  const [phoneShare,setPhoneShare]=useState<{whatsapp_url:string;url:string;name:string;purpose?:'invite'|'recovery'|'rejoin'}|null>(null);
  const [v5InviteOpen,setV5InviteOpen]=useState(false);
  const [unifiedInviteEnabled,setUnifiedInviteEnabled]=useState(false);
  const [v5InviteFilter,setV5InviteFilter]=useState<'all'|'active'|'closed'>('all');
  useEffect(()=>{if(phoneShare)setV5InviteOpen(false)},[phoneShare]);
  const [selectedInviteGameId,setSelectedInviteGameId]=useState('');
  const [inviteEmail, setInviteEmail] = useState('');
  const [form, setForm] = useState({scheduled_at:'',location:'',notes:'',seats:'9',game_password:'',repeat:'none',format:'cash',small_blind:'',big_blind:'',starting_chips:''});
  const [arrivalTimes,setArrivalTimes]=useState<string[]>(['19:00','20:00','21:00']);
  const [seriesCount,setSeriesCount]=useState(4);
  const [deadlineHours,setDeadlineHours]=useState('0');
  const [reminderDay,setReminderDay]=useState(true),[reminderSoon,setReminderSoon]=useState(true),[reminderDeadline,setReminderDeadline]=useState(false);
  const [saving, setSaving] = useState(false);
  const [confirmRemoveMember, setConfirmRemoveMember] = useState(null as any);
  const [removingMember, setRemovingMember] = useState(false);
  const [confirmEndEvent, setConfirmEndEvent] = useState(false);
  const [endingEvent, setEndingEvent] = useState(false);
  const [pushEnabled, setPushEnabled] = useState(false);
  const [pushLoading, setPushLoading] = useState(false);
  const [pushError,setPushError] = useState('');
  const [pushRegistrationStatus,setPushRegistrationStatus] = useState<Record<string,number>|null>(null);
  const [pushRegistrationLoading,setPushRegistrationLoading] = useState(false);
  const [pushRegistrationError,setPushRegistrationError] = useState('');
  const [pushRegistrationRefresh,setPushRegistrationRefresh] = useState(0);
  const [expandedHistory,setExpandedHistory] = useState<string[]>([]);
  useEffect(()=>{
    if(tab!=='leaderboard')setSelectedPlayer(null);
  },[tab]);
  const appUrl = typeof window !== 'undefined' ? window.location.origin : '';

  useEffect(()=>{
    const query=new URLSearchParams(window.location.search);
    const requestedTab=query.get('tab');
    setGamesView(query.get('gamesView')==='history'?'history':(query.get('gamesView')==='tools'||window.location.hash==='#pkr-host-tools')?'tools':'current');
    if(requestedTab==='games'||requestedTab==='night'||requestedTab==='leaderboard'||requestedTab==='history'||requestedTab==='members')
      setTab(requestedTab);
    const section=query.get('view');
    if(section==='notifications'&&requestedTab==='members'){
      router.replace('/account');return;
    }else if(section==='requests'||section==='invite'||section==='roster')setMemberSection(section);
    if(query.get('inviteGame')){
      setSelectedInviteGameId(query.get('inviteGame')||'');
      if(requestedTab==='members')setMemberSection('invite');
    }
    let active=true;setEvent(null);setHistory([]);setLeaders([]);setIsHost(false);setIsGroupOwner(false);setMemberQuery('');setMemberFilter('all');setExpandedMemberId(null);
    Promise.all([api.events.get(id), api.auth.me()]).then(([e,u])=>{
      if(!active)return;
      if(e.id!==id)throw Error('Unexpected room');
      setEvent(e as any); setUser(u as any);
      const me = e.members.find((m:any)=>m.id===u.id);
      if(me&&requestedTab==='members'){
        const saved=consumeDirectoryReturn(u.id,id);
        if(saved){setMemberQuery(saved.query);setMemberFilter(saved.filter);setExpandedMemberId(saved.expandedPlayer&&e.members.some((m:any)=>m.id===saved.expandedPlayer&&(me.role==='host'||me.role==='cohost'||m.id===u.id||!!m.email))?saved.expandedPlayer:null);memberDeepLinkScroll.current=true;returnPosition.current=saved.position;}
      }
      setIsHost(me?.role==='host'||me?.role==='cohost');
      setIsGroupOwner(me?.role==='host');
      if(query.get('newGame')==='1'&&(me?.role==='host'||me?.role==='cohost')){const day=query.get('date');if(day&&/^\d{4}-\d{2}-\d{2}$/.test(day))setForm(f=>({...f,scheduled_at:day+'T19:00'}));setShowCreate(true);}
      if(query.get('share')==='1'&&(me?.role==='host'||me?.role==='cohost'))setShowInstall(true);
      if(query.get('mine')==='profile'&&me)
        setEditingRoomProfile({key:'member:'+u.id,name:me.name,avatarUrl:me.avatar_url||null});
    }).catch(()=>{if(active)router.push('/dashboard')});
    api.events.leaderboard(id).then(v=>{if(active)setLeaders(v)}).catch(()=>{});
    api.events.history(id).then(v=>{if(active)setHistory(v.filter(g=>g.event_id===id))}).catch(()=>{});
    return()=>{active=false};
  },[id]);
  const refreshScope=JSON.stringify([id,user?.id||'']);
  const refreshScopeRef=useRef(refreshScope);refreshScopeRef.current=refreshScope;
  useEffect(()=>{if(!user?.id)return;const scope=refreshScope,owner=user.id,gate=refreshGate(()=>refreshScopeRef.current);
    const reload=()=>{const valid=gate.begin(scope);void Promise.all([api.auth.me(),api.events.get(id),api.events.history(id),api.events.leaderboard(id)]).then(([u,e,h,l])=>{if(!valid())return;if(u.id!==owner||e.id!==id||!Array.isArray(e.members))throw Error('Unverified club');const m=e.members.find(v=>v.id===owner);if(!m||!['host','cohost','member'].includes(m.role||''))throw Error('Club access changed');setEvent(e);setUser(u);setIsHost(m.role==='host'||m.role==='cohost');setIsGroupOwner(m.role==='host');setHistory(h.filter(g=>g.event_id===id));setLeaders(l);setGamesRefresh(n=>n+1)}).catch(()=>{if(valid()){setEvent(null);setGames([]);setHistory([]);setLeaders([]);setIsHost(false);setIsGroupOwner(false);router.replace('/dashboard')}})};
    const off=subscribeClubRefresh(reload);return()=>{gate.dispose();off()};
  },[refreshScope]);

  useEffect(()=>{
    let active=true;setGamesLoading(true);setGamesError('');setGames([]);
    api.games.list(id).then(rows=>{if(!Array.isArray(rows)||rows.some(g=>g.event_id!==id))throw Error('Game records could not be verified.');if(active)setGames(rows);}).catch(()=>{if(active)setGamesError('The saved club schedule is unavailable. Retry before relying on the list.');}).finally(()=>{if(active)setGamesLoading(false)});
    return()=>{active=false};
  },[id,gamesRefresh]);

  useEffect(()=>{
    if(tab!=='members')return;
    let active=true;
    api.events.profiles(id).then(result=>{
      if(!active)return;
      setRoomProfiles(Object.fromEntries(result.profiles.map(p=>[p.profile_key,p])));
      setRoomProfileError('');
    }).catch(error=>{
      if(active)setRoomProfileError(error instanceof Error?error.message:'Room profiles are unavailable.');
    });
    // Include people who have been seated but are not yet on the settled-game leaderboard.
    api.events.players(id).then(rows=>{if(active)setKnownRoomPlayers(rows);}).catch(()=>{});
    setHistoricalVisibilityLoaded(false);
    api.events.historicalVisibility(id).then(result=>{
      if(!active)return;
      setHiddenHistoricalNames(result.hidden_names);
      setHistoricalVisibilityError('');
    }).catch(error=>{
      if(active)setHistoricalVisibilityError(error?.message||'Unable to load archived historical players.');
    }).finally(()=>{if(active)setHistoricalVisibilityLoaded(true);});
    return()=>{active=false};
  },[id,tab]);
  useEffect(()=>{
    let live=true;
    const check=()=>{
      if(document.visibilityState!=='visible')return;
      void ensurePushForRoom(id).then(value=>{if(live)setPushEnabled(value);})
        .catch(()=>{if(live)setPushEnabled(false);});
    };
    check();
    window.addEventListener('focus',check);
    document.addEventListener('visibilitychange',check);
    window.addEventListener('pkr:push-changed',check);
    return()=>{
      live=false;
      window.removeEventListener('focus',check);
      document.removeEventListener('visibilitychange',check);
      window.removeEventListener('pkr:push-changed',check);
    };
  },[id,user?.id]);

  // Only the host sees registered devices; endpoints and keys stay private.
  useEffect(()=>{
    if(tab!=='members'||!isGroupOwner)return;
    let alive=true;
    setPushRegistrationLoading(true);
    setPushRegistrationError('');
    api.events.pushRegistrations(id).then(result=>{
      if(!alive)return;
      const statuses:Record<string,number>={};
      for(const member of result.members)statuses[member.user_id]=member.device_count;
      setPushRegistrationStatus(statuses);
    }).catch(error=>{
      if(!alive)return;
      setPushRegistrationStatus(null);
      setPushRegistrationError(error?.message||'Notification registration status is unavailable.');
    }).finally(()=>{if(alive)setPushRegistrationLoading(false)});
    return()=>{alive=false};
  },[id,tab,isGroupOwner,pushRegistrationRefresh]);

  useEffect(()=>{
    if(!isGroupOwner||!user?.id)return;
    let active=true,sequence=0;
    setJoinRequests([]);setJoinRequestsLoading(true);setJoinRequestsError('');
    previousRequestCount.current=null;
    const refresh=async()=>{
      if(joinLock.current)return;
      const run=++sequence;
      try{
        const r=await api.events.approvalQueue(id,user.id);
        if(!active||run!==sequence||joinLock.current)return;
        if(previousRequestCount.current!==null&&r.count>previousRequestCount.current)playPkrSound('new-request');
        previousRequestCount.current=r.count;setJoinRequests(r.requests);setJoinRequestsLoading(false);setJoinRequestsError('');
      }catch(error){if(active&&run===sequence){setJoinRequests([]);previousRequestCount.current=null;setJoinRequestsLoading(false);setJoinRequestsError(error instanceof Error?error.message:'Approval requests could not be loaded.')}}
    };
    void refresh();const timer=setInterval(refresh,15000);
    const changed=()=>void refresh();window.addEventListener('pkr:approval-queue-changed',changed);window.addEventListener('focus',changed);
    return()=>{active=false;clearInterval(timer);window.removeEventListener('pkr:approval-queue-changed',changed);window.removeEventListener('focus',changed)};
  },[isGroupOwner,id,user?.id,joinRequestRefresh]);
  function focusMemberSection(section:'invite'|'requests'|'roster',scroll=true){
    const allowed=isGroupOwner?section:'roster';
    setTab('members');setMemberSection(allowed);
    const url=new URL(window.location.href);
    url.searchParams.set('tab','members');url.searchParams.set('view',allowed);
    window.history.replaceState(window.history.state,'',url.pathname+url.search+url.hash);
    if(!scroll)return;
    window.setTimeout(()=>{
      document.getElementById('pkr-members-'+allowed)?.scrollIntoView({behavior:'smooth',block:'start'});
    },40);
  }
  useEffect(()=>{
    if(tab!=='members'||!event||memberDeepLinkScroll.current)return;
    const query=new URLSearchParams(window.location.search);
    const section=query.get('view')||(query.has('inviteGame')?'invite':null);
    if(section==='requests'||section==='roster'||section==='invite'){
      if(!isGroupOwner&&section!=='roster')return;
      memberDeepLinkScroll.current=true;
      window.setTimeout(()=>document.getElementById('pkr-members-'+section)?.scrollIntoView({behavior:'smooth',block:'start'}),300);
    }
  },[tab,event]);
  async function decideJoin(requestId:string,approve:boolean){
    if(joinLock.current||joinRequestsLoading||joinRequestsError||!isGroupOwner||!user?.id)return;
    const request=joinRequests.find(r=>r.id===requestId);if(!request)return;
    const scope=joinScope.current;
    if(!window.confirm((approve?'Approve ':'Decline ')+request.name+'?\n'+approvalSource(request)+' · '+approvalScope(request)+' · '+request.role+'\nVerify the intended identity and scope using the original contact. Do not merge accounts based on name or phone alone.'))return;
    joinLock.current=true;setJoinBusy(true);setJoinDecisionNotice('');
    try{
      const after=await api.events.reviewApproval(id,user.id,request,approve,()=>joinScope.current===scope);
      if(joinScope.current!==scope)return;
      setJoinRequests(after.requests);setJoinRequestsError('');previousRequestCount.current=after.count;
      setJoinDecisionNotice(approvalOutcome(request,approve));
      if(request.source==='legacy-phone')void api.events.phoneContacts(id).then(r=>{if(joinScope.current===scope)setPhoneContacts(r.contacts)}).catch(()=>{});
      void api.events.get(id).then(r=>{if(joinScope.current===scope)setEvent(r as any)}).catch(()=>{});
    }catch(e){if(joinScope.current===scope){setJoinDecisionNotice((e instanceof Error?e.message:'Decision not confirmed.')+' Review the refreshed approval queue before retrying.');setJoinRequests([]);setJoinRequestsError('Refreshing approval records…')}}
    finally{joinLock.current=false;setJoinBusy(false);setJoinRequestRefresh(n=>n+1)}
  }
  useEffect(()=>{
    if(tab!=='members'||!isGroupOwner)return;
    let active=true;
    const refresh=()=>{
      api.events.phoneContacts(id).then(r=>{
        if(active){setPhoneContacts(r.contacts);setPhoneError('');}
      }).catch(e=>{if(active)setPhoneError(e.message||'The private contact list is unavailable.');});
      // Host room members are a separate resource from private invite contacts.
      api.events.get(id).then(e=>{if(active)setEvent(e as any)}).catch(()=>{});
    };
    refresh();
    const interval=window.setInterval(refresh,15000);
    window.addEventListener('focus',refresh);
    return()=>{active=false;window.clearInterval(interval);window.removeEventListener('focus',refresh)};
  },[tab,id,isGroupOwner]);

  useEffect(()=>{
    if(!(window as any).QRCode) {
      const s = document.createElement('script');
      s.src = 'https://cdnjs.cloudflare.com/ajax/libs/qrcodejs/1.0.0/qrcode.min.js';
      document.head.appendChild(s);
    }
  },[]);

  async function endEvent() {
    setEndingEvent(true);
    try {
      await api.events.end(id);
      setEvent((e:any) => ({...e, status:'ended'}));
      setConfirmEndEvent(false);
    } catch(e) { alert('Failed to end event'); }
    finally { setEndingEvent(false); }
  }

  async function reopenEvent() {
    try {
      await api.events.reopen(id);
      setEvent((e:any) => ({...e, status:'active'}));
    } catch(e) { alert('Failed to reopen event'); }
  }

  async function createGame() {
    if (!form.scheduled_at) return;
    if(arrivalTimes.length<1||arrivalTimes.length>8||
      arrivalTimes.some(t=>!/^([01]\d|2[0-3]):[0-5]\d$/.test(t))||
      new Set(arrivalTimes).size!==arrivalTimes.length){
      alert('Choose 1–8 different RSVP arrival times before scheduling.');return;
    }
    setSaving(true);
    try {
      const ts = Math.floor(Date.parse(form.scheduled_at+':00+10:00')/1000);
      if(!Number.isSafeInteger(ts)||new Date(ts*1000+36000000).toISOString().slice(0,16)!==form.scheduled_at||ts<=Math.floor(Date.now()/1000))throw Error('Choose a future Brisbane date and time.');
      const hours=Number(deadlineHours),count=form.repeat==='none'?1:seriesCount;
      if(!/^\d+$/.test(deadlineHours)||!Number.isInteger(hours)||hours<0||hours>168||hours>0&&ts-hours*3600<=Date.now()/1000)throw Error('Choose a future RSVP deadline, up to 168 hours before the game.');
      if(count>1){
        const gap=form.repeat==='weekly'?7:14;
        const dates=Array.from({length:count},(_,i)=>fmtDate(ts+i*gap*86400));
        if(!window.confirm('Schedule '+count+' independent games?\n'+dates.join('\n')))return;
      }
      const g = await api.games.create(id,{
        scheduled_at:ts, location:form.location||undefined,
        notes:form.notes||undefined, seats:parseInt(form.seats)||9,
        game_password:form.game_password||undefined,
        repeat: form.repeat !== 'none' ? form.repeat : undefined,
        repeat_count:count,rsvp_deadline_hours:hours,reminder_day:reminderDay,reminder_soon:reminderSoon,reminder_deadline:hours>0&&reminderDeadline,
        format: form.format,
        rsvp_arrival_times: arrivalTimes,
        small_blind: form.small_blind ? Math.round(parseFloat(form.small_blind)*100) : undefined,
        big_blind: form.big_blind ? Math.round(parseFloat(form.big_blind)*100) : undefined,
        starting_chips: form.starting_chips ? parseInt(form.starting_chips) : undefined,
      });
      // Include every generated session when Weekly/Fortnightly recurrence is selected.
      await api.games.list(id).then(setGames).catch(()=>setGames(gs=>[g,...gs]));
      setShowCreate(false);setTemplateOpen(false);setRepeatNotice('');setSeriesCount(4);setDeadlineHours('0');setReminderDay(true);setReminderSoon(true);setReminderDeadline(false);
      setArrivalTimes(['19:00','20:00','21:00']);
      setForm({scheduled_at:'',location:'',notes:'',seats:'9',game_password:'',repeat:'none',format:'cash',small_blind:'',big_blind:'',starting_chips:''});
      router.push('/games/'+g.id);
    } catch(e:any){ alert(e.message); }
    finally { setSaving(false); }
  }

  async function generateInvite(role='member') {
    const email=window.prompt('Enter the member’s email address (they must sign in with this address to accept):','')?.trim();
    if(!email)return;
    try {
      const r = await api.events.invite(id, role,email);
      setInviteUrl(r.url); setInviteRole(role);setInviteEmail(r.recipient_email); setShowInvite(true);
    } catch(e:any){ alert(e.message); }
  }

  async function inviteMobile(name=phoneName, phone=phoneNumber, role=phoneRole){
    if(!name.trim()||!phone.trim()){setPhoneError('Enter a member name and mobile number.');return;}
    setPhoneBusy(true);setPhoneError('');
    try{
      const result=await api.events.inviteByPhone(id,{display_name:name.trim(),phone:phone.trim(),role});
      setPhoneContacts(list=>[...list.filter(x=>x.id!==result.contact.id),result.contact]);
      setPhoneShare({whatsapp_url:result.whatsapp_url,url:result.invite.url,name:result.contact.display_name,purpose:result.contact.returning?'rejoin':'invite'});
      setPhoneName('');setPhoneNumber('');setPhoneRole('member');
    }catch(e:any){setPhoneError(e.message||'Unable to prepare the private invitation.');}
    finally{setPhoneBusy(false);}
  }
  async function linkExistingRoomMember(){
    if(!contactToLink||!linkMemberId)return;
    setLinkBusy(true);setLinkError('');
    try{
      const linked=await api.events.linkPhoneContact(id,contactToLink.id,linkMemberId);
      setPhoneContacts(list=>list.map(item=>item.id===contactToLink.id
        ?{...item,status:linked.status,user_id:linked.user_id}:item));
      setContactToLink(null);setLinkMemberId('');
      // Refresh both independent resources; a member can have joined using
      // another legitimate invitation or account before their phone contact.
      void api.events.phoneContacts(id).then(r=>setPhoneContacts(r.contacts)).catch(()=>{});
      void api.events.get(id).then(e=>setEvent(e as any)).catch(()=>{});
      setJoinRequestRefresh(n=>n+1);
    }catch(e:any){setLinkError(e.message||'Unable to match this contact.');}
    finally{setLinkBusy(false);}
  }
  async function removeMobileContact(contactId:string,name:string){
    const contact=phoneContacts.find(c=>c.id===contactId);
    // Older Workers delete the phone-to-account link. Never promise safe
    // same-account rejoin before the lifecycle-aware Worker is deployed.
    const warning=contact?.returning===undefined
      ?' Access and outstanding invitations will be revoked. This server has not enabled account-preserving removal; a fresh invitation may not restore the original account. Cancel if you need to retain the link for rejoin.'
      :contact.user_id
      ?' Access and outstanding invitations will be revoked. A linked former member retains their original identity and history for a future rejoin.'
      :' The invitation and outstanding requests will be revoked.';
    if(!window.confirm('Remove '+name+' from this group?'+warning))return;
    setPhoneBusy(true);
    try{
      await api.events.removePhoneContact(id,contactId);
      const [contacts,room]=await Promise.all([api.events.phoneContacts(id),api.events.get(id)]);
      setPhoneContacts(contacts.contacts);setEvent(room as any);setJoinRequestRefresh(n=>n+1);
    }catch(e:any){setPhoneError(e.message||'Could not remove the contact.');}
    finally{setPhoneBusy(false);}
  }
  function gameWhatsAppLink(phone:string,gameId:string){
    const url=appUrl+'/games/'+gameId+'/rsvp';
    const message='♠ '+event.name+' poker night\nPrivate group RSVP: '+url+
      '\nOnly authorised members of this group can access this game.';
    return 'https://wa.me/'+phone.replace(/\D/g,'')+'?text='+encodeURIComponent(message);
  }

  async function togglePush() {
    setPushError('');
    if(!canUsePush()||(iosDevice&&!isPWA)){
      router.push('/install?group='+encodeURIComponent(id));return;
    }
    if(typeof Notification!=='undefined'&&Notification.permission==='denied'){
      setPushError('Notifications are blocked in your device settings. Allow PKR notifications, then try again.');
      return;
    }
    setPushLoading(true);
    try{
      if(pushEnabled){
        const succeeded=await unsubscribePush(id);
        if(succeeded)setPushEnabled(false);
        else setPushError('Unable to disable alerts for this room. Please try again.');
      }else{
        const permission=await Notification.requestPermission();
        if(permission==='granted'){
          const succeeded=await subscribePush(id,user?.id,user?.name);
          if(succeeded)setPushEnabled(true);
          else setPushError('Unable to subscribe. Confirm you are a member of this room and try again.');
        }else setPushError('Notification permission was not granted.');
      }
    }catch{setPushError('Could not update notification settings. Please try again.');}
    finally{
      setPushLoading(false);
      if(isGroupOwner)setPushRegistrationRefresh(n=>n+1);
    }
  }

  async function removeMember(userId: string, name: string) {
    setRemovingMember(true);
    try {
      await api.events.removeMember(id, userId);
      setEvent((ev:any) => ({...ev, members: ev.members.filter((m:any) => m.id !== userId)}));
      setConfirmRemoveMember(null);
    } catch(e:any) { alert(e.message); }
    finally { setRemovingMember(false); }
  }

  const isPWA      = useMemo(()=>isPWAInstalled(),[]);
  const iosDevice  = useMemo(()=>isIOS(),[]);
  const safariOnly = useMemo(()=>isSafari(),[]);

  if (!event) return null;

  const upcoming = games.filter(g=>isCurrentGame(g)).sort((a,b)=>a.scheduled_at-b.scheduled_at);
  const unfinished = games.filter(g=>isUnfinishedGame(g)).sort((a,b)=>b.scheduled_at-a.scheduled_at);
  const selectedGameId=upcoming.some(g=>g.id===selectedInviteGameId)?selectedInviteGameId:upcoming[0]?.id;
  const settled  = games.filter(g=>g.status==='settled');
  const activeMemberSection=isGroupOwner?memberSection:'roster';
  const visibleMembers=(event.members||[]).filter((m:any)=>{
    const role=String(m.role||'member');
    const matchRole=memberFilter==='all'||(memberFilter==='admins'?role==='host'||role==='cohost':role==='member');
    const q=memberQuery.trim().toLowerCase();
    const screen=roomProfiles['member:'+m.id]?.screen_name||'';
    return matchRole&&(!q||[m.name,m.email,screen].some(v=>String(v||'').toLowerCase().includes(q)));
  });
  const historicalPeople=new Map<string,{display_name:string;games_played:number;user_id?:string}>();
  for(const person of [...knownRoomPlayers,...leaders]){
    const name=String(person.display_name||'').trim(),key=name.toLowerCase();
    if(!key)continue;
    const prior=historicalPeople.get(key);
    if(!prior||person.games_played>=prior.games_played)
      historicalPeople.set(key,{display_name:name,games_played:person.games_played,user_id:(person as any).user_id||prior?.user_id});
  }
  const historicalPlayers=[...historicalPeople.values()].filter(p=>{
    const name=p.display_name,key=name.toLowerCase();
    const alreadyMember=(event.members||[]).some((m:any)=>String(m.name||'').trim().toLowerCase()===key);
    const q=memberQuery.trim().toLowerCase();
    return !alreadyMember&&!hiddenHistoricalNames.includes(key)&&(memberFilter!=='admins')&&(!q||key.includes(q)||
      String(roomProfiles['history:'+key]?.screen_name||'').toLowerCase().includes(q));
  }).sort((a,b)=>b.games_played-a.games_played||a.display_name.localeCompare(b.display_name)).slice(0,150);
  async function setHistoricalArchive(name:string,hidden:boolean){
    if(hidden&&!window.confirm('Remove '+name+' from the Members list? Saved game results and payments will not be changed. You can restore this player from Archived historical players.'))return;
    setArchivePending(name);
    setHistoricalVisibilityError('');
    try{
      const result=await api.events.setHistoricalVisibility(id,name,hidden);
      setHiddenHistoricalNames(result.hidden_names);
    }catch(error:any){
      setHistoricalVisibilityError(error?.message||'Unable to update this historical player.');
    }finally{setArchivePending(null);}
  }
  async function saveRoomProfile(input:RoomPlayerProfileInput){
    const saved=await api.events.saveProfile(id,input);
    setRoomProfiles(current=>({...current,[saved.profile.profile_key]:saved.profile}));
  }
  const installLink = appUrl;

  const statusColor:any = {
    scheduled:'var(--amber)', lobby:'var(--gold)', active:'var(--green)',
    settled:'var(--muted)', cancelled:'var(--red)',
  };

  const selectTab = (next: Tab,nextGamesView:'current'|'history'|'tools'='current') => {
    setTab(next);
    const url=new URL(window.location.href);
    url.searchParams.set('tab',next);
    if(next==='games'&&nextGamesView==='history')url.searchParams.set('gamesView','history');else if(next==='games'&&nextGamesView==='tools')url.searchParams.set('gamesView','tools');else url.searchParams.delete('gamesView');
    if(next==='games')setGamesView(nextGamesView);
    if(next!=='night')url.searchParams.delete('game');
    if(next!=='members')url.searchParams.delete('view');
    window.history.replaceState(window.history.state,'',url.pathname+url.search);
    window.dispatchEvent(new CustomEvent('pkr:select-room-tab',{detail:next}));
    scrollPageTo({top:0,left:0,behavior:'instant'});
  };
  const openTemplates=()=>{setRepeatNotice('');setTemplateOpen(true);setShowCreate(true);};
  async function repeatGame(gameId:string){
    if(!isHost||saving)return;
    try{
      const source=await api.games.get(gameId,{cache:'no-store'});
      if(source.id!==gameId||source.event_id!==id||source.historical_import||source.status==='cancelled'||!Number.isInteger(source.seats)||source.seats<6||source.seats>15)throw Error('The source game setup could not be verified.');
      const format=(source as Game&{format?:string}).format;
      if(format!=='cash'&&format!=='tournament')throw Error('The saved game format is unavailable.');
      setForm({scheduled_at:'',location:source.location||'',notes:'',seats:String(source.seats),format,game_password:'',repeat:'none',small_blind:'',big_blind:'',starting_chips:''});
      setArrivalTimes(['19:00','20:00','21:00']);setTemplateOpen(false);setSeriesCount(4);setDeadlineHours('0');setReminderDay(true);setReminderSoon(true);setReminderDeadline(false);
      setRepeatNotice('Venue, seats and basic format copied. Confirm the date, tournament structure or blinds, arrival times and other settings. No player, payment, password or previous result was copied.');
      setShowCreate(true);
    }catch(e:any){alert(e.message||'Unable to reuse this game.');}
  }
  const openGameNight=(gameId?:string)=>{
    if(gameId){
      const url=new URL(window.location.href);
      url.searchParams.set('game',gameId);
      window.history.replaceState(window.history.state,'',url.pathname+url.search+url.hash);
    }
    selectTab('night');
  };
  return (
    <div className={'pkr-app pkr-event pkr-casino'+(tab==='games'?' pkr-ed-event':'')} data-pkr-pre-game={tab==='members'?'players':undefined} style={{minHeight:'100vh',paddingBottom:80}}>
      {tab!=='games'&&tab!=='members'&&<div style={{position:'fixed',bottom:-60,right:-40,fontSize:420,opacity:0.018,color:'var(--gold)',lineHeight:1,userSelect:'none',pointerEvents:'none',fontFamily:'serif',zIndex:0}}>♠</div>}

      {/* Header */}
      {tab!=='games'&&<div className="pkr-topbar" style={{background:'var(--bg2)',borderBottom:'1px solid var(--border-sub)',position:'sticky',top:0,zIndex:50,backdropFilter:'blur(16px)'}}>
        <div style={{maxWidth:960,margin:'0 auto',padding:'0 16px',height:60,display:'flex',alignItems:'center',gap:12}}>
          <button aria-label="Back to poker rooms" onClick={()=>router.push('/dashboard')} style={{background:'none',border:'none',color:'var(--muted)',cursor:'pointer',fontSize:20,padding:'4px 8px',lineHeight:1,display:'flex',alignItems:'center'}}>‹</button>
          <div style={{flex:1,minWidth:0}}>
            <div className="display" style={{fontSize:16,color:'var(--white)',fontWeight:500,overflow:'hidden',textOverflow:'ellipsis',whiteSpace:'nowrap'}}>{event.name}</div>
          </div>
          {/* Push bell */}
          {canUsePush() && (
            <button onClick={togglePush} disabled={pushLoading} title={pushEnabled?'Notifications ON — tap to disable':'Enable push notifications'}
              style={{background:pushEnabled?'var(--pkr-personal-gain-surface)':'var(--pkr-personal-raised)',
                color:pushEnabled?'var(--green)':'var(--muted)',
                border:`1px solid ${pushEnabled?'var(--pkr-personal-gain-line)':'var(--border-sub)'}`,
                borderRadius:2,padding:'5px 8px',cursor:'pointer',fontSize:16,minHeight:36,
                display:'flex',alignItems:'center',WebkitTapHighlightColor:'transparent',opacity:pushLoading?0.5:1}}>
              <PkrGlyph name={pushEnabled?'bell':'bell-off'}/>
            </button>
          )}
          {isHost && (
            <div className="pkr-header-game-actions" style={{display:'flex',gap:6}}>
              <button className="btn btn-primary" style={{fontSize:11,padding:'7px 14px'}} onClick={()=>setShowCreate(true)}>+ Game</button>
              <button className="btn btn-ghost" style={{fontSize:11,padding:'7px 12px'}} onClick={()=>setShowInstall(true)}>Share</button>
            </div>
          )}
        </div>
      </div>}

      {/* The Games subtabs are secondary navigation; the five primary areas stay visible. */}
            <div className={tab==='games'?'v5-games-page-frame':tab==='members'?'pkr-content v5-players-frame':'pkr-content'} style={tab==='games'?undefined:{width:'100%',maxWidth:'none',minWidth:0,boxSizing:'border-box',margin:0,padding:'24px 16px',position:'relative',zIndex:1}}>
        {pushError&&<div role="alert" className="pkr-unfinished-note" style={{marginBottom:12}}>{pushError}</div>}
        {tab==='night'&&<GamesSectionTabs roomId={id}
          active={tab==='night'?'rsvps':'sessions'}
          showTools={isHost} onChoose={next=>selectTab(next==='rsvps'?'night':'games',next==='history'?'history':next==='tools'?'tools':'current')}/>}
        {/* The global mobile header owns the status-bar and club navigation.
            Keep all room actions inside the scrollable page instead of
            showing a second sticky room header. */}
        {tab!=='games'&&<div className="pkr-room-mobile-actions" aria-label="Room quick actions">
          {canUsePush()&&<button type="button" className="btn btn-outline"
            disabled={pushLoading} aria-label={pushEnabled?'Disable club notifications':'Enable club notifications'}
            onClick={()=>void togglePush()}>
            <PkrGlyph name={pushEnabled?'bell':'bell-off'}/> {pushEnabled?'Alerts on':'Alerts off'}
          </button>}
          {isHost&&<button type="button" className="btn btn-outline" onClick={()=>setShowInstall(true)}>
            Share PKR
          </button>}
        </div>}

        {tab==='games'&&(gamesView!=='tools'||!isHost)&&<div className="v5-games-shell">
          <PrivateClubGamesLobby
            view={gamesView==='history'?'history':'current'} onView={view=>selectTab('games',view)}
            navigation={<GamesSectionTabs roomId={id} active={gamesView==='history'?'history':'sessions'} counts={{sessions:upcoming.length,history:new Set([...settled,...unfinished].map(g=>g.id)).size}} showTools={isHost} onChoose={next=>selectTab(next==='rsvps'?'night':'games',next==='history'?'history':next==='tools'?'tools':'current')}/>}
            onHostingTools={isHost&&user?.id?tool=>{setInitialHostTool(tool||null);selectTab('games','tools')}:undefined} onTemplate={isHost?openTemplates:undefined} onRepeat={isHost?repeatGame:undefined} loading={gamesLoading} loadError={gamesError} onRetry={()=>setGamesRefresh(v=>v+1)}
            roomId={id} userId={user?.id} club={event.name} games={games} upcoming={upcoming}
            unfinished={unfinished} settled={settled} isHost={isHost} isOwner={isGroupOwner}
            onSchedule={()=>{setTemplateOpen(false);setRepeatNotice('');setShowCreate(true);}}
            onGame={gameId=>router.push('/games/'+encodeURIComponent(gameId))}
            onOpenTable={gameId=>router.push('/games/'+encodeURIComponent(gameId)+'/play')}
            onWatch={gameId=>{const game=games.find(g=>g.id===gameId);if(game?.live_token)router.push('/games/live/'+encodeURIComponent(game.live_token));else router.push('/games/'+encodeURIComponent(gameId));}}
            onRsvp={(gameId,choice)=>router.push('/games/'+encodeURIComponent(gameId)+'/rsvp'+(choice?'?choice='+choice:''))}
            onShare={gameId=>openGameNight(gameId)}
            onRsvpSettings={gameId=>router.push('/games/'+encodeURIComponent(gameId)+'/rsvp?settings=1#pkr-rsvp-settings')}
            onQuickSeat={gameId=>{setQuickSeatGameId(gameId);setShowQuickSeat(true);}}
            onCancel={gameId=>setConfirmDelete(gameId)}
            onDelete={gameId=>setConfirmDelete(gameId+':delete')}
            onResults={()=>router.push('/results?room='+encodeURIComponent(id)+'&view=history')}
            onCalendar={()=>router.push('/schedule?room='+encodeURIComponent(id))}
            onSharing={()=>openGameNight()} onShareClub={()=>setShowInstall(true)}/>
        </div>}

        {/* One shared, role-checked panel outside both theme-specific game layouts. */}
        {tab==='games'&&gamesView==='tools'&&isHost&&user?.id&&<div className="v5-games-shell"><section className="v5-games-root v5-reference v5-games"><div className="v5-owned-games" data-pkr-v5-owned="games"><header className="page-head"><div><div className="eyebrow">{event.name}</div><h1>Games</h1><p>Prepare your next session.</p></div></header><GamesSectionTabs roomId={id} active="tools" showTools onChoose={next=>selectTab(next==='rsvps'?'night':'games',next==='history'?'history':next==='tools'?'tools':'current')}/><div id="pkr-host-tools-disclosure"><HostPlanningTools key={id+':'+user.id} userId={user.id} roomId={id} games={games} isOwner={isGroupOwner} initialTool={initialHostTool} onSchedule={openTemplates} onOpenTable={gameId=>router.push('/games/'+encodeURIComponent(gameId)+'/play')}/></div></div></section></div>}

        {/* All-time player standings — derived from settled game records. */}
        {tab==='leaderboard'&&<StandingsBoard leaders={leaders} settledGames={settled.length} onSelectPlayer={setSelectedPlayer} onSelectProfile={playerId=>router.push(profileHref(id,playerId))} roomId={id}/>}

        {/* Host communications and live RSVP management have their own room tab. */}
        {tab==='night'&&<GameNightTools key={id+':'+(user?.id||'')} event={event} games={games} isHost={isHost}
          scheduleLoading={gamesLoading} scheduleError={gamesError} onRetrySchedule={()=>setGamesRefresh(v=>v+1)}
          isGroupOwner={isGroupOwner} userId={user?.id}
          onMembers={()=>selectTab('members')} onSchedule={()=>setShowCreate(true)}
          onScheduleDate={ts=>{
            const local=new Date(ts*1000+36000000).toISOString().slice(0,16);
            setForm(f=>({...f,scheduled_at:local}));
            setShowCreate(true);
          }}/>}
        {/* ── Members tab ── */}
        {tab==='members' && (
          <div className="v5-reference v5-players" data-workspace="players" data-pkr-v5-owned="players-workspace" data-section={activeMemberSection}>
            <PrivateClubMembersHero club={event.name} section={activeMemberSection} onInvite={isGroupOwner&&activeMemberSection==='roster'?()=>focusMemberSection('invite',false):undefined} invitationMetric={activeMemberSection==='roster'&&user?.id&&<PlayerInvitationMetric key={id+':'+user.id+':'+String(isGroupOwner)} roomId={id} memberId={user.id} host={isGroupOwner} onOpen={()=>isGroupOwner?focusMemberSection('invite',false):router.push('/dashboard?room='+encodeURIComponent(id)+'#my-invitations')}/>}/>
            <SectionStrip className="v5-owned-tabs" data-pkr-v5-owned="players-tabs" aria-label="Members quick actions">
              {([
                {id:'roster',text:'Directory',icon:'members',visible:true},
                {id:'invite',text:'Invitations',icon:'qr',visible:isGroupOwner},
                {id:'requests',text:'Approvals'+(joinRequestsLoading||joinRequestsError?' (—)':joinRequests.length?' ('+joinRequests.length+')':''),icon:'shield-check',visible:isGroupOwner},
              ] as const).filter(action=>action.visible).map(action=>
                <button type="button" className="tab" key={action.id} aria-current={activeMemberSection===action.id?'page':undefined}
                  onClick={()=>focusMemberSection(action.id,false)}>{action.text}</button>)}
            </SectionStrip>

           <div data-member-section="requests" hidden={activeMemberSection!=='requests'}>
           <div id="pkr-members-requests" className="pkr-members-anchor" />
           {isGroupOwner&&joinRequestsLoading&&<p role="status" className="pkr-member-profile-notice">Checking approval requests…</p>}
           {isGroupOwner&&joinRequestsError&&<div role="alert" className="pkr-member-profile-notice"><p>{joinRequestsError}</p>
             <button type="button" className="btn btn-outline" onClick={()=>setJoinRequestRefresh(value=>value+1)}>Retry approval requests</button></div>}
           {isGroupOwner&&!joinRequestsLoading&&!joinRequestsError&&joinRequests.length===0&&<WorkspaceEmpty title="No approvals waiting" description="New requests appear after a player opens their private invitation. If enabled, host notifications will also be sent." icon="check"/>}
           {isGroupOwner&&joinDecisionNotice&&
            <div role="status" style={{padding:'13px 15px',marginBottom:15,border:'1px solid var(--border-hi)',borderRadius:10,background:'var(--bg2)',fontSize:13,lineHeight:1.55}}>
              {joinDecisionNotice}
            </div>}
           {isGroupOwner&&!joinRequestsLoading&&!joinRequestsError&&joinRequests.length>0&&<section className={ms.section} aria-label="Pending join requests" data-testid="member-approvals"><h2> Pending join requests ({joinRequests.length})</h2><p>Verify the person before approving. A WhatsApp link does not verify phone ownership.</p>{joinRequests.map(r=><div key={r.id} className={ms.approvalRow}><strong>{r.name}</strong>{(r.recovery||r.rejoin)&&<span style={{marginLeft:8,color:'var(--gold)',fontSize:12}}>{r.recovery?'Account recovery':'Rejoin original account'}</span>}<p>{approvalSource(r)} · {approvalScope(r)} · {r.role}</p><p>{r.recovery?'Existing member recovering access':r.rejoin?'Former member requesting to rejoin':'Invited as '+r.expected_member}{r.phone?' · phone ending '+r.phone.slice(-4):''}{r.game_id?' · Game '+r.game_id:''}</p><div style={{display:'flex',gap:10}}><button className="btn btn-primary" disabled={joinBusy} onClick={()=>decideJoin(r.id,true)}>Approve</button><button className="btn btn-ghost" disabled={joinBusy} onClick={()=>decideJoin(r.id,false)}>Reject</button></div></div>)}</section>}
           </div>
           <div className="v5-invite-centre" data-member-section="invite" hidden={activeMemberSection!=='invite'}>
            <div id="pkr-members-invite" className="pkr-members-anchor" />
            {isGroupOwner&&activeMemberSection==='invite'&&<InvitationCentre key={id} clubId={id} initialGame={selectedInviteGameId} onAvailability={setUnifiedInviteEnabled} onOpenApprovals={()=>focusMemberSection('requests',false)}/> }
            {isGroupOwner&&<section data-testid="member-invite" className={ms.section}>
              <div className="v5-invite-intro v5-owned-invite-intro" data-pkr-v5-owned="invite-intro"><div><span className="v5-eyebrow">Private club access</span><h2>{unifiedInviteEnabled?'Review phone invitations and recovery':'Invite a new player'}</h2><p>{unifiedInviteEnabled?'Review existing phone requests, recovery and rejoining here. To create a new club or game invitation, use the invitation centre above. Approvals remain in Players.':'Send a private invitation by WhatsApp or QR, then review their request to join.'}</p><button className="btn primary" type="button" onClick={()=>setV5InviteOpen(true)}><PkrGlyph name="user-add" size={17}/>{unifiedInviteEnabled?'Review phone access':'New player invitation'}</button></div><span className="v5-invite-emblem" aria-hidden="true"><PkrGlyph name="qr" size={32}/></span></div>
              {v5InviteOpen&&!phoneShare&&<AppDialog viewportSafe className="v5-owned-invite-dialog" data-pkr-v5-owned="invite-dialog" aria-label="New player invitation" onDismiss={()=>{if(!phoneBusy)setV5InviteOpen(false)}} onClick={e=>{if(e.target===e.currentTarget&&!phoneBusy)setV5InviteOpen(false)}}><div className="v5-invite-sheet v5-invite-drawer"><div className="v5-section-heading"><h2>New player invitation</h2><button type="button" className="v5-icon-btn" aria-label="Close invitation" disabled={phoneBusy} onClick={()=>setV5InviteOpen(false)}><PkrGlyph name="close"/></button></div>
              
              <p style={{fontSize:12,color:'var(--muted)',lineHeight:1.6,marginBottom:15}}>
                Create one private link for each player. Share by WhatsApp or QR, review their request in Approvals, then let them finish joining. A personal link is single-use; it does not verify phone ownership. Existing members should use recovery.
              </p>
              <div className={ms.inviteFields+' invite-form'}>
                <label>Player name<input id="pkr-mobile-name" autoComplete="name" aria-label="Player name" value={phoneName} maxLength={60}
                  onChange={e=>setPhoneName(e.target.value)} placeholder="Player name"
                  className={ms.field}/></label>
                <label>WhatsApp mobile number<input type="tel" inputMode="tel" autoComplete="tel" aria-label="WhatsApp mobile number" value={phoneNumber}
                  onChange={e=>setPhoneNumber(e.target.value)} placeholder="WhatsApp mobile · 04xx xxx xxx or +61…"
                  className={ms.field}/></label>
                <label>Member role<select aria-label="Member role" value={phoneRole} onChange={e=>setPhoneRole(e.target.value as 'member'|'cohost')}
                  className={ms.field}>
                  <option value="member">Player / member</option><option value="cohost">Co-host</option>
                </select></label>
              </div>
              <button type="button" className="btn primary" disabled={phoneBusy||!phoneName.trim()||!phoneNumber.trim()} onClick={()=>void inviteMobile()}><PkrGlyph name="qr" size={17}/>{phoneBusy?'Creating invite…':'Generate QR & WhatsApp invitation'}</button>
              {phoneError&&<p role="alert" style={{fontSize:12,marginTop:12,color:'var(--amber)'}}>{phoneError}</p>}
              <p className="invite-note">WhatsApp opens on your device; PKR does not automatically send messages to contacts.</p>
              <details className="invite-recovery">
                <summary style={{fontWeight:700,color:'var(--gold)',fontSize:13,cursor:'pointer'}}>
                  Existing player unable to log in?
                </summary>
                <p style={{fontSize:12,color:'var(--ivory)',lineHeight:1.65,marginTop:10}}>
                  Find their existing entry in <strong>Invitation activity</strong> below and select <strong>Recover access</strong>.
                  Send their personal WhatsApp recovery link and approve their request in the Members requests area.
                  This restores their original PKR account, history and settlements.
                </p>
                <p style={{fontSize:12,color:'var(--muted)',lineHeight:1.65}}>
                  If the contact is not yet linked to their existing room membership, use <strong>Match existing member</strong> first.
                  Do not create a separate member account to fix a sign-in problem.
                  The player can also open the <a href="/mobile-login?help=recover" style={{color:'var(--gold)'}}>member recovery guide</a>.
                </p>
              </details>
              </div></AppDialog>}
              </section>}
              {isGroupOwner&&<section className={ms.section} aria-label="Private contacts"><div className={ms.sectionHead}><div><h2>Invitation activity</h2><p className={ms.caption}>{phoneContacts.length} saved contacts · {joinRequestsLoading||joinRequestsError?'Approval records unavailable':joinRequests.length+' awaiting approval'}</p></div><label className="v5-invite-filter v5-owned-invite-filter" data-pkr-v5-owned="invite-filter">Show<select aria-label="Filter invitation activity" value={v5InviteFilter} onChange={e=>setV5InviteFilter(e.target.value as 'all'|'active'|'closed')}><option value="all">All</option><option value="active">Needs attention</option><option value="closed">Closed</option></select></label></div>
              {phoneContacts.length>0?<div className={ms.contactList}>
                {upcoming.length>0&&<label style={{display:'block',fontSize:11,color:'var(--muted)',marginBottom:10}}>Game invitations for existing members:
                  <select aria-label="Game to invite members to" value={selectedGameId||''}
                    onChange={e=>setSelectedInviteGameId(e.target.value)}
                    style={{width:'100%',marginTop:6,padding:'10px',background:'var(--bg3)',color:'var(--white)',border:'1px solid var(--border-hi)'}}>
                    {upcoming.map(game=><option value={game.id} key={game.id}>{fmtDate(game.scheduled_at)}</option>)}
                  </select>
                </label>}
                <div style={{display:'flex',alignItems:'center',justifyContent:'space-between',gap:8,marginBottom:10}}>
                  <span style={{fontSize:11,color:'var(--muted)',textTransform:'uppercase',letterSpacing:'0.1em'}}>
                    Invitation status
                  </span>
                  <button type="button" className="btn btn-outline" style={{fontSize:11,padding:'5px 9px'}} disabled={phoneBusy}
                    onClick={()=>{void api.events.phoneContacts(id).then(r=>setPhoneContacts(r.contacts)).catch(e=>setPhoneError(e.message||'Unable to refresh contacts.'));
                      void api.events.get(id).then(e=>setEvent(e as any)).catch(()=>{});
                      setJoinRequestRefresh(n=>n+1);}}>
                    ↻ Refresh
                  </button>
                </div>
                {(['joined','outstanding','former'] as const).map(section=>{
                  const contacts=phoneContacts.map(contact=>{
                    // Roster membership, not a stale invite flag, determines Joined.
                    const joined=contact.returning===undefined&&!!contact.user_id&&(event.members||[]).some((member:any)=>member.id===contact.user_id);
                    return {...contact,status:joined?'joined':contact.status};
                  }).filter(contact=>{const closed=['joined','removed'].includes(contact.status);return v5InviteFilter==='all'||(v5InviteFilter==='closed'?closed:!closed);}).filter(contact=>section==='joined'?contact.status==='joined':section==='former'?contact.status==='removed':!['joined','removed'].includes(contact.status));
                  if(!contacts.length)return null;
                  return <section key={section} aria-label={section==='joined'?'Joined players':section==='former'?'Former members':'Outstanding invitations'} style={{marginTop:14}}>
                  <h3 style={{fontSize:14,fontWeight:800,marginBottom:6,color:'var(--white)'}}>{section==='joined'?'Joined players':section==='former'?'Former members':'Outstanding invitations'} · {contacts.length}</h3>
                  {contacts.map(contact=><div key={contact.id} className="v5-invite-row">
                  <div className="v5-invite-identity"><span className="v5-invite-avatar" aria-hidden="true">{contact.display_name.trim().split(/\s+/).slice(0,2).map(x=>x[0]).join('').toUpperCase()}</span><div><strong>{contact.display_name}</strong>
                    <div style={{fontSize:11,color:'var(--muted)'}}>{contact.phone} · {contact.status==='joined'?'Joined'
                      :contact.status==='approved_awaiting_member'?'Approved — waiting for player to finish joining'
                      :contact.status==='awaiting_host_approval'?'Waiting for host approval'
                      :contact.status==='removed'?'Access removed — original account retained'
                      :contact.status==='expired'?'Invitation expired — send a fresh link'
                       :'Personal link created — not yet joined'}</div>
                  </div></div>
                  {contact.status!=='joined'&&!contact.user_id&&<button type="button" className="btn btn-outline"
                    style={{fontSize:10,padding:'7px 9px'}} disabled={phoneBusy}
                    onClick={()=>{setContactToLink({id:contact.id,name:contact.display_name});setLinkMemberId('');setLinkError('');}}>
                    Match existing member
                  </button>}
                  {contact.status==='approved_awaiting_member'&&
                    <a className="btn btn-outline" target="_blank" rel="noopener noreferrer"
                      style={{fontSize:10,padding:'7px 9px',textDecoration:'none'}}
                      href={'https://wa.me/'+contact.phone.replace(/[^0-9]/g,'')+'?text='+encodeURIComponent(
                        'Your PKR join request for '+event.name+' is approved. Please reopen the original invitation in the same browser and tap Check approval now to finish joining. If you no longer have the link, let me know.'
                      )}>Remind to complete</a>}
                  {contact.status==='joined'&&<button className="btn btn-outline" style={{fontSize:10,padding:'7px 9px'}} disabled={phoneBusy} onClick={async()=>{try{const result=await api.events.recoverContact(id,contact.id);setPhoneShare({whatsapp_url:result.whatsapp_url,url:result.url,name:contact.display_name,purpose:'recovery'});}catch(e:any){alert(e.message);}}}>Recover access</button>}
                  {contact.status==='joined'&&selectedGameId&&
                    <a href={gameWhatsAppLink(contact.phone,selectedGameId)} target="_blank" rel="noreferrer"
                      className="btn btn-outline" style={{textDecoration:'none',fontSize:10,padding:'7px 9px'}}>WhatsApp game</a>}
                  {contact.status!=='joined'&&<button className="btn btn-outline" style={{fontSize:10,padding:'7px 9px'}} disabled={phoneBusy}
                    onClick={()=>void inviteMobile(contact.display_name,contact.phone,'member')}>{contact.user_id?'Invite to rejoin':'Invite again'}</button>}
                  {contact.status!=='removed'&&<button className="btn btn-ghost" style={{fontSize:10,padding:'7px 9px',color:'var(--red)'}} disabled={phoneBusy}
                    onClick={()=>void removeMobileContact(contact.id,contact.display_name)}>{contact.status==='joined'?'Remove access':'Revoke invitation'}</button>}
                </div>)}</section>})}
              </div>:<WorkspaceEmpty title="No saved contacts" description="Create a personal invitation to add a private contact." icon="users"/>}
            </section>}
            {contactToLink&&<AppDialog viewportSafe aria-label="Link an existing player account" className="modal-overlay"
              onDismiss={()=>{if(!linkBusy)setContactToLink(null);}}
              onClick={e=>{if(e.currentTarget===e.target&&!linkBusy)setContactToLink(null);}}>
              <div className="modal-sheet" style={{maxWidth:440}}>
                <h2 style={{fontSize:21,marginBottom:9}}>Match existing room member</h2>
                <p style={{color:'var(--muted)',fontSize:13,lineHeight:1.6}}>
                  Link <strong style={{color:'var(--white)'}}>{contactToLink.name}</strong> only if this person
                  is already in the room's registered members and you have confirmed they are the same person.
                  This does not create an account or bypass approval.
                </p>
                <label htmlFor="pkr-link-member-choice" style={{display:'block',margin:'14px 0 6px',fontSize:12}}>
                  Existing registered member
                </label>
                <select id="pkr-link-member-choice" value={linkMemberId} onChange={e=>setLinkMemberId(e.target.value)}
                  style={{width:'100%',minHeight:46,padding:10,background:'var(--bg3)',color:'var(--white)',
                    border:'1px solid var(--border-hi)',borderRadius:8}}>
                  <option value="">Select the matching member…</option>
                  {(event.members||[]).filter((member:any)=>member.role!=='host'&&
                    !phoneContacts.some(contact=>contact.id!==contactToLink.id&&contact.user_id===member.id))
                    .map((member:any)=><option key={member.id} value={member.id}>{member.name} ({member.role})</option>)}
                </select>
                <p style={{fontSize:12,color:'var(--muted)',lineHeight:1.5}}>
                  Only unmatched registered players appear here. If they are already linked to another contact, use that contact's recovery action. If they have not joined yet, ask them to complete their original invitation.
                </p>
                {linkError&&<p role="alert" style={{color:'var(--red)',fontSize:12}}>{linkError}</p>}
                <div style={{display:'flex',gap:9,justifyContent:'flex-end',flexWrap:'wrap',marginTop:18}}>
                  <button type="button" className="btn btn-ghost" disabled={linkBusy}
                    onClick={()=>setContactToLink(null)}>Cancel</button>
                  <button type="button" className="btn btn-primary" disabled={!linkMemberId||linkBusy}
                    onClick={()=>void linkExistingRoomMember()}>{linkBusy?'Matching…':'Confirm member match'}</button>
                </div>
              </div>
            </AppDialog>}
            {phoneShare&&<AppDialog viewportSafe aria-label="Review private invitation link" className="modal-overlay" onClick={e=>{if(e.currentTarget===e.target)setPhoneShare(null);}}>
              <div className="modal-sheet">
                <h2 style={{fontSize:21,marginBottom:9}}>{phoneShare.purpose==='recovery'?'Private access recovery ready':phoneShare.purpose==='rejoin'?'Private rejoin invitation ready':'Private WhatsApp invite ready'}</h2>
                <p style={{fontSize:12,color:'var(--muted)',marginBottom:16}}>Send only to {phoneShare.name}.
                  The host must approve the person's join request. This free flow does not verify phone ownership.</p>
                <div style={{marginBottom:14,padding:12,background:'var(--bg3)',borderRadius:10}}>
                <InviteQRCode url={phoneShare.url} />
                <p style={{fontSize:12,color:'var(--muted)',marginTop:10,textAlign:'center',lineHeight:1.6}}>
                  Have {phoneShare.name} scan this code with their phone camera. The request will appear in
                  this club under Players → Approvals. Approve or reject the request there.
                  The player must then return to the same link and tap “Check approval now”.
                </p>
              </div>
              <div className="pkr-invite-preview" aria-label="Private invitation preview">
                  <span><PkrGlyph name="spade"/> PKR · PRIVATE INVITATION</span>
                  <strong>{event.name}</strong>
                  <p>Hi {phoneShare.name}, {phoneShare.purpose==='recovery'?'use this link to regain access to your existing PKR account.':phoneShare.purpose==='rejoin'?'use this link to rejoin with your original PKR account and game history.':'you have been invited to join our poker room on PKR.'} Your host will review the request before access is granted.</p>
                  <small>{phoneShare.url}</small>
                </div>
                <a href={phoneShare.whatsapp_url} rel="noreferrer" target="_blank" className="btn btn-primary"
                  style={{display:'block',textAlign:'center',padding:'13px',textDecoration:'none'}}>Open WhatsApp for this member</a>
                <button className="btn btn-outline" style={{width:'100%',marginTop:9}}
                  onClick={()=>navigator.clipboard.writeText(phoneShare.url)}>Copy personal invitation link</button>
                <button className="btn btn-ghost" style={{width:'100%',marginTop:9}} onClick={()=>setPhoneShare(null)}>Done</button>
              </div>
            </AppDialog>}
           </div>
            {/* Confirm remove modal */}
            {isGroupOwner&&confirmRemoveMember && (
              <AppDialog viewportSafe aria-label="Confirm membership removal" className="modal-overlay" onClick={()=>setConfirmRemoveMember(null)}>
                <div className="modal animate-up" onClick={(e)=>e.stopPropagation()} style={{maxWidth:340}}>
                  <div style={{fontSize:16,color:'var(--white)',fontFamily:'var(--font-display),serif',fontWeight:500,marginBottom:8}}>Remove Member?</div>
                  <div style={{fontSize:13,color:'var(--muted)',marginBottom:20,fontFamily:'var(--font-body),sans-serif'}}>
                    Remove <strong style={{color:'var(--ivory)'}}>{confirmRemoveMember.name}</strong> from this event? They will lose access.
                  </div>
                  <div style={{display:'flex',gap:8}}>
                    <button className="btn btn-ghost" style={{flex:1}} onClick={()=>setConfirmRemoveMember(null)}>Cancel</button>
                    <button className="btn btn-danger" style={{flex:1}} disabled={removingMember}
                      onClick={()=>removeMember(confirmRemoveMember.id, confirmRemoveMember.name)}>
                      {removingMember ? 'Removing…' : 'Remove'}
                    </button>
                  </div>

                </div>
              </AppDialog>
            )}

           <div data-member-section="roster" hidden={activeMemberSection!=='roster'}>
            <div id="pkr-members-roster" className="pkr-members-anchor" />
            {roomProfileError&&<p role="status" className="pkr-member-profile-notice">Player profile editing is currently unavailable: {roomProfileError}. Existing members and game records remain available.</p>}
            <div className="v5-owned-directory-tools" data-pkr-v5-owned="directory-tools">
              <label htmlFor="pkr-member-search" className="v5-directory-search" data-pkr-member-search="true"><span><PkrGlyph name="search"/></span>
                <input id="pkr-member-search" type="search" aria-label="Search members" placeholder="Search players" value={memberQuery} onChange={e=>setMemberQuery(e.target.value)}/>
              </label>
              <div className="v5-directory-filters" role="group" aria-label="Filter members by role">
                {([['all','All'],['admins','Admins'],['players','Players']] as const).map(([key,label])=>
                  <button key={key} type="button" aria-pressed={memberFilter===key} onClick={()=>setMemberFilter(key)}>{label}</button>)}
              </div>
            </div>
            {(!event.members || event.members.length === 0) ? (
              <div className="empty-state">
                <div className="empty-state-icon"><PkrGlyph name="members" size={32}/></div>
                <div className="empty-state-text">{isGroupOwner?'No members yet. Invite players or co-hosts to join this club.':'No approved members are recorded for this club.'}{isGroupOwner&&<button type="button" className="btn" onClick={()=>focusMemberSection('invite')}>Open invitations</button>}</div>
              </div>
            ) : (
              <section className="v5-owned-directory" data-pkr-v5-owned="directory" data-testid="member-roster" aria-label="Club member directory"><div className="directory-heading"><div><h2>Club directory</h2><p data-pkr-members-count="true">{visibleMembers.length===event.members.length?event.members.length+' profiles':visibleMembers.length+' of '+event.members.length+' profiles'} · Select a player for details</p></div></div><div className="people-header" aria-hidden="true"><span>Player</span><span>Access</span><span>Games</span><span>All-time net</span><span/></div>
                {visibleMembers.length===0&&<div role="status"><WorkspaceEmpty title="No matching members" description="Try another search or role filter." icon="search"/><button type="button" className="btn" onClick={()=>{setMemberQuery('');setMemberFilter('all')}}>Clear player filters</button></div>}
                {visibleMembers.map((m:any, i:number) => {
                  const profile=roomProfiles['member:'+m.id];
                  const expanded=expandedMemberId===m.id;
                  const canEdit=isHost||user?.id===m.id;
                  const canRemove=isGroupOwner&&m.role!=='host';
                  const leader=leaders.find((entry:LeaderboardEntry)=>entry.user_id===m.id);
                  const gamesPlayed=Number.isSafeInteger(leader?.games_played)&&leader.games_played>=0?leader.games_played:null;
                  const net=Number.isSafeInteger(leader?.total_net)?leader.total_net:null;
                  return <div key={m.id} className="v5-person-row" data-pkr-member-row="true">
                    <button type="button" className="v5-person-id" data-pkr-member-history="true" aria-label={'Open '+m.name+' player profile'} onClick={()=>openDirectoryProfile(m.id)}>
                     <span className="v5-person-avatar" data-pkr-member-avatar="true" data-v5-avatar-tone={Array.from(String(m.id)).reduce((total,char)=>total+char.charCodeAt(0),0)%6} aria-hidden="true">
                      {profile?.avatar_data?<img src={profile.avatar_data} alt=""/>:profile?.avatar_emoji?<span>{profile.avatar_emoji}</span>:m.avatar_url?<img src={m.avatar_url} alt=""/>:<span>{(profile?.screen_name||m.name||'?').trim().split(/\s+/).slice(0,2).map((part:string)=>part.charAt(0)).join('').toUpperCase()}</span>}
                     </span>
                     <span className="v5-person-copy"><strong>{profile?.screen_name||m.name}</strong>{profile?.screen_name&&<small className="pkr-member-profile-identity">{m.name}</small>}<small>{m.role==='host'?'Host':m.role==='cohost'?'Co-host':'Player'}</small></span>
                    </button>
                    <span className="v5-person-access">{m.role==='host'?'Club owner':m.role==='cohost'?'Club admin':'Member'}</span>
                    <span className="v5-person-games">{gamesPlayed??'—'}</span>
                    <span className="v5-person-net" data-tone={net===null?'neutral':net>0?'gain':net<0?'loss':'neutral'} aria-label={'All-time recorded net '+(net===null?'unavailable':fmtSign(net))}>{net===null?'—':fmtSign(net)}</span>
                    {(canEdit||canRemove||isGroupOwner||!!m.email)?
                      <button type="button" className="v5-person-more" aria-label={(expanded?'Less details for ':'Details for ')+m.name} aria-expanded={expanded} aria-controls={'pkr-member-extra-'+i} onClick={()=>setExpandedMemberId(current=>current===m.id?null:m.id)}>
                        <span className="v5-directory-action-label">{expanded?'Less':'Details'}</span><PkrGlyph name="chevron-right" size={16}/>
                      </button>:<button className="v5-person-open" type="button" aria-label={'View '+m.name+' details'} onClick={()=>openDirectoryProfile(m.id)}><PkrGlyph name="chevron-right" size={16}/></button>}
                    {expanded&&<div id={'pkr-member-extra-'+i} className="v5-person-extra" data-pkr-member-extra="true">
                      {m.email&&<p className={ms.caption}>{m.email}</p>}
                      {isGroupOwner&&<div className={ms.notifications} aria-label={'Notification registration for '+m.name}>
                        <span className={ms.approved}><PkrGlyph name="shield-check" size={16}/> Approved member</span>
                        <span>
                          {pushRegistrationLoading
                            ?'Checking notification setup…'
                            :pushRegistrationStatus
                              ?(pushRegistrationStatus[m.id]||0)>0
                                ?<><PkrGlyph name="bell" size={16}/> Registered on {pushRegistrationStatus[m.id]} device{pushRegistrationStatus[m.id]===1?'':'s'}</>
                                :'Notifications not enabled on this member’s device'
                              :'Notification setup not available'}
                        </span>
                      </div>}
                      {(canEdit||canRemove)&&<div className={ms.actions}>
                        {canEdit&&<button type="button" className="pkr-member-profile-edit" disabled={!!roomProfileError}
                          aria-label={'Edit player profile for '+m.name} title={roomProfileError||'Edit this room profile'}
                          onClick={()=>setEditingRoomProfile({key:'member:'+m.id,name:m.name,avatarUrl:m.avatar_url||null})}>Edit profile</button>}
                        {canRemove&&<button type="button" className={ms.danger}
                          onClick={()=>setConfirmRemoveMember({id:m.id,name:m.name})}>Remove member</button>}
                      </div>}
                    </div>}
                  </div>;
                })}
              </section>
            )}
            {historicalVisibilityError&&<p role="alert" className="pkr-insights-alert">{historicalVisibilityError}</p>}
            {!historicalVisibilityLoaded&&<p role="status">Loading historical player directory…</p>}
            {historicalVisibilityLoaded&&historicalPlayers.length>0&&<section className={ms.historical} data-testid="historical-player-roster">
              <header><h3>Players from saved games</h3><p>Past participants without a linked club membership. Editing a profile does not change settled games.</p></header>
              {historicalPlayers.map((p:any)=>{
                const playerName=String(p.display_name||'').trim();
                const key='history:'+playerName.toLowerCase();
                const profile=roomProfiles[key];
                return <div key={key} className={ms.historicalRow} data-pkr-historical-row="true">
                  <span className={ms.avatar}>
                    {profile?.avatar_data?<img src={profile.avatar_data} alt=""/>:
                      <span aria-hidden="true">{profile?.avatar_emoji||playerName.charAt(0).toUpperCase()}</span>}
                  </span>
                  <span className={ms.identity} data-pkr-historical-identity="true"><strong>{profile?.screen_name||playerName}</strong>
                    <small>{profile?.screen_name?playerName+' · ':''}{p.games_played||0} recorded games</small></span>
                  <div className={ms.actions} data-pkr-historical-actions="true" role="group" aria-label={'Actions for '+playerName}>
                  <RecordMetric request={{kind:'player',title:playerName+' — game history',roomId:id,playerId:p.user_id,playerName}}
                    className="pkr-member-history-mini">History</RecordMetric>
                  {isHost&&<button type="button" disabled={!!roomProfileError} className="pkr-member-profile-edit"
                    aria-label={'Edit player profile for '+playerName}
                    onClick={()=>setEditingRoomProfile({key,name:playerName,avatarUrl:null})}>Profile</button>}
                  {isGroupOwner&&<button type="button" className="pkr-member-profile-edit pkr-historical-archive-action"
                    disabled={archivePending!==null} aria-label={'Remove '+playerName+' from Members'}
                    onClick={()=>void setHistoricalArchive(playerName,true)}>
                    {archivePending===playerName?'Removing…':'Remove'}
                  </button>}
                  </div>
                </div>;
              })}
            </section>}
            {isGroupOwner&&historicalVisibilityLoaded&&hiddenHistoricalNames.length>0&&
              <details className={ms.recovery} data-testid="archived-historical-players">
                <summary>Archived historical players ({hiddenHistoricalNames.length})</summary>
                <p>Hidden from Members only. Original game results and payments remain unchanged.</p>
                {hiddenHistoricalNames.map(name=><div key={name} className={ms.historicalRow}>
                  <strong>{name}</strong>
                  <button type="button" className="pkr-member-profile-edit"
                    disabled={archivePending!==null} onClick={()=>void setHistoricalArchive(name,false)}>
                    {archivePending===name?'Restoring…':'Restore'}
                  </button>
                </div>)}
              </details>}
            {isGroupOwner && (
              <div style={{display:'flex',gap:8,flexWrap:'wrap'}}>
                <button className="btn btn-outline" style={{flex:1,fontSize:12}} onClick={()=>{setPhoneRole('member');focusMemberSection('invite');setV5InviteOpen(true);window.setTimeout(()=>document.getElementById('pkr-mobile-name')?.focus(),120);}}>+ Invite Member by Mobile</button>
                <button className="btn btn-ghost" style={{flex:1,fontSize:12}} onClick={()=>{setPhoneRole('cohost');focusMemberSection('invite');setV5InviteOpen(true);window.setTimeout(()=>document.getElementById('pkr-mobile-name')?.focus(),120);}}>+ Co-host by Mobile</button>
                {leaders.length>1&&<button className="btn btn-ghost" style={{width:'100%',fontSize:12,marginTop:4,color:'var(--amber)',borderColor:'var(--pkr-personal-warning-line)'}} onClick={()=>{
                    setMergeFrom('');setMergeTo('');setMergeConfirmed(false);setMergeMsg('');
                    setMergeLinks([]);setShowMerge(true);
                    void api.events.playerMerges(id).then(({merges})=>setMergeLinks(merges))
                      .catch(()=>setMergeMsg('❌ Unable to load existing player links. Please retry.'));
                  }}>⟳ Merge Duplicate Players</button>}
              </div>
            )}

            {/* Merge Players Modal */}
            {showMerge && (
              <AppDialog viewportSafe aria-label="Review duplicate player records" className="modal-overlay" onClick={()=>!merging&&setShowMerge(false)}>
                <div className="modal animate-up" onClick={e=>e.stopPropagation()} style={{maxWidth:445,maxHeight:'min(85dvh,750px)',overflowY:'auto'}}>
                  <div style={{fontSize:16,color:'var(--white)',fontFamily:'var(--font-display),serif',fontWeight:500,marginBottom:6}}>⟳ Merge Duplicate Players</div>
                  <div style={{fontSize:12,color:'var(--muted)',marginBottom:16,fontFamily:'var(--font-body),sans-serif',lineHeight:1.6}}>
                    Confirm both entries are the same person. PKR combines their standings and history view without changing original games, payments, or login accounts. You can undo this link.
                  </div>
                  <div style={{marginBottom:12}}>
                    <div style={{fontSize:11,color:'var(--muted)',letterSpacing:'0.1em',textTransform:'uppercase',marginBottom:6,fontFamily:'var(--font-body),sans-serif'}}>Remove this duplicate</div>
                    <select value={mergeFrom} onChange={e=>{setMergeFrom(e.target.value);setMergeConfirmed(false);setMergeMsg('');}}
                      style={{width:'100%',background:'var(--bg3)',color:'var(--white)',border:'1px solid var(--border-sub)',borderRadius:4,padding:'10px 12px',fontSize:13,fontFamily:'var(--font-body),sans-serif'}}>
                      <option value="">Select player...</option>
                      {leaders.filter((l:any)=>l.user_id!==mergeTo).map((l:any)=>(
                        <option key={l.user_id} value={l.user_id}>{l.display_name} ({l.games_played} games, {l.total_net>0?'+':''}${(l.total_net/100).toFixed(0)})</option>
                      ))}
                    </select>
                  </div>
                  <div style={{marginBottom:16}}>
                    <div style={{fontSize:11,color:'var(--muted)',letterSpacing:'0.1em',textTransform:'uppercase',marginBottom:6,fontFamily:'var(--font-body),sans-serif'}}>Keep this name</div>
                    <select value={mergeTo} onChange={e=>{setMergeTo(e.target.value);setMergeConfirmed(false);setMergeMsg('');}}
                      style={{width:'100%',background:'var(--bg3)',color:'var(--white)',border:'1px solid var(--border-sub)',borderRadius:4,padding:'10px 12px',fontSize:13,fontFamily:'var(--font-body),sans-serif'}}>
                      <option value="">Select player...</option>
                      {leaders.filter((l:any)=>l.user_id!==mergeFrom).map((l:any)=>(
                        <option key={l.user_id} value={l.user_id}>{l.display_name} ({l.games_played} games, {l.total_net>0?'+':''}${(l.total_net/100).toFixed(0)})</option>
                      ))}
                    </select>
                  </div>
                  {mergeSource&&mergeTarget&&<div style={{padding:13,marginBottom:12,borderRadius:9,background:'var(--bg3)',border:'1px solid var(--border-hi)'}}>
                    <strong style={{fontSize:13}}>Preview: {mergeTarget.display_name}</strong>
                    <div style={{display:'flex',justifyContent:'space-between',gap:8,marginTop:8,fontSize:13}}>
                      <span>{mergeSource.games_played+mergeTarget.games_played} recorded games</span>
                      <strong style={{color:mergeSource.total_net+mergeTarget.total_net<0?'var(--red)':'var(--green)'}}>
                        {fmt(mergeSource.total_net+mergeTarget.total_net)} net
                      </strong>
                    </div>
                    <p style={{fontSize:11,color:'var(--muted)',marginTop:9,marginBottom:0}}>
                      Game results, buy-ins, cash-outs and payment acknowledgements will remain unchanged.
                    </p>
                  </div>}
                  {mergeBlocked&&<p role="alert" style={{fontSize:12,color:'var(--red)',lineHeight:1.5}}>
                    Cannot safely combine: {mergeOverlaps
                      ?'two separate player seats were recorded in the same game.'
                      :'a player has an unresolved identity conflict.'} No records will be changed.
                  </p>}
                  {mergeSource&&mergeTarget&&!mergeBlocked&&<label style={{display:'flex',alignItems:'flex-start',gap:10,marginBottom:12,fontSize:12,lineHeight:1.5}}>
                    <input type="checkbox" checked={mergeConfirmed} onChange={e=>setMergeConfirmed(e.target.checked)}
                      style={{marginTop:3,accentColor:'var(--gold)'}}/>
                    <span>I confirm these are the same person. Display their combined history under <strong>{mergeTarget.display_name}</strong>.</span>
                  </label>}
                  {mergeMsg&&<div role="status" style={{fontSize:12,color:mergeMsg.startsWith('✅')?'var(--green)':'var(--red)',marginBottom:12,fontFamily:'var(--font-body),sans-serif'}}><PkrGlyph name={mergeMsg.startsWith('✅')?'check':'warning'} size={16}/> {mergeMsg.replace(/^[✅❌]\s*/,'')}</div>}
                  <div style={{display:'flex',gap:8}}>
                    <button className="btn btn-ghost" style={{flex:1}} onClick={()=>setShowMerge(false)}>Cancel</button>
                    <button className="btn btn-primary" style={{flex:1}} disabled={!mergeSource||!mergeTarget||mergeBlocked||!mergeConfirmed||merging}
                      onClick={async()=>{
                        if(!mergeSource||!mergeTarget)return;
                        setMerging(true);setMergeMsg('');
                        try{
                          const result=await api.events.mergePlayers(id,mergeSource,mergeTarget);
                          setLeaders(result.leaders);
                          setMergeLinks(old=>[...old,result.merge]);
                          setMergeMsg('✅ Combined successfully. Original financial and game records are unchanged.');
                          setMergeFrom('');setMergeTo('');setMergeConfirmed(false);setSelectedPlayer(null);
                        }catch(error){
                          setMergeMsg('❌ '+(error instanceof Error?error.message:'Unable to combine these histories.'));
                        }
                        finally{ setMerging(false); }
                      }}>
                      {merging?'Combining…':'Combine histories'}
                    </button>
                  </div>
                  {mergeLinks.length>0&&<details style={{marginTop:14,color:'var(--muted)',fontSize:12}}>
                    <summary style={{color:'var(--gold)',cursor:'pointer'}}>Previous combined histories ({mergeLinks.length}) · Undo</summary>
                    <p>Undo only separates the displayed histories. Saved games, payments and accounts are unchanged.</p>
                    {mergeLinks.map(link=><div key={link.from_user_id} style={{display:'flex',alignItems:'center',justifyContent:'space-between',gap:10,padding:'8px 0',borderBottom:'1px solid var(--border-sub)'}}>
                      <span>{link.from_name} → {link.to_name}</span>
                      <button type="button" className="btn btn-ghost" disabled={merging} style={{fontSize:11,padding:'7px 10px'}}
                        onClick={async()=>{
                          if(!confirm('Undo this display history link? Saved games and payments will not be changed.'))return;
                          setMerging(true);setMergeMsg('');
                          try{
                            const result=await api.events.undoPlayerMerge(id,link.from_user_id);
                            setLeaders(result.leaders);
                            setMergeLinks(prev=>prev.filter(p=>p.from_user_id!==link.from_user_id));
                            setMergeMsg('✅ History link undone. Original results remain unchanged.');
                            setMergeFrom('');setMergeTo('');setMergeConfirmed(false);
                          }catch(error){setMergeMsg('❌ '+(error instanceof Error?error.message:'Could not undo the link.'));}
                          finally{setMerging(false);}
                        }}>Undo</button>
                    </div>)}
                  </details>}
                </div>
              </AppDialog>
            )}
           </div>
          </div>
        )}

        {/* ── History tab ── */}
        {tab==='history' && (
          <div>
            {history.length===0 && <div className="empty-state"><div className="empty-state-icon"><PkrGlyph name="history" size={32}/></div><div className="empty-state-text">No settled games yet.</div></div>}
            <div style={{display:'grid',gap:8}}>
              {history.map(g=>(
                <div key={g.id} className="card">
                  <div style={{padding:'14px 16px',cursor:'pointer'}} onClick={()=>router.push(`/games/${g.id}`)}>
                    <div style={{display:'flex',alignItems:'center',justifyContent:'space-between',gap:12,marginBottom:4}}>
                      <div style={{fontSize:14,color:'var(--white)',fontFamily:'var(--font-display),serif',fontWeight:400}}>{fmtDate(g.scheduled_at)}</div>
                      <span className="badge badge-settled">{playerCountLabel(g.player_count)}</span>
                    </div>
                    {g.location && <div style={{fontSize:11,color:'var(--muted)',marginBottom:8}}><PkrGlyph name="map-pin" size={16}/> {g.location}</div>}
                    {((g as any).top_players||[]).length>0 && (
                      <div style={{display:'flex',gap:6,flexWrap:'wrap'}}>
                        {((g as any).top_players||[]).slice(0,expandedHistory.includes(g.id)?undefined:3).map((p:any,i:number)=>(
                          <div key={i} style={{display:'flex',alignItems:'center',gap:5,padding:'3px 8px',
                            background:i===0?'var(--pkr-personal-accent-surface)':'var(--pkr-personal-raised)',
                            border:`1px solid ${i===0?'var(--pkr-personal-accent-line)':'var(--border-sub)'}`,borderRadius:2}}>
                            <span style={{fontSize:10,color:i===0?'var(--gold)':'var(--faint)'}}><PkrGlyph name={i===0?"trophy":"medal"} size={16}/></span>
                            <span style={{fontSize:11,color:'var(--ivory)',fontFamily:'var(--font-display),serif'}}>{p.display_name}</span>
                            <span style={{fontSize:11,fontWeight:600,color:p.net>0?'var(--green)':p.net<0?'var(--red)':'var(--muted)'}}>{fmtSign(p.net)}</span>
                          </div>
                        ))}
                      </div>
                    )}
                    {((g as any).top_players||[]).length>3&&
                      <button type="button" onClick={e=>{e.stopPropagation();setExpandedHistory(old=>old.includes(g.id)?old.filter(x=>x!==g.id):[...old,g.id]);}}
                        style={{marginTop:9,padding:'8px 11px',borderRadius:8,border:'1px solid var(--border-hi)',background:'var(--bg3)',color:'var(--gold)',fontSize:12}}>
                        {expandedHistory.includes(g.id)?'Show top 3':'Show all '+((g as any).top_players||[]).length+' results'}
                      </button>}
                  </div>
                  {isHost && (
                    <div style={{borderTop:'1px solid var(--border-sub)',padding:'8px 14px',display:'flex',justifyContent:'flex-end'}}>
                      <button className="btn btn-ghost" style={{fontSize:11,padding:'5px 10px',color:'var(--amber)',borderColor:'var(--pkr-personal-warning-line)'}}
                        onClick={()=>setConfirmDelete(g.id)}>Cancel Game</button>
                      <button className="btn btn-danger" style={{fontSize:11,padding:'5px 10px'}}
                        onClick={()=>setConfirmDelete(g.id+':delete')}>Delete</button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* End event confirm modal */}
      {confirmEndEvent && (
        <AppDialog viewportSafe aria-label="Confirm end of club" className="modal-overlay" onClick={()=>setConfirmEndEvent(false)}>
          <div className="modal" onClick={e=>e.stopPropagation()} style={{maxWidth:380}}>
            <div style={{padding:'24px 24px 16px',borderBottom:'1px solid var(--border-sub)'}}>
              <div style={{fontSize:16,color:'var(--white)',fontFamily:"'Playfair Display',serif",fontWeight:600,marginBottom:8}}>End Event?</div>
              <div style={{fontSize:13,color:'var(--muted)',fontFamily:'var(--font-body),sans-serif',lineHeight:1.5}}>
                This will archive the event. All game history and leaderboard data will be preserved. Members will lose access and no new games can be created.
              </div>
            </div>
            <div style={{padding:'16px 24px',display:'flex',gap:8,justifyContent:'flex-end'}}>
              <button className="btn btn-ghost" style={{fontSize:12}} onClick={()=>setConfirmEndEvent(false)}>Cancel</button>
              <button className="btn btn-danger" style={{fontSize:12}} disabled={endingEvent} onClick={endEvent}>
                {endingEvent ? 'Ending...' : 'End Event'}
              </button>
            </div>
          </div>
        </AppDialog>
      )}

      {/* Fix 6+10: Confirm delete/cancel modal */}
      {confirmDelete && (
        <AppDialog viewportSafe className="modal-overlay pkr-pregame-confirm-dialog" aria-label={confirmDelete.endsWith(':delete')?'Confirm game deletion':'Confirm game cancellation'} onClick={()=>setConfirmDelete(null)}>
          <div className="modal animate-up" onClick={e=>e.stopPropagation()} style={{maxWidth:360}}>
            <div style={{padding:'24px 24px 0'}}>
              <div style={{fontSize:16,color:'var(--white)',fontFamily:'var(--font-display),serif',fontWeight:500,marginBottom:8}}>
                {confirmDelete.endsWith(':delete') ? 'Delete Game?' : 'Cancel Game?'}
              </div>
              <div style={{fontSize:13,color:'var(--muted)',lineHeight:1.7,fontFamily:'var(--font-body),sans-serif'}}>
                {confirmDelete.endsWith(':delete')
                  ? 'This permanently removes the game record and all player data. The leaderboard will be recalculated. This cannot be undone.'
                  : "This marks the game as cancelled. It will stay in history but won't affect the leaderboard."}
              </div>
            </div>
            <div style={{padding:'20px 24px',display:'flex',gap:8,justifyContent:'flex-end'}}>
              <button className="btn btn-ghost" style={{fontSize:12}} onClick={()=>setConfirmDelete(null)}>Keep it</button>
              <button className="btn btn-danger" style={{fontSize:12}} onClick={async()=>{
                const gameId = confirmDelete.replace(':delete','');
                const isDelete = confirmDelete.endsWith(':delete');
                try {
                  if (isDelete) {
                    await api.games.delete(gameId);
                    setHistory(h=>h.filter(x=>x.id!==gameId));
                    setGames(gs=>gs.filter(g=>g.id!==gameId));
                    api.events.leaderboard(id).then(setLeaders);
                  } else {
                    await api.games.cancel(gameId);
                    setGames(gs=>gs.map(g=>g.id===gameId?{...g,status:'cancelled'}:g));
                  }
                } catch(e:any){ alert(e.message); }
                setConfirmDelete(null);
              }}>
                {confirmDelete.endsWith(':delete') ? 'Delete permanently' : 'Cancel game'}
              </button>
            </div>
          </div>
        </AppDialog>
      )}

      {/* Create game modal */}
      {showCreate && (
        <AppDialog viewportSafe className="v5-owned-schedule-dialog" data-pkr-v5-owned="schedule-dialog" onDismiss={()=>{if(!saving)setShowCreate(false)}} onClick={e=>{if(e.target===e.currentTarget&&!saving)setShowCreate(false);}} aria-labelledby="pkr-create-game-title">
          <div className="pkr-classic-create-game-dialog v5-schedule-drawer">
            <div className="pkr-create-game-heading">
              <span className="pkr-create-game-kicker">Schedule · Game details</span>
              <div className="pkr-create-game-title-row">
                <h2 id="pkr-create-game-title">Schedule a game</h2>
                <button type="button" className="pkr-create-game-close" disabled={saving} aria-label="Close game scheduler" onClick={()=>setShowCreate(false)}>×</button>
              </div>
              <p>Set the game format, date and table size. Fine-tune the optional details whenever you need them.</p>
            </div>
            {!!repeatNotice&&<p className="pkr-unfinished-note" role="status">{repeatNotice}</p>}
            <div className="pkr-create-game-form">
              {isHost&&user?.id&&<details className="pkr-create-game-details" open={templateOpen||undefined}><summary><strong>Game templates</strong><span>Reuse saved settings on this device</span></summary><div className="pkr-create-game-details-body"><GameTemplates key={id+':'+user.id} userId={user.id} roomId={id} setup={form} arrivalTimes={arrivalTimes} onApply={template=>{setForm(previous=>({...previous,...template.setup,repeat:'none',game_password:''}));setArrivalTimes(template.arrivalTimes);}}/></div></details>}
              <div>
                <label className="lbl" htmlFor="v5-schedule-datetime">Date &amp; Time (Brisbane) *</label>
                <input id="v5-schedule-datetime" className="inp" type="datetime-local" value={form.scheduled_at} onChange={e=>setForm(f=>({...f,scheduled_at:e.target.value}))}/>
              </div>
              <div>
                <label className="lbl" htmlFor="v5-schedule-location">Venue</label>
                <input id="v5-schedule-location" className="inp" placeholder="e.g. Mike's place" value={form.location} onChange={e=>setForm(f=>({...f,location:e.target.value}))}/>
              </div>
              <div>
                <div className="lbl" style={{marginBottom:8}}>Game format *</div>
                <div style={{display:'flex',flexWrap:'wrap',gap:8}} role="group" aria-label="Game format">
                  {([{key:'cash',label:'Cash game'},{key:'tournament',label:'Tournament'},{key:'rebuy',label:'Rebuy tournament'},{key:'freezeout',label:'Freezeout'}] as const).map(option=>(
                    <button type="button" key={option.key} aria-pressed={form.format===option.key}
                      onClick={()=>setForm(previous=>({...previous,format:option.key}))}
                      style={{minHeight:44,padding:'9px 12px',borderRadius:7,cursor:'pointer',fontSize:12,
                        border:form.format===option.key?'1px solid var(--gold)':'1px solid var(--border-sub)',
                        color:form.format===option.key?'var(--gold)':'var(--muted)',background:'var(--bg3)'}}>
                      {option.label}
                    </button>
                  ))}
                </div>
                {form.format!=='cash'&&<p style={{fontSize:12,color:'var(--muted)',marginTop:8}}>
                  PKR will prepare editable blind levels and a tournament timer. Players must record their buy-ins before tournament start.
                </p>}
              </div>
              {form.format!=='cash'&&<div>
                <label className="lbl" htmlFor="pkr-create-starting-chips" style={{display:'block',marginBottom:6}}>Starting chips per player</label>
                <input id="pkr-create-starting-chips" className="inp" type="number" min="100" max="1000000000" step="100"
                  value={form.starting_chips||'10000'}
                  onChange={e=>setForm(previous=>({...previous,starting_chips:e.target.value}))}/>
              </div>}
              <div>
                <div className="lbl" style={{marginBottom:8}}>Seats</div>
                <div style={{display:'flex',gap:6,flexWrap:'wrap'}}>
                  {['6','7','8','9','10','11','12','13','14','15'].map(n=>(
                    <button type="button" key={n} aria-pressed={form.seats===n} onClick={()=>setForm(f=>({...f,seats:n}))}
                      style={{padding:'7px 14px',borderRadius:2,cursor:'pointer',fontSize:13,fontWeight:500,
                        background:form.seats===n?'var(--pkr-personal-primary)':'var(--bg3)',color:form.seats===n?'var(--pkr-personal-on-dark)':'var(--muted)',
                        border:form.seats===n?'1px solid var(--gold)':'1px solid var(--border-sub)',fontFamily:'var(--font-body),sans-serif'}}>{n}</button>
                  ))}
                </div>
              </div>
              <details className="pkr-create-game-details">
                <summary>
                  <strong>Arrival time options</strong>
                  <span>{arrivalTimes.length} time choices · tap to customise</span>
                </summary>
                <div className="pkr-create-game-details-body">
              <div>
                <div className="lbl" style={{marginBottom:8}}>RSVP arrival times *</div>
                <p style={{color:'var(--muted)',fontSize:12,marginBottom:10,lineHeight:1.5}}>
                  Players choose one of these arrival times, Running late or Not coming. Their seat reservations appear on the live RSVP board.
                </p>
                <div style={{display:'grid',gap:8}}>
                  {arrivalTimes.map((time,index)=>(
                    <div key={index} style={{display:'flex',alignItems:'center',gap:8,minWidth:0}}>
                      <input className="inp" type="time" aria-label={'RSVP arrival time '+(index+1)}
                        value={time} style={{minWidth:0,flex:1}}
                        onChange={e=>setArrivalTimes(previous=>previous.map((t,i)=>i===index?e.target.value:t))}/>
                      <button className="btn btn-ghost" type="button" disabled={arrivalTimes.length<=1}
                        aria-label={'Remove RSVP time '+(index+1)} style={{minWidth:44,minHeight:44}}
                        onClick={()=>setArrivalTimes(previous=>previous.filter((_,i)=>i!==index))}>×</button>
                    </div>
                  ))}
                </div>
                <button className="btn btn-outline" type="button" style={{marginTop:10,minHeight:44}}
                  disabled={arrivalTimes.length>=8} onClick={()=>{
                    const used=new Set(arrivalTimes);
                    for(let hour=17;hour<24;hour++){
                      for(const minute of ['00','30']){
                        const next=String(hour).padStart(2,'0')+':'+minute;
                        if(!used.has(next)){setArrivalTimes(previous=>[...previous,next]);return;}
                      }
                    }
                  }}>+ Add arrival time</button>
              </div>
                </div>
              </details>
              <details className="pkr-create-game-details">
                <summary><strong>More game settings</strong><span>Password, notes and repeating games</span></summary>
                <div className="pkr-create-game-details-body">
              <div>
                <div className="lbl" style={{marginBottom:6}}>Game Password</div>
                <input className="inp" placeholder="Optional" value={form.game_password} onChange={e=>setForm(f=>({...f,game_password:e.target.value}))}/>
              </div>
              <div>
                <div className="lbl" style={{marginBottom:6}}>Notes</div>
                <input className="inp" placeholder="Optional" value={form.notes} onChange={e=>setForm(f=>({...f,notes:e.target.value}))}/>
              </div>
              <div>
                <div className="lbl" style={{marginBottom:8}}>Repeat</div>
                <div style={{display:'flex',gap:6}}>
                  {(['none','weekly','fortnightly']).map(r=>(
                    <button type="button" key={r} aria-pressed={form.repeat===r} onClick={()=>setForm(f=>({...f,repeat:r}))}
                      style={{padding:'7px 14px',borderRadius:2,cursor:'pointer',fontSize:12,fontWeight:500,
                        background:form.repeat===r?'var(--pkr-personal-primary)':'var(--bg3)',color:form.repeat===r?'var(--pkr-personal-on-dark)':'var(--muted)',
                        border:form.repeat===r?'1px solid var(--gold)':'1px solid var(--border-sub)',fontFamily:'var(--font-body),sans-serif'}}>
                      {r==='none'?'Once':r==='weekly'?'Weekly':'Fortnightly'}
                    </button>
                  ))}
                </div>
              </div>
                </div>
              </details>
                          <div>
                <label className="lbl" htmlFor="pkr-rsvp-deadline-hours">RSVP deadline (hours before start)</label>
                <input id="pkr-rsvp-deadline-hours" className="inp" type="number" min={0} max={168} step={1} value={deadlineHours} onChange={e=>setDeadlineHours(e.target.value)}/>
                <p style={{fontSize:12,color:'var(--muted)'}}>0 keeps RSVP open until game start. Each recurring session has its own deadline.</p>
                <label><input type="checkbox" checked={reminderDay} onChange={e=>setReminderDay(e.target.checked)}/> One-day reminder</label><br/>
                <label><input type="checkbox" checked={reminderSoon} onChange={e=>setReminderSoon(e.target.checked)}/> Two-hour reminder</label><br/>
                <label><input type="checkbox" checked={Number(deadlineHours)>0&&reminderDeadline} disabled={Number(deadlineHours)<=0} onChange={e=>setReminderDeadline(e.target.checked)}/> Remind members about one hour before RSVP closes</label>
                <p style={{fontSize:12,color:'var(--muted)'}}>PKR notifications use existing preferences and opted-in delivery. WhatsApp is manually shared.</p>
              </div>
              {form.repeat!=='none'&&<div><label className="lbl" htmlFor="pkr-series-count">Number of games</label><select className="inp" id="pkr-series-count" value={seriesCount} onChange={e=>setSeriesCount(Number(e.target.value))}>{[2,3,4].map(n=><option key={n} value={n}>{n} games</option>)}</select></div>}
</div>
            <p className="pkr-unfinished-note" style={{marginTop:12}}>
              Repeating schedules create 2–4 independent weekly or fortnightly games. Tournament formats include editable blinds and chip stacks;
              open the game after scheduling to confirm RSVP arrival times and send invitations.
            </p>
            <div style={{display:'flex',gap:8,marginTop:20}}>
              <button className="btn btn-primary" style={{flex:1}} disabled={!form.scheduled_at||saving} onClick={createGame}>
                {saving?'Scheduling…':form.repeat==='none'?'Schedule & Notify':'Schedule '+seriesCount+' Games & Notify'}
              </button>
              <button className="btn btn-ghost" disabled={saving} onClick={()=>setShowCreate(false)}>Cancel</button>
            </div>
          </div>
        </AppDialog>
      )}

      {/* Invite modal */}
      {showInvite && (
        <AppDialog viewportSafe aria-label="Invite a club member" className="modal-overlay" onClick={e=>{if(e.target===e.currentTarget)setShowInvite(false);}}>
          <div className="modal-sheet">
            <div className="display" style={{fontSize:18,color:'var(--white)',marginBottom:6,fontWeight:500}}>{inviteRole==='member'?'Member Invite':'Co-host Invite'}</div>
            <div style={{fontSize:12,color:'var(--muted)',marginBottom:16,fontFamily:'var(--font-body),sans-serif'}}>For {inviteEmail} only · single-use · expires in 48 hours. Send through WhatsApp or email; only the invited account can accept.</div>
            {/* QR Code */}
            <div style={{display:'flex',justifyContent:'center',marginBottom:16}}>
              <div style={{background:'#fff',padding:12,borderRadius:4,display:'inline-block'}}
                ref={(el)=>{
                  if(!el||!inviteUrl) return;
                  el.innerHTML='';
                  if((window as any).QRCode) {
                    new (window as any).QRCode(el,{text:inviteUrl,width:160,height:160,colorDark:'#000',colorLight:'#fff',correctLevel:(window as any).QRCode.CorrectLevel.M});
                  }
                }}>
              </div>
            </div>
            <div style={{background:'var(--bg3)',border:'1px solid var(--border-sub)',borderRadius:2,padding:'10px 14px',fontSize:11,color:'var(--ivory)',wordBreak:'break-all',marginBottom:16,fontFamily:'monospace',textAlign:'center'}}>
              {inviteUrl}
            </div>
            <div style={{display:'flex',gap:8,flexWrap:'wrap'}}>
              <button className="btn btn-primary" style={{flex:1}} onClick={()=>navigator.clipboard.writeText(inviteUrl).then(()=>alert('Copied!'))}><PkrGlyph name="copy"/> Copy Link</button>
              <a href={`https://wa.me/?text=${encodeURIComponent(`Join me on PKR: ${inviteUrl}`)}`}
                target="_blank" rel="noopener noreferrer" className="btn btn-outline"
                style={{flex:1,textDecoration:'none',display:'flex',alignItems:'center',justifyContent:'center'}}><PkrGlyph name="share"/> WhatsApp</a>
            </div>
            <button className="btn btn-ghost" style={{width:'100%',marginTop:8}} onClick={()=>setShowInvite(false)}>Close</button>
          </div>
        </AppDialog>
      )}

      {/* Install / Share modal */}
      {showInstall && (
        <AppDialog viewportSafe aria-label="Share PKR club access" className="modal-overlay" onClick={e=>{if(e.target===e.currentTarget)setShowInstall(false);}}>
          <div className="modal-sheet">
            <div className="display" style={{fontSize:18,color:'var(--white)',marginBottom:4,fontWeight:500}}>Share PKR</div>
            <div style={{fontSize:12,color:'var(--muted)',marginBottom:20,fontFamily:'var(--font-body),sans-serif'}}>{event.name}</div>

            {/* Install link */}
            <div style={{marginBottom:16,padding:'14px',background:'var(--pkr-personal-gain-surface)',border:'1px solid var(--pkr-personal-gain-line)',borderRadius:4}}>
              <div style={{fontSize:9,letterSpacing:'0.18em',color:'var(--green)',marginBottom:6,fontFamily:'var(--font-body),sans-serif',fontWeight:600,textTransform:'uppercase'}}><PkrGlyph name="phone"/> Player Install Link</div>
              <div style={{fontSize:11,color:'var(--muted)',marginBottom:10,fontFamily:'var(--font-body),sans-serif',lineHeight:1.6}}>
                Send to new players so they can install PKR and get push notifications for every game.
              </div>
              <div style={{background:'var(--bg3)',border:'1px solid var(--border-sub)',borderRadius:2,padding:'10px 12px',fontSize:10,color:'var(--ivory)',wordBreak:'break-all',marginBottom:8,fontFamily:'monospace'}}>{installLink}</div>
              <div style={{display:'flex',gap:6}}>
                <button className="btn btn-outline" style={{flex:1,fontSize:11,borderColor:'var(--pkr-personal-gain-line)',color:'var(--green)'}}
                  onClick={()=>navigator.clipboard.writeText(installLink).then(()=>alert('Install link copied!'))}>Copy</button>
                <a href={`https://wa.me/?text=${encodeURIComponent(`Install PKR and join ${event.name}: ${installLink}`)}`}
                  target="_blank" rel="noopener noreferrer" className="btn btn-ghost"
                  style={{flex:1,textDecoration:'none',display:'flex',alignItems:'center',justifyContent:'center',fontSize:11}}><PkrGlyph name="share"/> WhatsApp</a>
              </div>
            </div>

            {/* Push toggle */}
            {canUsePush() && (
              <div style={{padding:'12px 14px',background:'var(--bg3)',border:'1px solid var(--border-sub)',borderRadius:4,marginBottom:14}}>
                <div style={{display:'flex',alignItems:'center',justifyContent:'space-between',gap:12}}>
                  <div>
                    <div style={{fontSize:12,color:'var(--ivory)',fontFamily:'var(--font-body),sans-serif',fontWeight:500}}><PkrGlyph name="bell"/> Your Notifications</div>
                    <div style={{fontSize:10,color:'var(--muted)',fontFamily:'var(--font-body),sans-serif',marginTop:2}}>
                      {pushEnabled ? 'ON — get alerts for games, results & buy-ins.' : 'OFF — enable to stay in the loop.'}
                    </div>
                  </div>
                  <button onClick={togglePush} disabled={pushLoading}
                    style={{padding:'7px 14px',borderRadius:2,cursor:'pointer',fontSize:12,fontWeight:600,
                      background:pushEnabled?'var(--pkr-personal-loss-surface)':'var(--pkr-personal-primary)',color:pushEnabled?'var(--red)':'var(--pkr-personal-on-dark)',
                      border:`1px solid ${pushEnabled?'var(--pkr-personal-loss-line)':'var(--gold)'}`,
                      fontFamily:'var(--font-body),sans-serif',opacity:pushLoading?0.6:1,whiteSpace:'nowrap'}}>
                    {pushLoading ? '…' : pushEnabled ? 'Disable' : 'Enable'}
                  </button>
                </div>
              </div>
            )}

            {!isPWA && iosDevice && safariOnly && (
              <div style={{padding:'10px 14px',background:'var(--pkr-personal-accent-surface)',border:'1px solid var(--pkr-personal-accent-line)',borderRadius:4,marginBottom:14}}>
                <div style={{fontSize:11,color:'var(--gold)',fontFamily:'var(--font-body),sans-serif',fontWeight:500,marginBottom:4}}><PkrGlyph name="phone"/> iPhone: Add to Home Screen</div>
                <div style={{fontSize:10,color:'var(--muted)',fontFamily:'var(--font-body),sans-serif',lineHeight:1.6}}>
                  Tap <strong style={{color:'var(--ivory)'}}>Share ↑</strong> → <strong style={{color:'var(--ivory)'}}>Add to Home Screen</strong> to install PKR as a native app.
                </div>
              </div>
            )}

            <button className="btn btn-ghost" style={{width:'100%'}} onClick={()=>setShowInstall(false)}>Close</button>
          </div>
        </AppDialog>
      )}

      <PkrMobileNav items={[
        {id:'games',label:'Games',icon:'games',active:tab==='games',onSelect:()=>selectTab('games')},
        {id:'night',label:'Game Night',icon:'night',active:tab==='night',onSelect:()=>selectTab('night')},
        {id:'standings',label:'Standings',icon:'standings',active:tab==='leaderboard',onSelect:()=>selectTab('leaderboard')},
        {id:'history',label:'History',icon:'history',active:tab==='history',onSelect:()=>selectTab('history')},
        {id:'members',label:'Members',icon:'members',active:tab==='members',onSelect:()=>selectTab('members')}
      ]} />

      {tab==='members'&&editingRoomProfile&&<AppDialog viewportSafe aria-label="Edit club player details" className="modal-overlay pkr-player-profile-overlay"
        onClick={event=>{if(event.currentTarget===event.target)setEditingRoomProfile(null);}}>
        <div className="pkr-player-profile-sheet" onClick={event=>event.stopPropagation()}>
          <RoomPlayerProfileEditor key={editingRoomProfile.key}
            profileKey={editingRoomProfile.key} canonicalName={editingRoomProfile.name}
            avatarFallback={editingRoomProfile.avatarUrl} initial={roomProfiles[editingRoomProfile.key]||null}
            canEdit={!roomProfileError&&(isHost||editingRoomProfile.key==='member:'+user?.id)}
            canManage={isHost} onClose={()=>setEditingRoomProfile(null)} onSave={saveRoomProfile}/>
        </div>
      </AppDialog>}
      {/* Standings player profile. Both podium and list buttons select this same dialog. */}
      {tab==='leaderboard' && selectedPlayer && (
        <PlayerHistoryDialog
          player={selectedPlayer}
          history={history}
          leader={leaders.find((p:any)=>p.display_name===selectedPlayer)}
          onClose={()=>setSelectedPlayer(null)}
        />
      )}

      {/* ── Quick Seat Modal (#13) ── */}
      {showQuickSeat && quickSeatGameId && (
        <QuickSeatModal
          gameId={quickSeatGameId}
          onClose={()=>setShowQuickSeat(false)}
          onSeated={()=>{ setShowQuickSeat(false); api.games.list(id).then(setGames); }}
        />
      )}
    </div>
  );
}

// ─── Quick Seat Modal ────────────────────────────────────────────────────────
function QuickSeatModal({ gameId, onClose, onSeated }: { gameId:string; onClose:()=>void; onSeated:()=>void }) {
  const [name, setName] = useState('');
  const [wa, setWa]     = useState('');
  const [saving, setSaving] = useState(false);
  const seatLock=useRef(false);
  const [seatError,setSeatError]=useState(''),[unconfirmed,setUnconfirmed]=useState(false);
  const [confirmRemoveMember, setConfirmRemoveMember] = useState(null as any);
  const [removingMember, setRemovingMember] = useState(false);
  const [seated, setSeated] = useState([] as any[]);

  async function seat() {
    if (!name.trim()||seatLock.current||unconfirmed) return;
    seatLock.current=true;setSaving(true);setSeatError('');
    try {
      const result=await api.games.seat(gameId, { display_name: name.trim(), whatsapp: wa || undefined });
      if(result?.ok!==true)throw Error('The server did not confirm the saved player.');
      setSeated(s => [...s, name.trim()]);
      setName(''); setWa('');
    } catch(e:any) {setUnconfirmed(true);setSeatError((e instanceof Error?e.message:'The player could not be confirmed.')+' Check the saved game roster before trying again.');}
    finally { seatLock.current=false;setSaving(false); }
  }

  return (
    <AppDialog viewportSafe className="modal-overlay pkr-pregame-quick-seat" aria-label="Quick Seat Players" onDismiss={()=>{if(!seatLock.current){if(seated.length||unconfirmed)onSeated();else onClose()}}} onClick={e=>{if(e.target===e.currentTarget&&!seatLock.current){if(seated.length||unconfirmed)onSeated();else onClose()}}}>
      <div className="modal-sheet">
        <div className="display" style={{fontSize:18,color:'var(--white)',marginBottom:4,fontWeight:500}}><PkrGlyph name="table"/> Quick Seat Players</div>
        <div style={{fontSize:12,color:'var(--muted)',marginBottom:18,fontFamily:'var(--font-body),sans-serif'}}>Add players before launching the table</div>

        {seated.length > 0 && (
          <div style={{marginBottom:14,display:'flex',flexWrap:'wrap',gap:6}}>
            {seated.map((n,i) => (
              <span key={i} style={{padding:'4px 10px',background:'var(--pkr-personal-gain-surface)',border:'1px solid var(--pkr-personal-gain-line)',borderRadius:2,fontSize:11,color:'var(--green)',fontFamily:'var(--font-body),sans-serif'}}>
                <PkrGlyph name="check" size={16}/> {n}
              </span>
            ))}
          </div>
        )}

        <div style={{display:'grid',gap:10,marginBottom:14}}>
          <div>
            <div className="lbl" style={{marginBottom:5}}>Name *</div>
            <input className="inp" aria-label="Player name" placeholder="Player name" disabled={saving||unconfirmed} value={name} onChange={e=>setName(e.target.value)}
              onKeyDown={e=>e.key==='Enter'&&seat()} autoFocus/>
          </div>
          <div>
            <div className="lbl" style={{marginBottom:5}}>WhatsApp (optional)</div>
            <input className="inp" aria-label="WhatsApp mobile (optional)" placeholder="+61 400 000 000" type="tel" disabled={saving||unconfirmed} value={wa} onChange={e=>setWa(e.target.value)}/>
          </div>
        </div>

        {saving&&<p role="status">Saving the player to this game…</p>}{seatError&&<p role="alert">{seatError}</p>}
        <div className="pkr-pregame-dialog-actions" style={{display:'flex',gap:8}}>
          <button className="btn btn-primary" style={{flex:1}} disabled={!name.trim()||saving||unconfirmed} onClick={seat}>
            {saving ? 'Seating…' : '+ Seat Player'}
          </button>
          <button className="btn btn-ghost" disabled={saving} onClick={()=>{ onSeated(); }}>
            {unconfirmed?'Close and refresh games':seated.length > 0 ? 'Done' : 'Cancel'}
          </button>
        </div>
      </div>
    </AppDialog>
  );
}

// ─── Game Card with RSVP count + push + links ───
function GameCard({game,appUrl,eventName,isHost,canDelete,onClick,onOpenTable,onWatchLive,onQuickSeat,onCancel,onDelete,onShare}:any) {
  const lobbyUrl = `${appUrl}/games/${game.id}/rsvp`;
  const rsvpUrl = `${appUrl}/games/${game.id}/rsvp`;
  const liveUrl  = game.live_token ? `${appUrl}/games/live/${game.live_token}` : '';
  const isLive = isLiveGame(game);
  const isUnfinished = isUnfinishedGame(game);
  const statusBg:Record<string,string> = {
    scheduled:'var(--pkr-personal-accent-surface)', active:'rgba(0,255,136,0.08)',
    lobby:'rgba(201,168,76,0.12)', settled:'transparent',
  };
  const statusDot:Record<string,string> = {
    scheduled:'var(--amber)', active:'var(--green)', lobby:'var(--gold)', settled:'var(--muted)',
  };
  return (
    <div className={"card pkr-game-card " + (isLive ? "is-live" : "")} style={{marginBottom:8,background:statusBg[game.status]||'transparent'}}>
      <div role="button" tabIndex={0} aria-label={'Open game ' + fmtDate(game.scheduled_at)}
          style={{padding:'18px 20px',display:'flex',alignItems:'flex-start',gap:14,cursor:'pointer'}}
          onClick={onClick} onKeyDown={(e)=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();onClick();}}}>
        <div style={{flex:1,minWidth:0}}>
          {isLive && <div className="pkr-live-chip" aria-label="Game currently live"><span className="pkr-live-dot" />LIVE NOW</div>}
          {isUnfinished && <div className="pkr-unfinished-label">{gameStatusLabel(game)} · review</div>}
          <div style={{display:'flex',alignItems:'center',gap:8,marginBottom:4}}>
            {!isLive && <div style={{width:7,height:7,borderRadius:'50%',background:statusDot[game.status]||'var(--faint)',flexShrink:0}}/>}
            <div style={{fontSize:15,color:'var(--white)',fontFamily:'var(--font-display),serif',fontWeight:500}}>{fmtDate(game.scheduled_at)}</div>
          </div>
          {game.location && <div style={{fontSize:12,color:'var(--muted)',marginBottom:4}}><PkrGlyph name="map-pin" size={16}/> {game.location}</div>}
          {game.notes && <div style={{fontSize:11,color:'var(--faint)',fontStyle:'italic'}}>{game.notes}</div>}
          {(game as any).format && (game as any).format !== 'cash' && (
            <span style={{display:'inline-block',marginTop:4,padding:'2px 8px',borderRadius:2,fontSize:10,fontWeight:500,
              letterSpacing:'0.1em',textTransform:'uppercase',fontFamily:'var(--font-body),sans-serif',
              background:'var(--pkr-personal-accent-surface)',border:'1px solid var(--pkr-personal-accent-line)',color:'var(--gold)'}}>
              <PkrGlyph name={(game as any).format==='tournament'?'trophy':(game as any).format==='rebuy'?'refresh':'games'} size={14}/> {String(({tournament:'Tournament',rebuy:'Rebuy',freezeout:'Freezeout'} as {[k:string]:string})[(game as any).format] || (game as any).format)}
            </span>
          )}
          <div style={{display:'flex',gap:8,marginTop:6,alignItems:'center'}}>
            <span className={`badge badge-${isUnfinished?'settled':game.status}`}>{gameStatusLabel(game)}</span>
            <span style={{fontSize:10,color:'var(--faint)',fontFamily:'var(--font-body),sans-serif'}}>
              {typeof game.player_count === 'number' ? `${game.player_count} players · ` : ''}{game.seats||9} seats
            </span>
          </div>
        </div>
        <span style={{color:'var(--faint)',fontSize:16,marginTop:2}}>›</span>
      </div>
      {/* Quick share row */}
      {(game.status==='scheduled'||game.status==='lobby'||game.status==='active') && (
        <div className="pkr-game-actions" style={{borderTop:'1px solid var(--border-sub)',padding:'8px 14px',display:'flex',gap:6,flexWrap:'wrap'}}>
          {isLive && isHost ? (
            <button type="button" className="btn btn-primary pkr-open-table" onClick={(e)=>{e.stopPropagation();onOpenTable();}}>
              <PkrGlyph name="table"/> Open Table
            </button>
          ) : isLive && liveUrl ? (
            <button type="button" className="btn btn-primary pkr-open-table" onClick={(e)=>{e.stopPropagation();onWatchLive();}}>
              ● Watch Live
            </button>
          ) : (
            <button type="button" className="btn btn-outline" onClick={(e)=>{e.stopPropagation();onClick();}}>
              Game details →
            </button>
          )}
          {isLive && (
            <button type="button" className="btn btn-ghost" onClick={(e)=>{e.stopPropagation();onClick();}}>
              Details
            </button>
          )}
          {isHost&&isStartableGame(game.status)&&<StartGameButton key={game.id} gameId={game.id} status={game.status} canManage={isHost}/>}
          {isHost && (game.status==='scheduled'||game.status==='lobby') && (
            <button onClick={(e)=>{e.stopPropagation();onQuickSeat();}}
              className="btn btn-ghost" style={{fontSize:10,padding:'5px 10px',color:'var(--gold)',borderColor:'var(--pkr-personal-accent-line)'}}>
              <PkrGlyph name="table"/> Quick Seat
            </button>
          )}
          {isHost && game.status==='scheduled' && (<>
            <button onClick={(e)=>{e.stopPropagation();onCancel();}}
              className="btn btn-ghost" style={{fontSize:10,padding:'5px 10px',color:'var(--amber)',borderColor:'var(--pkr-personal-warning-line)'}}>
              Cancel
            </button>
            {canDelete&&<button onClick={(e)=>{e.stopPropagation();onDelete();}}
              className="btn btn-danger" style={{fontSize:10,padding:'5px 10px'}}>
              Delete
            </button>}
          </>)}
          <button type="button" onClick={e=>{e.stopPropagation();onShare();}}
            className="btn btn-outline" style={{fontSize:10,padding:'5px 10px'}}>
            <PkrGlyph name="members"/> Game Night · RSVPs
          </button>
        </div>
      )}
    </div>
  );
}


/**
 * Standings detail is a dialog: a state update alone is not visible to the user.
 * Focus the close control, restore focus on dismissal and keep keyboard users inside.
 */
function PlayerHistoryDialog({ player, history, leader, onClose }: {
  player: string;
  history: any[];
  leader: any;
  onClose: () => void;
}) {
  const dialogRef=useRef<HTMLDivElement>(null);
  const onCloseRef=useRef(onClose);
  onCloseRef.current=onClose;
  useEffect(()=>{
    const previous=document.activeElement instanceof HTMLElement?document.activeElement:null;
    const unlock=lockPageScroll();
    dialogRef.current?.querySelector<HTMLButtonElement>('[data-pkr-player-close]')?.focus();
    const onKey=(event:KeyboardEvent)=>{
      if(event.key==='Escape'){
        event.preventDefault();
        onCloseRef.current();
      }else if(event.key==='Tab'){
        const target=dialogRef.current;
        const focusable=Array.from(target?.querySelectorAll<HTMLElement>(
          'button:not([disabled]),a[href],input:not([disabled]),select:not([disabled]),textarea:not([disabled])'
        )||[]).filter(el=>el.getClientRects().length>0);
        if(!focusable.length)return;
        const first=focusable[0],last=focusable[focusable.length-1];
        if(event.shiftKey&&(document.activeElement===first||!target?.contains(document.activeElement))){
          event.preventDefault();last.focus();
        }else if(!event.shiftKey&&(document.activeElement===last||!target?.contains(document.activeElement))){
          event.preventDefault();first.focus();
        }
      }
    };
    document.addEventListener('keydown',onKey);
    return ()=>{
      document.removeEventListener('keydown',onKey);
      unlock();
      if(previous?.isConnected)previous.focus({preventScroll:true});
    };
  },[]);
  return (
    <AppDialog viewportSafe className="modal-overlay pkr-player-history-overlay" swipeToDismiss onDismiss={onClose}
      onMouseDown={e=>{if(e.target===e.currentTarget)onClose();}} aria-label={'Player history for '+player}>
      <section ref={dialogRef} className="pkr-player-history-dialog"
          >
        <SwipeDismissHandle/>
        <PlayerHistoryCard player={player} history={history} leader={leader} onClose={onClose}/>
      </section>
    </AppDialog>
  );
}

function PlayerHistoryCard({ player, history, leader, onClose }: {
  player: string;
  history: any[];
  leader: any;
  onClose: () => void;
}) {
  const router=useRouter();
  const playerGames = history.filter((g:any)=>
    (g.top_players||[]).some((p:any)=>p.display_name===player)
  ).sort((a:any,b:any)=>b.scheduled_at-a.scheduled_at);
  const nets=playerGames.map((g:any)=>(g.top_players||[]).find((p:any)=>p.display_name===player)?.net).filter((n:any)=>typeof n==='number') as number[];
  const positive=nets.filter(n=>n>0).length;
  const average=nets.length?Math.round(nets.reduce((a,b)=>a+b,0)/nets.length):0;
  return (
    <div style={{marginTop:12,background:'var(--bg2)',border:'1px solid var(--border-hi)',borderRadius:3,overflow:'hidden'}}>
      <div style={{padding:'12px 16px',borderBottom:'1px solid var(--border-sub)',display:'flex',alignItems:'center',justifyContent:'space-between'}}>
        <div>
          <div style={{fontSize:14,color:'var(--white)',fontFamily:'var(--font-display),serif',fontWeight:500}}>{player}</div>
          {leader && (
            <div style={{fontSize:11,color:'var(--muted)',marginTop:2,fontFamily:'var(--font-body),sans-serif'}}>
              {leader.games_played} games · {leader.games_won} profitable games · total net <strong className={leader.total_net>0?'pkr-money-positive':leader.total_net<0?'pkr-money-negative':'pkr-money-neutral'}>{fmtSign(leader.total_net)}</strong>
            </div>
          )}
        </div>
        <button type="button" data-pkr-player-close aria-label="Close player history" onClick={onClose}
          style={{background:'none',border:'none',color:'var(--ivory)',fontSize:20,cursor:'pointer',padding:'8px 12px',borderRadius:8}}>✕</button>
      </div>
      {nets.length>0&&<div className="pkr-profile-stats">
        <div><small>Settled games</small><strong>{nets.length}</strong></div>
        <div><small>Profitable</small><strong>{positive} / {nets.length}</strong></div>
        <div><small>Average net</small><strong className={average>0?'pkr-money-positive':average<0?'pkr-money-negative':'pkr-money-neutral'}>{fmtSign(average)}</strong></div>
      </div>}
      {playerGames.length===0 && (
        <div style={{padding:'16px',fontSize:12,color:'var(--muted)',fontFamily:'var(--font-body),sans-serif'}}>No settled game history for this player yet.</div>
      )}
      {playerGames.map((g:any)=>{
        const pp = (g.top_players||[]).find((p:any)=>p.display_name===player);
        const net = pp?.net ?? null;
        return (
          <button type="button" key={g.id} data-pkr-swipe-row
            aria-label={'View saved game results for '+player+' on '+new Date(g.scheduled_at*1000).toLocaleDateString('en-AU')}
            onClick={()=>{onClose();router.push(g.results_token?'/games/results/'+encodeURIComponent(g.results_token):'/games/'+encodeURIComponent(g.id));}}
            style={{display:'flex',alignItems:'center',gap:12,padding:'12px 16px',width:'100%',textAlign:'left',
              background:'transparent',border:0,color:'inherit',cursor:'pointer',minHeight:52,
              borderBottom:'1px solid var(--border-sub)'}}>
            <div style={{flex:1}}>
              <div style={{fontSize:12,color:'var(--ivory)',fontFamily:'var(--font-body),sans-serif'}}>{new Date(g.scheduled_at*1000).toLocaleDateString('en-AU',{weekday:'short',month:'short',day:'numeric'})}</div>
              {g.location && <div style={{fontSize:10,color:'var(--faint)',marginTop:1}}>{g.location}</div>}
            </div>
            {net!==null && (
              <div style={{fontSize:15,fontWeight:600,fontFamily:'var(--font-num),monospace',
                color:net>0?'var(--green)':net<0?'var(--red)':'var(--muted)'}}>
                {fmtSign(net)}
              </div>
            )}
            <span aria-hidden="true" style={{fontSize:16,color:'var(--gold)'}}>›</span>
          </button>
        );
      })}
    </div>
  );
}

function Loader() {
  return (
    <div style={{minHeight:'100vh',background:'var(--bg)',display:'flex',alignItems:'center',justifyContent:'center'}}>
      <div className="display" style={{fontSize:48,color:'var(--gold)',opacity:0.5}}>PKR</div>
    </div>
  );
}

