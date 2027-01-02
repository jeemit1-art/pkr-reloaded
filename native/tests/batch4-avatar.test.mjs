import test from 'node:test';import assert from 'node:assert/strict';import * as na from '../src/batch4-avatar.ts';import * as wa from '../../frontend/src/lib/batch4-avatar.ts';
for(const [label,a] of [['web',wa],['native',na]]){
 test(label+' avatar candidates are ordered, deduplicated and explicit emoji preserved',()=>{const club='data:image/jpeg;base64,YQ==',google='https://lh3.googleusercontent.com/example';assert.deepEqual(a.avatarSources(club,google),[club,google]);assert.deepEqual(a.avatarSources(null,google,'♠️'),[]);assert.deepEqual(a.avatarSources(google,google),[google]);assert.deepEqual(a.avatarSources('javascript:invalid',google),[google]);assert.equal(a.avatarInitials('Test Player'),'TP');});
}
