import test from 'node:test';
import assert from 'node:assert/strict';
import {parseTemplate,parseTemplates,parseChipPlan,chipSummary} from '../src/host-planning.ts';
const template={id:'a',name:'Friday',setup:{location:'Club',notes:'Bring chips',seats:'9',format:'tournament',small_blind:'',big_blind:'',starting_chips:'10000',game_password:'secret'},arrivalTimes:['19:00'],scheduled_at:100};
test('native templates retain allowed planning data only',()=>{
 const item=parseTemplate(template);
 assert.ok(item);assert.equal(item.setup.starting_chips,'10000');
 assert.equal('game_password' in item.setup,false);assert.equal('scheduled_at' in item,false);
 assert.equal(parseTemplate({...template,arrivalTimes:['19:00','19:00']}),null);
 assert.throws(()=>parseTemplates([template,template]));
});
test('chip inventory uses integer quantities and reports shortage',()=>{
 const input={players:9,rows:[{value:100,available:90,perPlayer:10}]};
 assert.equal(chipSummary(input).stack,1000);assert.equal(chipSummary(input).ready,true);
 assert.equal(chipSummary({...input,players:10}).ready,false);
 assert.throws(()=>parseChipPlan({...input,rows:[input.rows[0],input.rows[0]]}));
});
