'use client';
import PkrGlyph from '@/components/PkrGlyph';
import RecordMetric from '@/components/RecordMetric';
import PkrBrandMark from '@/components/PkrBrandMark';
import type {RoomAvatarSources} from '@/lib/room-player-avatars';
import type {LeaderboardEntry} from '@/lib/api';
type Props={club:string;roomId:string;leaders:LeaderboardEntry[];completed:number;onHistory:()=>void;avatarSources:RoomAvatarSources};
export default function PrivateClubResultsHero({club,roomId,leaders,completed}:Props){
 return <section className="pkr-pc-results-hero pkr-no-results" data-testid="private-club-results" aria-label="PKR club results">
   <span className="pkr-no-results-chip" aria-hidden="true"><PkrBrandMark/></span>
   <div className="pkr-pc-results-heading"><span className="pkr-pc-overline"><PkrGlyph name="trophy" size={15}/> SAVED GAME RESULTS</span>
     <h1>Results</h1><p>{club}</p>
   </div>
   <div className="pkr-pc-results-ribbon">
    <RecordMetric bare request={{kind:'games',title:'Completed games',roomId,filter:'settled'}}><strong>{completed}</strong><small>Completed games</small></RecordMetric>
    <RecordMetric bare request={{kind:'leaders',title:'Ranked players',roomId}}><strong>{leaders.length}</strong><small>Ranked players</small></RecordMetric>
   </div>
  </section>;
}
