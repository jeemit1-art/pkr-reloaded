import {test} from 'node:test';
import assert from 'node:assert/strict';
import {storeBillingGate} from '../scripts/store-billing-gate.mjs';
const source='a'.repeat(40);
const base={PKR_NATIVE_APPROVED_SOURCE_SHA:source,PKR_NATIVE_REVIEWED_CHANNEL:'testflight',PKR_NATIVE_LEGAL_REVIEW_REF:'fictional-legal-review',
 PKR_NATIVE_BUILD_PLATFORM:'ios',PKR_IOS_CLASSIFICATION_REF:'fictional-apple-classification',PKR_IOS_BILLING_REVIEW_REF:'fictional-apple-billing',
 PKR_IOS_LINK_REVIEW_REF:'fictional-apple-link-review',PKR_IOS_BILLING_MODE:'access_only_approved',PKR_IOS_DISTRIBUTION_APPROVED:'1'};
test('isolated store preflight requires exact-source, exact-channel and platform-specific reviewed access-only architecture',()=>{
 assert.deepEqual(storeBillingGate(base,'testflight',source),{platform:'ios',channel:'testflight',mode:'access_only_approved',source});
 for(const key of Object.keys(base)){
  const invalid={...base};delete invalid[key];assert.throws(()=>storeBillingGate(invalid,'testflight',source));
 }
 for(const patch of [{PKR_IOS_BILLING_MODE:'iap_required'},{PKR_IOS_BILLING_MODE:'unknown'},{PKR_IOS_DISTRIBUTION_APPROVED:'0'},
 {PKR_NATIVE_APPROVED_SOURCE_SHA:'b'.repeat(40)},{PKR_NATIVE_REVIEWED_CHANNEL:'production'},{EAS_BUILD_PLATFORM:'android'}])
  assert.throws(()=>storeBillingGate({...base,...patch},'testflight',source));
 assert.throws(()=>storeBillingGate(base,'production',source));
 assert.throws(()=>storeBillingGate(base,'playtest',source));
 assert.throws(()=>storeBillingGate(base,'testflight','main'));
});
test('Apple determination never authorises Google Play and vice versa',()=>{
 const android={...base,PKR_NATIVE_BUILD_PLATFORM:'android',PKR_NATIVE_REVIEWED_CHANNEL:'playtest'};
 assert.throws(()=>storeBillingGate(android,'playtest',source));
 Object.assign(android,{PKR_ANDROID_CLASSIFICATION_REF:'fictional-play-classification',PKR_ANDROID_BILLING_REVIEW_REF:'fictional-play-billing',
 PKR_ANDROID_LINK_REVIEW_REF:'fictional-play-link-review',PKR_ANDROID_BILLING_MODE:'access_only_approved',PKR_ANDROID_DISTRIBUTION_APPROVED:'1'});
 assert.equal(storeBillingGate(android,'playtest',source).platform,'android');
 assert.throws(()=>storeBillingGate({...android,PKR_NATIVE_REVIEWED_CHANNEL:'production'},'production','b'.repeat(40)));
});
