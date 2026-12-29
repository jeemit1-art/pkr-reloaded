/** Pre-game/private club features only. No gameplay, paid checkout or payment
 * execution permission. Production requires a separately approved exact release. */
import type {Env} from './types';
export const hostFeatureScope=(e:Env)=>e.PKR_ENV==='staging'||(e.PKR_ENV==='production'&&/^[a-f0-9]{40}$/.test(e.PKR_RELEASE_COMMIT||'')&&e.PKR_HOST_FEATURES_APPROVED_COMMIT===e.PKR_RELEASE_COMMIT);
export const customTournamentReady=(e:Env)=>hostFeatureScope(e)&&e.PKR_TOURNAMENT_LATE_POLICY_V1==='1'&&e.PKR_FINANCIAL_ACTOR_AUDIT==='1'&&e.PKR_RSVP_V2==='1';
export const coordinationReady=(e:Env)=>hostFeatureScope(e)&&e.PKR_CLUB_COORDINATION_V1==='1';
export const advancedTournamentReady=(e:Env)=>hostFeatureScope(e)&&e.PKR_TOURNAMENT_ADVANCED_V1==='1';
export const invitationConfigurationReady=(e:Env)=>hostFeatureScope(e)&&e.PKR_INVITATIONS_V1==='1'&&e.PKR_RSVP_V2==='1'&&typeof e.PKR_CONTACT_KEY==='string'&&e.PKR_CONTACT_KEY.length>=32;
export function hostFeatureCapabilities(e:Env){return {version:1,custom_tournament:customTournamentReady(e),coordination:coordinationReady(e),advanced_tournament:advancedTournamentReady(e)} as const}
