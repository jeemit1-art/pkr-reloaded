import {describe,it,expect} from 'vitest';
import {projectPlayerAttendance} from './batch4-player-attendance';
import {attendanceTotals,monthlyAttendance,checkedPlayerAttendance} from './batch4-attendance-contract';
const date=Date.parse('2027-01-01T14:00:00Z')/1000;
const row=(id:string,extra:Record<string,unknown>={})=>({id,scheduled_at:date,status:'settled' as const,has_player:1,net:0,settled_at:date+500,buy_ins:1,answer:'yes',answer_at:date-500,rsvp_configured:1,...extra});
describe('Batch 4 saved attendance evidence',()=>{
 it('three linked appearances from four known eligible sessions, cancelled excluded and unknown kept distinct',()=>{
  const rows=[row('a'),row('b',{net:1000}),row('c',{net:-1000}),row('d',{net:null,buy_ins:0,settled_at:null,answer:'no'}),row('cancel',{status:'cancelled'})].map(r=>projectPlayerAttendance(r,date-1000,r.id==='d'?['p']:[],'p'));
  const totals=attendanceTotals(rows);expect(totals).toMatchObject({eligible:4,recorded:3,unused:1,cancelled:1,recordedRate:75,responseRate:100});
  expect(monthlyAttendance(rows)[0].month).toBe('2027-01');
  const uncertain=projectPlayerAttendance(row('late',{has_player:0,net:null,settled_at:null,buy_ins:null,answer:null,answer_at:null}),date+1000,[],'p');
  expect(uncertain).toMatchObject({eligibility:'unknown',outcome:'unknown',response:'unknown'});
  expect(attendanceTotals([...rows,uncertain]).recordedRate).toBeNull();
  const noResponse=projectPlayerAttendance(row('missing',{has_player:0,net:null,settled_at:null,buy_ins:null,answer:null,answer_at:null}),date-1000,[],'p');
  expect(noResponse).toMatchObject({eligibility:'eligible',response:'unanswered',outcome:'unknown'});
  expect(attendanceTotals([noResponse]).recordedRate).toBeNull();
  expect(checkedPlayerAttendance({event_id:'r',viewer_id:'v',player_id:'p',joined_at:date-1000,complete:true,sessions:rows},'r','p','v').sessions.length).toBe(5);
 });
});
