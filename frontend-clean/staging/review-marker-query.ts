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
// A display preference only, scoped to this tab and a reload of this
// document. An ordinary link/new navigation always uses the URL's mode.
// Do not mutate history to hide a visual overlay: WebKit repeatedly crashed
// on navigation after replacing a hash-route's query and reloading it.
export const reviewPreferenceKey='pkr-staging-review-display-v1';
export function initialReviewMarkers(query:URLSearchParams,reloading:boolean,saved:string|null):boolean{
 return reviewMarkersEnabled(query)&&!(reloading&&saved==='hidden');
}
export function cleanReviewPath(url:URL,clean:URLSearchParams):string{
 const search=clean.toString();
 return url.pathname+(search?'?'+search:'')+url.hash;
}
