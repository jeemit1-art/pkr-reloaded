'use client';
import PkrGlyph from '@/components/PkrGlyph';
import type {EventMember} from '@/lib/api';
type Props={club:string;members:EventMember[];onInvite?:()=>void};
export default function PrivateClubMembersHero({club,members,onInvite}:Props){
 return <section data-testid="private-club-players" data-pkr-v5-owned="players-heading" className="v5-owned-heading" aria-label={'Players in '+club}><header className="page-head" data-pkr-workspace-heading="true"><div><div className="eyebrow">{club}</div><h1>Players</h1><p>Your club members and their performance.</p></div><div className="head-actions"><span className="member-count" data-pkr-members-count="true"><strong>{members.length}</strong> club members</span>{onInvite&&<button className="btn primary" type="button" onClick={onInvite}><PkrGlyph name="user-add" size={17}/>Invite player</button>}</div></header></section>;
}
