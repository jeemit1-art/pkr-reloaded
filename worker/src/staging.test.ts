import {describe,it,expect} from 'vitest';
import stage,{resolveStageBindings,type StageBindings} from './staging';

const base={
  PKR_ENV:'staging',FRONTEND_URL:'https://pkr-reloaded-frontend-staging.jeemit1.workers.dev',
  PKR_STAGE_GOOGLE_CLIENT_SECRET:'synthetic-google-secret',
  PKR_STAGE_JWT_SECRET:'synthetic-session-key',
  PKR_STAGE_CONTACT_KEY:'synthetic-contact-key',
  DB:{synthetic:'db'},KV:{synthetic:'kv'},
  PKR_STRIPE_NEW_CHECKOUT_V1:'0',
} as unknown as StageBindings;

describe('isolated secret migration',()=>{
  it('requires secure aliases and preserves the existing key bytes',()=>{
    const old={...base,GOOGLE_CLIENT_SECRET:base.PKR_STAGE_GOOGLE_CLIENT_SECRET,
      JWT_SECRET:base.PKR_STAGE_JWT_SECRET,PKR_CONTACT_KEY:base.PKR_STAGE_CONTACT_KEY};
    const resolved=resolveStageBindings(old)!;
    expect(resolved.GOOGLE_CLIENT_SECRET).toBe(base.PKR_STAGE_GOOGLE_CLIENT_SECRET);
    expect(resolved.JWT_SECRET).toBe(base.PKR_STAGE_JWT_SECRET);
    expect(resolved.PKR_CONTACT_KEY).toBe(base.PKR_STAGE_CONTACT_KEY);
    expect(resolved.DB).toBe(base.DB);
    expect(resolved.KV).toBe(base.KV);
    expect(Object.hasOwn(resolved,'PKR_STAGE_JWT_SECRET')).toBe(false);
    expect(resolveStageBindings(base)).not.toBeNull(); // old values can be removed after acceptance
    expect(resolveStageBindings({...old,PKR_STAGE_JWT_SECRET:undefined})).toBeNull();
    expect(resolveStageBindings({...old,PKR_STAGE_GOOGLE_CLIENT_SECRET:'wrong'})).toBeNull();
    expect(resolveStageBindings({...old,PKR_STAGE_CONTACT_KEY:'wrong'})).toBeNull();
    expect(resolveStageBindings({...old,PKR_STAGE_JWT_SECRET:'wrong'})).toBeNull();
  });
  it('refuses production, absent stage label and payment acquisition',()=>{
    for(const patch of [{PKR_ENV:'production'},{PKR_ENV:undefined},{STRIPE_SECRET_KEY:'synthetic'},
      {STRIPE_WEBHOOK_SECRET:'synthetic'},{PKR_STRIPE_NEW_CHECKOUT_V1:'1'},{PKR_STAGE_CONTACT_KEY:' '}])
      expect(resolveStageBindings({...base,...patch} as StageBindings)).toBeNull();
  });
  it('never exposes credentials or serves a healthy response on mismatch',async()=>{
    const response=await stage.fetch(new Request('https://staging.invalid/health'),
      {...base,JWT_SECRET:'wrong'},{} as ExecutionContext);
    expect(response.status).toBe(503);
    expect(response.headers.get('Cache-Control')).toBe('no-store');
    expect(await response.text()).toBe('{"error":"Staging authentication configuration unavailable"}');
  });
  it('passes the exact approved staging bindings to the existing application',async()=>{
    const response=await stage.fetch(new Request('https://staging.invalid/health'),base,{} as ExecutionContext);
    const health=await response.json() as {ok:boolean;environment:string;features:{new_paid_checkout_configured:boolean}};
    expect(response.status).toBe(200);expect(health.ok).toBe(true);
    expect(health.environment).toBe('staging');expect(health.features.new_paid_checkout_configured).toBe(false);
  });
});
