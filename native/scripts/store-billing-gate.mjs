/** Operator attestation only, not evidence of platform approval.
 * This source contains an access-only membership display. It contains no
 * StoreKit or Play Billing purchase/restore integration. Do not select an
 * alternate policy classification merely to pass this preflight.
 */
const sha=value=>typeof value==='string'&&/^[a-f0-9]{40}$/.test(value);
const reference=value=>typeof value==='string'&&/^[A-Za-z0-9][A-Za-z0-9._:/-]{5,159}$/.test(value);
const require=(value,message)=>{if(!value)throw Error(message);};
export function storeBillingGate(env,channel,source){
 require(['testflight','playtest','production'].includes(channel),'Unknown store release channel');
 const platform=env.EAS_BUILD_PLATFORM||env.PKR_NATIVE_BUILD_PLATFORM;
 require(platform==='ios'||platform==='android','Explicit native build platform required for store signing');
 if(env.EAS_BUILD_PLATFORM&&env.PKR_NATIVE_BUILD_PLATFORM)
  require(env.EAS_BUILD_PLATFORM===env.PKR_NATIVE_BUILD_PLATFORM,'Native platform mismatch');
 require(channel==='production'||(channel==='testflight'?platform==='ios':platform==='android'),'Store channel/platform mismatch');
 require(sha(source)&&env.PKR_NATIVE_APPROVED_SOURCE_SHA===source,'Store release requires approval evidence for the exact source commit');
 require(env.PKR_NATIVE_REVIEWED_CHANNEL===channel,'Review evidence must cover the selected distribution channel');
 require(reference(env.PKR_NATIVE_LEGAL_REVIEW_REF),'Record legal and jurisdiction review evidence before store signing');
 const prefix=platform==='ios'?'PKR_IOS':'PKR_ANDROID';
 require(reference(env[prefix+'_CLASSIFICATION_REF']),'Record platform classification evidence before store signing');
 require(reference(env[prefix+'_BILLING_REVIEW_REF']),'Record platform billing policy determination before store signing');
 require(env[prefix+'_BILLING_MODE']==='access_only_approved','Access-only billing is not approved; native store purchase architecture remains blocked');
 require(reference(env[prefix+'_LINK_REVIEW_REF']),'Review existing browser workspace, invitation, recovery and privacy navigation');
 require(env[prefix+'_DISTRIBUTION_APPROVED']==='1','Store distribution requires explicit platform-specific operator approval');
 return {platform,channel,mode:'access_only_approved',source};
}
