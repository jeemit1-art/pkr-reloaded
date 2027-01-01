import {describe,it,expect} from 'vitest';
import {operationArea,operationRecord,observeOperation,observeTransport} from './operational-diagnostics';
import {monitorJob,unknownJobCounts,reminderCounts,jobState,observedReminderSend} from './operational-jobs';
describe('T08/T09 operational monitoring',()=>{
 it('classifies fixed route families and never includes private URL or query',()=>{
  const row=operationRecord({client:'worker',environment:'production',release:'a'.repeat(40),area:operationArea('/events/private-id/reporting-page?token=private-secret'),category:'service',reference:'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee',method:'GET',status:503,elapsedMs:123,bytes:null});
  expect(row?.area).toBe('reporting');expect(JSON.stringify(row)).not.toContain('private');
  expect(operationRecord({client:'web',environment:'staging',release:'a'.repeat(40),reference:'private-id',elapsedMs:1,area:'account',category:'transport',method:'GET',status:null})).toBeNull();
  expect(()=>observeOperation({client:'web',environment:'development',release:'private-error',area:'account',category:'service',reference:'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee',method:'GET',status:503,elapsedMs:1},()=>{throw Error('sink failed')})).not.toThrow();
 });
 it('returns original response or transport error unchanged',async()=>{
  const base={client:'web' as const,environment:'staging',release:'a'.repeat(40),area:'account',method:'GET'},ref=()=> 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee';
  const response=new Response('fictional',{status:503}),failure=new Error('private transport');
  expect(await observeTransport(async()=>response,base,ref)).toBe(response);
  await expect(observeTransport(async()=>{throw failure},base,ref)).rejects.toBe(failure);
 });
 it('distinguishes empty, failed, incomplete and missed runs',async()=>{
  const rows:any[]=[],out=(s:string)=>{rows.push(JSON.parse(s))},at=1800000000000,clock=()=>at+1000,counts=reminderCounts();
  await monitorJob('payment_reminders',at,'a'.repeat(40),async()=>{},()=>counts,out,clock);
  expect(rows.map(r=>r.phase)).toEqual(['started','finished']);expect(jobState('payment_reminders',rows[1],at+1000)).toBe('ran_no_eligible');
  expect(jobState('payment_reminders',rows[0],at+1000)).toBe('incomplete');expect(jobState('payment_reminders',rows[1],at+7200001)).toBe('missed_or_stale');expect(jobState('payment_reminders',null,at)).toBe('unverified');
  await expect(monitorJob('game_reminders',at,'a'.repeat(40),async()=>{throw Error('private payload')},unknownJobCounts,out,clock)).rejects.toThrow();
  expect(jobState('game_reminders',rows[rows.length-1],at+1000)).toBe('failed');expect(JSON.stringify(rows)).not.toContain('private payload');
  expect(await observedReminderSend(async()=>0,counts)).toBe(0);expect(counts.attempted).toBe(1);expect(counts.unconfirmed).toBe(1);
  await expect(observedReminderSend(async()=>{throw Error('fixture')},counts)).rejects.toThrow();expect(counts.failed).toBe(1);
 });
});
