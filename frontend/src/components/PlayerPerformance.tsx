'use client';
import {useEffect,useState} from 'react';
import {useRouter} from 'next/navigation';
import {api,fmtSign,fmtDate,type Game,type LeaderboardEntry,type GamePlayer} from '@/lib/api';

type Row={game:Game;player:GamePlayer};
const amount=(n:unknown):n is number=>typeof n==='number'&&Number.isSafeInteger(n);
const tone=(n:number)=>n>0?'gain':n<0?'loss':'normal';
export default function PlayerPerformance({roomId,memberId,leader}:{roomId:string;memberId:string;leader:LeaderboardEntry}){
 const router=useRouter(),[open,setOpen]=useState(false),[limit,setLimit]=useState(5),[refresh,setRefresh]=useState(0),[loading,setLoading]=useState(false),[error,setError]=useState(''),[rows,setRows]=useState<Row[]>([]),[missing,setMissing]=useState(0);
 const refKey=JSON.stringify(leader.source_game_players||null);
 useEffect(()=>{
  if(!open)return;
  let active=true;
  setLoading(true);setError('');setRows([]);setMissing(0);
  async function load(){
   try{
    const [all,leaders]=await Promise.all([api.games.list(roomId,'settled'),api.events.leaderboard(roomId)]);
    if(!active)return;
    const person=leaders.find(p=>p.user_id===memberId);
    if(!person||person.identity_review_required||!Array.isArray(person.source_game_players))throw Error('Your linked history needs verification before a personal performance trend can be shown.');
    const byGame=new Map<string,Set<string>>();
    for(const ref of person.source_game_players){
     if(typeof ref.game_id!=='string'||typeof ref.user_id!=='string')continue;
     const ids=byGame.get(ref.game_id)||new Set<string>();ids.add(ref.user_id);byGame.set(ref.game_id,ids);
    }
    const games=[...new Map(all.filter(g=>g.event_id===roomId&&g.status==='settled'&&byGame.has(g.id)).map(g=>[g.id,g])).values()].sort((a,b)=>b.scheduled_at-a.scheduled_at);
    const wanted=games.slice(0,limit),result:Row[]=[];
    let unavailable=Math.max(0,Math.min(byGame.size,limit)-wanted.length);
    for(let i=0;i<wanted.length;i+=4){
     if(!active)return;
     const batch=wanted.slice(i,i+4);
     const saved=await Promise.allSettled(batch.map(g=>api.games.get(g.id)));
     if(!active)return;
     saved.forEach((r,index)=>{
      const game=batch[index];
      if(r.status!=='fulfilled'||r.value.id!==game.id||r.value.event_id!==roomId||r.value.status!=='settled'||!Array.isArray(r.value.players)){unavailable++;return;}
      const ids=byGame.get(game.id);
      const matches=r.value.players.filter(p=>ids?.has(p.user_id));
      if(matches.length!==1||ids?.size!==1||!amount(matches[0].net)){unavailable++;return;}
      result.push({game,player:matches[0]});
     });
    }
    if(active){setRows(result);setMissing(unavailable);setLoading(false);}
   }catch(e){if(active){setError(e instanceof Error?e.message:'Could not verify linked game records.');setLoading(false);}}
  }
  void load();
  return()=>{active=false};
 },[open,roomId,memberId,limit,refresh,refKey]);
 const net=rows.reduce((n,r)=>n+Number(r.player.net),0);
 const complete=missing===0&&Number.isSafeInteger(net);
 const profitable=rows.filter(r=>Number(r.player.net)>0).length;
 return <section className="pkr-smart" aria-label="My game performance">
  <header className="pkr-smart-heading"><div><span className="pkr-smart-kicker">MY HISTORY</span><h2>My performance</h2><p>Explore your own verified, saved results.</p></div><button type="button" className="pkr-smart-button" aria-expanded={open} onClick={()=>setOpen(v=>!v)}>{open?'Hide performance':'Explore results'}</button></header>
  {open&&<>
   <div className="pkr-smart-actions">{[5,10,20].map(n=><button type="button" key={n} className={limit===n?'pkr-smart-primary':'pkr-smart-button'} aria-pressed={limit===n} onClick={()=>setLimit(n)}>Last {n} games</button>)}</div>
   {loading?<p role="status">Checking your linked game records…</p>:error?<><p role="alert">{error}</p><button type="button" className="pkr-smart-button" onClick={()=>setRefresh(v=>v+1)}>Retry</button></>:<>
    {missing>0&&<p role="alert">{missing} linked game record{missing===1?' could':'s could'} not be verified. No overall result is shown for an incomplete selection.</p>}
    <div className="pkr-smart-stat-row"><div><span>Verified games</span><strong>{rows.length}</strong></div><div><span>Net recorded result</span><strong data-tone={complete&&rows.length?tone(net):'normal'}>{complete&&rows.length?fmtSign(net):'—'}</strong></div><div><span>Positive results</span><strong>{complete&&rows.length?profitable+' / '+rows.length:'—'}</strong></div></div>
    {!rows.length?<p>No verified linked results in this selection.</p>:<div className="pkr-smart-records">{rows.map(({game,player})=><button type="button" className="pkr-smart-record-row" key={game.id} onClick={()=>router.push('/games/'+encodeURIComponent(game.id))}><span><strong>{fmtDate(game.scheduled_at)}</strong><small>{game.location||'Venue not recorded'}</small></span><strong data-tone={tone(Number(player.net))}>{fmtSign(Number(player.net))}</strong></button>)}</div>}
    <p className="pkr-smart-muted">Historical results only, not predictions. Unlinked names are not matched automatically. Tap a result to inspect the saved game.</p>
   </>}
  </>}
 </section>
}
