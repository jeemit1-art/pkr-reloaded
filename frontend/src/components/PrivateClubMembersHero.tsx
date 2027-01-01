'use client';
import PkrGlyph from '@/components/PkrGlyph';
import type {ReactNode} from 'react';
type Props={club:string;section:'roster'|'invite'|'requests';onInvite?:()=>void;invitationMetric?:ReactNode};
export default function PrivateClubMembersHero({club,section,onInvite,invitationMetric}:Props){
 return <section data-testid="private-club-players" data-pkr-v5-owned="players-heading" className="v5-owned-heading" aria-label={'Players in '+club}><header className="page-head" data-pkr-workspace-heading="true"><div><div className="eyebrow">{club}</div><h1>Players</h1><p>{section==='invite'?'Manage invitations and club access.':section==='requests'?'Review membership and recovery requests.':'Your club members and their performance.'}</p></div>{onInvite&&<div className="head-actions"><button className="btn primary" type="button" onClick={onInvite}><PkrGlyph name="user-add" size={17}/>Invite player</button></div>}</header>{invitationMetric&&<div className="pkr-player-invitation-summary">{invitationMetric}</div>}</section>;
}
