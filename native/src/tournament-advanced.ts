// Optional, separately recorded tournament preparation and side awards.
// Identical Worker, web and native copies. No canonical game, hand or payment mutation.
export const pools=['bounty','last_longer','high_hand'] as const;
export type Pool=typeof pools[number];
export const routingModes=['peer','host_net','host_gross'] as const;
export type Routing=typeof routingModes[number];
export type Settings={action_seconds:number;bounty_cents:number;last_longer_cents:number;high_hand_cents:number;routing:Routing};
export type Entry={pool:Pool;player_id:string};
export type BountyDecision={player_id:string;winner_id:string;evidence:string};
export type HighHandDecision={winner_id:string|null;evidence:string};
export type Decision={bounties:BountyDecision[];high_hand:HighHandDecision|null};
export type Snapshot={settings:Settings;entries:Entry[];decision:Decision|null;settlement_ref:string|null};
export type Player={id:string;name:string;seat:number|null;buy_ins:number;place:number|null;eliminated:boolean};
export type Clock={revision:number;player_id:string|null;deadline_ms:number|null};
export type View={event_id:string;game_id:string;member_id:string;host_id:string;game_status:string;tournament_status:string;revision:number;snapshot:Snapshot;players:Player[];clock:Clock;server_now_ms:number;results_verified:boolean;settlement_ref:string|null};
export type Command={kind:'settings';settings:Settings}|{kind:'enrolment';pool:Pool;player_id:string;enrolled:boolean}|{kind:'finalise';decision:Decision};
export type ClockCommand={kind:'start';player_id:string}|{kind:'clear'};
export type Award={pool:Pool;source_player_id:string|null;player_id:string;amount:number;evidence:string};
export type Transfer={from:string;to:string;amount:number};
export const emptySettings=():Settings=>({action_seconds:0,bounty_cents:0,last_longer_cents:0,high_hand_cents:0,routing:'peer'});
export const emptySnapshot=():Snapshot=>({settings:emptySettings(),entries:[],decision:null,settlement_ref:null});
export const emptyClock=():Clock=>({revision:0,player_id:null,deadline_ms:null});
const int=(x:unknown,min:number,max:number):x is number=>typeof x==='number'&&Number.isSafeInteger(x)&&x>=min&&x<=max;
const id=(x:unknown):x is string=>typeof x==='string'&&x.length>0&&x.length<=256&&!/[\u0000-\u001f]/.test(x);
const hash=(x:unknown):x is string=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const obj=(x:unknown):x is Record<string,unknown>=>!!x&&typeof x==='object'&&!Array.isArray(x);
const keys=(x:unknown,k:string)=>obj(x)&&Object.keys(x).sort().join(',')===k;
const hasPool=(x:unknown):x is Pool=>typeof x==='string'&&(pools as readonly string[]).includes(x);
const evidence=(x:unknown):x is string=>typeof x==='string'&&x===x.trim()&&x.length>=3&&x.length<=120&&!/[\u0000-\u001f<>]/.test(x);
const reject=(message:string):never=>{throw Error(message)};
export const labelPool=(p:Pool)=>p==='bounty'?'Bounty pool':p==='last_longer'?'Last longer':'High hand';
export const poolAmount=(s:Settings,p:Pool)=>p==='bounty'?s.bounty_cents:p==='last_longer'?s.last_longer_cents:s.high_hand_cents;
export const labelRouting=(r:Routing)=>r==='peer'?'Peer-to-peer net':r==='host_net'?'Host net clearing':'Host gross collection / awards';
export const centsText=(c:number)=>(c/100).toFixed(2);
export function readCents(text:string){const t=text.trim();if(!/^\d{1,6}(?:\.\d{1,2})?$/.test(t))return reject('Enter a non-negative AUD amount with up to two decimals.');const [a,b='']=t.split('.'),n=Number(a)*100+Number(b.padEnd(2,'0'));if(!int(n,0,10000000))return reject('Amount exceeds the supported limit.');return n}
export function settingsOf(x:unknown):Settings{
 if(!keys(x,'action_seconds,bounty_cents,high_hand_cents,last_longer_cents,routing'))return reject('Invalid advanced settings.');
 const s=x as Settings;
 if(!int(s.action_seconds,0,180)||s.action_seconds!==0&&s.action_seconds<5||!int(s.bounty_cents,0,10000000)||!int(s.last_longer_cents,0,10000000)||!int(s.high_hand_cents,0,10000000)||!(routingModes as readonly string[]).includes(s.routing))return reject('Choose a 5–180 second clock (or off) and valid side-pool amounts.');
 return {...s};
}
export function decisionOf(x:unknown):Decision{
 if(!keys(x,'bounties,high_hand'))return reject('Invalid side-award review.');
 const d=x as Decision;
 if(!Array.isArray(d.bounties)||d.bounties.length>15||d.bounties.some(b=>!keys(b,'evidence,player_id,winner_id')||!id(b.player_id)||!id(b.winner_id)||!evidence(b.evidence))||new Set(d.bounties.map(b=>b.player_id)).size!==d.bounties.length)return reject('Choose one documented outcome per bounty participant.');
 const h=d.high_hand;
 if(h!==null&&(!keys(h,'evidence,winner_id')||h.winner_id!==null&&!id(h.winner_id)||!evidence(h.evidence)))return reject('Review the high-hand award or refund evidence.');
 return {bounties:d.bounties.map(b=>({...b})),high_hand:h?{...h}:null};
}
export function snapshotOf(x:unknown):Snapshot{
 if(!keys(x,'decision,entries,settings,settlement_ref'))return reject('Saved side-pool record is invalid.');
 const v=x as Snapshot,s=settingsOf(v.settings);
 if(!Array.isArray(v.entries)||v.entries.length>45||v.entries.some(e=>!keys(e,'player_id,pool')||!id(e.player_id)||!hasPool(e.pool)||poolAmount(s,e.pool)===0)||new Set(v.entries.map(e=>e.pool+'\u0000'+e.player_id)).size!==v.entries.length||pools.some(p=>v.entries.filter(e=>e.pool===p).length>15))return reject('Saved opt-in records are invalid.');
 if(v.decision===null?v.settlement_ref!==null:!hash(v.settlement_ref))return reject('Finalised awards must identify the exact saved main settlement.');
 return {settings:s,entries:v.entries.map(e=>({...e})),decision:v.decision===null?null:decisionOf(v.decision),settlement_ref:v.settlement_ref};
}
export function clockOf(x:unknown):Clock{
 if(!keys(x,'deadline_ms,player_id,revision'))return reject('Saved action clock is invalid.');
 const v=x as Clock;
 if(!int(v.revision,0,Number.MAX_SAFE_INTEGER)||v.player_id!==null&&!id(v.player_id)||v.deadline_ms!==null&&!int(v.deadline_ms,1,Number.MAX_SAFE_INTEGER)||(v.player_id===null)!==(v.deadline_ms===null)||v.revision===0&&v.player_id!==null)return reject('Saved action clock is invalid.');
 return {...v};
}
export function viewOf(x:unknown,event:string,game:string,member:string):View{
 if(!obj(x))return reject('Advanced tournament records unavailable.');
 const v=x as View;
 if(v.event_id!==event||v.game_id!==game||v.member_id!==member||!id(v.host_id)||!['scheduled','lobby','active','completed','settled'].includes(v.game_status)||!id(v.tournament_status)||!int(v.revision,0,128)||!int(v.server_now_ms,1,Number.MAX_SAFE_INTEGER)||typeof v.results_verified!=='boolean'||(v.results_verified?!hash(v.settlement_ref):v.settlement_ref!==null)||!Array.isArray(v.players)||v.players.length>100||v.players.some(p=>!p||!id(p.id)||!id(p.name)||p.seat!==null&&!int(p.seat,1,15)||!int(p.buy_ins,0,1000000)||p.place!==null&&!int(p.place,1,15)||typeof p.eliminated!=='boolean')||new Set(v.players.map(p=>p.id)).size!==v.players.length)return reject('Advanced tournament identity or roster could not be verified.');
 const snapshot=snapshotOf(v.snapshot),clock=clockOf(v.clock);
 if(v.revision===0&&(snapshot.entries.length||snapshot.decision||JSON.stringify(snapshot.settings)!==JSON.stringify(emptySettings())))return reject('Unexpected initial advanced record.');
 if(snapshot.decision){if(!v.results_verified||snapshot.settlement_ref!==v.settlement_ref)return reject('The main settlement changed after side awards were finalised. Prior awards are held for independent correction.');awardReview(snapshot,v.players);}
 return {...v,snapshot,clock};
}
export function commandOf(x:unknown):Command{
 if(!obj(x))return reject('Choose a reviewed operation.');
 if(x.kind==='settings'&&keys(x,'kind,settings'))return {kind:'settings',settings:settingsOf(x.settings)};
 if(x.kind==='enrolment'&&keys(x,'enrolled,kind,player_id,pool')&&hasPool(x.pool)&&id(x.player_id)&&typeof x.enrolled==='boolean')return {kind:'enrolment',pool:x.pool,player_id:x.player_id,enrolled:x.enrolled};
 if(x.kind==='finalise'&&keys(x,'decision,kind'))return {kind:'finalise',decision:decisionOf(x.decision)};
 return reject('Unsupported advanced tournament operation.');
}
export function clockCommandOf(x:unknown):ClockCommand{
 if(obj(x)&&x.kind==='clear'&&keys(x,'kind'))return {kind:'clear'};
 if(obj(x)&&x.kind==='start'&&keys(x,'kind,player_id')&&id(x.player_id))return {kind:'start',player_id:x.player_id};
 return reject('Select an exact registered player or clear the clock.');
}
export function editable(v:View){return ['scheduled','lobby'].includes(v.game_status)&&v.tournament_status==='setup'&&!v.snapshot.decision}
export function eligibleClock(v:View){return v.players.filter(p=>p.seat!==null&&p.buy_ins>0&&!p.eliminated)}
export function clockEnabled(v:View){return v.game_status==='active'&&v.tournament_status==='running'&&v.snapshot.settings.action_seconds>0}
export function nextClock(v:View,input:ClockCommand,now:number):Clock{
 const a=clockCommandOf(input);
 if(v.game_status!=='active')return reject('The game is not active.');
 if(a.kind==='clear'){if(v.clock.player_id===null)return reject('The clock is already clear.');return {revision:v.clock.revision+1,player_id:null,deadline_ms:null}}
 if(!clockEnabled(v)||!eligibleClock(v).some(p=>p.id===a.player_id))return reject('The selected player is not eligible for the host action timer.');
 if(v.clock.deadline_ms!==null&&v.clock.deadline_ms>now)return reject('Clear the running timer before starting another.');
 return {revision:v.clock.revision+1,player_id:a.player_id,deadline_ms:now+v.snapshot.settings.action_seconds*1000};
}
export function applyCommand(v:View,input:Command):Snapshot{
 const a=commandOf(input),s=snapshotOf(v.snapshot);
 if(v.revision>=128)return reject('Advanced record limit reached. Review retained records.');
 if(s.decision)return reject('Side awards are finalised; no new operation is allowed.');
 if(a.kind==='settings'){
  if(!editable(v)||s.entries.length)return reject('Edit settings before any player opts in and before play starts.');
  if(JSON.stringify(a.settings)===JSON.stringify(s.settings))return reject('No settings changed.');
  return {...s,settings:a.settings};
 }
 if(a.kind==='enrolment'){
  if(!editable(v)||poolAmount(s.settings,a.pool)===0)return reject('Enrolment is closed or this pool is disabled.');
  const present=s.entries.some(e=>e.pool===a.pool&&e.player_id===a.player_id);
  if(present===a.enrolled)return reject('The saved enrolment is unchanged.');
  if(a.enrolled&&!v.players.some(p=>p.id===a.player_id&&p.seat!==null))return reject('Only an assigned player with confirmed consent can opt in.');
  const entries=a.enrolled?[...s.entries,{pool:a.pool,player_id:a.player_id}]:s.entries.filter(e=>e.pool!==a.pool||e.player_id!==a.player_id);
  return snapshotOf({...s,entries});
 }
 if(v.game_status!=='settled'||!v.results_verified||!hash(v.settlement_ref)||!s.entries.length)return reject('Finalise separate awards only after verified main tournament results are settled.');
 const result={...s,decision:a.decision,settlement_ref:v.settlement_ref};awardReview(result,v.players);return result;
}
export function awardReview(s:Snapshot,players:Player[]){
 const snapshot=snapshotOf(s),d=snapshot.decision;
 if(!d)return reject('Review all side-award outcomes before finalising.');
 const roster=players.filter(p=>p.buy_ins>0),places=roster.map(p=>p.place);
 if(roster.length<2||roster.length>15||places.some(p=>!int(p,1,roster.length))||new Set(places).size!==roster.length||snapshot.entries.some(e=>!roster.some(p=>p.id===e.player_id)))return reject('The opt-ins do not reconcile to the verified finishing roster.');
 const members=(p:Pool)=>snapshot.entries.filter(e=>e.pool===p).map(e=>e.player_id),awards:Award[]=[];
 const b=members('bounty');
 if(d.bounties.length!==b.length||d.bounties.some(x=>!b.includes(x.player_id)||!b.includes(x.winner_id)))return reject('Each bounty participant needs an exact participating recipient or refund.');
 for(const row of d.bounties){
  const subject=roster.find(p=>p.id===row.player_id)!;
  if(subject.place===1&&row.winner_id!==row.player_id||row.winner_id!==row.player_id&&!subject.eliminated)return reject('Return the overall winner’s own contribution; other knockout awards require a saved elimination.');
  awards.push({pool:'bounty',source_player_id:row.player_id,player_id:row.winner_id,amount:snapshot.settings.bounty_cents,evidence:row.evidence});
 }
 const longer=members('last_longer');
 if(longer.length){const winner=roster.filter(p=>longer.includes(p.id)).sort((a,b)=>a.place!-b.place!)[0];awards.push({pool:'last_longer',source_player_id:null,player_id:winner.id,amount:longer.length*snapshot.settings.last_longer_cents,evidence:'Best verified finishing place among opted-in players.'})}
 const high=members('high_hand');
 if(high.length){if(!d.high_hand||d.high_hand.winner_id!==null&&!high.includes(d.high_hand.winner_id))return reject('Choose an opted-in high-hand winner or documented refund.');if(d.high_hand.winner_id===null){for(const player_id of high)awards.push({pool:'high_hand',source_player_id:player_id,player_id,amount:snapshot.settings.high_hand_cents,evidence:d.high_hand.evidence})}else awards.push({pool:'high_hand',source_player_id:null,player_id:d.high_hand.winner_id,amount:high.length*snapshot.settings.high_hand_cents,evidence:d.high_hand.evidence})}
 else if(d.high_hand!==null)return reject('No high-hand pool is recorded.');
 const totals=pools.map(pool=>{const contributions=members(pool).length*poolAmount(snapshot.settings,pool),prizes=awards.filter(a=>a.pool===pool).reduce((n,a)=>n+a.amount,0);if(contributions!==prizes)return reject('Side-pool awards do not balance.');return {pool,contributions,prizes}});
 return {awards,totals};
}
/** Separate obligations worksheet only; never creates payment instructions in the main ledger. */
export function sideWorksheet(s:Snapshot,players:Player[],host:string){
 if(!id(host))return reject('Club host identity is unavailable.');
 const review=awardReview(s,players),ids=[...new Set(s.entries.map(e=>e.player_id))].sort();
 const balances=ids.map(player_id=>{const contributed=s.entries.filter(e=>e.player_id===player_id).reduce((n,e)=>n+poolAmount(s.settings,e.pool),0),awarded=review.awards.filter(a=>a.player_id===player_id).reduce((n,a)=>n+a.amount,0);return {player_id,contributed,awarded,net:awarded-contributed}});
 if(balances.reduce((n,b)=>n+b.net,0)!==0)return reject('The separate pool does not balance.');
 const transfers:Transfer[]=[];
 if(s.settings.routing==='peer'){
  const debt=balances.filter(x=>x.net<0).map(x=>({id:x.player_id,left:-x.net})),credit=balances.filter(x=>x.net>0).map(x=>({id:x.player_id,left:x.net}));let i=0,j=0;
  while(i<debt.length&&j<credit.length){const amount=Math.min(debt[i].left,credit[j].left);if(amount>0)transfers.push({from:debt[i].id,to:credit[j].id,amount});debt[i].left-=amount;credit[j].left-=amount;if(!debt[i].left)i++;if(!credit[j].left)j++}
 }else for(const b of balances){if(b.player_id===host)continue;if(s.settings.routing==='host_gross'){if(b.contributed)transfers.push({from:b.player_id,to:host,amount:b.contributed});if(b.awarded)transfers.push({from:host,to:b.player_id,amount:b.awarded})}else if(b.net<0)transfers.push({from:b.player_id,to:host,amount:-b.net});else if(b.net>0)transfers.push({from:host,to:b.player_id,amount:b.net})}
 for(const b of balances){const net=transfers.reduce((n,t)=>n+(t.to===b.player_id?t.amount:0)-(t.from===b.player_id?t.amount:0),0);if(net!==b.net)return reject('The separate routing does not reconcile.')}
 const total=transfers.reduce((n,t)=>n+t.amount,0);
 return {...review,balances,transfers,total};
}
export function remainingSeconds(v:View,elapsedMs:number){return v.clock.deadline_ms===null?0:Math.max(0,Math.ceil((v.clock.deadline_ms-v.server_now_ms-Math.max(0,elapsedMs))/1000))}
export function playerLabel(v:View,player:string){return v.players.find(p=>p.id===player)?.name||(player===v.host_id?'Club host':'Recorded player')+' · '+player}
