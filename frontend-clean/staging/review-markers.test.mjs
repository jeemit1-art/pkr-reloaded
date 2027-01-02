import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import {normalizeStagingReviewQuery,validStagingReviewQuery,reviewMarkersEnabled,reviewMarkerPath} from './review-marker-query.ts';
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
 assert.equal(reviewMarkerPath(new URL('https://staging.mypkr.app/pkr-review/index.html?room=sample&review=1&utm_source=chatgpt.com#Players'),false),'/pkr-review/index.html?room=sample&review=0#Players');
 assert.equal(reviewMarkerPath(new URL('https://staging.mypkr.app/pkr-review/index.html?room=sample&review=0#Players'),true),'/pkr-review/index.html?room=sample&review=1#Players');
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
 assert(entry.indexOf('if(!sameOriginReview||!allowed')<entry.indexOf('createRoot(mount).render(<StagingWorkspace/>'));
 assert(entry.indexOf('if(search!==query.toString())history.replaceState')<entry.indexOf('createRoot(mount).render(<StagingWorkspace/>'));
 assert(!production.includes('review-markers')&&production.includes('<Workspace/>')&&production.includes("['room','alerts'].includes(k)"));
 assert(app.includes('{reviewNotes?.(section)}<ConnectionNotice/>')&&!app.includes('review-markers'));
 assert(!/fetch\(|localStorage|sessionStorage|api\./.test(notes.replace('// No account data, API, navigation handlers or localStorage are used here.','')));
 assert(notes.includes('reviewMarkerPath(new URL(location.href),false)')&&notes.includes('setMarked(false)'));
 for(const section of ['Home','Games','Players','Results','Payments','Account'])assert(css.includes('data-section="'+section+'"'));
});
