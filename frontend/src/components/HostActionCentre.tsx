'use client';
import {useEffect,useState} from 'react';
import {useRouter} from 'next/navigation';
import {api,type Game,type ClubMemberRequest} from '@/lib/api';
import {isLiveGame} from '@/lib/game-status';
import {hostReviewGames,transferReview} from '@/lib/smart-host';
import {loadRoomTransfers} from '@/lib/room-payment-schedule';
import {canReviewMembership} from '@/lib/invitation-identity';

const planningEnabled=process.env.NEXT_PUBLIC_PKR_CLUB_PLANNING_V1==='1';
type Snapshot={membershipOwner:boolean;joins:number|null;payments:ReturnType<typeof transferReview>|null;paymentsPartial:boolean;requests:ClubMemberRequest[]|null;requestPartial:boolean;loading:boolean};
const empty:Snapshot={membershipOwner:false,joins:null,payments:null,paymentsPartial:false,requests:null,requestPartial:false,loading:true};
const labels:Record<string,string>={buyin:'Buy-in / chips',cashout:'Cash-out',tournament_rebuy:'Tournament rebuy',addon:'Add-on'};
export default function HostActionCentre({roomId,userId,games,openRequest=0}:{roomId:string;userId:string;games:Game[];openRequest?:number}){
 const router=useRouter(),[open,setOpen]=useState(false),[revision,setRevision]=useState(0),[state,setState]=useState<Snapshot>(empty);
 const [decision,setDecision]=useState<{request:ClubMemberRequest;status:'approved'|'declined'|'resolved'}|null>(null),[deciding,setDeciding]=useState(false),[notice,setNotice]=useState('');
 useEffect(()=>{if(openRequest>0)setOpen(true)},[openRequest]);
 async function decide(){
  if(!decision||deciding)return;
  setDeciding(true);setNotice('');
  try{
   const result=await api.club.reviewRequest(decision.request.game_id,decision.request.id,decision.status);
   if(!result.ok||result.status!==decision.status)throw Error('Unconfirmed decision');
   setNotice('Request '+decision.status+'. No buy-in, cash-out, chip or payment record was changed.');
  }catch{setNotice('The decision could not be confirmed. Check the refreshed request list before trying again.');}
  finally{setDecision(null);setDeciding(false);setRevision(v=>v+1);}
 }
 const live=games.filter(g=>g.event_id===roomId&&isLiveGame(g));
 const liveIds=[...new Set(live.map(g=>g.id))].sort();
 const liveKey=liveIds.join('|');
 const unfinished=hostReviewGames(games,roomId);
 useEffect(()=>{
  if(!open)return;
  let active=true,sequence=0;
  const controller=new AbortController();
  async function load(){
   const request=++sequence;
   setState({...empty,loading:true});
   const role=await Promise.all([api.auth.me(),api.events.list()]).then(([me,rooms])=>me.id===userId?rooms.find(r=>r.id===roomId)?.role:null).catch(()=>null);
   if(!active||sequence!==request)return;
   const membershipOwner=canReviewMembership(role);
   const [joins,ledger,requests]=await Promise.allSettled([
    membershipOwner?api.events.approvalQueue(roomId,userId):Promise.resolve(null),
    loadRoomTransfers(roomId,undefined,controller.signal),
    planningEnabled?Promise.allSettled(liveIds.slice(0,10).map(id=>api.club.memberRequests(id).then(r=>{
      if(!r.can_manage||r.game_status!=='active'||!Array.isArray(r.requests)||r.requests.some(x=>x.game_id!==id))throw Error('Unexpected request records');
      return r.requests;
    }))):Promise.resolve(null)
   ]);
   if(!active||sequence!==request)return;
   const requestResults=requests.status==='fulfilled'?requests.value:null;
   const records=requestResults?.flatMap(r=>r.status==='fulfilled'?r.value:[])||[];
   setState({
    membershipOwner,joins:joins.status==='fulfilled'?joins.value?.count??null:null,
    payments:ledger.status==='fulfilled'?transferReview(ledger.value.records.map(x=>x.transfer)):null,
    paymentsPartial:ledger.status==='fulfilled'&&ledger.value.unavailable.length>0,
    requests:requestResults?records.filter(x=>x.status==='pending'||x.status==='approved'):null,
    requestPartial:!!requestResults&&(liveIds.length>10||requestResults.some(r=>r.status==='rejected')||requestResults.some(r=>r.status==='fulfilled'&&r.value.length>=80)),
    loading:false
   });
  }
  void load();
  const focus=()=>{if(document.visibilityState==='visible')void load()};
  window.addEventListener('focus',focus);window.addEventListener('pkr:approval-queue-changed',focus);
  return()=>{active=false;controller.abort();window.removeEventListener('focus',focus);window.removeEventListener('pkr:approval-queue-changed',focus)};
 // A stable list of live game IDs is the scope for this read.
 // eslint-disable-next-line react-hooks/exhaustive-deps
 },[open,roomId,userId,liveKey,revision]);
 const url='/events/'+encodeURIComponent(roomId);
 const payments=state.payments;
 const payCount=payments?payments.owed+payments.claimed+payments.disputed:null;
 const jump=(name:string,to:string)=><button type="button" className="pkr-smart-button" onClick={()=>router.push(to)}>{name} ›</button>;
 return <div className="pkr-smart-review" aria-label="Host action centre">
  <header className="pkr-smart-heading"><div><h3>Host action centre</h3><p>Review pending tasks before, during and after your game.</p></div><button type="button" className="pkr-smart-button" aria-expanded={open} onClick={()=>setOpen(v=>!v)}>{open?'Hide actions':'Review actions'}</button></header>
  {open&&<>
   <div className="pkr-smart-actions"><button type="button" className="pkr-smart-button" disabled={state.loading} onClick={()=>setRevision(v=>v+1)}>Refresh actions</button></div>
   {state.loading?<p role="status">Checking club records…</p>:<div className="pkr-smart-records">
    {state.membershipOwner?<div><span><strong>{state.joins===null?'—':state.joins} membership approvals</strong><small>{state.joins===null?'Approval records unavailable.':'Approve only recognised members.'}</small></span>{jump('Review approvals',url+'?tab=members&view=requests')}</div>:<div><span><strong>Membership approvals</strong><small>Reserved for the club host. Permitted game and player requests remain available.</small></span></div>}
    <div><span><strong>{state.requests===null?'—':(state.requestPartial?'At least ':'')+state.requests.length} open player requests</strong><small>{!planningEnabled?'Player requests are not enabled.':state.requests===null?'Request records unavailable.':state.requestPartial?'Some request records may be missing.':'Pending approval or approved but not resolved.'}</small></span>{jump('Game Night',url+'?tab=night'+(liveIds[0]?'&game='+encodeURIComponent(liveIds[0]):''))}</div>
    <div><span><strong>{unfinished.length} loaded unfinished sessions</strong><small>Past due or completed but not settled.</small></span>{jump('Games',url+'?tab=games')}</div>
    <div><span><strong>{payCount===null?'—':(state.paymentsPartial?'At least ':'')+payCount} recorded payment actions</strong><small>{payments?payments.claimed+' awaiting receipt confirmation · '+payments.disputed+' reported not received · '+payments.unverified+' unverified/legacy records': 'Settlement records could not be verified.'}</small></span>{jump('Payments','/payments?room='+encodeURIComponent(roomId)+'&paymentsScope=club')}</div>
   </div>}
   {state.requests&&state.requests.slice(0,5).map(r=><div className="pkr-smart-section" key={r.id}><div className="pkr-smart-records"><div><span><strong>{r.member_name} · {labels[r.kind]||r.kind}</strong><small>{r.status==='approved'?'Approved — still needs handling':'Pending approval'}{r.note?' · '+r.note:''}</small></span>{jump('Open game night',url+'?tab=night&game='+encodeURIComponent(r.game_id))}</div></div><div className="pkr-smart-actions">{(r.status==='pending'?['approved','declined'] as const:['resolved'] as const).map(status=><button type="button" key={status} className="pkr-smart-button" disabled={deciding||!!decision} onClick={()=>setDecision({request:r,status})}>{status==='approved'?'Approve request':status==='declined'?'Decline request':'Mark handled'}</button>)}</div></div>)}
   {decision&&<div className="pkr-smart-review"><p role="alert">Confirm {decision.status} for {decision.request.member_name}? This changes the request only, not money or chips.</p><div className="pkr-smart-actions"><button type="button" className="pkr-smart-primary" disabled={deciding} onClick={()=>void decide()}>Confirm request decision</button><button type="button" className="pkr-smart-button" disabled={deciding} onClick={()=>setDecision(null)}>Cancel</button></div></div>}
   {notice&&<p role="status">{notice}</p>}
   <p className="pkr-smart-muted">Counts use saved records, not predicted transactions. An unavailable source is never counted as zero. Request decisions do not record money. Use the guarded game and payment controls for transactions.</p>
  </>}
 </div>
}
