
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {prepareHand,readHandJournal,addObservation,setObservedBoard,observedPot,handPrefix,actionFingerprint,handRoster} from '../src/offline-hand.ts';
const now=10000,hash='a'.repeat(64),rh='b'.repeat(64);
const g={id:'g',event_id:'r',status:'active',seats:9,players:[{user_id:'a',seat_number:1,display_name:'A',buy_ins:1},{user_id:'b',seat_number:2,display_name:'B',buy_ins:1}]};
const h={id:'h',game_id:'g',hand_no:1,mode:'manual',voided:0,result:null,pot_chips:0,board:[],actions:[]};
const a={id:'native-observed-11111111-1111-4111-8111-111111111111',user:'a',seat:1,street:'pre',action:'bet',chips:50};
const b={id:'native-observed-22222222-2222-4222-8222-222222222222',user:'b',seat:2,street:'pre',action:'call',chips:50};
const server=(d,name)=>({id:d.id,user_id:d.user,display_name:name,street:d.street,action:d.action,chips:d.chips});
test('durable action IDs recover an already-confirmed prefix without duplicate replay',()=>{
 let r=prepareHand(g,h,'host','scope',hash,rh,now);r=addObservation(r,a,now+1);r=addObservation(r,b,now+2);
 r=setObservedBoard(r,['A♠','K♥','T♦'],now+3);
 assert.equal(observedPot(r),100);assert.ok(!JSON.stringify(r).includes('"display_name"'));
 const fresh=readHandJournal(JSON.stringify(r),'scope',now+4);
 assert.deepEqual(handPrefix(fresh,g,{...h,pot_chips:50,actions:[server(a,'A')]},hash,rh),{count:1,boardMatched:false,done:false});
 assert.deepEqual(handPrefix(fresh,g,{...h,pot_chips:100,actions:[server(a,'A'),server(b,'B')],board:r.board},hash,rh),{count:2,boardMatched:true,done:true});
 assert.throws(()=>handPrefix(fresh,g,{...h,pot_chips:50,actions:[{...server(a,'A'),id:'other-device'}]},hash,rh));
 assert.throws(()=>handPrefix(fresh,g,h,'c'.repeat(64),rh));
 assert.throws(()=>handPrefix(fresh,{...g,status:'settled'},h,hash,rh));
});
test('expired journals remain eligible for online review, not local edits',()=>{
 const r=addObservation(prepareHand(g,h,'host','scope',hash,rh,now),a,now+1);
 assert.throws(()=>readHandJournal(JSON.stringify(r),'scope',now+43200000));
 assert.equal(readHandJournal(JSON.stringify(r),'scope',now+43200000,true).actions.length,1);
 assert.throws(()=>addObservation(r,b,now+43200000));
 assert.throws(()=>addObservation(r,a,now+2));
 assert.throws(()=>addObservation(r,{...b,action:'check',chips:2},now+2));
 assert.throws(()=>setObservedBoard(r,['A♠','A♠'],now+2));
 assert.throws(()=>readHandJournal(JSON.stringify(r),'other',now+1,true));
});
