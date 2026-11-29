'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),ts=require('typescript');
function load(name,deps={}){
 const source=fs.readFileSync(path.join(__dirname,'../src/lib',name+'.ts'),'utf8');
 const code=ts.transpileModule(source,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}}).outputText;
 const m={exports:{}};new Function('module','exports','require',code)(m,m.exports,n=>{if(n in deps)return deps[n];throw Error(n)});return m.exports;
}
const lib=load('smart-host',{'./game-status':load('game-status')});
const {moneyCents,parseTemplate,parseTemplates,chipSummary,reviewCsv,parseImported,scopeKey,recap,personalPlayer,savedActivity,brisbaneDate,focusGame}=lib;
assert.equal(moneyCents('100.01'),10001);for(const v of ['-1','1.001','2e3','1,000','', '=1'])assert.equal(moneyCents(v),null);
assert.equal(brisbaneDate(new Date('2026-11-29T16:30:00Z')),'2026-11-30');
const template={id:'t',name:'Friday',setup:{location:'Club',notes:'Arrive early',seats:'9',format:'cash',small_blind:'',big_blind:'',starting_chips:'',password:'secret',scheduled_at:'never'},arrivalTimes:['19:00']};
const parsed=parseTemplate(template);assert(parsed);assert(!('password'in parsed.setup));assert(!('scheduled_at'in parsed.setup));assert.equal(parseTemplate({...template,arrivalTimes:['25:00']}),null);assert.throws(()=>parseTemplates([template,template]));
const chips={players:9,rows:[{value:25,available:100,perPlayer:8},{value:100,available:71,perPlayer:8}]};assert.equal(chipSummary(chips).stack,1000);assert.equal(chipSummary(chips).ready,false);assert.equal(chipSummary(chips).rows[1].remaining,-1);assert.throws(()=>chipSummary({...chips,rows:[chips.rows[0],chips.rows[0]]}));
const csv=lib.IMPORT_HEADER+'\nh1,01/03/2025,"Club, A",Alex,100,120\nh1,2025-03-01,"Club, A",Blair,100,80\n';
const good=reviewCsv(csv,'2026-11-29');assert.deepEqual(good.errors,[]);assert.equal(good.sessions[0].players[0].cashOut,12000);assert.equal(parseImported(good.sessions).length,1);
for(const bad of [csv.replace('100,80','100,81'),csv.replace('Blair','Alex'),csv.replace('Blair','=2+2'),csv.replaceAll('2025-03-01','2025-02-30'),csv.replaceAll('01/03/2025','01/03/2030'),csv.replace('100,120','100,-120')])assert(reviewCsv(bad,'2026-11-29').errors.length);
assert.throws(()=>parseImported([good.sessions[0],good.sessions[0]]));
assert.notEqual(scopeKey('a','b:c','d'),scopeKey('a:b','c','d'));assert.throws(()=>scopeKey('','r','f'));
const g={id:'game',status:'settled',variance:0,created_at:1,players:[{user_id:'a',display_name:'Alex',buy_ins:1,buy_in_total:10000,cashout:12000,net:2000,settled_at:2},{user_id:'b',display_name:'Alex',buy_ins:1,buy_in_total:10000,cashout:8000,net:-2000,settled_at:2}],rsvps:[],transfers:[]};
assert.equal(recap(g).reconciled,true);assert.equal(recap(g).buyIns,20000);assert.equal(recap(g).cashOuts,20000);assert.equal(personalPlayer(g,'b').net,-2000);assert.equal(personalPlayer(g,'Alex'),null);
assert.equal(recap({...g,players:[{...g.players[0],buy_in_total:0},g.players[1]]}).buyIns,null);assert.equal(recap({...g,players:[{...g.players[0],net:3000},g.players[1]]}).reconciled,false);assert.equal(recap({...g,players:[]}).reconciled,false);assert.equal(savedActivity(g).length,3);
const now=1800000000;assert.equal(focusGame([{id:'future',status:'scheduled',scheduled_at:now+100},{id:'live',status:'active',scheduled_at:now-100}],now).id,'live');
console.log('PASS Smart Host: exact cents, Brisbane dates, templates, chip limits, balanced imports, identity, scoped storage, recap verification and session selection');
