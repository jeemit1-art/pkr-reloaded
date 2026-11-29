import {describe,it,expect,vi} from 'vitest';
import {categoryFor,privateBody,privateTitle,targetFor,preferenceAllows,storeNotification} from './notification-centre';
import type {Env} from './types';

describe('PKR notification centre security and safe fallback',()=>{
 it('maps every important real action to a category',()=>{
  expect(categoryFor('payment_reminder')).toBe('payment');
  expect(categoryFor('settlement_request')).toBe('payment');
  expect(categoryFor('rsvp_changed')).toBe('rsvp');
  expect(categoryFor('waitlist_offer')).toBe('rsvp');
  expect(categoryFor('join_request')).toBe('host');
  expect(categoryFor('cashout')).toBe('results');
  expect(categoryFor('game_reminder')).toBe('game');
 });
 it('never leaks financial details in a lock screen title or body',()=>{
  const p={title:'You owe $5,000 to Alex',body:'Send Alex $5,000 today.'};
  expect(privateTitle(p,'payment')).not.toContain('Alex');
  expect(privateTitle(p,'payment')).not.toContain('$');
  expect(privateBody(p,'payment')).not.toContain('$');
 });
 it('only allows first-party known paths',()=>{
  expect(targetFor({title:'a',body:'b',data:{url:'https://phishing.invalid/pay'}})).toBe('/dashboard');
  expect(targetFor({title:'a',body:'b',data:{url:'javascript:alert(1)'}})).toBe('/dashboard');
  expect(targetFor({title:'a',body:'b',data:{url:'/payments?room=test'}})).toBe('/payments?room=test');
 });
 it('fails closed on preference DB error when flag is active',async()=>{
  const db={prepare:()=>{throw new Error('test DB unavailable')}};
  const env={PKR_NOTIFICATION_CENTRE_V1:'1',DB:db} as unknown as Env;
  const spy=vi.spyOn(console,'error').mockImplementation(()=>{});
  expect(await preferenceAllows(env,'event','member','payment_reminder')).toBe(false);
  spy.mockRestore();
 });
 it('does not access new tables until migration flag is enabled',async()=>{
  const env={PKR_NOTIFICATION_CENTRE_V1:undefined,DB:{prepare:()=>{throw new Error('must not call')}}} as unknown as Env;
  expect(await preferenceAllows(env,'event','member','rsvp_changed')).toBe(true);
  await expect(storeNotification(env,'event','member',{title:'RSVP',body:'Confirmed'})).resolves.toBeUndefined();
 });
});
