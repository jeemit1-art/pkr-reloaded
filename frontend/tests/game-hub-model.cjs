'use strict';
// Test the TypeScript projections used by the actual UI, not a duplicate model.
const assert=require('node:assert/strict'),fs=require('node:fs'),ts=require('typescript'),Module=require('node:module'),path=require('node:path');
const file=path.resolve(__dirname,'../src/lib/game-hub.ts'),mod=new Module(file,module);
mod.filename=file;mod.paths=module.paths;mod._compile(ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020}}).outputText,file);
const {hubSeats,hubTotals,hubFilter}=mod.exports;
const a={user_id:'a',display_name:'Alex',seat_number:1,buy_ins:1,buy_in_total:5000,cashout:null,net:null},b={...a,user_id:'b',display_name:'Blake',seat_number:2,buy_in_total:5000,cashout:2500};
const board={guests:[{id:'guest-a',display_name:'Alex',status:'yes',seat_number:1,arrival_option:'19:00'},{id:'guest-c',display_name:'Casey',status:'yes',seat_number:3,arrival_option:'19:30'},{id:'guest-d',display_name:'Drew',status:'maybe',seat_number:4,arrival_option:'maybe'}],players:[{display_name:'Alex',seat_number:1}]};
const seats=hubSeats(5,[a,b],board);
assert.equal(seats.length,5);assert.equal(seats.filter(s=>s.occupied||s.reserved).length,3);assert.equal(seats[0].reservations.length,1);assert.equal(seats[0].players[0].user_id,'a');assert.equal(seats[3].reserved,false);
assert(hubSeats(5,[a,{...b,seat_number:1}],null)[0].conflict);assert.equal(hubSeats(1001,[a],null).length,0);
assert.deepEqual(hubTotals([a,b],false),{participants:2,cashouts:1,missingCashouts:1,totalIn:10000,totalOut:2500,bank:7500,net:null});
assert.equal(hubTotals([a,b],true).totalOut,null);assert.equal(hubTotals([{...a,buy_in_total:null},b],false).bank,null);
assert.equal(hubTotals([{...a,buy_in_total:Number.MAX_SAFE_INTEGER},{...b,buy_in_total:100}],false).totalIn,null);
assert.equal(hubTotals([{...a,buy_ins:1,buy_in_total:0}],false).totalIn,null);
assert.equal(hubTotals([],false).bank,null);assert.equal(hubFilter(a,'pending',false),true);assert.equal(hubFilter(b,'pending',false),false);
assert.equal(hubFilter({...b,net:2500},'positive',false),false);assert.equal(hubFilter({...b,net:2500},'positive',true),true);
console.log('PASS Game Hub: distinct reservations/players, duplicate seats, missing amounts, exact integer totals and status filters');
