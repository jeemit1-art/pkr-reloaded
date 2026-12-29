import { describe, it, expect } from 'vitest';
import worker from './index';
import type { Env } from './types';
import {LEGAL_VERSION} from './legal-release';

const base = {
  FRONTEND_URL: 'https://mypkr.app',
  PKR_ENV: 'production',
  JWT_SECRET: 'never-expose-test-jwt',
  PKR_CONTACT_KEY: 'never-expose-test-contact-key',
  VAPID_PRIVATE_KEY: 'never-expose-test-vapid-key',
} as Env;

async function health(extra: Partial<Env> = {}) {
  return worker.fetch(new Request('https://synthetic.invalid/health'),
    { ...base, ...extra }, {} as ExecutionContext);
}

describe('non-secret release capability health reporting', () => {
  it('reports disabled features rather than inferring readiness from a 200', async () => {
    const response = await health();
    expect(response.status).toBe(200);
    const body = await response.json() as any;
    expect(body.features).toEqual({ settlement_v2: false, push_rooms_v2: false, notification_centre_v1: false, phone_members_v1: false, native_push: false, club_planning_v1: false, club_extras_v1:false,free_first_game_v1:false,financial_actor_audit:false,historical_import:false,new_paid_checkout_configured:false });
    expect(body.release).toBe('settlement-v2-github-20261028');
  });
  it('reports web and native flags only when explicitly enabled', async () => {
    const response = await health({ PKR_SETTLEMENT_V2: '1', PKR_PUSH_ROOMS_V2: '1', PKR_PHONE_MEMBERS_V1: '1', PKR_NATIVE_PUSH_ENABLED: '1', PKR_NOTIFICATION_CENTRE_V1:'1', PKR_CLUB_PLANNING_V1:'1',PKR_CLUB_EXTRAS_V1:'1',PKR_FREE_FIRST_GAME_V1:'1',PKR_FINANCIAL_ACTOR_AUDIT:'1',PKR_HISTORICAL_IMPORT_V1:'1' });
    const body = await response.json() as any;
    expect(body.features).toEqual({ settlement_v2: true, push_rooms_v2: true, notification_centre_v1: true, phone_members_v1: true, native_push: true, club_planning_v1:true,club_extras_v1:true,free_first_game_v1:true,financial_actor_audit:true,historical_import:true,new_paid_checkout_configured:false });
    expect(body.environment).toBe('production');
    expect(JSON.stringify(body)).not.toContain('never-expose');
  });
  it('requires actor audit before historical import can be enabled', async () => {
    const response = await health({PKR_HISTORICAL_IMPORT_V1:'1',PKR_FINANCIAL_ACTOR_AUDIT:'0'});
    const body = await response.json() as any;
    expect(body.features.financial_actor_audit).toBe(false);
    expect(body.features.historical_import).toBe(false);
  });
  it('reports new paid checkout only for an exact separately approved production release without exposing billing details', async () => {
    const commit='a'.repeat(40);
    const approved:Partial<Env>={
      PKR_RELEASE_COMMIT:commit,PKR_COMMERCIAL_APPROVED_COMMIT:commit,PKR_STRIPE_NEW_CHECKOUT_V1:'1',
      STRIPE_SECRET_KEY:'sk_live_never_expose_test_only',STRIPE_WEBHOOK_SECRET:'whsec_never_expose_test',
      PKR_STRIPE_ACCOUNT_ID:'acct_synthetic',STRIPE_PRICE_STARTER:'price_synthetic_starter',STRIPE_PRICE_PRO:'price_synthetic_pro',
      PKR_LEGAL_APPROVED_VERSION:LEGAL_VERSION,PKR_LEGAL_WEB_SCOPE_APPROVED:'1',PKR_PRIVACY_OPERATIONS_APPROVED:'1',
      PKR_STRIPE_FINANCIAL_POLICY_APPROVED:'1',PKR_STRIPE_TAX_MODE:'not_registered',
    };
    const body=await (await health(approved)).json() as any;
    expect(body.features.new_paid_checkout_configured).toBe(true);
    for(const v of ['never_expose','acct_synthetic','price_synthetic'])expect(JSON.stringify(body)).not.toContain(v);
    for(const patch of [{PKR_COMMERCIAL_APPROVED_COMMIT:'b'.repeat(40)},{PKR_STRIPE_NEW_CHECKOUT_V1:'0'},
      {PKR_LEGAL_WEB_SCOPE_APPROVED:'0'},{PKR_ENV:'staging' as const}]){
      const held=await (await health({...approved,...patch})).json() as any;
      expect(held.features.new_paid_checkout_configured).toBe(false);
    }
  });
  it('does not treat disabled strings as enabled', async () => {
    const response = await health({ PKR_SETTLEMENT_V2: '0', PKR_PUSH_ROOMS_V2: 'false' });
    const body = await response.json() as any;
    expect(body.features.settlement_v2).toBe(false);
    expect(body.features.push_rooms_v2).toBe(false);
    expect(body.features.notification_centre_v1).toBe(false);
    expect(body.features.native_push).toBe(false);
    expect(body.features.club_planning_v1).toBe(false);
    expect(body.features.club_extras_v1).toBe(false);
    expect(body.features.free_first_game_v1).toBe(false);
  });
});
