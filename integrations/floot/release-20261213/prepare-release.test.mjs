import {test} from 'node:test';
import assert from 'node:assert/strict';
import {prepareRelease} from './prepare-release.mjs';
const version=1797050675144;
const p='endpoints/pkr-live_POST.schema.ts',q='helpers/pkrRequestError.tsx';
const source={[p]:'import {schema as existingSchema} from "./pkr-staging_POST.schema";\nconst liveRead=existingSchema.refine(predicate);\nexport const schema=liveRead;',[q]:'old error'};
const manifest={replace:{[p]:[['import {schema as existingSchema} from "./pkr-staging_POST.schema";','import {PkrError} from "../helpers/pkrRequestError";'],['const liveRead=existingSchema.refine(predicate);','const liveRead=independentReadSchema;'],['export const schema=liveRead;','export const schema=googleAndLiveReadSchema;']]},addOrReplace:{[q]:'export class PkrError extends Error {}'}};
test('combines sequential edits into a single versioned atomic patch',()=>{
 const r=prepareRelease(manifest,source,version);
 assert.equal(r.request.expected_version,version);
 assert.equal(r.summary.fileCount,2);
 assert.equal(r.request.patch.split('*** Begin Patch').length,2);
 assert.equal(r.request.patch.split('*** End Patch').length,2);
 assert.ok(r.files[p].includes('googleAndLiveReadSchema'));
 assert.ok(!r.files[p].includes('pkr-staging_POST.schema'));
 assert.equal(source[q],'old error')
});
test('refuses absent or ambiguous anchors without partial writes',()=>{
 assert.throws(()=>prepareRelease(manifest,{...source,[p]:'unrelated source'},version),/anchor/);
 assert.throws(()=>prepareRelease(manifest,{...source,[p]:source[p]+'\n'+source[p]},version),/ambiguous/);
 assert.throws(()=>prepareRelease(manifest,source,0),/actual current/);
});
test('refuses surviving dependency cycles and invalid paths',()=>{
 assert.throws(()=>prepareRelease({replace:{},addOrReplace:{[q]:'new'}},source,version),/cycle/);
 assert.throws(()=>prepareRelease({replace:{},addOrReplace:{'helpers/../secret.ts':'invalid'}},source,version),/invalid/i)
});
test('does not overwrite a file twice or emit a redundant update',()=>{
 assert.throws(()=>prepareRelease({replace:{[q]:[['old error','new error']]},addOrReplace:{[q]:'other'}},source,version),/conflicting/i);
 assert.throws(()=>prepareRelease({replace:{},addOrReplace:{[q]:'old error'}},{[q]:'old error'},version),/No actual/)
});
