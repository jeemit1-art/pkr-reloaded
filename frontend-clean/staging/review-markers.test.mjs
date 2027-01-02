import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import {normalizeStagingReviewQuery,validStagingReviewQuery,reviewMarkersEnabled,initialReviewMarkers,cleanReviewPath,reviewPreferenceKey} from './review-marker-query.ts';
import {disposeStagingRootOnExit} from './review-marker-lifecycle.ts';
const read=p=>readFileSync(new URL(p,import.meta.url),'utf8');
test('ordinary staging defaults to annotated review; explicit clean mode and existing scope are preserved',()=>{
 for(const query of ['', 'room=sample', 'alerts=1', 'review=1', 'room=sample&review=1','utm_source=chatgpt.com','review=1&utm_source=chatgpt.com']){
  assert(validStagingReviewQuery(new URLSearchParams(query)),query);assert(reviewMarkersEnabled(new URLSearchParams(query)),query);
 }
 for(const query of ['review=0','review=0&room=sample&alerts=1','review=0&utm_source=chatgpt.com']){
  assert(validStagingReviewQuery(new URLSearchParams(query)),query);assert(!reviewMarkersEnabled(new URLSearchParams(query)),query);
 }
 const raw=new URLSearchParams('room=sample&review=1&utm_source=chatgpt.com&utm_medium=referral&utm_source=other&alerts=1');
 const clean=normalizeStagingReviewQuery(raw);
 assert.equal(clean?.toString(),'room=sample&review=1&alerts=1');
 assert(raw.has('utm_source'),'normalisation must not mutate the source');
 assert.equal(cleanReviewPath(new URL('https://staging.mypkr.app/pkr-review/index.html?room=sample&review=1&utm_source=chatgpt.com#Players'),new URLSearchParams('room=sample&review=1')),'/pkr-review/index.html?room=sample&review=1#Players');
 assert.equal(reviewPreferenceKey,'pkr-staging-review-display-v1');
 for(const mode of ['', 'review=1']){
  const q=new URLSearchParams(mode);
  assert(initialReviewMarkers(q,false,'hidden'),'A new visit must display markers');
  assert(initialReviewMarkers(q,true,null));
  assert(initialReviewMarkers(q,true,'shown'));
  assert(!initialReviewMarkers(q,true,'hidden'),'Reload keeps the tab-local hidden preference');
 }
 assert(!initialReviewMarkers(new URLSearchParams('review=0'),false,'shown'));
 assert(!initialReviewMarkers(new URLSearchParams('review=0'),true,'shown'));
 assert(!initialReviewMarkers(new URLSearchParams('review=1&code=bad'),true,'shown'));
});
test('unexpected credentials, redirects, unknown keys and duplicate marker flags fail closed',()=>{
 for(const query of ['review=','review=true','review=1&review=1','review=0&review=1','review=1&code=unexpected','review=1&token=fake','extra=1','review=1&utm_source=chatgpt.com&code=unexpected','utm_source=chatgpt.com&redirect=https%3A%2F%2Fexample.invalid','utm_source=chatgpt.com&access_token=fake','utm_unknown=bad','utm_source=chatgpt.com&state=fake']){
  assert.equal(normalizeStagingReviewQuery(new URLSearchParams(query)),null,query);
  assert(!validStagingReviewQuery(new URLSearchParams(query)),query);assert(!reviewMarkersEnabled(new URLSearchParams(query)),query);
 }
});
test('staging entry is sole importer; origin/path check precedes mounting; production remains unmarked',()=>{
 const entry=read('./entry.tsx'),production=read('../production/entry.tsx'),app=read('../app/workspace.tsx'),notes=read('./review-markers.tsx'),css=read('./review-markers.css');
 assert(entry.includes('normalizeStagingReviewQuery(query)')&&entry.includes("origin==='https://staging.mypkr.app'")&&entry.includes('location.pathname!==reviewPath||cleanQuery===null'));
 assert(entry.indexOf('if(!sameOriginReview||!allowed')<entry.indexOf('root.render(<StagingWorkspace/>'));
 assert(entry.indexOf('location.replace(cleanReviewPath')>entry.indexOf('if(!sameOriginReview||!allowed'));
 assert(entry.indexOf('location.replace(cleanReviewPath')<entry.indexOf('root.render(<StagingWorkspace/>'));
 assert(entry.indexOf('disposeStagingRootOnExit(root)')<entry.indexOf('root.render(<StagingWorkspace/>'));
 assert(!production.includes('review-marker-lifecycle'));
 assert(!production.includes('review-markers')&&production.includes('<Workspace/>')&&production.includes("['room','alerts'].includes(k)"));
 assert(app.includes('{reviewNotes?.(section)}<ConnectionNotice/>')&&!app.includes('review-markers'));
 assert(!/fetch\(|localStorage|api\.|history\.|location\.(replace|assign|reload)/.test(notes));
 assert(notes.includes('sessionStorage.getItem(reviewPreferenceKey)')&&notes.includes("sessionStorage.setItem(reviewPreferenceKey,marked?'shown':'hidden')"));
 assert(notes.includes('const hide=()=>setMarked(false)'));
 for(const section of ['Home','Games','Players','Results','Payments','Account'])assert(css.includes('data-section="'+section+'"'));
});

test('terminal document exit disposes the staged React root exactly once; BFCache preserves it',()=>{
 const target=new EventTarget(),calls=[];
 const event=(persisted)=>Object.defineProperty(new Event('pagehide'),'persisted',{value:persisted});
 const remove=disposeStagingRootOnExit({unmount:()=>calls.push('unmount')},target);
 target.dispatchEvent(event(true));target.dispatchEvent(new Event('pageshow'));
 assert.deepEqual(calls,[],'History cache must preserve the mounted workspace');
 target.dispatchEvent(event(false));target.dispatchEvent(event(false));
 assert.deepEqual(calls,['unmount'],'Dispose the departing root exactly once');
 remove();
 const disconnected=new EventTarget();let count=0;
 const off=disposeStagingRootOnExit({unmount:()=>count++},disconnected);
 off();disconnected.dispatchEvent(event(false));assert.equal(count,0);
 const lifecycle=read('./review-marker-lifecycle.ts');
 assert(!/fetch\(|localStorage|sessionStorage|api\.|beforeunload|location\.(replace|assign|reload)/.test(lifecycle),'No auth, storage, request, or navigation side effects');
});
