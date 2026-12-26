'use client';
import PkrGlyph from '@/components/PkrGlyph';
import type {EventMember} from '@/lib/api';

type Props={club:string;members:EventMember[]};

/**
 * Approved PKR directory intro. Real member count; no replica podium.
 * Rankings already belong to Results, and the live roster/invitation/approval
 * tabs immediately below are the single source of navigation actions.
 */
export default function PrivateClubMembersHero({club,members}:Props){
 return <section className="pkr-pc-members-hero pkr-no-members pkr-ed-workspace pkr-ed-page-head" aria-label={'Players in '+club} data-testid="private-club-players">
   <div className="pkr-pc-members-intro">
    <h1>Players</h1>
    <p>{club}</p>
   </div>
   <div className="pkr-pc-members-count"><PkrGlyph name="members" size={17}/><strong>{members.length}</strong> club members</div>

  </section>;
}
