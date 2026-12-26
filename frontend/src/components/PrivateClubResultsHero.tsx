'use client';
import {WorkspaceHeading,WorkspaceAction} from '@/components/ProductWorkspace';
import type {RoomAvatarSources} from '@/lib/room-player-avatars';
import type {LeaderboardEntry} from '@/lib/api';
type Props={club:string;roomId:string;leaders:LeaderboardEntry[];completed:number;onHistory:()=>void;avatarSources:RoomAvatarSources;onProfile?:()=>void};
export default function PrivateClubResultsHero({club,roomId,onProfile}:Props){
 return <section data-testid="private-club-results" aria-label="PKR club results"><WorkspaceHeading title="Results" eyebrow={club} description="Club standings, performance and saved records." actions={<WorkspaceAction icon="members" disabled={!roomId} onClick={onProfile}>My player profile</WorkspaceAction>}/></section>;
}
