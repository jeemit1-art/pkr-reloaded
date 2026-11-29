import {isCurrentGame,isLiveGame,isUnfinishedGame} from '@/lib/game-status';
import {api,fmt,fmtDate,fmtSign,type Game,type GamePlayer,type Transfer,type ResultsData} from '@/lib/api';

export type RecordRequest = {
  kind:'games'|'members'|'rooms'|'settings'|'transfers'|'player'|'leaders'|'sessions'|'players'|'rsvps'|'seats'|'game'|'live-money';
  title:string;
  roomId?:string;
  gameId?:string;
  gameIds?:string[];
  playerId?:string;
  playerName?:string;
  direction?:'from'|'to';
  filter?:'all'|'settled'|'paid'|'outstanding'|'owing'|'receiving'|'bought-in'|'cashed-out'|'yes'|'maybe'|'no'|'not-confirmed'|'seated'|'available'|'profitable'|'upcoming'|'live'|'unfinished';
  period?:'all'|'90d';
  month?:string;
  months?:string[];
  publicToken?:string;
  measure?:'buyins'|'cashouts'|'bank';
};
export type MoneyTone = 'positive'|'negative'|'neutral';
export type RecordRow = {id:string;label:string;detail?:string;value?:string;moneyTone?:MoneyTone;href?:string;next?:RecordRequest};
export type RecordDetail = {rows:RecordRow[];summary?:string;summaryTone?:MoneyTone;warning?:string};
type Payment = {game:Game;transfer:Transfer};
function netTone(n:number|null|undefined):MoneyTone{return typeof n==='number'&&Number.isFinite(n)?n>0?'positive':n<0?'negative':'neutral':'neutral';}

function check(signal?:AbortSignal){if(signal?.aborted)throw new DOMException('Request cancelled','AbortError');}
function roomId(request:RecordRequest){if(!request.roomId)throw new Error('Open a poker room first.');return request.roomId;}
function gameId(request:RecordRequest){if(!request.gameId)throw new Error('Open a game first.');return request.gameId;}
function gameUrl(game:Game){return '/games/'+encodeURIComponent(game.id);}
export function paymentLabel(transfer:Transfer){
  if(transfer.status==='paid')return 'Paid';
  if(transfer.status==='payer_claimed')return 'Sent - awaiting receipt';
  if(transfer.status==='not_received')return 'Not received';
  if(transfer.status==='owed')return 'Pending';
  return 'Payment status not recorded';
}
export function isOutstanding(transfer:Transfer){return transfer.status!=='paid'&&transfer.status!=='legacy';}
export function gameRows(games:Game[],roomName?:string):RecordRow[]{
  return [...games].sort((a,b)=>b.scheduled_at-a.scheduled_at).map(game=>({
    id:game.id,label:fmtDate(game.scheduled_at),
    detail:[roomName,game.location,game.status==='settled'?'Settled':game.status].filter(Boolean).join(' - '),
    value:typeof game.player_count==='number'?game.player_count+' players':undefined,href:gameUrl(game),
  }));
}
export function transferRows(payments:Payment[],viewerId?:string):RecordRow[]{
  return payments.map(({game,transfer},i)=>{
    const owing=!!viewerId&&transfer.from===viewerId;
    const receiving=!!viewerId&&transfer.to===viewerId;
    return {id:game.id+':'+(transfer.id||i),label:transfer.from_name+' to '+transfer.to_name,
      detail:fmtDate(game.scheduled_at)+' - '+paymentLabel(transfer),
      value:(owing?'-':receiving?'+':'')+fmt(transfer.amount),
      moneyTone:owing?'negative':receiving?'positive':'neutral',href:gameUrl(game)};
  });
}
async function settledGameResults(game:Game):Promise<ResultsData>{
  // Historical settled games can have no results_token. The authenticated
  // saved-game endpoint already returns the real players and transfers.
  // Never synthesise results or use the leaderboard as a financial ledger.
  if(game.results_token){
    try{
      const shared=await api.games.results(game.results_token);
      if(shared.game?.id===game.id&&Array.isArray(shared.players)&&Array.isArray(shared.transfers))
        return shared;
    }catch{/* Fall through to the authenticated original game record. */}
  }
  const saved=await api.games.get(game.id);
  if(saved.id!==game.id||saved.status!=='settled'||
    !Array.isArray(saved.players)||saved.players.length===0||!Array.isArray(saved.transfers))
    throw new Error('Saved settled-game details are incomplete.');
  return {game:saved,event:{name:saved.event_name||''},players:saved.players,transfers:saved.transfers};
}
// Payment records do not require a complete historic player roster. Some older
// settled games retained paid settlement transfers but no player details.
// Do not reject their verified paid transfers when opening the Paid breakdown.
async function settledPaymentResults(game:Game):Promise<ResultsData>{
  if(game.results_token){
    try{
      const shared=await api.games.results(game.results_token);
      if(shared.game?.id===game.id&&Array.isArray(shared.transfers))
        return {...shared,players:Array.isArray(shared.players)?shared.players:[]};
    }catch{/* Fallback to the authenticated original saved-game transfers. */}
  }
  const saved=await api.games.get(game.id);
  if(saved.id!==game.id||saved.status!=='settled'||!Array.isArray(saved.transfers))
    throw new Error('Original saved settlement transfers are unavailable.');
  return {game:saved,event:{name:saved.event_name||''},players:Array.isArray(saved.players)?saved.players:[],transfers:saved.transfers};
}
async function settledRecords(request:RecordRequest,signal?:AbortSignal){
  const games=(await api.games.list(roomId(request))).filter(game=>game.status==='settled'&&
    (!request.gameId||game.id===request.gameId)&&(!request.gameIds||request.gameIds.includes(game.id))&&
    (request.period!=='90d'||game.scheduled_at>=Math.floor(Date.now()/1000)-90*86400));
  check(signal);
  const records:Array<{game:Game;data:ResultsData}>=[];
  const unavailable:Game[]=[];
  // Prefer the permanent saved game when a public results link is missing.
  // Keep explicit warnings for genuine missing/unauthorised records.
  for(let i=0;i<games.length;i+=4){
    check(signal);
    const group=games.slice(i,i+4);
    const batch=await Promise.allSettled(group.map(async game=>({game,data:request.kind==='transfers'
      ?await settledPaymentResults(game):await settledGameResults(game)})));
    check(signal);
    batch.forEach((result,index)=>{
      if(result.status==='fulfilled')records.push(result.value);
      else unavailable.push(group[index]);
    });
  }
  const dates=unavailable.slice(0,3).map(game=>fmtDate(game.scheduled_at)).join(', ');
  const warning=unavailable.length?
    unavailable.length+' settled game result(s) remain unavailable'+(dates?' ('+dates+(unavailable.length>3?', …':'')+')':'')+
    '. These records have been excluded; this breakdown is incomplete. Retry or ask the host to review the original game.':undefined;
  return {records,warning};
}
function playerRow(player:GamePlayer,game:Game):RecordRow{
  return {id:game.id+':'+player.user_id,label:player.display_name,
    detail:(player.seat_number!=null?'Seat '+player.seat_number+' - ':'')+player.buy_ins+' buy-in(s)'+
      (player.cashout!=null?' - Cash-out '+fmt(player.cashout):''),
    value:player.net!=null?fmtSign(player.net):undefined,moneyTone:netTone(player.net),href:gameUrl(game)};
}
export async function loadRecordDetail(request:RecordRequest,signal?:AbortSignal):Promise<RecordDetail>{
  check(signal);
  if(request.kind==='live-money'){
    if(!request.publicToken)throw new Error('The shared live table link is missing.');
    const live=await api.games.live(request.publicToken);check(signal);
    if(request.measure==='bank')return {summary:'Bank '+fmt(live.bank)+' = buy-ins minus cash-outs',rows:[
      {id:'in',label:'Recorded buy-ins',value:fmt(live.totalIn),next:{...request,measure:'buyins',title:'Recorded buy-ins'}},
      {id:'out',label:'Recorded cash-outs',value:fmt(live.totalOut),next:{...request,measure:'cashouts',title:'Recorded cash-outs'}},
    ]};
    const cashouts=request.measure==='cashouts';
    const players=live.players.filter(player=>cashouts?player.cashout!=null:player.buy_ins>0);
    let missing=false;
    const rows=players.map(player=>{
      const amount=cashouts?player.cashout:(player as GamePlayer&{buy_in_total?:number}).buy_in_total;
      if(typeof amount!=='number')missing=true;
      return {id:player.user_id,label:player.display_name,
        detail:player.buy_ins+' recorded buy-in(s)',value:typeof amount==='number'?fmt(amount):'Amount not supplied'};
    });
    return {rows,summary:(cashouts?'Cash-outs ':'Buy-ins ')+fmt(cashouts?live.totalOut:live.totalIn),
      warning:missing?'The live feed supplies buy-in counts but not every player amount. No amounts have been estimated.':undefined};
  }
  if(request.kind==='rooms'){
    const rooms=(await api.events.list()).filter(room=>room.status!=='ended');check(signal);
    return {summary:rooms.length+' active rooms',rows:rooms.map(room=>({id:room.id,label:room.name,
      detail:(room.member_count||0)+' members',value:(room.game_count||0)+' games',
      href:'/events/'+encodeURIComponent(room.id)}))};
  }
  if(request.kind==='games'){
    if(request.roomId){
      let games=await api.games.list(request.roomId);check(signal);
      if(request.filter==='settled')games=games.filter(game=>game.status==='settled');
      if(request.filter==='upcoming')games=games.filter(game=>isCurrentGame(game));
      if(request.filter==='live')games=games.filter(game=>isLiveGame(game));
      if(request.filter==='unfinished')games=games.filter(game=>isUnfinishedGame(game));
      if(request.gameIds)games=games.filter(game=>request.gameIds!.includes(game.id));
      if(request.month||request.months)games=games.filter(game=>{
        const d=new Date(game.scheduled_at*1000),key=d.getFullYear()+'-'+d.getMonth();
        return request.month?key===request.month:request.months!.includes(key);
      });
      const scope=request.filter==='settled'?'settled only':request.filter==='upcoming'?'upcoming and live':
        request.filter==='live'?'live now':request.filter==='unfinished'?'historical unfinished':'all statuses';
      return {rows:gameRows(games),summary:games.length+' saved games - '+scope};
    }
    const rooms=await api.events.list();check(signal);
    const rows:RecordRow[]=[];let missing=0;
    for(let i=0;i<rooms.length;i+=4){
      check(signal);
      const batch=await Promise.allSettled(rooms.slice(i,i+4).map(async room=>gameRows(await api.games.list(room.id),room.name)));
      check(signal);batch.forEach(result=>{if(result.status==='fulfilled')rows.push(...result.value);else missing++;});
    }
    return {rows,summary:rows.length+' saved games across rooms',warning:missing?missing+' room(s) could not be loaded. This list is incomplete.':undefined};
  }
  if(request.kind==='members'||request.kind==='settings'){
    const room=await api.events.get(roomId(request));check(signal);
    if(request.kind==='settings')return {summary:'Default room setting, not a payment',rows:[{
      id:room.id,label:room.name,detail:'Default buy-in. Individual games can use a different amount.',value:fmt(room.buy_in),
      href:'/events/'+encodeURIComponent(room.id)+'?tab=games'}]};
    return {summary:room.members.length+' members',rows:room.members.map(member=>({
      id:member.id,label:member.name,detail:member.role+(member.joined_at?' - Joined '+fmtDate(member.joined_at):''),
      href:'/events/'+encodeURIComponent(room.id)+'?tab=members'}))};
  }
  if(request.kind==='leaders'||request.kind==='sessions'){
    const leaders=await api.events.leaderboard(roomId(request));check(signal);
    const sessions=leaders.reduce((sum,player)=>sum+player.games_played,0);
    return {summary:request.kind==='sessions'?sessions+' player sessions across '+leaders.length+' players':leaders.length+' ranked players',
      rows:[...leaders].sort((a,b)=>b.total_net-a.total_net).map(player=>({
        id:player.user_id,label:player.display_name,detail:player.games_played+' games - '+player.games_won+' profitable',
        value:request.kind==='sessions'?player.games_played+' sessions':fmtSign(player.total_net),
        moneyTone:request.kind==='sessions'?'neutral':netTone(player.total_net),
        next:{kind:'player',title:player.display_name+' - game results',roomId:request.roomId,playerId:player.user_id,playerName:player.display_name},
      }))};
  }
  if(request.kind==='transfers'||request.kind==='player'){
    const {records,warning}=await settledRecords(request,signal);
    if(request.kind==='player'){
      const rows:RecordRow[]=[];
      let net=0,profitable=0,ambiguous=0;
      const normalise=(value:string)=>value.trim().replace(/\s+/g,' ').toLocaleLowerCase('en');
      const wantedName=normalise(request.playerName||'');
      // The API's leaderboard now resolves name changes and guest identities
      // from all settled-game rows. The drill-down must use its EXACT source
      // references: merely matching a representative ID can mix two aliases.
      let canonical:Awaited<ReturnType<typeof api.events.leaderboard>>[number]|undefined;
      let identityLookupFailed=false;
      try{
        const leaders=await api.events.leaderboard(roomId(request));check(signal);
        canonical=leaders.find(p=>p.user_id===request.playerId&&
          (!wantedName||normalise(p.display_name)===wantedName))||
          leaders.find(p=>p.user_id===request.playerId)||
          leaders.find(p=>wantedName&&normalise(p.display_name)===wantedName);
      }catch{identityLookupFailed=true;}
      const hasRefs=!!canonical&&Array.isArray(canonical.source_game_players);
      const refsByGame=new Map<string,Set<string>>();
      if(hasRefs)for(const ref of canonical!.source_game_players!){
        if(!ref||typeof ref.game_id!=='string'||typeof ref.user_id!=='string')continue;
        const ids=refsByGame.get(ref.game_id)||new Set<string>();
        ids.add(ref.user_id);refsByGame.set(ref.game_id,ids);
      }
      for(const {game,data} of [...records].sort((a,b)=>b.game.scheduled_at-a.game.scheduled_at)){
        const candidates=data.players||[];
        const known=refsByGame.get(game.id);
        const sameName=wantedName?candidates.filter(p=>normalise(p.display_name)===wantedName):[];
        const matches=hasRefs?(known?candidates.filter(p=>known.has(p.user_id)):[]):
          // On a stale leaderboard, a same-name result is eligible, but if
          // two distinct seats share that name require the selected player ID.
          // Never pick a different name solely because its ID was reused.
          wantedName?(sameName.length>1&&request.playerId?
            sameName.filter(p=>p.user_id===request.playerId):sameName):
          candidates.filter(p=>p.user_id===request.playerId);
        if(matches.length>1){ambiguous++;continue;}
        const player=matches[0];
        if(!player)continue;
        const playerNet=typeof player.net==='number'&&Number.isFinite(player.net)?player.net:null;
        if(request.filter==='profitable'&&!(playerNet!==null&&playerNet>0))continue;
        if(playerNet!==null){net+=playerNet;if(playerNet>0)profitable++;}
        const cashout=typeof player.cashout==='number'&&Number.isFinite(player.cashout)?player.cashout:null;
        const buyInTotal=(player as GamePlayer&{buy_in_total?:number}).buy_in_total;
        // Net = cash-out minus buy-ins. This yields the true total buy-in
        // when both final values exist; never estimate individual deposits.
        const totalIn=typeof buyInTotal==='number'&&Number.isFinite(buyInTotal)
          ?buyInTotal:cashout!==null&&playerNet!==null?cashout-playerNet:null;
        const details=[
          game.location||'Poker game',
          player.buy_ins+' buy-in'+(player.buy_ins===1?'':'s'),
          totalIn!==null?'Buy-ins '+fmt(totalIn):null,
          cashout!==null?'Cash-out '+fmt(cashout):null,
        ].filter(Boolean).join(' · ');
        rows.push({id:game.id+':'+player.user_id,
          label:fmtDate(game.scheduled_at),detail:details,
          value:playerNet!==null?fmtSign(playerNet):'Not recorded',moneyTone:netTone(playerNet),
          href:game.results_token?'/games/results/'+encodeURIComponent(game.results_token):gameUrl(game)});
      }
      const disagree=hasRefs&&request.filter!=='profitable'&&canonical&&
        (rows.length!==canonical.games_played||net!==canonical.total_net||
          profitable!==canonical.games_won);
      const incomplete=[warning,ambiguous?
        ambiguous+' game(s) have ambiguous identity matches; their records were not combined.':
        undefined,canonical?.identity_review_required?
        'A repeated player name needs host identity review; no ambiguous accounts were merged.':undefined,
        disagree?'Some saved results do not reconcile to the leaderboard. The totals shown here are incomplete; review the saved games.':undefined,
        identityLookupFailed?'Player identity could not be verified against the latest standings. Retry the breakdown.':undefined,
      ].filter(Boolean).join(' ')||undefined;
      return {rows,summary:rows.length+' settled game'+(rows.length===1?'':'s')+
        ' · '+profitable+' profitable · net '+fmtSign(net),summaryTone:netTone(net),warning:incomplete};
    }
    let payments:Payment[]=records.flatMap(({game,data})=>(data.transfers||[]).map(transfer=>({game,transfer})));
    if(request.filter==='paid')payments=payments.filter(row=>row.transfer.status==='paid');
    else if(request.filter==='outstanding'||request.filter==='owing'||request.filter==='receiving')payments=payments.filter(row=>isOutstanding(row.transfer));
    if(request.playerId)payments=payments.filter(row=>request.direction?row.transfer[request.direction]===request.playerId:
      row.transfer.from===request.playerId||row.transfer.to===request.playerId);
    if(request.filter==='owing'||request.filter==='receiving'){
      const outgoing=request.filter==='owing';
      const people=new Map<string,{name:string;amount:number;count:number}>();
      for(const {transfer} of payments){
        const id=outgoing?transfer.from:transfer.to,name=outgoing?transfer.from_name:transfer.to_name;
        const row=people.get(id)||{name,amount:0,count:0};row.amount+=transfer.amount;row.count++;people.set(id,row);
      }
      return {rows:[...people].map(([id,person])=>({id,label:person.name,
        detail:person.count+' outstanding transfer(s)',value:(outgoing?'-':'+')+fmt(person.amount),
        moneyTone:outgoing?'negative':'positive',
        next:{...request,filter:'outstanding',playerId:id,direction:outgoing?'from':'to',title:person.name+' - outstanding transfers'}})),
        summary:people.size+' players - '+fmt(payments.reduce((sum,row)=>sum+row.transfer.amount,0)),warning};
    }
    if(request.playerId&&!request.direction){
      const outgoing=payments.filter(row=>row.transfer.from===request.playerId).reduce((sum,row)=>sum+row.transfer.amount,0);
      const incoming=payments.filter(row=>row.transfer.to===request.playerId).reduce((sum,row)=>sum+row.transfer.amount,0);
      const net=incoming-outgoing;
      return {rows:transferRows(payments,request.playerId),warning,summary:'Outgoing '+fmt(outgoing)+' - incoming '+fmt(incoming)+
        ' - '+(net<0?'net to pay ':net>0?'net to receive ':'net ')+fmt(Math.abs(net))};
    }
    return {rows:transferRows(payments,request.playerId),summary:payments.length+' transfers - '+fmt(payments.reduce((sum,row)=>sum+row.transfer.amount,0))+
      (request.gameId||request.gameIds?' - selected game(s)':request.period==='90d'?' - last 90 days':' - all time'),warning};
  }
  const game=await api.games.get(gameId(request));check(signal);
  if(request.kind==='game'){
    const amount=(game as Game&{buy_in?:number}).buy_in;
    return {summary:'Saved game configuration',rows:[{id:game.id,label:fmtDate(game.scheduled_at),
      detail:[game.location,game.status].filter(Boolean).join(' - '),href:gameUrl(game)},
      {id:game.id+':buy-in',label:'Configured buy-in',value:typeof amount==='number'?fmt(amount):'Not recorded',
        detail:'Individual buy-in transactions may differ.',href:gameUrl(game)},
      {id:game.id+':seats',label:'Configured seats',value:String(game.seats),href:gameUrl(game)}]};
  }
  if(request.kind==='rsvps'){
    const rsvps=(game.rsvps||[]).filter(row=>!request.filter||request.filter==='all'||
      (request.filter==='not-confirmed'?row.status!=='yes':row.status===request.filter));
    return {summary:rsvps.length+' RSVP records',rows:rsvps.map(row=>({id:row.id,label:row.display_name,
      detail:row.status==='yes'?'Attending':row.status,href:gameUrl(game)+'/rsvp'}))};
  }
  if(request.kind==='seats'){
    const seats=Number(game.seats);
    if(!Number.isInteger(seats)||seats<0||seats>1000)throw new Error('The saved seat count is invalid.');
    const rows=Array.from({length:seats},(_,i)=>{
      const player=(game.players||[]).find(row=>row.seat_number===i+1);
      return {id:String(i+1),label:'Seat '+(i+1),detail:player?.display_name||'No seated player recorded',href:gameUrl(game),occupied:!!player};
    }).filter(row=>request.filter!=='available'||!row.occupied).map(({occupied,...row})=>row);
    return {summary:request.filter==='available'?rows.length+' seats without a seated player':seats+' configured seats',rows};
  }
  let players=game.players||[];
  if(request.filter==='bought-in')players=players.filter(player=>player.buy_ins>0);
  if(request.filter==='cashed-out')players=players.filter(player=>player.cashout!=null);
  if(request.filter==='seated')players=players.filter(player=>Number.isInteger(player.seat_number)&&Number(player.seat_number)>0);
  if(request.measure==='buyins'||request.measure==='cashouts'){
    let total=0,missing=0;
    const cashouts=request.measure==='cashouts',label=cashouts?'Recorded cash-outs':'Recorded buy-ins';
    const rows=players.map(player=>{
      const amount=cashouts?player.cashout:player.buy_in_total;
      const recorded=typeof amount==='number'&&Number.isSafeInteger(amount)&&amount>=0&&(cashouts||!player.buy_ins||amount>0);
      if(recorded)total+=Number(amount);else missing++;
      return {id:game.id+':'+player.user_id,label:player.display_name,
        detail:cashouts?'Saved cash-out':player.buy_ins+' recorded buy-in(s)',value:recorded?fmt(Number(amount)):'Amount not recorded',href:gameUrl(game)};
    });
    return {rows,summary:missing?label+' — incomplete amounts':label+' '+fmt(total),
      warning:missing?'Some saved player amounts are unavailable. No amounts have been estimated.':undefined};
  }
  return {rows:players.map(player=>playerRow(player,game)),summary:players.length+' player records'};
}
