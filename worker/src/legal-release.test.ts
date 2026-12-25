import {describe,it,expect} from 'vitest';
import type {Env} from './types';
import {LEGAL_VERSION,legalLaunchApproved,acceptsCurrentTerms,verifiedLegalMetadata,legalMetadata} from './legal-release';
describe('reviewed web commercial legal release',()=>{
 it('requires exact reviewed policy and independent scope/privacy approval',()=>{
   const env={PKR_LEGAL_APPROVED_VERSION:LEGAL_VERSION,PKR_LEGAL_WEB_SCOPE_APPROVED:'1',PKR_PRIVACY_OPERATIONS_APPROVED:'1'} as Env;
   expect(legalLaunchApproved(env)).toBe(true);
   for(const patch of [{PKR_LEGAL_APPROVED_VERSION:'old'},{PKR_LEGAL_WEB_SCOPE_APPROVED:'0'},{PKR_PRIVACY_OPERATIONS_APPROVED:undefined}])
     expect(legalLaunchApproved({...env,...patch})).toBe(false);
 });
 it('requires affirmative current consent, not missing or truthy values',()=>{
   const c={version:LEGAL_VERSION,adult:true,lawfulUse:true,recurringPayment:true};
   expect(acceptsCurrentTerms(c)).toBe(true);
   for(const v of [null,[],{}, {...c,version:'old'}, {...c,adult:'true'}, {...c,lawfulUse:false},{...c,recurringPayment:false}])
     expect(acceptsCurrentTerms(v)).toBe(false);
   expect(verifiedLegalMetadata(legalMetadata)).toBe(true);
   expect(verifiedLegalMetadata({...legalMetadata,pkr_terms_version:'old'})).toBe(false);
 });
});
