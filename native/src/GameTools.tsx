import {activeHandPlayers} from './host-records';
import {readBlindTerms} from './poker/hand-blind-terms.ts';
import {useTheme,useThemeStyles} from './theme';
import type {Palette} from './theme-tokens';
import {playSnapshot} from './live-play';
import React,{useEffect,useRef,useState} from 'react';
import {Alert,Text,TextInput,View,StyleSheet} from 'react-native';
import {Panel,Action} from './NativeWorkspace';
import type {LiveDetail} from './host-records';
import {parseCount,parseCents,verifyLive} from './host-records';
import {currency} from './records';
import * as api from './api';
import {allocatePots,parseBoard,requestId,type PotReview} from './game-tools-logic';
import {deriveHandPositions,suggestNextDealer} from './poker/hand-start-layout.ts';
import {auditHandStacks} from './poker/poker-stack-audit.ts';
import {reviewRecordedCompletion} from './poker/recorded-hand-completion.ts';
const msg=(e:unknown)=>e instanceof Error?e.message:String(e);
function Field({label,value,onChange}:{label:string;value:string;onChange:(v:string)=>void}){
 const {s,palette}=useThemeStyles(styles);
 return <View style={{gap:4}}><Text style={s.body}>{label}</Text><TextInput accessibilityLabel={label} autoCapitalize="none" autoCorrect={false} value={value} onChangeText={onChange} style={s.input}/></View>}
function Pick({values,value,onChange,disabled}:{values:string[];value:string;onChange:(v:string)=>void;disabled:boolean}){
 const {s,palette}=useThemeStyles(styles);
 return <View style={s.row}>{values.map(v=><Action key={v} label={(v===value?'✓ ':'')+v} secondary={v!==value} disabled={disabled} onPress={()=>onChange(v)}/>)}</View>}
export default function GameTools({game,disabled}:{game:LiveDetail;disabled:boolean}){
 const {s,palette}=useThemeStyles(styles);

 const [open,setOpen]=useState(true),[ready,setReady]=useState(false),[hands,setHands]=useState<api.NativeHand[]>([]),[saved,setSaved]=useState<LiveDetail>(game),[tour,setTour]=useState<api.TournamentReview|null>(null),[busy,setBusy]=useState(false),[notice,setNotice]=useState('');
 const [dealer,setDealer]=useState(''),[straddle,setStraddle]=useState(false),[smallBlind,setSmallBlind]=useState(''),[bigBlind,setBigBlind]=useState(''),[ante,setAnte]=useState('0'),[bbAnte,setBbAnte]=useState(false),[mode,setMode]=useState('full'),[board,setBoard]=useState(''),[player,setPlayer]=useState(''),[street,setStreet]=useState('pre'),[action,setAction]=useState('check'),[chips,setChips]=useState('0');
 const [baseline,setBaseline]=useState<api.StackBaseline|null>(null),[stacks,setStacks]=useState<Record<string,string>>({}),[audit,setAudit]=useState<{display_name:string;closing_chips:number}[]>([]),[pots,setPots]=useState<PotReview|null>(null),[choices,setChoices]=useState<Record<number,string[]>>({}),[amount,setAmount]=useState(''),[tick,setTick]=useState(Date.now());
 const [rebuyRetry,setRebuyRetry]=useState<{idempotency_key:string;player_name:string;type:'rebuy'|'addon';chips:number;amount_paid:number}|null>(null);
 const lock=useRef(false),alive=useRef(true);
 useEffect(()=>{alive.current=true;return()=>{alive.current=false}},[]);
 useEffect(()=>{if(!open)return;const timer=setInterval(()=>setTick(Date.now()),1000);return()=>clearInterval(timer)},[open]);
 const h=hands.find(x=>!x.voided&&!x.result),last=h?.actions[h.actions.length-1]?.id??null;
 const state=tour?.state,level=tour?.levels.find(x=>x.level_num===state?.current_level);
 const elapsed=state?.status==='running'&&state.level_started_at?Math.max(0,Math.floor(tick/1000)-state.level_started_at):(state?.paused_elapsed||0);
 const remaining=level?Math.max(0,level.duration_secs-elapsed):0;
 const roster=activeHandPlayers(saved);
 const selected=roster.find(p=>p.display_name===player);
 const off=disabled||busy||!ready||saved.status!=='active';
 const positions=(()=>{try{return dealer?deriveHandPositions(saved.seats,roster.map(p=>({user_id:p.user_id,display_name:p.display_name,seat_number:p.seat_number!})),Number(dealer),straddle):null}catch{return null}})();
 const actionBlocked=off||!!h&&h.mode==='full'&&(!baseline||baseline.enabled&&!baseline.confirmed);
 const completion=h?.mode==='full'&&baseline?.confirmed?reviewRecordedCompletion(saved.seats,h,baseline.players.map(p=>({display_name:p.display_name,seat_number:p.seat_number,opening_chips:p.opening_chips!})),h.actions):null;
 const remainingStacks=(()=>{try{if(!h||!baseline?.confirmed)return [];return auditHandStacks(baseline.players.map(p=>({display_name:p.display_name,seat_number:p.seat_number,opening_chips:p.opening_chips!})),h.actions,null,h.dealer_seat,saved.seats).stacks}catch{return []}})();
 async function refresh(){
  const g=verifyLive(await api.getLiveGame(game.id),game.event_id,game.id);
  const hs=await api.getHands(game.id);if(!Array.isArray(hs)||hs.some(x=>x.game_id!==game.id))throw Error('Invalid saved hand response.');
  const t=g.format!=='cash'?await api.getTournament(game.id):null;
  playSnapshot(game.id,hs,t);
  if(!alive.current)return;
  const active=hs.find(x=>!x.voided&&!x.result),latest=hs.reduce<api.NativeHand|undefined>((a,b)=>!a||b.hand_no>a.hand_no?b:a,undefined);
  if((g.current_hand_no??0)!==(latest?.hand_no??0))throw Error('Hand counter and saved history disagree. Refresh before starting.');
  const opening=active?.mode==='full'?await api.getStackBaseline(g.id,active.id):null;
  if(!alive.current)return;
  setSaved(g);setHands(hs);setTour(t);setPots(null);setChoices({});setBaseline(opening);setAudit([]);setStacks({});
  setBoard(active?.board?.join(' ')||'');setStreet(active?.actions[active.actions.length-1]?.street??'pre');
  setPlayer('');setAction('check');setChips('0');
  if(!active){
   const suggested=suggestNextDealer(g.seats,activeHandPlayers(g).map(p=>p.seat_number!),g.current_dealer_seat??latest?.dealer_seat);
   setDealer(suggested===null?'':String(suggested));setStraddle(false);
   const currentLevel=t?.levels.find(x=>x.level_num===t.state?.current_level);
   setSmallBlind(String(currentLevel?.small_blind||latest?.nominal_small_blind||''));setBigBlind(String(currentLevel?.big_blind||latest?.nominal_big_blind||''));setAnte(String(currentLevel?.ante??latest?.nominal_ante??0));setBbAnte(latest?.nominal_ante_mode==='big_blind_first');
  }
  setReady(true);
 }
 async function run(fn:()=>Promise<unknown>,reload=true,check=true){if(lock.current||disabled||!alive.current)return;lock.current=true;setBusy(true);setNotice('');
  try{
   if(check){
    const [g,hs,t]=await Promise.all([api.getLiveGame(game.id),api.getHands(game.id),game.format==='cash'?null:api.getTournament(game.id)]);
    verifyLive(g,game.event_id,game.id);playSnapshot(game.id,hs,t);
    if(!ready||g.status!=='active'||g.format!==saved.format||g.seats!==saved.seats||(g.current_hand_no??0)!==(saved.current_hand_no??0)||JSON.stringify([g.players,hs,t])!==JSON.stringify([saved.players,hands,tour]))
     throw Error('Another device changed the table. Your action was not submitted.');
   }
   if(!alive.current)return;
   await fn();if(reload)await refresh();if(alive.current)setNotice('Saved records verified.');}
  catch(e){if(alive.current){setReady(false);setNotice(msg(e)+' Refresh the saved game before retrying.');}}
  finally{lock.current=false;if(alive.current)setBusy(false)}
 }
 useEffect(()=>{if(!disabled&&game.status==='active')void run(async()=>{},true,false);},[disabled,game.id,game.status]);
 function confirm(title:string,detail:string,fn:()=>Promise<unknown>){Alert.alert(title,detail,[{text:'Cancel',style:'cancel'},{text:'Confirm',onPress:()=>void run(fn)}]);}
 function record(){if(!h||!selected||actionBlocked)return;try{const n=['check','fold'].includes(action)?0:parseCount(chips,1,1000000000);
  confirm('Record observed action?',player+' · '+action+' · '+n+' chips',()=>api.addHandAction(game.id,h.id,{user_id:selected.user_id,display_name:player,street,action,chips:n,expected_last_action_id:last}));
 }catch(e){setNotice(msg(e))}}
 function winner(){if(!h||actionBlocked||completion&&!completion.ready)return;try{
  const base={expected_pot_chips:h.pot_chips,expected_last_action_id:last};
  if(h.mode==='full'&&h.pot_chips>0){if(!pots||pots.hand_id!==h.id||pots.last_action_id!==last||pots.pot_chips!==h.pot_chips)throw Error('Load the latest pot review.');
   const rows=allocatePots(pots,choices),name=rows.map(r=>r.winnerName).join(', ');
   confirm('Record reviewed winners?',name,()=>api.saveHandWinner(game.id,h.id,{...base,winner_name:name,pot_winners:rows,split_pot:rows.some(r=>!!r.split_winners)}));
  }else{if(!selected)throw Error('Choose the observed winner.');confirm('Record winner?',player,()=>api.saveHandWinner(game.id,h.id,{...base,winner_name:player,winner_user_id:selected.user_id}));}
 }catch(e){setNotice(msg(e))}}
 function rebuy(kind:'rebuy'|'addon'){if(!state||!selected||h)return;try{
  const body={idempotency_key:requestId('native-'),player_name:player,type:kind,chips:kind==='rebuy'?state.starting_chips:state.addon_chips,amount_paid:parseCents(amount)};
  Alert.alert('Record observed '+kind+'?',player+' · '+currency(body.amount_paid)+' · '+body.chips+' chips. This records an event, not a payment.',[{text:'Cancel',style:'cancel'},{text:'Confirm',onPress:()=>void run(async()=>{setRebuyRetry(body);await api.tournamentRebuy(game.id,body);setRebuyRetry(null)})}]);
 }catch(e){setNotice(msg(e))}}
 return <Panel title="Game tools" kicker="RECORDED PLAY">
  <Text style={s.body}>Record the physical game. Confirm the first dealer and opening counts, then record actual play. PKR checks saved records before each change.</Text>
  <Action label={open?'Refresh saved play':'Open hand and tournament tools'} secondary disabled={disabled||busy} onPress={()=>{setOpen(true);void run(async()=>{},true,false)}}/>
  {!!notice&&<Text accessibilityRole="alert" style={s.body}>{notice}</Text>}
  {open&&ready&&<>
   {state&&<>
    <Text style={s.title}>Tournament · {state.status}</Text>
    <Text style={s.body}>Level {state.current_level} · {level?.small_blind??'—'}/{level?.big_blind??'—'} · {Math.floor(remaining/60)}:{String(remaining%60).padStart(2,'0')} · Prize pool {currency(tour?.prize_pool_cents??null)}</Text>
    <Text style={s.body}>{state.total_chips_in_play} recorded chips in play. {tour?.payout_error||''}</Text>
    {state.status==='setup'&&<Action label="Start tournament clock" disabled={off} onPress={()=>confirm('Start clock?','Use the saved tournament structure.',()=>api.changeTournament(game.id,'start',state))}/>}
    {(state.status==='running'||state.status==='paused')&&<Action label={state.status==='paused'?'Resume clock':'Pause clock'} disabled={off} onPress={()=>void run(()=>api.changeTournament(game.id,'pause',state))}/>}
    {state.status==='running'&&<Action label="Next blind level" disabled={off} onPress={()=>confirm('Advance blind level?','Check the saved clock.',()=>api.changeTournament(game.id,'next-level',state))}/>}
    <Pick values={roster.map(p=>p.display_name)} value={player} onChange={setPlayer} disabled={off}/>
    <Field label="Recorded amount ($)" value={amount} onChange={setAmount}/>
    <View style={s.row}><Action label="Record rebuy" disabled={off||!!h||!selected||!!rebuyRetry||state.status!=='running'||!state.rebuy_allowed||state.current_level>state.rebuy_levels} onPress={()=>rebuy('rebuy')}/><Action label="Record add-on" disabled={off||!!h||!selected||!!rebuyRetry||state.status!=='running'||!state.addon_allowed} onPress={()=>rebuy('addon')}/><Action label="Eliminate player" disabled={off||!!h||!selected||roster.length<2} onPress={()=>confirm('Record elimination?',player,()=>api.tournamentEliminate(game.id,player))}/></View>
    {rebuyRetry&&<Action label="Retry same recorded request" disabled={off} onPress={()=>void run(async()=>{await api.tournamentRebuy(game.id,rebuyRetry);setRebuyRetry(null)})}/>}
    {tour?.eliminations.map((e,i)=><Text key={i} style={s.body}>Place {e.finishing_position}: {e.player_name}</Text>)}
   </>}
   <Text style={s.title}>{h?'Hand '+h.hand_no:'Start recorded hand'}</Text>
   {!h&&state&&level?.is_break===1&&<Text style={s.body}>The tournament is on a scheduled break. Review the next active level before starting another hand.</Text>}
   {!h?<>
    <Text style={s.body}>Hand {(saved.current_hand_no??0)+1} · {roster.length} recorded seated participants. {(saved.current_hand_no??0)===0?'Select the physical first dealer.':'Confirm the suggested clockwise dealer or select the actual seat.'}</Text>
    <Pick values={['full','manual']} value={mode} onChange={v=>{setMode(v);if(v==='manual')setStraddle(false)}} disabled={off}/>
    <Text style={s.body}>Physical dealer</Text>
    <View style={s.row}>{roster.map(p=><Action key={p.user_id} label={(String(p.seat_number)===dealer?'✓ ':'')+p.seat_number+' · '+p.display_name} secondary={String(p.seat_number)!==dealer} disabled={off} onPress={()=>setDealer(String(p.seat_number))}/>)}</View>
    {roster.length>2&&mode==='full'&&<Action label={straddle?'Observed UTG straddle selected':'Record an observed UTG straddle'} secondary={!straddle} disabled={off} onPress={()=>setStraddle(v=>!v)}/>}
    {saved.hand_terms_enabled&&mode==='full'&&<><Field label="Nominal small blind (chips)" value={smallBlind} onChange={setSmallBlind}/><Field label="Nominal big blind (chips)" value={bigBlind} onChange={setBigBlind}/>{saved.hand_ante_enabled&&<><Field label={bbAnte?'Agreed big-blind ante (0 = none)':'Agreed equal ante per player (0 = none)'} value={ante} onChange={setAnte}/><Action label={bbAnte?'Convention: big blind first (tap for individual)':'Convention: individual (tap for big blind first)'} secondary disabled={off} onPress={()=>setBbAnte(v=>!v)}/><Text style={s.body}>Confirm the actual convention. BB-first reserves the live big blind, then caps its separate ante. Count opening stacks before all contributions.</Text></>}</>}
    {positions&&<Text style={s.body}>Dealer {positions.dealer_seat} · Small blind {positions.sb_seat} · Big blind {positions.bb_seat}{roster.length===2?' · Heads-up':''}</Text>}
    {roster.length<2&&<Text style={s.body}>Record at least two participating players and their seats before starting.</Text>}
    <Action label={'Confirm and start hand '+((saved.current_hand_no??0)+1)} disabled={off||!positions||roster.length<2||!!state&&(!['running','paused'].includes(state.status)||!!level?.is_break)} onPress={()=>{if(!positions)return;try{const terms=saved.hand_terms_enabled&&mode==='full'?readBlindTerms({nominal_small_blind:parseCount(smallBlind,1,500000000),nominal_big_blind:parseCount(bigBlind,2,500000000),...(saved.hand_ante_enabled?{nominal_ante:parseCount(ante,0,500000000),...(bbAnte&&parseCount(ante,0,500000000)>0?{nominal_ante_mode:'big_blind_first' as const}:{})}:{})}):null;confirm('Start recorded hand?','Confirm the actual dealer and blind positions'+(terms?' and '+terms.nominal_small_blind+'/'+terms.nominal_big_blind+' nominal chips'+(terms.nominal_ante?' with '+terms.nominal_ante+(terms.nominal_ante_mode==='big_blind_first'?' big-blind-first ante.':' equal ante per player.'):'.'):'.')+' Starting the record does not post chips or cash.',()=>api.startHand(game.id,{...positions,...(terms??{}),mode:mode==='full'?'full':'manual',straddle:mode==='full'&&positions.straddle?1:0,expected_hand_no:saved.current_hand_no??0}));}catch(e){setNotice(msg(e))}}}/>
   </>:<>
    <Text style={s.body}>{h.pot_chips} recorded pot chips · {h.mode} tracking · D {h.dealer_seat} / SB {h.sb_seat} / BB {h.bb_seat}{h.nominal_big_blind?' · Nominal '+h.nominal_small_blind+'/'+h.nominal_big_blind+' chips':''}{h.nominal_ante?' · Ante '+h.nominal_ante+(h.nominal_ante_mode==='big_blind_first'?' BB first':' per player'):''}</Text>
    {h.mode==='full'&&<><Action label="Review opening chip counts" secondary disabled={off} onPress={()=>void run(async()=>{const b=await api.getStackBaseline(game.id,h.id);setBaseline(b);setStacks({})},false)}/>
    {baseline&&<><Text style={s.body}>{!baseline.enabled?'Verified opening stacks unavailable.':baseline.confirmed?'Opening stacks confirmed.':'Enter physically counted opening chips.'}</Text>
    {baseline.enabled&&!baseline.confirmed&&<>{baseline.players.map(p=><Field key={p.user_id} label={p.display_name+' opening chips'} value={stacks[p.user_id]||''} onChange={v=>setStacks(x=>({...x,[p.user_id]:v}))}/>)}<Action label="Confirm opening counts" disabled={off} onPress={()=>{try{const rows=baseline.players.map(p=>({...p,opening_chips:parseCount(stacks[p.user_id]||'',1,1000000000)}));confirm('Confirm physical chip counts?','These counts establish the verified opening balance.',()=>api.confirmOpeningStacks(game.id,h.id,rows));}catch(e){setNotice(msg(e))}}}/></>}
    {baseline.confirmed&&<Action label="Audit recorded chip stacks" disabled={off} secondary onPress={()=>void run(async()=>{const a=await api.auditHandStacks(game.id,h.id);setAudit(a.audit.stacks)},false)}/>}
    {(audit.length?audit:remainingStacks).map((p,i)=><Text key={i} style={s.body}>{p.display_name}: {p.closing_chips} recorded remaining chips{p.closing_chips===0?' · Stack exhausted':''}</Text>)}</>}
    </>}
    {actionBlocked&&!off&&<Text style={s.body}>Confirm opening chip counts before recording play.</Text>}
    <Field label="Board cards (A♠ K♥ T♦)" value={board} onChange={setBoard}/><Action label="Save board" disabled={actionBlocked} onPress={()=>{try{const cards=parseBoard(board);confirm('Record board?',cards.join(' '),()=>api.saveHandBoard(game.id,h.id,cards,h.board))}catch(e){setNotice(msg(e))}}}/>
    <Text style={s.body}>Observed player and action</Text>
    <Pick values={roster.map(p=>p.display_name)} value={player} onChange={setPlayer} disabled={off}/>
    <Pick values={['pre','flop','turn','river']} value={street} onChange={setStreet} disabled={off}/>
    <Pick values={[...(h.nominal_ante?[h.nominal_ante_mode==='big_blind_first'?'bbante':'ante']:[]),'post','straddle','fold','check','call','bet','raise','allin']} value={action} onChange={setAction} disabled={off}/>
    <Field label="Observed chips" value={chips} onChange={setChips}/><Action label="Record action" disabled={actionBlocked||!selected} onPress={record}/>
    {h.actions.slice(-12).map(a=><Text key={a.id} style={s.body}>{a.display_name} · {a.street} · {a.action} · {a.chips}</Text>)}
    {h.mode==='full'&&h.pot_chips>0&&<><Action label="Review main and side pots" secondary disabled={off} onPress={()=>void run(async()=>{const p=await api.reviewPots(game.id,h.id);if(p.game_id!==game.id||p.hand_id!==h.id)throw Error('Pot review mismatch.');setPots(p);setChoices({})},false)}/>
    {pots?.pots.map((p,i)=><View key={i}><Text style={s.body}>{p.label} · {p.chips} chips · select all actual winners</Text><View style={s.row}>{p.eligible.map(name=><Action key={name} label={((choices[i]||[]).includes(name)?'✓ ':'')+name} secondary={!(choices[i]||[]).includes(name)} disabled={off} onPress={()=>setChoices(old=>({...old,[i]:(old[i]||[]).includes(name)?old[i].filter(x=>x!==name):[...(old[i]||[]),name]}))}/>)}</View></View>)}
    {pots?.uncalledReturns.map((p,i)=><Text key={i} style={s.body}>Uncalled return: {p.display_name} · {p.chips} chips</Text>)}</>}
    {completion&&!completion.ready&&<Text style={s.body}>{completion.reason}</Text>}
    <Action label="Confirm recorded hand winner(s)" disabled={actionBlocked||!!completion&&!completion.ready} onPress={winner}/>
   </>}
   <Text style={s.title}>Recent recorded hands</Text>{hands.slice(0,5).map(x=><Text key={x.id} style={s.body}>#{x.hand_no} · {x.voided?'Voided':x.result?.winner_name||'Open'} · {x.pot_chips} chips</Text>)}
  </>}
 </Panel>;
}
const styles=(palette:Palette)=>StyleSheet.create({body:{fontSize:14,lineHeight:21,color:palette.muted},title:{fontSize:17,fontWeight:'700',color:palette.ink},input:{borderWidth:1,borderColor:palette.line,borderRadius:10,padding:12,color:palette.ink,backgroundColor:palette.bg},row:{flexDirection:'row',flexWrap:'wrap',gap:7}});
