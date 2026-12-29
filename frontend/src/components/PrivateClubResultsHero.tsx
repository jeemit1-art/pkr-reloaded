'use client';
import PkrGlyph from '@/components/PkrGlyph';
import type {RoomAvatarSources} from '@/lib/room-player-avatars';
import type {LeaderboardEntry} from '@/lib/api';
type Props={club:string;roomId:string;leaders:LeaderboardEntry[];completed:number;onHistory:()=>void;avatarSources:RoomAvatarSources;onProfile?:()=>void};
export default function PrivateClubResultsHero({club,roomId,onProfile}:Props){
 return <section data-testid="private-club-results" data-pkr-v5-owned="results-heading" className="v5-owned-heading" aria-label="PKR club results"><header className="page-head" data-pkr-workspace-heading="true"><div><div className="eyebrow">{club}</div><h1>Results</h1><p>Club standings, performance and saved records.</p></div><div className="head-actions"><button className="btn" type="button" disabled={!roomId} onClick={onProfile}><PkrGlyph name="members" size={17}/>My player profile</button></div></header></section>;
}
