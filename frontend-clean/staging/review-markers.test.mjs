import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import {validStagingReviewQuery,reviewMarkersEnabled,withoutReviewMarker} from './review-marker-query.ts';
const read=p=>readFileSync(new URL(p,import.meta.url),'utf8');
test('exact opt-in flag only, no unexpected callbacks or duplicates',()=>{
 for(const query of ['', 'room=sample', 'alerts=1', 'review=1', 'room=sample&review=1']){
  assert(validStagingReviewQuery(new URLSearchParams(query)));assert.equal(reviewMarkersEnabled(new URLSearchParams(query)),query.includes('review=1'));
 }
 for(const query of ['review=0','review=','review=true','review=1&review=1','review=1&code=unexpected','review=1&token=fake','extra=1']){
  assert(!validStagingReviewQuery(new URLSearchParams(query)));assert(!reviewMarkersEnabled(new URLSearchParams(query)));
 }
 assert.equal(withoutReviewMarker(new URL('https://staging.mypkr.app/pkr-review/index.html?room=sample&review=1#Players')),'/pkr-review/index.html?room=sample#Players');
});
test('staging entry is sole importer; clean and production entry remain unmarked',()=>{
 const entry=read('./entry.tsx'),production=read('../production/entry.tsx'),app=read('../app/workspace.tsx'),notes=read('./review-markers.tsx'),css=read('./review-markers.css');
 assert(entry.includes('validStagingReviewQuery(query)')&&entry.includes("origin==='https://staging.mypkr.app'")&&entry.includes('<StagingWorkspace/>'));
 assert(!production.includes('review-markers')&&production.includes('<Workspace/>')&&production.includes("['room','alerts'].includes(k)"));
 assert(app.includes('{reviewNotes?.(section)}<ConnectionNotice/>')&&!app.includes('review-markers'));
 assert(!/fetch\(|localStorage|sessionStorage|api\./.test(notes.replace('// No account data, API, navigation handlers or localStorage are used here.','')));
 assert(notes.includes('withoutReviewMarker(new URL(location.href))')&&notes.includes('setMarked(false)'));
 for(const section of ['Home','Games','Players','Results','Payments','Account'])assert(css.includes('data-section="'+section+'"'));
});
