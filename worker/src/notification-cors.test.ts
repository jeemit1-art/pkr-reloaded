import {describe,it,expect} from 'vitest';
import {corsHeaders} from './middleware';
describe('PKR notification centre browser CORS',()=>{
 it('allows PATCH actions on authenticated notification records in production',()=>{
  const h=corsHeaders('https://mypkr.app','https://mypkr.app',false);
  expect(h['Access-Control-Allow-Origin']).toBe('https://mypkr.app');
  expect(h['Access-Control-Allow-Methods'].split(',')).toContain('PATCH');
  expect(h['Access-Control-Allow-Headers']).toContain('Authorization');
 });
 it('allows PATCH from the approved PKR preview in staging',()=>{
  const h=corsHeaders('https://pkr-reloaded-test-jeemit1-arts-projects.vercel.app','https://staging.pkr.invalid',true);
  expect(h['Access-Control-Allow-Origin']).toBe('https://pkr-reloaded-test-jeemit1-arts-projects.vercel.app');
  expect(h['Access-Control-Allow-Methods'].split(',')).toContain('PATCH');
 });
});
