import {useEffect,useRef,useState} from 'react';
import {homeTaskList,saveHomeRsvp,joinHomeWaitlist,type HomeIdentity,type HomeAttendance,type HomeGame,type HomeInboxCounts,type HomePaymentActionCounts} from '@domain/home-attention-contract';
export type HomeSnapshot={attendance:HomeAttendance|null;payments:HomePaymentActionCounts|null;approvals:number|null;inbox:HomeInboxCounts|null};
export type HomeAttentionIO={load:(s:HomeIdentity)=>Promise<HomeSnapshot>;read:(s:HomeIdentity)=>Promise<HomeAttendance>;respond:(id:string,choice:string,seat:number|null)=>Promise<{ok:boolean}>;join:(id:string)=>Promise<{ok:boolean}>;subscribe?:(refresh:()=>void)=>()=>void;changed?:()=>void};
const unavailable:HomeSnapshot={attendance:null,payments:null,approvals:null,inbox:null};
export function useHomeClock(revision=0,enabled=true){
 const [now,setNow]=useState(()=>Math.floor(Date.now()/1000));
 useEffect(()=>{setNow(Math.floor(Date.now()/1000));if(!enabled)return;const t=setInterval(()=>setNow(Math.floor(Date.now()/1000)),1000);return()=>clearInterval(t)},[revision,enabled]);
 return now;
}
export function useHomeAttention(scope:HomeIdentity,revision:number,io:HomeAttentionIO){
 const key=JSON.stringify([scope.roomId,scope.memberId,scope.role]);
 const latest=useRef({key,revision,scope,io,epoch:0});latest.current={key,revision,scope,io,epoch:latest.current.epoch+Number(latest.current.key!==key)};
 const generation=useRef(0),alive=useRef(false),lock=useRef<{key:string;epoch:number}|null>(null),reload=useRef<()=>void>(()=>{});
 const [data,setData]=useState<{key:string;revision:number;snapshot:HomeSnapshot}|null>(null);
 const [loading,setLoading]=useState(true),[busy,setBusy]=useState(false),[notice,setNotice]=useState<{key:string;gameId:string;message:string;error:boolean}|null>(null);
 useEffect(()=>{setNotice(null)},[key]);
 useEffect(()=>{
  alive.current=true;let disposed=false;
  const refresh=async()=>{if(disposed||lock.current?.key===key&&lock.current?.epoch===latest.current.epoch)return;const ticket=++generation.current;setLoading(true);
   const valid=()=>!disposed&&alive.current&&generation.current===ticket&&latest.current.key===key&&latest.current.revision===revision;
   try{const s=await latest.current.io.load(scope);if(valid())setData({key,revision,snapshot:s})}
   catch{if(valid())setData({key,revision,snapshot:unavailable})}
   finally{if(valid())setLoading(false)}
  };
  reload.current=()=>void refresh();void refresh();
  const off=latest.current.io.subscribe?.(()=>void refresh());
  const timer=off?undefined:setInterval(()=>void refresh(),30000);
  return()=>{disposed=true;alive.current=false;generation.current++;off?.();if(timer!==undefined)clearInterval(timer)};
 },[key,revision]);
 const snapshot=data?.key===key&&data.revision===revision?data.snapshot:null;
 const now=useHomeClock(revision);
 const tasks=homeTaskList(scope.role,snapshot?.attendance??null,snapshot?.payments??null,snapshot?.approvals??null,snapshot?.inbox??null,now);
 async function act(game:HomeGame,action:{choice:string}|{waitlist:true}){
  if(lock.current||loading||!snapshot?.attendance||!snapshot.attendance.games.some(g=>g===game))return;
  const before=latest.current;lock.current={key:before.key,epoch:before.epoch};setBusy(true);setNotice(null);const active=()=>alive.current&&latest.current.key===before.key&&latest.current.epoch===before.epoch;
  let last:HomeAttendance|null=null;
  const read=async()=>{const report=await before.io.read(before.scope);if(!active())throw Error('Selected account or club changed.');last=report;const saved=report.games.find(g=>g.id===game.id);if(!saved)throw Error('This game is no longer scheduled or available.');return saved};
  try{
   const network={read,respond:(choice:string,seat:number|null)=>before.io.respond(game.id,choice,seat),join:()=>before.io.join(game.id),active};
   const result='choice' in action?await saveHomeRsvp(game,action.choice,network):await joinHomeWaitlist(game,network);
   if(active()){
    const savedReport=last as HomeAttendance|null;
    if(savedReport)setData(old=>old?.key===before.key?{...old,snapshot:{...old.snapshot,attendance:savedReport}}:old);
    setNotice({key:before.key,gameId:game.id,error:false,message:result.outcome==='saved'?'RSVP saved and verified on your account.':result.outcome==='already_saved'?'This RSVP was already saved and verified on your account.':result.outcome==='waiting'?'Waitlist entry verified. A seat is not reserved.':'This game is full. You can join the waitlist. No confirmation was recorded.'});
    if(result.outcome==='saved'||result.outcome==='waiting')before.io.changed?.();
   }
  }catch(e){if(active())setNotice({key:before.key,gameId:game.id,error:true,message:(e instanceof Error?e.message:'Saved attendance could not be verified.')+' Review the refreshed record before retrying.'})}
  finally{lock.current=null;if(alive.current){setBusy(false);reload.current()}}
 }
 return {snapshot,loading,busy,now,tasks,notice:notice?.key===key?notice:null,refresh:()=>reload.current(),respond:(g:HomeGame,choice:string)=>act(g,{choice}),join:(g:HomeGame)=>act(g,{waitlist:true})};
}
