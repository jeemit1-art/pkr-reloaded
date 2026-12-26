'use client';
import RecordMetric from '@/components/RecordMetric';
import {WorkspaceHeading} from '@/components/ProductWorkspace';
import type {RoomAvatarSources} from '@/lib/room-player-avatars';
import type {LeaderboardEntry} from '@/lib/api';
import styles from './ProductWorkspace.module.css';
type Props={club:string;roomId:string;leaders:LeaderboardEntry[];completed:number;onHistory:()=>void;avatarSources:RoomAvatarSources};
export default function PrivateClubResultsHero({club,roomId,leaders,completed}:Props){
 return <section className={styles.root} data-testid="private-club-results" aria-label="PKR club results">
  <WorkspaceHeading title="Results" description={club+' · Saved performance and game records'}/>
  <div className={styles.profileMetrics}>
   <RecordMetric bare className={styles.profileMetric} request={{kind:'games',title:'Completed games',roomId,filter:'settled'}} disabled={!roomId}><small>Settled games</small><strong>{completed}</strong><span>All-time saved games</span></RecordMetric>
   <RecordMetric bare className={styles.profileMetric} request={{kind:'leaders',title:'Ranked players',roomId}} disabled={!roomId}><small>Ranked players</small><strong>{leaders.length}</strong><span>With linked results</span></RecordMetric>
   <RecordMetric bare className={styles.profileMetric} request={{kind:'sessions',title:'Player sessions',roomId}} disabled={!roomId}><small>Player sessions</small><strong>{leaders.reduce((n,p)=>n+p.games_played,0)}</strong><span>Across recorded games</span></RecordMetric>
  </div>
 </section>;
}
