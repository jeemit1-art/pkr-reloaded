'use client';
import RecordMetric from '@/components/RecordMetric';
import PkrGlyph from '@/components/PkrGlyph';
import RoomPlayerAvatar,{useRoomPlayerAvatarSources} from '@/components/RoomPlayerAvatar';


import {useMemo,useState} from 'react';
import {fmtSign,type LeaderboardEntry} from '@/lib/api';

type SortKey='net'|'average'|'profitable'|'games';
type BoardProps={
  roomId?:string;
  leaders:LeaderboardEntry[];
  settledGames:number;
  onSelectPlayer:(name:string)=>void;
  onSelectProfile?:(id:string)=>void;
};

const sortLabels:Record<SortKey,string>={
  net:'Total net',
  average:'Average per game',
  profitable:'Profitable games',
  games:'Games played',
};

export default function StandingsBoard({leaders,settledGames,onSelectPlayer,onSelectProfile,roomId}:BoardProps){
  const avatarSources=useRoomPlayerAvatarSources(roomId||'');
  const [sort,setSort]=useState<SortKey>('net');
  const [query,setQuery]=useState('');
  const [minGames,setMinGames]=useState(false);
  const getAvg=(p:LeaderboardEntry)=>p.games_played?p.total_net/p.games_played:0;
  const rows=useMemo(()=>{
    const q=query.trim().toLocaleLowerCase();
    return [...leaders].filter(p=>(!minGames||p.games_played>=3)&&(!q||p.display_name.toLocaleLowerCase().includes(q)))
      .sort((a,b)=>{
        const value=(p:LeaderboardEntry)=>sort==='average'?getAvg(p):sort==='profitable'?p.games_won:sort==='games'?p.games_played:p.total_net;
        return value(b)-value(a)||b.total_net-a.total_net||a.display_name.localeCompare(b.display_name);
      });
  },[leaders,sort,query,minGames]);
  const playerSessions=leaders.reduce((n,p)=>n+p.games_played,0);

  const record=(label:string,value:number,request:Parameters<typeof RecordMetric>[0]['request'])=><RecordMetric bare key={label} request={request}><span>{label}</span><strong>{value}</strong><small>Saved club records</small></RecordMetric>;
  return <section className="v5-owned-room-standings" data-pkr-v5-owned="room-standings" aria-label="Poker room player standings">
    <header className="section-heading"><div><span className="eyebrow">PLAYER PERFORMANCE</span><h1>Standings</h1><p>All-time settled records · unfinished games are not ranked.</p></div></header>
    <div className="v5-owned-metrics" aria-label="Saved club totals">
      {record('Ranked players',leaders.length,{kind:'leaders',title:'Ranked players',roomId})}
      {record('Settled games',settledGames,{kind:'games',title:'Settled games',roomId,filter:'settled'})}
      {record('Player sessions',playerSessions,{kind:'sessions',title:'Player sessions',roomId})}
    </div>
    {leaders.length?<>
      <header className="section-heading"><div><h2>Player standings</h2><p>Settled records · ranked by {sortLabels[sort].toLowerCase()}</p></div></header>
      <div className="leader-toolbar">
        <label><span>Search players</span><input aria-label="Search standings by player name" type="search" placeholder="Find a player…" value={query} onChange={e=>setQuery(e.target.value)}/></label>
        <label><span>Rank by</span><select aria-label="Sort player standings" value={sort} onChange={e=>setSort(e.target.value as SortKey)}>{(Object.keys(sortLabels) as SortKey[]).map(key=><option key={key} value={key}>{sortLabels[key]}</option>)}</select></label>
        <label className="check"><input type="checkbox" checked={minGames} onChange={e=>setMinGames(e.target.checked)}/><span>3+ games</span></label>
      </div>
      <div className="v5-owned-leaders" aria-label="Ranked player list">
        {rows.length?rows.map((p,i)=><button type="button" className="leader-row" key={p.user_id||p.display_name} onClick={()=>onSelectProfile&&p.user_id?onSelectProfile(p.user_id):onSelectPlayer(p.display_name)} aria-label={'Open '+p.display_name+' profile, '+fmtSign(p.total_net)+' total net'}>
          <span className="rank" data-pkr-room-rank="true">{String(i+1).padStart(2,'0')}</span>
          <RoomPlayerAvatar player={p} sources={avatarSources} className="pkr-standings-avatar"/>
          <span className="leader-name"><strong>{p.display_name}</strong><small>{p.games_played} games · {p.games_won} profitable · {p.games_played?Math.round(p.games_won/p.games_played*100):0}%</small></span>
          <span className="leader-value"><strong data-tone={sort==='games'||sort==='profitable'?'neutral':p.total_net<0?'loss':p.total_net>0?'gain':'neutral'}>{sort==='average'?fmtSign(Math.round(getAvg(p))):sort==='games'?p.games_played:sort==='profitable'?p.games_won:fmtSign(p.total_net)}</strong><small>{sort==='average'?'Average / game':sort==='games'?'Games':sort==='profitable'?'Profitable':'Net result'}</small></span><PkrGlyph name="chevron-right" size={16}/>
        </button>):<p className="empty">No players match this selection. <button type="button" className="btn" onClick={()=>{setQuery('');setMinGames(false)}}>Clear filters</button></p>}
      </div>
      <p className="form-note">“Profitable” means a positive net result for a settled game, not necessarily first place. Net results are not payments received. Select a player to inspect their underlying records.</p>
    </>:<div className="empty"><h2>The table is waiting</h2><p>Settle your first game to begin tracking standings.</p></div>}
  </section>;
}
