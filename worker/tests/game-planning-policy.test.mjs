import {describe,it,expect} from 'vitest';
import {DatabaseSync} from 'node:sqlite';
import {policyInput,savedGamePolicy,publicGamePolicy,seriesCount,rsvpDeadlineGuard,mergeArrivalSettings} from '../src/game-planning-policy.ts';
describe('pre-game policy and series',()=>{
 it('validates settings and keeps old arrival records compatible',()=>{
  expect(savedGamePolicy('["19:00"]')).toEqual({rsvp_deadline_hours:0,reminder_day:true,reminder_soon:true,reminder_deadline:false});
  for(const bad of [-1,169,1.2,'12',null])expect(policyInput({rsvp_deadline_hours:bad})).toBeNull();
  expect(policyInput({rsvp_deadline_hours:0,reminder_deadline:true})).toBeNull();
  const raw=JSON.stringify({rsvp_deadline_hours:2,reminder_day:false,reminder_deadline:true});
  expect(publicGamePolicy(raw,10000,2799)).toMatchObject({deadline_at:2800,deadline_closed:false,reminder_day:false});
  expect(publicGamePolicy(raw,10000,2800).deadline_closed).toBe(true);
  expect(publicGamePolicy(raw,11000,2800).deadline_closed).toBe(false);
 });
 it('bounds repeat counts',()=>{
  expect(seriesCount('weekly',undefined)).toBe(4);
  expect(seriesCount('fortnightly',2)).toBe(2);
  expect(seriesCount('none',1)).toBe(1);
  for(const n of [1,5,2.5,'2'])expect(seriesCount('weekly',n)).toBeNull();
  expect(seriesCount('none',2)).toBeNull();
 });
 it('rejects late replies within the write and preserves metadata',()=>{
  const db=new DatabaseSync(':memory:');
  try{
   db.exec("CREATE TABLE games(id TEXT PRIMARY KEY,scheduled_at INTEGER);CREATE TABLE game_rsvp_arrivals(game_id TEXT PRIMARY KEY,options_json TEXT);CREATE TABLE replies(game_id TEXT);INSERT INTO games VALUES('a',unixepoch()+1800),('b',unixepoch()+10000),('c',unixepoch()+1800);");
   const save=db.prepare('INSERT INTO game_rsvp_arrivals VALUES(?,?) ON CONFLICT(game_id) DO UPDATE SET options_json='+mergeArrivalSettings);
   save.run('a',JSON.stringify({times:['19:00'],rsvp_deadline_hours:1,series_id:'series-a',series_index:1,series_count:2}));
   save.run('b',JSON.stringify({times:['19:00'],rsvp_deadline_hours:1}));
   save.run('c',JSON.stringify(['19:00']));
   save.run('a',JSON.stringify({times:['20:00']}));
   expect(JSON.parse(db.prepare("SELECT options_json FROM game_rsvp_arrivals WHERE game_id='a'").get().options_json)).toMatchObject({times:['20:00'],rsvp_deadline_hours:1,series_id:'series-a',series_count:2});
   const write=db.prepare('INSERT INTO replies SELECT g.id FROM games g WHERE g.id=? AND '+rsvpDeadlineGuard('g'));
   expect(Number(write.run('a').changes)).toBe(0);
   expect(Number(write.run('b').changes)).toBe(1);
   expect(Number(write.run('c').changes)).toBe(1);
   save.run('a',JSON.stringify({rsvp_deadline_hours:0}));
   expect(Number(write.run('a').changes)).toBe(1);
  }finally{db.close()}
 });
});
