// Staging only. Tracking parameters are discarded, never interpreted or
// persisted. No account, authentication, redirect or club scope is added.
// The origin/path check is performed by entry.tsx before mounting Workspace.
const functionalKeys=new Set(['room','alerts','review']);
const trackingKeys=new Set(['utm_source','utm_medium','utm_campaign','utm_content','utm_term','utm_id','utm_source_platform','utm_creative_format','utm_marketing_tactic']);
export function normalizeStagingReviewQuery(query:URLSearchParams):URLSearchParams|null{
 const clean=new URLSearchParams(query);
 for(const key of query.keys()){
  if(trackingKeys.has(key))clean.delete(key);
  else if(!functionalKeys.has(key))return null;
 }
 const marker=clean.getAll('review');
 if(marker.length>1||marker.length===1&&!['0','1'].includes(marker[0]))return null;
 return clean;
}
export function validStagingReviewQuery(query:URLSearchParams):boolean{
 return normalizeStagingReviewQuery(query)!==null;
}
export function reviewMarkersEnabled(query:URLSearchParams):boolean{
 const clean=normalizeStagingReviewQuery(query);
 // The owner requested visible annotations on staging. Default on after
 // ordinary sign-in/dashboard handoff; an explicit 0 is the clean design.
 return clean!==null&&clean.get('review')!=='0';
}
export function reviewMarkerPath(url:URL,enabled:boolean):string{
 const clean=normalizeStagingReviewQuery(url.searchParams);
 if(!clean)throw Error('Invalid staging review URL');
 clean.set('review',enabled?'1':'0');
 return url.pathname+'?'+clean.toString()+url.hash;
}
