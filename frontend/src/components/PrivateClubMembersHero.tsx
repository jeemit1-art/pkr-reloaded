'use client';
import PkrGlyph from '@/components/PkrGlyph';
import type {EventMember} from '@/lib/api';
import {WorkspaceHeading} from '@/components/ProductWorkspace';
import ms from './PlayersWorkspace.module.css';
type Props={club:string;members:EventMember[]};
export default function PrivateClubMembersHero({club,members}:Props){
 return <section data-testid="private-club-players" aria-label={'Players in '+club}>
  <WorkspaceHeading title="Players" eyebrow={club} description="Your club members and their performance." actions={<span className={ms.count} data-pkr-members-count="true"><PkrGlyph name="members" size={20}/><strong>{members.length}</strong> club members</span>}/>
 </section>;
}
