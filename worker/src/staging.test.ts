import {describe,it,expect} from 'vitest';
import stage,{resolveStageBindings,type StageBindings} from './staging';
import {LEGACY_STAGE_API,BRANDED_STAGE_API,BRANDED_STAGE_FRONTEND,LEGACY_STAGE_FRONTEND,stageOriginPolicy,acceptsStageRequest} from './stage-origin-policy';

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
    const response=await stage.fetch(new Request(LEGACY_STAGE_API+'/health'),
      {...base,JWT_SECRET:'wrong'},{} as ExecutionContext);
    expect(response.status).toBe(503);
    expect(response.headers.get('Cache-Control')).toBe('no-store');
    expect(await response.text()).toBe('{"error":"Staging authentication configuration unavailable"}');
  });
  it('requires explicit branded staging pairing and rejects cross-environment or malformed origins',async()=>{
    const branded={...base,FRONTEND_URL:BRANDED_STAGE_FRONTEND,PKR_STAGE_BRANDED_ORIGINS:'1',GOOGLE_CLIENT_ID:'synthetic-client'};
    expect(resolveStageBindings(branded)).not.toBeNull();
    for(const patch of [{PKR_STAGE_BRANDED_ORIGINS:undefined},{PKR_STAGE_BRANDED_ORIGINS:'0'},{PKR_STAGE_BRANDED_ORIGINS:'true'},{FRONTEND_URL:'https://mypkr.app'},{FRONTEND_URL:BRANDED_STAGE_FRONTEND+'/'},{FRONTEND_URL:LEGACY_STAGE_FRONTEND}])
      expect(resolveStageBindings({...branded,...patch})).toBeNull();
    const ctx={} as ExecutionContext;
    for(const origin of [BRANDED_STAGE_API,LEGACY_STAGE_API]){
      const response=await stage.fetch(new Request(origin+'/auth/google'),branded,ctx);
      expect(response.status).toBe(302);
      const url=new URL(response.headers.get('Location')!);
      expect(url.hostname).toBe('accounts.google.com');
      expect(url.searchParams.get('redirect_uri')).toBe(origin+'/auth/callback');
      expect(response.headers.get('Set-Cookie')).toContain('__Host-pkr_oauth_state=');
      const frontend=origin===BRANDED_STAGE_API?BRANDED_STAGE_FRONTEND:LEGACY_STAGE_FRONTEND;
      const preflight=await stage.fetch(new Request(origin+'/auth/me',{method:'OPTIONS',headers:{Origin:frontend,'Access-Control-Request-Method':'GET'}}),branded,ctx);
      expect(preflight.status).toBe(204);
      expect(preflight.headers.get('Access-Control-Allow-Origin')).toBe(frontend);
      const callback=await stage.fetch(new Request(origin+'/auth/callback?code=synthetic&state=invalid'),branded,ctx);
      expect(callback.status).toBe(302);
      expect(callback.headers.get('Location')).toBe(frontend+'/?error=oauth_denied');
      const opposite=frontend===BRANDED_STAGE_FRONTEND?LEGACY_STAGE_FRONTEND:BRANDED_STAGE_FRONTEND;
      for(const denied of [opposite,'https://mypkr.app','https://pkr-reloaded-frontend.jeemit1.workers.dev','https://pkr-reloaded-test-jeemit1-arts-projects.vercel.app','http://localhost:3000','http://localhost:3001',frontend+'.evil.invalid','null']){
        const bad=await stage.fetch(new Request(origin+'/auth/me',{method:'OPTIONS',headers:{Origin:denied,'Access-Control-Request-Method':'GET'}}),branded,ctx);
        expect(bad.status).toBe(204);
        expect(bad.headers.get('Access-Control-Allow-Origin')).toBe(frontend);
        expect(bad.headers.get('Access-Control-Allow-Origin')).not.toBe(denied);
        expect(bad.headers.get('Vary')).toContain('Origin');
        const actual=await stage.fetch(new Request(origin+'/auth/me',{headers:{Origin:denied}}),branded,ctx);
        expect(actual.status).toBe(401);
        expect(actual.headers.get('Access-Control-Allow-Origin')).toBe(frontend);
      }
    }
    for(const origin of ['https://api.mypkr.app','https://mypkr.app',BRANDED_STAGE_API+'.evil.test','http://api-staging.mypkr.app','https://api-staging.mypkr.app:444']){
      const response=await stage.fetch(new Request(origin+'/auth/google'),branded,ctx);
      expect(response.status).toBe(421);
      expect(response.headers.get('Location')).toBeNull();
    }
    expect((await stage.fetch(new Request(BRANDED_STAGE_API+'/auth/google'),base,ctx)).status).toBe(421);
    expect(acceptsStageRequest('not a URL',stageOriginPolicy(BRANDED_STAGE_FRONTEND,'1')!)).toBe(false);
  });
  it('passes the exact approved staging bindings to the existing application',async()=>{
    const response=await stage.fetch(new Request(LEGACY_STAGE_API+'/health'),base,{} as ExecutionContext);
    const health=await response.json() as {ok:boolean;environment:string;features:{new_paid_checkout_configured:boolean}};
    expect(response.status).toBe(200);expect(health.ok).toBe(true);
    expect(health.environment).toBe('staging');expect(health.features.new_paid_checkout_configured).toBe(false);
  });
});
