// worker/src/middleware.ts
// FULL REPLACEMENT — adds getPlanStatus helper used by event/game gates
import { Context, Next } from 'hono';
import { Env, User } from './types';
import { verifyJWT, getTokenFromRequest } from './jwt';
import {effectiveHostAccess} from './billing-entitlement';

type AppContext = Context<{ Bindings: Env; Variables: { userId: string } }>;

export async function authMiddleware(c: AppContext, next: Next) {
  const token = getTokenFromRequest(c.req.raw);
  if (!token) return c.json({ error: 'Unauthorized' }, 401);
  const payload = await verifyJWT(token, c.env.JWT_SECRET);
  if (!payload) return c.json({ error: 'Invalid or expired token' }, 401);
  c.set('userId', payload.sub);
  await next();
}

export async function optionalAuth(c: AppContext, next: Next) {
  const token = getTokenFromRequest(c.req.raw);
  if (token) {
    const payload = await verifyJWT(token, c.env.JWT_SECRET);
    if (payload) c.set('userId', payload.sub);
  }
  await next();
}

export async function requireEventRole(
  c: AppContext,
  eventId: string,
  minRole: 'member'|'cohost'|'host'
): Promise<boolean> {
  const userId = c.get('userId');
  if (!userId) return false;
  const member = await c.env.DB.prepare(
    'SELECT role FROM event_members WHERE event_id=? AND user_id=?'
  ).bind(eventId, userId).first<{ role: string }>();
  if (!member) return false;
  const rank = { member:1, cohost:2, host:3 };
  return (rank[member.role as keyof typeof rank]||0) >= rank[minRole];
}

// ── Plan status helper — used by gates in events.ts and games.ts ──────────────
export interface PlanStatus {
  free_game_available?:boolean;
  plan: string;
  is_active: boolean;    // verified paid subscription or grandfathered lifetime
  trial_active: boolean;
  max_groups: number | null;   // null = unlimited
  max_seats: number;
}

/**
 * Promotional cash game eligibility is opt-in and durable. Existing paid
 * subscriptions continue through the original verified billing entitlement.
 * A host with ANY saved game or a previous free claim cannot reclaim a game.
 */
export async function freeFirstGameEligible(db:D1Database,userId:string,enabled:boolean){
  if(!enabled||!userId)return false;
  const [claim,history]=await Promise.all([
    db.prepare('SELECT game_id FROM host_free_first_games WHERE host_id=?')
      .bind(userId).first<{game_id:string}>(),
    db.prepare(
      'SELECT g.id FROM games g JOIN events e ON e.id=g.event_id WHERE e.host_id=? LIMIT 1'
    ).bind(userId).first<{id:string}>(),
  ]);
  return !claim&&!history;
}

export async function getPlanStatus(db: D1Database, userId: string, freeFirstEnabled=false): Promise<PlanStatus> {
  const user = await db.prepare(
    'SELECT plan, trial_started_at, plan_expires_at, stripe_subscription_id FROM users WHERE id=?'
  ).bind(userId).first<{ plan: string; trial_started_at: number | null; plan_expires_at: number | null;stripe_subscription_id:string|null }>();

  if (!user) return { plan: 'trial', is_active: false, trial_active: false, max_groups: 1, max_seats: 9 };

  const effective=effectiveHostAccess(user,Math.floor(Date.now()/1000));
  const freeGameAvailable=!effective.is_active&&await freeFirstGameEligible(db,userId,freeFirstEnabled);
  return {...effective,is_active:effective.is_active||freeGameAvailable,free_game_available:freeGameAvailable,trial_active:false};
}

export function generateId(): string { return crypto.randomUUID(); }

export function corsHeaders(origin: string, frontendUrl?: string, staging=false, exactStagePair=false): Record<string,string> {
  const allowed = [
    frontendUrl || '',
    'http://localhost:3000',
    'http://localhost:3001',
  ].filter(Boolean);
  // Vercel creates an immutable preview hostname for each staging commit.
  // Only PKR's own Vercel project may call the isolated staging Worker.
  // Production keeps its original exact-origin allowlist.
  const isPkrPreview = staging && /^https:\/\/pkr-reloaded-[a-z0-9-]+-jeemit1-arts-projects\.vercel\.app$/.test(origin);
  // Fixed Cloudflare frontend pilot only; no wildcard workers.dev origins.
  const isCloudflarePilot=staging&&origin==='https://pkr-reloaded-frontend-staging.jeemit1.workers.dev';
  // Once the branded staging pair is explicitly enabled, the wrapper has
  // selected the exact frontend for the request's validated API hostname.
  // Do not retain the preview, localhost or other stage pair exceptions.
  // A mismatched Origin receives the canonical paired value, not its own.
  const ao = staging && exactStagePair ? (frontendUrl || 'null') :
    (isPkrPreview || isCloudflarePilot ? origin : (allowed.find(a => a === origin) ?? allowed[0] ?? '*'));
  return {
    'Access-Control-Allow-Origin':      ao,
    'Access-Control-Allow-Methods':     'GET,POST,PUT,PATCH,DELETE,OPTIONS',
    'Access-Control-Allow-Headers':     'Content-Type,Authorization',
    'Access-Control-Allow-Credentials': 'true',
    ...(staging && exactStagePair ? { 'Vary': 'Origin' } : {}),
  };
}
