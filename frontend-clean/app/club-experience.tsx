'use client';
import {useEffect,useRef,useState} from 'react';
import {api,fmt,type Event,type ClubSharedExpense,type ClubLeagueSeason,type Game,type ClubCoordination,type ClubMealChoice,type ClubMeal,type ClubAnnouncement} from '@domain/api';
import {verifyAccess} from './verified-actions';
import {pollInput,seasonInput,verifyPolls,verifySeasons,verifySeasonResult,type DatePoll} from './club-planning-records';
import {activeClubs,checkedGames,personalLedger,checkedExpenses,expenseAmount,expenseShares,categories,labelDate,type Category} from './club-experience-records';
import {loadReport,total,type Report} from './report-records';
import {readApprovedClubSummaries,combinedClubBalances} from '@domain/cross-club-balances';
import {subscribeClubRefresh} from '@domain/club-refresh';
export type ExperienceView='clubs'|'polls'|'leagues'|'expenses'|'records'|'display'|'help'|'coordination';
type Scope={roomId:string;memberId:string;manager:boolean};
const err=(e:unknown)=>e instanceof Error?e.message:'Saved records could not be verified.';
const Role=(r:Event)=>r.role==='host'?'Host':r.role==='cohost'?'Co-host':'Player';
const same=(a:unknown,b:unknown)=>JSON.stringify(a)===JSON.stringify(b);
async function access(scope:Scope,manager=false){
 const r=await verifyAccess(scope.roomId,scope.memberId,manager?'manager':'member');
 if(!activeClubs([r]).length)throw Error('This club is not available to your current account.');
 return r;
}
type Review<T>={label:string;manager:boolean;work:(fresh:T)=>Promise<(saved:T)=>boolean>};
function useDesk<T>(scope:Scope,read:()=>Promise<T>){
 const [data,setData]=useState<T|null>(null),[busy,setBusy]=useState(true),[error,setError]=useState(''),[note,setNote]=useState(''),[review,setReview]=useState<Review<T>|null>(null);
 const live=useRef(false),lock=useRef(false);
 async function load(){await access(scope);const saved=await read();await access(scope);return saved}
 async function refresh(){if(lock.current)return;lock.current=true;setBusy(true);setError('');setNote('');setReview(null);try{const saved=await load();if(live.current)setData(saved)}catch(e){if(live.current){setData(null);setError(err(e))}}finally{lock.current=false;if(live.current)setBusy(false)}}
 useEffect(()=>{live.current=true;void refresh();return()=>{live.current=false}},[]);
 function prepare(label:string,manager:boolean,work:Review<T>['work']){if(lock.current||!data||review||manager&&!scope.manager)return;setError('');setNote('');setReview({label,manager,work})}
 async function confirm(){
  if(lock.current||!review||!data)return;lock.current=true;setBusy(true);setError('');setNote('');
  try{const fresh=await load();await access(scope,review.manager);if(!live.current)return;
   const check=await review.work(fresh);
   const after=await load();if(!check(after))throw Error('The saved change could not be verified.');
   if(live.current){setData(after);setNote('Saved record verified.');setReview(null)}
  }catch(e){if(live.current){setData(null);setReview(null);setError(err(e)+' Refresh before retrying; a submitted change may already have been applied.')}}finally{lock.current=false;if(live.current)setBusy(false)}
 }
 return {data,busy,error,note,review,blocked:busy||!!review||!data,refresh,prepare,confirm,cancel:()=>{if(!lock.current)setReview(null)},fail:(message:string)=>setError(message)};
}
type Desk<T>=ReturnType<typeof useDesk<T>>;
function Status<T>({d}:{d:Desk<T>}){return <>{d.error&&<p className="notice" role="alert">{d.error}</p>}{d.note&&<p className="notice" role="status">{d.note}</p>}{d.busy&&<p role="status">Checking saved club records…</p>}{d.review&&<section className="panel"><h3>Review change</h3><p>{d.review.label}</p><div className="actions"><button className="btn primary" disabled={d.busy} onClick={()=>void d.confirm()}>Confirm change</button><button className="btn" disabled={d.busy} onClick={d.cancel}>Cancel change</button></div></section>}<button className="btn link" disabled={d.busy||!!d.review} onClick={()=>void d.refresh()}>Refresh saved records</button></>}
function Field({label,value,set,disabled,type='text',maxLength}:{label:string;value:string;set:(v:string)=>void;disabled:boolean;type?:string;maxLength?:number}){return <label className="field"><span>{label}</span><input className="input" aria-label={label} type={type} value={value} maxLength={maxLength} disabled={disabled} onChange={e=>set(e.target.value)}/></label>}
const mealOptions=['standard','vegetarian','none',null] as const;
const mealLabel=(v:ClubMealChoice|null)=>v==='standard'?'Standard meal':v==='vegetarian'?'Vegetarian meal':v==='none'?'No meal':'No preference recorded';
function verifyCoordination(value:ClubCoordination,scope:Scope){
 const id=(s:unknown)=>typeof s==='string'&&s.length>0&&s.length<=128;
 const plain=(s:unknown,min:number,max:number)=>typeof s==='string'&&s.trim().length>=min&&s.length<=max&&!/[\u0000-\u001f<>]/.test(s);
 if(!value||value.event_id!==scope.roomId||value.member_id!==scope.memberId||typeof value.manager!=='boolean'||value.manager&&!scope.manager||!Array.isArray(value.announcements)||!Array.isArray(value.meals)||value.announcements.length>50||value.meals.length>50)throw Error('Club coordination records could not be verified.');
 if(value.announcements.some(a=>!a||!id(a.id)||a.event_id!==scope.roomId||!plain(a.title,3,80)||!plain(a.message,3,500)||!Number.isSafeInteger(a.created_at)||a.created_at<0)||new Set(value.announcements.map(a=>a.id)).size!==value.announcements.length)throw Error('Saved announcements could not be verified.');
 if(value.meals.some(g=>!g||!id(g.id)||g.event_id!==scope.roomId||!Number.isSafeInteger(g.scheduled_at)||g.scheduled_at<0||g.scheduled_at>253402300799||!mealOptions.includes(g.my_choice)||(g.location!==null&&typeof g.location!=='string')||(value.manager?(!g.counts||![g.counts.standard,g.counts.vegetarian,g.counts.none].every(n=>Number.isSafeInteger(n)&&n>=0)):g.counts!==undefined))||new Set(value.meals.map(g=>g.id)).size!==value.meals.length)throw Error('Saved catering records could not be verified.');
 return value;
}

function Coordination({scope}:{scope:Scope}){
 const d=useDesk(scope,async()=>verifyCoordination(await api.clubCoordination.read(scope.roomId),scope));
 const [title,setTitle]=useState(''),[body,setBody]=useState('');
 
 function publish(){
  const t=title.trim(),m=body.trim();
  if(t.length<3||t.length>80||m.length<3||m.length>500||/[\u0000-\u001f<>]/.test(t+m)){d.fail('Enter a plain-text title and message.');return}
  d.prepare('Publish "'+t+'" to approved club members?',true,async fresh=>{
   if(!fresh.manager||fresh.announcements.some(a=>a.title===t&&a.message===m))throw Error('Announcement already exists or host access changed.');
   const r=await api.clubCoordination.publish(scope.roomId,t,m);if(r.ok!==true||!r.id)throw Error('Announcement not acknowledged.');
   return after=>after.announcements.some(a=>a.id===r.id&&a.title===t&&a.message===m);
  });
 }
 function withdraw(a:ClubAnnouncement){
  d.prepare('Withdraw "'+a.title+'"?',true,async fresh=>{
   if(!fresh.manager||!fresh.announcements.some(x=>same(x,a)))throw Error('Announcement changed.');
   const r=await api.clubCoordination.withdraw(scope.roomId,a.id);if(!r.ok||r.id!==a.id)throw Error('Withdrawal not acknowledged.');
   return after=>!after.announcements.some(x=>x.id===a.id);
  });
 }
 function choose(g:ClubMeal,choice:ClubMealChoice|null){
  if(g.my_choice===choice)return;
  d.prepare('Save '+mealLabel(choice).toLowerCase()+' for '+labelDate(g.scheduled_at)+'?',false,async fresh=>{
   const row=fresh.meals.find(x=>x.id===g.id);if(!row||row.my_choice!==g.my_choice||row.scheduled_at!==g.scheduled_at)throw Error('Saved game or choice changed.');
   const r=await api.clubCoordination.meal(scope.roomId,g.id,choice,g.my_choice);if(r.ok!==true||r.game_id!==g.id||r.choice!==choice)throw Error('Meal choice not acknowledged.');
   return after=>after.meals.some(x=>x.id===g.id&&x.my_choice===choice);
  });
 }

 return <><p className="muted">Private club messages and optional meal planning. No RSVP, order, payment or gameplay change is made.</p><Status d={d}/>{d.data&&<><section className="panel"><h3>Club announcements</h3>{!d.data.announcements.length&&<p>No active announcements.</p>}{d.data.announcements.map(a=><section key={a.id} className="row"><div className="copy"><strong>{a.title}</strong><p style={{overflowWrap:'anywhere'}}>{a.message}</p></div>{scope.manager&&d.data?.manager&&<button className="btn" disabled={d.blocked} onClick={()=>withdraw(a)}>Withdraw</button>}</section>)}{scope.manager&&d.data.manager&&<><Field label="Announcement title" value={title} set={setTitle} disabled={d.blocked} maxLength={80}/><Field label="Announcement message" value={body} set={setBody} disabled={d.blocked} maxLength={500}/><button className="btn primary" disabled={d.blocked} onClick={publish}>Review announcement</button></>}</section><section className="panel"><h3>Game-night catering</h3><p>Hosts see aggregate counts, not other members' individual choices. This is not an allergy or safety confirmation; discuss dietary needs privately with your host.</p>{!d.data.meals.length&&<p>No upcoming sessions accepting meal preferences.</p>}{d.data.meals.map(g=><section key={g.id} className="panel"><h4>{labelDate(g.scheduled_at)} · {g.location||'Venue to be confirmed'}</h4><p>My preference: {mealLabel(g.my_choice)}</p>{g.counts&&<p>Club totals: {g.counts.standard} standard · {g.counts.vegetarian} vegetarian · {g.counts.none} no meal</p>}<div className="actions">{mealOptions.map(v=><button className="btn" key={v??'unset'} disabled={d.blocked||v===g.my_choice} onClick={()=>choose(g,v)}>{v===null?'Clear my choice':mealLabel(v)}</button>)}</div></section>)}</section></>}</>;
}
function Polls({scope}:{scope:Scope}){
 const d=useDesk(scope,async()=>verifyPolls(await api.club.polls(scope.roomId),scope.roomId));
 const [title,setTitle]=useState(''),[dates,setDates]=useState(['','']),[closes,setCloses]=useState('');
 const signature=(p:DatePoll)=>[p.id,p.event_id,p.title,p.options,p.closes_at,p.status,p.selected_index,p.my_vote];
 function change(p:DatePoll,action:'vote'|'close',choice:number|null){
  if(action==='vote'&&(choice===null||p.closes_at<=Date.now()/1000))return;
  d.prepare(action==='vote'?'Record your vote for '+labelDate(p.options[choice!])+'?':'Close '+p.title+(choice===null?' without selecting a date?':' and select '+labelDate(p.options[choice])+'? Scheduling remains separate.'),action==='close',async fresh=>{
   const q=fresh.find(x=>x.id===p.id);if(!q||q.status!=='open'||!same(signature(q),signature(p)))throw Error('Poll changed. Review the latest saved poll.');
   if(action==='vote'){
    if(choice===null||q.closes_at<=Date.now()/1000)throw Error('Voting has closed.');
    const a=await api.club.vote(scope.roomId,q.id,choice);if(a.ok!==true||a.option_index!==choice)throw Error('Vote not acknowledged.');
    return after=>after.some(x=>x.id===q.id&&x.my_vote===choice&&same(x.options,q.options));
   }
   const a=await api.club.closePoll(scope.roomId,q.id,choice);if(a.ok!==true||a.winning_date!==(choice===null?null:q.options[choice]))throw Error('Poll closure not acknowledged.');
   return after=>after.some(x=>x.id===q.id&&x.status==='closed'&&x.selected_index===choice&&same(x.options,q.options));
  })
 }
 function create(){
  try{const body=pollInput(title,dates.join('\n'),closes);d.prepare('Create '+body.title+' with '+body.options.map(labelDate).join('; ')+'. Voting closes '+labelDate(body.closes_at)+'.',true,async fresh=>{
   if(fresh.some(p=>p.status==='open'))throw Error('Close the current poll before creating another.');
   const again=pollInput(title,dates.join('\n'),closes);if(!same(body,again))throw Error('Poll draft changed.');
   const a=await api.club.createPoll(scope.roomId,body);if(a.ok!==true||!a.id)throw Error('Poll not acknowledged.');
   return after=>after.some(p=>p.id===a.id&&p.title===body.title&&p.closes_at===body.closes_at&&p.status==='open'&&same(p.options,body.options));
  })}catch(e){d.fail(err(e))}
 }
 return <><p className="muted">One date vote per approved member. All dates use Brisbane time. Selecting a date does not schedule a game.</p><Status d={d}/>{d.data?.map(p=><section className="panel" key={p.id}><header className="section-head"><div><h3>{p.title}</h3><p>Closes {labelDate(p.closes_at)}</p></div><span className="pill">{p.status==='closed'?'Closed':p.closes_at<=Date.now()/1000?'Voting ended':'Open'}</span></header>{p.options.map((v,i)=><div className="row" key={v}><div className="copy"><strong>{labelDate(v)}</strong><small>{p.counts[i]} vote(s){p.my_vote===i?' · Your vote':''}{p.selected_index===i?' · Selected':''}</small></div><div className="actions">{p.status==='open'&&p.closes_at>Date.now()/1000&&<button className="btn" disabled={d.blocked||p.my_vote===i} onClick={()=>change(p,'vote',i)}>Vote</button>}{scope.manager&&p.status==='open'&&<button className="btn link" disabled={d.blocked} onClick={()=>change(p,'close',i)}>Select & close</button>}</div></div>)}{scope.manager&&p.status==='open'&&<button className="btn" disabled={d.blocked} onClick={()=>change(p,'close',null)}>Close without selection</button>}</section>)}{d.data?.length===0&&<p className="empty">No saved date polls.</p>}{scope.manager&&d.data&&!d.data.some(p=>p.status==='open')&&<section className="panel"><h3>New date poll</h3><div className="form"><Field label="Poll title" value={title} set={setTitle} disabled={d.blocked} maxLength={100}/>{dates.map((v,i)=><Field key={i} label={'Proposed date '+(i+1)+' (Brisbane)'} type="datetime-local" value={v} set={x=>setDates(old=>old.map((a,j)=>j===i?x:a))} disabled={d.blocked}/>)}<div className="actions"><button className="btn" disabled={d.blocked||dates.length===5} onClick={()=>setDates(v=>[...v,''])}>Add date</button><button className="btn" disabled={d.blocked||dates.length===2} onClick={()=>setDates(v=>v.slice(0,-1))}>Remove last date</button></div><Field label="Voting deadline (Brisbane)" type="datetime-local" value={closes} set={setCloses} disabled={d.blocked}/><button className="btn primary" disabled={d.blocked} onClick={create}>Review date poll</button></div></section>}</>
}
function LeagueBoard({scope,season}:{scope:Scope;season:ClubLeagueSeason}){
 const d=useDesk(scope,async()=>{const r=verifySeasonResult(await api.club.seasonStandings(scope.roomId,season.id),scope.roomId,season.id);if(!same([r.season.id,r.season.event_id,r.season.name,r.season.starts_at,r.season.ends_at,r.season.points_first,r.season.points_second,r.season.points_third,r.season.points_other],[season.id,season.event_id,season.name,season.starts_at,season.ends_at,season.points_first,season.points_second,season.points_third,season.points_other]))throw Error('Saved season changed. Reopen the season.');return r});
 return <section className="panel"><h3>{season.name} standings</h3><Status d={d}/>{d.data&&<><p className="muted">{d.data.settled_games} saved sessions · {d.data.basis}</p>{d.data.standings.some(x=>x.identity_review_required)?<p className="notice">Player identity review is required before standings can be shown.</p>:d.data.standings.length?<div className="rows">{d.data.standings.map(x=><div className="row" key={x.user_id}><span className="copy"><strong>{x.display_name}</strong><small>{x.games_played} recorded sessions · {x.podiums} podiums</small></span><b>{x.points} pts</b></div>)}</div>:<p className="empty">No verified results in this season.</p>}</>}</section>
}
function Leagues({scope}:{scope:Scope}){
 const d=useDesk(scope,async()=>verifySeasons(await api.club.seasons(scope.roomId),scope.roomId));const [name,setName]=useState(''),[start,setStart]=useState(''),[end,setEnd]=useState(''),[points,setPoints]=useState('10,6,3,1'),[selected,setSelected]=useState('');
 const season=d.data?.find(x=>x.id===selected);
 function create(){try{const body=seasonInput(name,start,end,points);d.prepare('Create '+body.name+' from '+labelDate(body.starts_at)+' until '+labelDate(body.ends_at)+' (end exclusive), points '+Object.values(body.points).join(' / ')+'.',true,async fresh=>{
  if(fresh.some(s=>s.name===body.name&&s.starts_at===body.starts_at&&s.ends_at===body.ends_at))throw Error('This season already exists.');
  const a=await api.club.createSeason(scope.roomId,body);if(a.ok!==true||!a.id)throw Error('Season creation not acknowledged.');
  return after=>after.some(s=>s.id===a.id&&s.name===body.name&&s.starts_at===body.starts_at&&s.ends_at===body.ends_at&&same([s.points_first,s.points_second,s.points_third,s.points_other],Object.values(body.points)));
 })}catch(e){d.fail(err(e))}}
 return <><p className="muted">Points are calculated from saved results using the existing league rules, not a new financial record.</p><Status d={d}/>{d.data?.length===0&&<p className="empty">No saved league seasons.</p>}{d.data?.map(s=><button className="row" key={s.id} aria-pressed={selected===s.id} disabled={d.blocked} onClick={()=>setSelected(s.id)}><span className="copy"><strong>{s.name}</strong><small>{labelDate(s.starts_at)} – {labelDate(s.ends_at)}</small></span><span className="pill">{s.points_first}/{s.points_second}/{s.points_third}/{s.points_other}</span></button>)}{season&&<LeagueBoard key={JSON.stringify(season)} scope={scope} season={season}/>}{scope.manager&&d.data&&<section className="panel"><h3>New season</h3><div className="form"><Field label="Season name" value={name} set={setName} disabled={d.blocked} maxLength={80}/><Field label="Season start (Brisbane)" type="datetime-local" value={start} set={setStart} disabled={d.blocked}/><Field label="Season end (Brisbane)" type="datetime-local" value={end} set={setEnd} disabled={d.blocked}/><Field label="Points: first, second, third, other" value={points} set={setPoints} disabled={d.blocked} maxLength={30}/><button className="btn primary" disabled={d.blocked} onClick={create}>Review season</button></div></section>}</>
}
function Expenses({scope}:{scope:Scope}){
 const d=useDesk(scope,async()=>checkedExpenses(await api.clubExtras.expenseList(scope.roomId),scope.roomId));
 const [title,setTitle]=useState(''),[amount,setAmount]=useState(''),[category,setCategory]=useState<Category>('food'),[notes,setNotes]=useState(''),[payer,setPayer]=useState(''),[ids,setIds]=useState<string[]>([]);
 const name=(id:string)=>d.data?.members.find(m=>m.user_id===id)?.display_name||'Former or unavailable member';
 function create(){try{const body={title:title.trim(),category,amount_cents:expenseAmount(amount),notes:notes.trim()||undefined,paid_by_user_id:payer,member_ids:[...ids]};
  if(body.title.length<3||body.title.length>100||/[<>\x00-\x1f]/.test(body.title)||body.notes&&(body.notes.length<3||body.notes.length>240||/[<>\x00-\x1f]/.test(body.notes)))throw Error('Enter a description (3–100 characters) and optional notes (3–240 characters).');
  const shares=expenseShares(body.amount_cents,body.member_ids);if(!d.data?.members.some(m=>m.user_id===payer)||shares.some(x=>!d.data?.members.some(m=>m.user_id===x.user_id)))throw Error('Choose an approved payer and participants.');
  d.prepare(body.title+' · '+fmt(body.amount_cents)+' · paid by '+name(payer)+' · '+shares.map(x=>name(x.user_id)+': '+fmt(x.share_cents)).join('; ')+'. This records a proposal only.',true,async fresh=>{
   if(!fresh.members.some(m=>m.user_id===body.paid_by_user_id)||shares.some(x=>!fresh.members.some(m=>m.user_id===x.user_id)))throw Error('Club membership changed. Review participants.');
   const a=await api.clubExtras.propose(scope.roomId,body);if(a.ok!==true||!a.id)throw Error('Expense proposal not acknowledged.');
   return after=>after.expenses.some(e=>e.id===a.id&&e.title===body.title&&e.category===body.category&&e.notes===(body.notes??null)&&e.status==='proposed'&&e.amount_cents===body.amount_cents&&e.paid_by_user_id===body.paid_by_user_id&&e.game_id===null&&e.shares.length===shares.length&&shares.every(x=>e.shares.some(y=>x.user_id===y.user_id&&x.share_cents===y.share_cents)));
  })}catch(e){d.fail(err(e))}}
 function respond(e:ClubSharedExpense,action:'accepted'|'declined'|'cancel'){
  const mine=e.shares.find(x=>x.user_id===scope.memberId);
  d.prepare(action==='cancel'?'Cancel '+e.title+'? No poker records change.':(action==='accepted'?'Accept':'Decline')+' your '+fmt(mine?.share_cents??0)+' proposal for '+e.title+'? No funds move.',action==='cancel',async fresh=>{
   const old=fresh.expenses.find(x=>x.id===e.id);if(!old||old.status!=='proposed'||!same(old,e))throw Error('Expense proposal changed. Refresh.');
   if(action==='cancel'){const a=await api.clubExtras.cancel(scope.roomId,e.id);if(a.ok!==true)throw Error('Cancellation not acknowledged.');return after=>after.expenses.some(x=>x.id===e.id&&x.status==='cancelled')}
   if(!mine||mine.status!=='proposed')throw Error('This share is not awaiting your response.');
   const a=await api.clubExtras.respond(scope.roomId,e.id,action);if(a.ok!==true||a.status!==action)throw Error('Response not acknowledged.');
   return after=>after.expenses.some(x=>x.id===e.id&&x.amount_cents===e.amount_cents&&x.shares.some(y=>y.user_id===scope.memberId&&y.share_cents===mine.share_cents&&y.status===action));
  })
 }
 return <><p className="notice">Food, venue and supplies proposals are separate from game balances. Accepting a share does not transfer money or confirm a payment.</p><Status d={d}/>{d.data?.expenses.map(e=><section className="panel" key={e.id}><header className="section-head"><div><h3>{e.title}</h3><p>{e.category} · {name(e.paid_by_user_id)}</p></div><b>{fmt(e.amount_cents)}</b></header>{e.notes&&<p>{e.notes}</p>}<span className="pill">{e.status}</span>{e.shares.map(x=><div className="row" key={x.user_id}><span className="copy"><strong>{name(x.user_id)}{x.user_id===scope.memberId?' · You':''}</strong><small>{x.status}</small></span><b>{fmt(x.share_cents)}</b></div>)}{e.status==='proposed'&&<div className="actions">{e.shares.some(x=>x.user_id===scope.memberId&&x.status==='proposed')&&<><button className="btn" disabled={d.blocked} onClick={()=>respond(e,'accepted')}>Accept my share</button><button className="btn" disabled={d.blocked} onClick={()=>respond(e,'declined')}>Decline my share</button></>}{scope.manager&&<button className="btn link" disabled={d.blocked} onClick={()=>respond(e,'cancel')}>Cancel proposal</button>}</div>}</section>)}{d.data?.expenses.length===0&&<p className="empty">No saved shared expense proposals.</p>}{scope.manager&&d.data&&<section className="panel"><h3>New shared expense</h3><div className="form"><Field label="Expense description" value={title} set={setTitle} disabled={d.blocked} maxLength={100}/><label className="field"><span>Category</span><select className="input" aria-label="Expense category" value={category} disabled={d.blocked} onChange={e=>setCategory(e.target.value as Category)}>{categories.map(x=><option key={x}>{x}</option>)}</select></label><Field label="Total AUD" value={amount} set={setAmount} disabled={d.blocked} maxLength={9}/><Field label="Food order or venue notes (optional)" value={notes} set={setNotes} disabled={d.blocked} maxLength={240}/><label className="field"><span>Paid by</span><select className="input" aria-label="Paid by" value={payer} disabled={d.blocked} onChange={e=>setPayer(e.target.value)}><option value="">Choose approved member</option>{d.data.members.map(m=><option key={m.user_id} value={m.user_id}>{m.display_name}</option>)}</select></label><strong>Include these members</strong>{d.data.members.map(m=><label className="row" key={m.user_id}><span className="copy">{m.display_name}</span><input type="checkbox" aria-label={'Include '+m.display_name} checked={ids.includes(m.user_id)} disabled={d.blocked||ids.length===15&&!ids.includes(m.user_id)} onChange={e=>setIds(old=>e.target.checked?[...old,m.user_id]:old.filter(x=>x!==m.user_id))}/></label>)}<button className="btn primary" disabled={d.blocked} onClick={create}>Review expense proposal</button></div></section>}</>
}
type ClubSummary={room:Event;games:Game[]|null;ledger:ReturnType<typeof personalLedger>};
function MyClubs({memberId,open}:{memberId:string;open:(id:string,section:'Home'|'Payments')=>void}){
 const [rows,setRows]=useState<ClubSummary[]|null>(null),[error,setError]=useState(''),[refresh,setRefresh]=useState(0);
 useEffect(()=>{let alive=true;setRows(null);setError('');void(async()=>{
  const membership=async()=>{const [after,latest]=await Promise.all([api.auth.me(),api.events.list()]);if(after.id!==memberId)throw Error('Your current account changed.');return activeClubs(latest)};
  const result=await readApprovedClubSummaries<Event,ClubSummary>(membership,async room=>{
   await access({roomId:room.id,memberId,manager:false});const games=checkedGames(await api.games.list(room.id),room.id);
   let ledger=null;try{ledger=personalLedger(room.id,memberId,await api.events.history(room.id),games,await api.events.settlementLedger(room.id))}catch{}
   await access({roomId:room.id,memberId,manager:false});return {room,games:games.filter(g=>g.status==='scheduled'||g.status==='lobby'||g.status==='active').sort((a,b)=>a.scheduled_at-b.scheduled_at),ledger};
  },room=>({room,games:null,ledger:null}),()=>alive);
  if(alive)setRows(result);
 })().catch(e=>{if(alive){setRows(null);setError(err(e))}});return()=>{alive=false}},[memberId,refresh]);
 useEffect(()=>subscribeClubRefresh(()=>setRefresh(n=>n+1)),[memberId]);

 const combined=rows?combinedClubBalances(rows.map(r=>r.ledger?{...r.ledger,payable:r.ledger.owed,receivable:r.ledger.due}:null)):null;
 const complete=!!rows&&(rows.length===0||combined!==null),owed=rows?.length===0?0:combined?.payable??null,due=rows?.length===0?0:combined?.receivable??null,awaiting=rows?.length===0?0:combined?.awaiting??null;
 return <><p className="muted">Your approved clubs, recorded upcoming sessions and your own outstanding recorded balances. No cross-club netting or payment processing.</p><button className="btn link" onClick={()=>setRefresh(n=>n+1)}>Refresh my clubs</button>{error?<p className="notice" role="alert">{error}</p>:!rows?<p role="status">Checking your club memberships…</p>:<><div className="metrics"><div className="metric"><span className="metric-label">My clubs</span><span className="value">{rows.length}</span></div><div className="metric"><span className="metric-label">To pay</span><span className="value">{owed!==null&&Number.isSafeInteger(owed)?fmt(owed):'—'}</span></div><div className="metric"><span className="metric-label">To receive</span><span className="value">{due!==null&&Number.isSafeInteger(due)?fmt(due):'—'}</span></div><div className="metric"><span className="metric-label">Awaiting confirmation</span><span className="value">{awaiting!==null&&Number.isSafeInteger(awaiting)?fmt(awaiting):'—'}</span></div></div><p className="muted">To pay and To receive include reported non-receipt; reported-sent records appear only under Awaiting confirmation.</p>{!complete&&<p className="notice">Some payment evidence is unavailable. Combined totals are withheld.</p>}{rows.map(r=><section className="panel" key={r.room.id}><header className="section-head"><div><h3>{r.room.name}</h3><p>{Role(r.room)}</p></div></header><p>{r.games===null?'Game records unavailable':r.games.length?r.games.length+' scheduled or active sessions · '+labelDate(r.games[0].scheduled_at):'No current sessions'}</p><p>{r.ledger?'To pay '+fmt(r.ledger.owed)+' · To receive '+fmt(r.ledger.due)+' · Awaiting confirmation '+fmt(r.ledger.awaiting)+' · Reported not received '+r.ledger.disputedCount+' ('+fmt(r.ledger.disputed)+', included in due amounts)':'Recorded balance unavailable'}</p>{r.ledger&&<p className="muted">Reported sent, awaiting receipt: {fmt(r.ledger.confirmationPay)} · Incoming, awaiting your confirmation: {fmt(r.ledger.confirmationReceive)}</p>}<div className="actions"><button className="btn" onClick={()=>open(r.room.id,'Home')}>Open club</button><button className="btn link" onClick={()=>open(r.room.id,'Payments')}>Review my recorded payments</button></div></section>)}</>}</>
}
function MyRecords({scope}:{scope:Scope}){
 const d=useDesk(scope,async()=>loadReport(scope.roomId,scope.memberId));
 const [exportBusy,setExportBusy]=useState(false),[exportReview,setExportReview]=useState(false),[exportError,setExportError]=useState('');
 const live=useRef(false);useEffect(()=>{live.current=true;return()=>{live.current=false}},[]);
 const rows=d.data?.verified?d.data.rows.filter(r=>r.ownerId===scope.memberId):[];
 const month=(ts:number)=>new Date(ts*1000+36000000).toISOString().slice(0,7);
 const keys=[...new Set(rows.map(r=>month(r.game.scheduled_at)))].sort().reverse();
 const snapshot=(r:Report)=>r.rows.filter(x=>x.ownerId===scope.memberId).map(x=>[x.game.id,x.game.scheduled_at,x.net,x.buyin,x.cashout,x.historical]);
 async function download(){if(exportBusy||!d.data?.verified||!exportReview)return;setExportBusy(true);setExportError('');try{
  const fresh=await loadReport(scope.roomId,scope.memberId);if(!fresh.verified||!same(snapshot(fresh),snapshot(d.data)))throw Error('Saved records changed. Refresh before exporting.');
  if(!live.current)return;const records=fresh.rows.filter(r=>r.ownerId===scope.memberId),data=['Brisbane date,Recorded buy-ins AUD,Recorded cash-out AUD,Net result AUD,Historical import',...records.map(r=>[new Date(r.game.scheduled_at*1000+36000000).toISOString().slice(0,10),r.buyin===null?'':(r.buyin/100).toFixed(2),r.cashout===null?'':(r.cashout/100).toFixed(2),(r.net/100).toFixed(2),r.historical?'yes':'no'].join(','))].join('\r\n');
  const url=URL.createObjectURL(new Blob(['\uFEFF'+data],{type:'text/csv;charset=utf-8'}));const a=document.createElement('a');a.href=url;a.download='PKR-my-recorded-results.csv';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);setExportReview(false)
 }catch(e){if(live.current)setExportError(err(e))}finally{if(live.current)setExportBusy(false)}}
 return <><p className="muted">Monthly and annual summaries of your verified recorded results and attendance. Missing evidence is never treated as zero.</p><Status d={d}/>{d.data&&!d.data.verified?<p className="notice">{d.data.warnings.join(' ')} Totals withheld.</p>:d.data&&<><div className="metrics"><div className="metric"><span className="metric-label">Saved sessions</span><span className="value">{rows.length}</span></div><div className="metric"><span className="metric-label">Attendance</span><span className="value">{d.data.games.length?Math.round(rows.length/d.data.games.length*100)+'%':'—'}</span></div></div>{[...new Set(keys.map(k=>k.slice(0,4)))].map(y=>{const group=rows.filter(r=>month(r.game.scheduled_at).startsWith(y));const n=total(group,'net');return <section className="panel" key={y}><header className="section-head"><h3>{y} records</h3><b>{n===null?'—':fmt(n)}</b></header>{keys.filter(k=>k.startsWith(y)).map(k=>{const rs=rows.filter(r=>month(r.game.scheduled_at)===k),v=total(rs,'net');return <div className="row" key={k}><span className="copy"><strong>{k}</strong><small>{rs.length} sessions</small></span><b>{v===null?'—':fmt(v)}</b></div>})}</section>})}{!rows.length&&<p className="empty">No verified personal session records.</p>}{exportReview?<><p className="notice">This private CSV contains only your recorded amounts and dates. It omits names, account IDs and credentials.</p><div className="actions"><button className="btn primary" disabled={exportBusy||d.busy} onClick={()=>void download()}>Confirm personal CSV export</button><button className="btn" disabled={exportBusy} onClick={()=>setExportReview(false)}>Cancel export</button></div></>:<button className="btn" disabled={d.blocked||!rows.length} onClick={()=>setExportReview(true)}>Export my recorded results</button>}{exportError&&<p role="alert" className="notice">{exportError}</p>}</>}</>
}
function Companion({scope}:{scope:Scope}){
 const d=useDesk(scope,async()=>checkedGames(await api.games.list(scope.roomId),scope.roomId).filter(g=>g.status==='scheduled'||g.status==='lobby').sort((a,b)=>a.scheduled_at-b.scheduled_at));
 const [selected,setSelected]=useState('');const game=d.data?.find(g=>g.id===selected)||d.data?.[0];
 return <><p className="muted">Private read-only schedule display for a tablet or TV. No gameplay controls, financial amounts, player names, guest links or public access. Refresh to check the saved schedule.</p><Status d={d}/>{d.data&&<>{d.data.length>1&&<label className="field"><span>Session</span><select className="input" aria-label="Display session" value={game?.id||''} onChange={e=>setSelected(e.target.value)}>{d.data.map(g=><option key={g.id} value={g.id}>{labelDate(g.scheduled_at)}</option>)}</select></label>}<div className="companion-display"><span className="eyebrow">PKR · UPCOMING SESSION</span><h2>{game?'Game night':'No scheduled session'}</h2>{game&&<><p>{labelDate(game.scheduled_at)}</p><p>{game.location||'Venue to be confirmed'}</p><span className="pill">{game.status==='lobby'?'Lobby':'Scheduled'} · {Number.isSafeInteger(game.seats)?game.seats+' seats':'Capacity unavailable'}</span></>}</div></>}</>
}
function Help(){const [details,setDetails]=useState(''),[note,setNote]=useState('');return <><section className="panel"><h3>Getting started</h3><p>Create or join your private club using the existing account and invitation controls. Hosts schedule sessions; members respond to invitations. Check the selected club before editing records.</p><h3>Offline and account recovery</h3><p>Do not retry unconfirmed saves repeatedly. Reconnect and verify saved records. Finish any pending game work before signing out. Use the existing installation guide for device notifications and recovery.</p><div className="actions"><a className="btn" href="/install">Installation guide</a><a className="btn" href="/mobile-login?help=recover">Recovery guide</a><a className="btn" href="mailto:support@mypkr.app?subject=PKR%20support">Contact support</a></div></section><section className="panel"><h3>Privacy-safe support details</h3><p>Generate basic technical information to copy into a support request. No account names, club names, IDs, session credentials, financial data or automatic upload.</p><button className="btn" onClick={()=>{setDetails(['PKR workspace','Connection: '+(navigator.onLine?'online':'offline'),'Viewport: '+innerWidth+' × '+innerHeight,'Language: '+navigator.language,'Display: '+document.documentElement.dataset.theme,'Time: '+new Date().toISOString()].join('\n'));setNote('')}}>Prepare support details</button>{details&&<><textarea className="input" aria-label="Support details" value={details} readOnly rows={6}/><button className="btn" onClick={()=>{if(!navigator.clipboard){setNote('Select and copy the details manually.');return}void navigator.clipboard.writeText(details).then(()=>setNote('Copied. Review before sharing.')).catch(()=>setNote('Select and copy the details manually.'))}}>Copy support details</button></>}{note&&<p role="status">{note}</p>}</section></>}
const titles:Record<ExperienceView,string>={clubs:'My clubs & recorded balances',polls:'Game-night availability',leagues:'League seasons',expenses:'Game-night expenses',records:'My recorded statistics',display:'Companion schedule display',help:'Help & support',coordination:'Announcements & catering'};
export function ExperienceDialog({view,scope,openClub,onClose}:{view:ExperienceView;scope:Scope;openClub:(id:string,section:'Home'|'Payments')=>void;onClose:()=>void}){
 const dialog=useRef<HTMLDialogElement>(null);
 useEffect(()=>{const d=dialog.current;d?.showModal();return()=>{if(d?.open)d.close()}},[]);
 return <dialog ref={dialog} className={'dialog experience-dialog'+(view==='display'?' experience-display':'')} aria-labelledby="experience-title" onCancel={e=>{e.preventDefault();onClose()}}><header className="dialog-head"><div><h2 id="experience-title">{titles[view]}</h2><p className="muted">Private club tools</p></div><button type="button" className="icon-btn" aria-label="Close club tools" onClick={onClose}>×</button></header><div className="dialog-body">{view==='clubs'?<MyClubs memberId={scope.memberId} open={openClub}/>:view==='polls'?<Polls scope={scope}/>:view==='leagues'?<Leagues scope={scope}/>:view==='expenses'?<Expenses scope={scope}/>:view==='records'?<MyRecords scope={scope}/>:view==='display'?<Companion scope={scope}/>:view==='coordination'?<Coordination scope={scope}/>:<Help/>}</div></dialog>
}
export function ExperienceLinks({views,open}:{views:ExperienceView[];open:(v:ExperienceView)=>void}){return <section className="panel club-experience-links"><header className="section-head"><div><h2>Club tools</h2><p>Planning, personal records and support</p></div></header><div className="tool-grid">{views.map(v=><button className="tool" key={v} type="button" onClick={()=>open(v)}><strong>{titles[v]}</strong><small>{v==='clubs'?'Your approved memberships':v==='polls'?'Vote before scheduling':v==='leagues'?'Saved season standings':v==='expenses'?'Food and venue proposals':v==='records'?'Monthly and annual records':v==='display'?'Read-only session information':v==='coordination'?'Private updates and meal choices':'Guides and diagnostics'}</small></button>)}</div></section>}
