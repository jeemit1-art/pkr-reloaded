// worker/src/middleware.ts
// FULL REPLACEMENT — adds getPlanStatus helper used by event/game gates
import { Context, Next } from 'hono';
import { Env, User } from './types';
import { verifyJWT, getTokenFromRequest } from './jwt';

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

  const now = Math.floor(Date.now() / 1000);
  const TRIAL_DAYS = 5;

  // Initialise trial if never set
  let trialStart = user.trial_started_at;
  if (!trialStart) {
    await db.prepare('UPDATE users SET trial_started_at=? WHERE id=?').bind(now, userId).run();
    trialStart = now;
  }

  const trialEnd = trialStart + TRIAL_DAYS * 86400;
  const trialActive = false; // Paid hosting only; historical trials remain recorded but grant no hosting access.

  let plan = user.plan;
  // Expire paid plan if period ended
  if ((plan === 'starter' || plan === 'pro') && user.plan_expires_at && user.plan_expires_at < now) {
    plan = 'trial';
    await db.prepare("UPDATE users SET plan='trial' WHERE id=?").bind(userId).run();
  }

  const isPaid = (plan==='starter'||plan==='pro') &&
    !!user.stripe_subscription_id?.startsWith('sub_') &&
    Number.isSafeInteger(user.plan_expires_at) && Number(user.plan_expires_at)>now;
  const isActive = plan === 'lifetime' || isPaid;
  const isPro = plan === 'pro' || plan === 'lifetime';
  const freeGameAvailable = !isActive && await freeFirstGameEligible(db,userId,freeFirstEnabled);

  return {
    plan,
    is_active: isActive||freeGameAvailable,
    free_game_available:freeGameAvailable,
    trial_active: trialActive,
    // Pro: unlimited groups; Trial/Starter while active: unlimited; expired trial: 1
    max_groups: isPro ? null : 1,
    max_seats: isPro ? 15 : 9,
  };
}

export function generateId(): string { return crypto.randomUUID(); }

export function corsHeaders(origin: string, frontendUrl?: string, staging=false): Record<string,string> {
  const allowed = [
    frontendUrl || '',
    'http://localhost:3000',
    'http://localhost:3001',
  ].filter(Boolean);
  // Vercel creates an immutable preview hostname for each staging commit.
  // Only PKR's own Vercel project may call the isolated staging Worker.
  // Production keeps its original exact-origin allowlist.
  const isPkrPreview = staging && /^https:\/\/pkr-reloaded-[a-z0-9-]+-jeemit1-arts-projects\.vercel\.app$/.test(origin);
  const ao = isPkrPreview ? origin : (allowed.find(a => a === origin) ?? allowed[0] ?? '*');
  return {
    'Access-Control-Allow-Origin':      ao,
    'Access-Control-Allow-Methods':     'GET,POST,PUT,PATCH,DELETE,OPTIONS',
    'Access-Control-Allow-Headers':     'Content-Type,Authorization',
    'Access-Control-Allow-Credentials': 'true',
  };
}
