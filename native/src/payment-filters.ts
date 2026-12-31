// Presentation-only legal status choices. Existing full-ledger History links
// keep all saved states; the clean History tab retains its completed/history
// scope. Do not reinterpret payment amounts or statuses.
export type FilterSection='outstanding'|'confirmations'|'history'|'reconciliation';
export type FilterStatus='all'|'owed'|'not_received'|'payer_claimed'|'paid'|'legacy';
export function paymentFilterOptions(section:FilterSection,completedHistory=false):FilterStatus[]{
 if(section==='outstanding')return ['all','owed','not_received'];
 if(section==='confirmations')return ['payer_claimed'];
 if(section==='history'&&completedHistory)return ['all','paid','legacy'];
 return ['all','paid','owed','payer_claimed','not_received','legacy'];
}
export function validPaymentFilter(section:FilterSection,value:unknown,completedHistory=false):FilterStatus{
 const choices=paymentFilterOptions(section,completedHistory);
 return choices.includes(value as FilterStatus)?value as FilterStatus:section==='confirmations'?'payer_claimed':section==='history'&&!completedHistory?'paid':'all';
}
export function paymentSectionIncludes(section:FilterSection,status:unknown,completedHistory=false,allOpen=false){
 if(section==='outstanding')return status==='owed'||status==='not_received'||allOpen&&status==='payer_claimed';
 if(section==='confirmations')return status==='payer_claimed';
 if(section==='history'&&completedHistory)return status==='paid'||status==='legacy';
 return status==='owed'||status==='not_received'||status==='payer_claimed'||status==='paid'||status==='legacy';
}
