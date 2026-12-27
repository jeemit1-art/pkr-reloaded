'use client';
import {useCallback,useEffect,useRef,useState} from 'react';
import Script from 'next/script';
import RecordMetric from '@/components/RecordMetric';
import PkrGlyph from '@/components/PkrGlyph';
import NotificationCentre from '@/components/NotificationCentre';
import {api,getToken,fmt,fmtSign,fmtDate,type GameDetail,type EventMember,type RoomPlayerProfile} from '@/lib/api';
import {avatarSource,cents,issuedChips,sameSavedSeat,seatAmounts,seatRails,verifyLiveSnapshot,type LiveSeat,type SavedLive} from '@/lib/member-live-table';


type Detail=GameDetail&{name?:string;starting_chips?:number;chip_value?:number;bank_size?:number;hand_tracking?:number;current_hand_no?:number;format?:string};
type Hand={id:string;hand_no:number;voided?:number};
type ChipRow={chips:number|null;source:string;reason?:string;cashValue?:number|null};
type Ledger={compute:(game:unknown,players:unknown,hands:unknown)=>Record<string,ChipRow>};
type Info={game:Detail;members:Pick<EventMember,'id'|'name'|'avatar_url'>[];profiles:Pick<RoomPlayerProfile,'profile_key'|'screen_name'|'avatar_data'|'avatar_emoji'>[];hands:Hand[]|null;asOf:number};
type View='auto'|'full'|'compact';
const emptyInfo:Info|null=null;
const money=(n:number|null)=>n===null?'Not verified':fmt(n);
function portraitName(name:string){return name.trim().split(/\s+/).map(w=>w[0]||'').join('').slice(0,2).toUpperCase()||'?'}
function Avatar({name,photo,fallback,identity}:{name:string;photo:string;fallback?:string;identity:string}){
 const [broken,setBroken]=useState('');
 let hash=0;for(const c of identity)hash=(hash*31+c.charCodeAt(0))|0;
 return <span className="pkr-member-seat-avatar" data-tone={Math.abs(hash%6)} aria-hidden="true">
  {photo&&photo!==broken?<img src={photo} alt="" referrerPolicy="no-referrer" onError={()=>setBroken(photo)}/>:fallback||portraitName(name)}
 </span>;
}
function profileFor(p:LiveSeat,info:Info|null){
 const matched=info?.game.players.filter(x=>x.seat_number===p.seat_number&&x.display_name===p.display_name)||[];
 const member=matched.length===1?info?.members.find(x=>x.id===matched[0].user_id):undefined;
 const profile=(member?info?.profiles.find(x=>x.profile_key==='member:'+member.id):undefined)||
  (!member?info?.profiles.find(x=>x.profile_key==='history:'+p.display_name.trim().toLowerCase()):undefined);
 return {name:profile?.screen_name||p.display_name,photo:avatarSource(profile?.avatar_data||(profile?.avatar_emoji?'':member?.avatar_url)),emoji:profile?.avatar_emoji||undefined,identity:member?.id||p.display_name};
}
function chipRows(info:Info|null,live:SavedLive,ledger:Ledger|null){
 if(!info||!ledger||!info.game.hand_tracking||!info.hands||info.game.status!==live.game.status)return {};
 const bank=cents(info.game.buy_in)?info.game.buy_in:live.buyInAmt;
 if(!cents(bank)||bank===0||!cents(info.game.starting_chips)||info.game.starting_chips===0)return {};
 // Use the host's read-only calculator with exactly reconstructed standard
 // buy-ins only. Mixed or unverified bank values never fabricate chip counts.
 const seats:Record<string,{name:string;transactions:{type:string;amount:number}[]}>={};
 for(const p of live.players){
  if(p.seat_number===null||!info.game.players.some(q=>sameSavedSeat(p,q)))continue;
  const standard=issuedChips(p,info.game.starting_chips,bank)!==null;
  seats['seat'+p.seat_number]={name:p.display_name,transactions:standard&&p.buy_ins<=1000?Array.from({length:p.buy_ins},()=>({type:'buyin',amount:bank/100})):[]};
 }
 try{return ledger.compute({starting_chips:info.game.starting_chips,chip_value:info.game.chip_value,bank_size:bank/100,hand_tracking:1},seats,info.hands)}catch{return {}}
}
function MemberSeat({number,player,info,bank,stack}:{number:number;player?:LiveSeat;info:Info|null;bank?:number;stack?:ChipRow}){
 if(!player)return <article className="pkr-member-seat empty" data-seat={number} aria-label={'Seat '+number+', empty'}><span className="pkr-member-seat-number">{number}</span><span className="pkr-member-empty-mark" aria-hidden="true"><PkrGlyph name="account" size={22}/></span><span>Empty seat</span></article>;
 const p=player,meta=profileFor(p,info),v=seatAmounts(p,bank);
 const source=stack?.source;
 const tracked=source==='tracked'||source==='verified';
 const amountTone=v.cashed?(v.net===null?'neutral':v.net>0?'profit':v.net<0?'loss':'neutral'):v.status==='inplay'?'invested':'neutral';
 const chips=tracked&&cents(stack?.chips)?stack.chips:null;
 const issued=!info?.game.hand_tracking&&!v.cashed?issuedChips(p,info?.game.starting_chips,bank):null;
 return <article className={'pkr-member-seat '+v.status+' '+amountTone} data-seat={number} data-status={v.status}
  aria-label={'Seat '+number+', '+meta.name+', '+(v.cashed?'cashed out':v.status==='inplay'?'in play':'seated')}>
   <span className="pkr-member-seat-number">{number}</span>
   <Avatar name={meta.name} photo={meta.photo} fallback={meta.emoji} identity={meta.identity}/>
   <div className="pkr-member-seat-record">
    <strong className="pkr-member-seat-name">{meta.name}</strong>
    <small className="pkr-member-seat-bank">{p.buy_ins} {p.buy_ins===1?'buy-in':'buy-ins'} · {money(v.invested)}</small>
    {v.cashed?<strong className="pkr-member-seat-amount"><span>Net</span> {v.net===null?'Not verified':fmtSign(v.net)}</strong>:<strong className="pkr-member-seat-amount"><span>{v.status==='inplay'?'IN':'Seated'}</span> {v.status==='inplay'?money(v.invested):''}</strong>}
    <span className="pkr-member-seat-state">{v.cashed?'Cashed out':v.status==='inplay'?'In play':'Waiting'}</span>
    {chips!==null&&!v.cashed?<small className="pkr-member-seat-stack">{chips.toLocaleString('en-AU')} chips · recorded</small>:issued!==null?<small className="pkr-member-seat-stack">{issued.toLocaleString('en-AU')} chips issued</small>:info?.game.hand_tracking&&v.status==='inplay'?<small className="pkr-member-seat-stack">Chips not verified</small>:null}
   </div>
 </article>;
}

export default function MemberLiveTable({token}:{token:string}){
 const [section,setSection]=useState<'table'|'players'|'activity'|'devices'>('table');
 const [data,setData]=useState<SavedLive|null>(null),[info,setInfo]=useState<Info|null>(emptyInfo),[status,setStatus]=useState<'loading'|'ok'|'retrying'|'unavailable'|'denied'>('loading'),[last,setLast]=useState(0),[view,setView]=useState<View>('auto'),[ledger,setLedger]=useState<Ledger|null>(null),[now,setNow]=useState(Date.now());
 const refreshRef=useRef<()=>void>(()=>{});
 const readLedger=useCallback(()=>{const l=(window as Window&{pkrSeatStackLedger?:Ledger}).pkrSeatStackLedger;if(l)setLedger(l)},[]);
 useEffect(()=>{
  let alive=true,flight=false,timer:ReturnType<typeof setTimeout>|undefined,failures=0,stop=false,lastInfo=0,signature='',controller:AbortController|null=null;
  let currentInfo:Info|null=null;
  async function enrich(d:SavedLive){
   if(!getToken())return;
   const next=d.players.map(p=>String(p.seat_number)+':'+p.display_name).join('|');
   if(next===signature&&Date.now()-lastInfo<30000&&currentInfo?.game.status===d.game.status)return;
   lastInfo=Date.now();signature=next;
   try{
    const game=await api.games.get(d.game.id) as Detail;
    if(!alive||game.id!==d.game.id||game.event_id!==d.game.event_id)return;
    const reloadProfiles=!currentInfo||currentInfo.game.event_id!==game.event_id||next!==currentInfo.game.players.map(p=>String(p.seat_number)+':'+p.display_name).join('|')||Date.now()-currentInfo.asOf>=120000;
    const roomData=reloadProfiles?await Promise.allSettled([api.events.get(game.event_id),api.events.profiles(game.event_id)]):null;
    if(!alive)return;
    const room=roomData?.[0],profile=roomData?.[1];
    const members=room?.status==='fulfilled'?room.value.members.map(({id,name,avatar_url})=>({id,name,avatar_url})):currentInfo?.members||[];
    const profiles=profile?.status==='fulfilled'?profile.value.profiles.map(({profile_key,screen_name,avatar_data,avatar_emoji})=>({profile_key,screen_name,avatar_data,avatar_emoji})):currentInfo?.profiles||[];
    // Optional, authorised hand-history GET. Use the existing host ledger,
    // not a speculative chip count. Limit frequency and never block the table.
    const hands=game.hand_tracking?await api.games.hands(game.id).catch(()=>null):null;
    if(!alive)return;
    currentInfo={game,members,profiles,hands,asOf:Date.now()};setInfo(currentInfo);
   }catch{/* The live monetary snapshot remains independent of optional profile/hand data. */}
  }
  function schedule(){
   if(!alive||stop)return;
   if(timer)clearTimeout(timer);
   timer=setTimeout(()=>void load(),document.visibilityState==='visible'?Math.min(45000,5000*Math.max(1,failures)):30000);
  }
  async function load(force=false){
   if(!alive||flight||stop&&!force)return;
   if(!force&&document.visibilityState!=='visible'){schedule();return;}
   if(timer)clearTimeout(timer);
   flight=true;controller=new AbortController();
   const timeout=setTimeout(()=>controller?.abort(),15000);
   try{
    const d=verifyLiveSnapshot(await api.games.live(token,{signal:controller.signal}));
    if(!alive)return;
    setData(d);setLast(Date.now());setNow(Date.now());setStatus('ok');failures=0;
    stop=d.game.status==='settled'||d.game.status==='cancelled';
    // Optional context is fetched separately and only from member-authorised APIs.
    void enrich(d);
   }catch(e){
    if(!alive)return;
    failures++;
    const message=e instanceof Error?e.message:'';
    if(/group membership required|forbidden|not found|session expired/i.test(message)){
     setData(null);setInfo(null);currentInfo=null;setStatus('denied');stop=true;
    }else setStatus(failures>=3?'unavailable':'retrying');
   }finally{clearTimeout(timeout);controller=null;flight=false;schedule();}
  }
  const resume=()=>{if(document.visibilityState==='visible'&&!stop)void load()};
  refreshRef.current=()=>{stop=false;lastInfo=0;void load(true)};
  void load(true);window.addEventListener('focus',resume);document.addEventListener('visibilitychange',resume);
  return()=>{alive=false;controller?.abort();if(timer)clearTimeout(timer);window.removeEventListener('focus',resume);document.removeEventListener('visibilitychange',resume);refreshRef.current=()=>{}};
 },[token]);
 useEffect(()=>{const t=setInterval(()=>{if(document.visibilityState==='visible')setNow(Date.now())},1000);return()=>clearInterval(t)},[]);
 const good=status==='ok',age=last?Math.max(0,Math.floor((now-last)/1000)):0;
 const back=()=>{window.location.assign('/dashboard')};
 if(!data)return <main className="pkr-member-live pkr-member-live-empty v5-owned-member-live" data-pkr-v5-owned="member-live" data-testid="pkr-member-live"><img src="/brand/pkr-powerplay-logo.svg" alt="PKR Power Play"/><h1>{status==='denied'?'Table unavailable':status==='loading'?'Opening live table':'Connecting to the table'}</h1><p role="status">{status==='denied'?'Check your private club access or ask your host for the current game link.':status==='loading'?'Loading the saved game records…':'The live records could not be loaded. No balances have been changed.'}</p><button type="button" onClick={()=>refreshRef.current()}>Refresh table</button><button type="button" onClick={back}>Back to club</button></main>;
 const g=data.game,settled=g.status==='settled',rails=seatRails(g.seats),seated=data.players.filter(p=>p.seat_number!==null);
 const active=seated.filter(p=>seatAmounts(p,data.buyInAmt).status==='inplay').length;
 const bankCents=cents(data.buyInAmt)?data.buyInAmt:info?.game.buy_in;
 const name=info?.game.name||g.name||data.event.name;
 const resultToken=info?.game.status==='settled'?info.game.results_token:g.results_token;
 const stackRows=chipRows(info,data,ledger);
 const seat=(n:number)=><MemberSeat key={n} number={n} player={seated.find(p=>p.seat_number===n)} info={info} bank={bankCents} stack={stackRows['seat'+n]}/>;
 return <main className="pkr-member-live v5-owned-member-live" data-pkr-v5-owned="member-live" data-testid="pkr-member-live" data-table-view={view}>
  <Script src="/seat-stack-ledger.js" strategy="afterInteractive" onReady={readLedger}/>
  <button type="button" className="v5-back" aria-label="Back to club" onClick={back}>‹ Back to club</button>
  <header className="pkr-member-live-top v5-title"><div className="pkr-member-game-title"><span className="eyebrow">PRIVATE TABLE · SAVED GAME</span><h1>{name}</h1><p>{info?.game.format||'Poker'} · {active} active players · {g.status}</p></div><div className="head-actions"><NotificationCentre placement="inline"/><button type="button" className="btn" onClick={()=>setSection('devices')}><PkrGlyph name="settings" size={17}/> Devices</button></div></header>
  <div className="pkr-member-live-toolbar v5-status-strip"><span className={'pkr-member-connection '+(good?'connected':'stale')} role="status"><i/>{settled?'Game settled':g.status==='cancelled'?'Cancelled':good?'Live · '+age+'s ago':status==='unavailable'?'Connection lost · last saved view':'Reconnecting · last saved view'}</span><button type="button" className="btn" aria-label="Refresh live table" onClick={()=>refreshRef.current()}><PkrGlyph name="refresh" size={16}/> Refresh</button></div>
  <nav className="live-tabs" aria-label="Live table sections">{(['table','players','activity','devices'] as const).map(v=><button type="button" key={v} aria-current={section===v?'page':undefined} onClick={()=>setSection(v)}>{v.charAt(0).toUpperCase()+v.slice(1)}</button>)}</nav>
  {!good&&<p className="pkr-member-stale" role="status">Showing the last confirmed game records. Refresh to check current amounts.</p>}
  {section==='table'&&<div className="v5-live-grid">
   <section className="v5-live-board" aria-label={g.seats+'-seat live poker table'}>
    <div className="v5-board-head"><span className="live">{g.status==='active'?'Live':g.status}</span><span>{Number.isSafeInteger(info?.game.current_hand_no)?'HAND '+info?.game.current_hand_no:'HAND NOT VERIFIED'}</span></div>
    <div className="pkr-member-table-stage">
     <div className="pkr-member-table-north">{seat(rails.north)}</div>
     <div className="pkr-member-table-west">{rails.west.map(seat)}</div>
     <div id="liveTableFelt" className="pkr-member-felt v5-felt"><div className="felt-ring"/><div className="pkr-member-felt-content felt-copy"><PkrGlyph name="spade" size={35}/><span>TABLE BANK</span><strong>{fmt(data.bank)}</strong><small>Recorded balance</small></div></div>
     <div className="pkr-member-table-east">{rails.east.map(seat)}</div>
     <div className="pkr-member-table-south">{seat(rails.south)}</div>
    </div>
    <div className="v5-board-footer"><span><PkrGlyph name="users" size={16}/> {seated.length}/{g.seats} seated</span><span><PkrGlyph name="shield-check" size={16}/> {good?'Last confirmed records':'Connection needs review'}</span></div>
   </section>
   <aside className="v5-live-side">
    <section className="v5-panel pkr-member-bank" aria-label="Saved game bank"><header><h2>Bank reconciliation</h2><p>Recorded amounts, not a payment instruction</p></header>
     <div className="v5-bank"><span>Expected bank</span><strong>{fmt(data.bank)}</strong></div>
     {([{l:'Total buy-ins',v:data.totalIn,m:'buyins',tone:'in'},{l:'Total cash-outs',v:data.totalOut,m:'cashouts',tone:'out'},{l:'Bank remaining',v:data.bank,m:'bank',tone:'bank'}] as const).map(x=><RecordMetric bare key={x.m} className={'pkr-member-bank-metric '+x.tone} request={{kind:'live-money',title:x.l,publicToken:token,measure:x.m}}><span>{x.l}</span><strong>{fmt(x.v)}</strong><PkrGlyph name="chevron-right" size={15}/></RecordMetric>)}
    </section>
    <section className="v5-panel"><h2>Table display</h2><p>Read-only view. The host controls the game.</p><div className="pkr-member-view-controls" role="group" aria-label="Table layout">{(['auto','full','compact'] as const).map(v=><button type="button" key={v} aria-pressed={view===v} onClick={()=>setView(v)}>{v.charAt(0).toUpperCase()+v.slice(1)}</button>)}</div></section>
   </aside>
  </div>}
  {section==='players'&&<section aria-label="Seated players"><header className="section-heading"><h2>Seated players</h2><p>{seated.length} records</p></header><div className="v5-player-list">{seated.slice().sort((a,b)=>(a.seat_number||0)-(b.seat_number||0)).map(p=>seat(p.seat_number!))}{!seated.length&&<p>No saved seats.</p>}</div></section>}
  {section==='activity'&&<section aria-label="Game activity"><header className="section-heading"><h2>Game activity</h2><p>Authorised saved hand history</p></header>{!info?.hands?<p>Hand history is not available in this view.</p>:info.hands.length?<div className="v5-log">{info.hands.map(h=><div className="v5-log-row" key={h.id}><span className="v5-log-icon"><PkrGlyph name="cards" size={19}/></span><strong>Hand {h.hand_no}</strong><small>{h.voided?'Voided saved hand':'Saved hand record'}</small></div>)}</div>:<p>No saved hands are available.</p>}</section>}
  {section==='devices'&&<section className="v5-panel" aria-label="Devices and recovery"><h2>Devices &amp; recovery</h2><p>Read-only connection information for this device</p><div className="v5-kv"><span>Connection</span><strong>{good?'Connected':'Review required'}</strong><span>Last confirmed update</span><strong>{last?new Date(last).toLocaleTimeString('en-AU',{hour:'numeric',minute:'2-digit',second:'2-digit'}):'Not verified'}</strong><span>Host device</span><strong>Not disclosed in player view</strong></div><button type="button" className="btn" onClick={()=>refreshRef.current()}>Refresh table</button><p>Only an authorised host can manage device handover and recovery.</p></section>}
  {info?.game.hand_tracking===1&&<p className="pkr-member-explainer">Chip figures use saved hand records when they reconcile. Last chip check {new Date(info.asOf).toLocaleTimeString('en-AU',{hour:'numeric',minute:'2-digit',second:'2-digit'})}. Ask the host to confirm physical stacks if unverified.</p>}
  {data.players.some(p=>p.seat_number===null)&&<section className="pkr-member-unseated"><h2>Unseated records</h2>{data.players.filter(p=>p.seat_number===null).map((p,i)=><div key={i}><span>{p.display_name}</span><strong>{money(seatAmounts(p,bankCents).invested)} in</strong></div>)}</section>}
  <footer className="pkr-member-live-footer"><span>{fmtDate(g.scheduled_at)}{g.location?' · '+g.location:''}</span><div><a href="/dashboard">Club home</a>{settled&&resultToken?<a href={'/games/results/'+encodeURIComponent(resultToken)}>View results</a>:settled?<a href={'/games/'+encodeURIComponent(g.id)}>View saved game</a>:null}</div></footer>
 </main>;
}
