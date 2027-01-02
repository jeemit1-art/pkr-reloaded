import test from 'node:test';
import assert from 'node:assert/strict';
import * as native from '../src/batch4-schedule.ts';
import * as web from '../../frontend/src/lib/batch4-schedule.ts';
import {readFileSync} from 'node:fs';
test('web and native schedule policies are identical',()=>assert.equal(readFileSync(new URL('../src/batch4-schedule.ts',import.meta.url),'utf8'),readFileSync(new URL('../../frontend/src/lib/batch4-schedule.ts',import.meta.url),'utf8')));
for(const [platform,policy] of Object.entries({native,web})){
 test(platform+' calendar keeps two sessions on the same Brisbane day, stable identities and boundaries',()=>{
  const a=Date.parse('2027-01-01T13:59:00Z')/1000,b=a+60;
  const g=(id,scheduled_at)=>({id,scheduled_at,status:'scheduled'});
  assert.equal(policy.calendarDay(a),'2027-01-01');assert.equal(policy.calendarDay(b),'2027-01-02');
  const rows=[g('z',a),g('b',b),g('a',b),g('a',b),g('old',a-86400*20)];
  assert.deepEqual(policy.agendaRecords(rows,'2027-01','2027-01-02').map(x=>x.id),['a','b']);
  assert.equal(rows.length,5);
 });
 test(platform+' cutoff closes at exact boundary and preserves null policy',()=>{
  const at=Date.parse('2027-01-04T10:00:00Z')/1000,p={deadline_at:at,deadline_closed:false};
  assert.equal(policy.rsvpCutoff(p,at-60).closed,false);
  assert.match(policy.rsvpCutoff(p,at-60).label,/1m remaining/);
  assert.equal(policy.rsvpCutoff(p,at).closed,true);
  assert.equal(policy.rsvpCutoff(p,at+1).closed,true);
  assert.equal(policy.rsvpCutoff({deadline_at:at,deadline_closed:true},at-60).closed,true);
  assert.match(policy.rsvpCutoff({deadline_at:null,deadline_closed:false},at).label,/No separate deadline/);
 });
 test(platform+' waitlist does not invent missing position or held seats',()=>{
  assert.equal(policy.waitlistLabel({status:'waiting',expires_at:null,position:2},100),'Queue position 2');
  assert.match(policy.waitlistLabel({status:'waiting',expires_at:null},100),/unavailable/);
  assert.match(policy.waitlistLabel({status:'offered',expires_at:100},100),/expired/);
  assert.match(policy.waitlistLabel({status:'offered',expires_at:101},100),/Availability offer/);
  assert.equal(policy.reservedSeatCount([1,1,2,null,0,10],9),2);
  assert.equal(policy.reservedSeatCount([1],0),null);
 });
}
