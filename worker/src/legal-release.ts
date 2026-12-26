/** Candidate legal version. This is not a legal opinion or merchant approval.
 * Only an independently approved version may be offered to new paid hosts.
 * Existing accounts, privacy requests and billing recovery remain accessible.
 */
import type {Env} from './types';
export const LEGAL_VERSION='2026-12-25-v1';
export function legalLaunchApproved(env:Env){
  return env.PKR_LEGAL_APPROVED_VERSION===LEGAL_VERSION&&
    env.PKR_LEGAL_WEB_SCOPE_APPROVED==='1'&&env.PKR_PRIVACY_OPERATIONS_APPROVED==='1';
}
export function acceptsCurrentTerms(value:unknown){
  if(!value||typeof value!=='object'||Array.isArray(value))return false;
  const v=value as Record<string,unknown>;
  return v.version===LEGAL_VERSION&&v.adult===true&&v.lawfulUse===true&&v.recurringPayment===true;
}
// These fixed values deliberately do not change with a retry; a different
// policy version must not silently reuse a previous checkout reservation.
export const legalMetadata={
  pkr_terms_version:LEGAL_VERSION,pkr_adult_declared:'yes',
  pkr_lawful_use_declared:'yes',pkr_recurring_payment_accepted:'yes',
} as const;
export function verifiedLegalMetadata(value:unknown){
  return !!value&&typeof value==='object'&&Object.entries(legalMetadata).every(([k,v])=>(value as Record<string,unknown>)[k]===v);
}
