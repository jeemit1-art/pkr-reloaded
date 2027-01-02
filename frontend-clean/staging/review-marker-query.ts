// Staging only. Preserve the original query restrictions and permit exactly
// one opt-in presentation flag. This flag is never an identity or club scope.
export function validStagingReviewQuery(query:URLSearchParams):boolean{
 const marker=query.getAll('review');
 return Array.from(query.keys()).every(k=>['room','alerts','review'].includes(k))&&
  (marker.length===0||marker.length===1&&marker[0]==='1');
}
export function reviewMarkersEnabled(query:URLSearchParams):boolean{
 return validStagingReviewQuery(query)&&query.get('review')==='1';
}
export function withoutReviewMarker(url:URL):string{
 const next=new URL(url.href);
 next.searchParams.delete('review');
 return next.pathname+next.search+next.hash;
}
