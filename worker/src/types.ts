// worker/src/types.ts
export interface Env {
  KV: KVNamespace;
  DB: D1Database;
  FRONTEND_URL: string;
  PKR_ENV?: 'production' | 'staging';
  // Set only by the validated staging wrapper. Never enables production.
  PKR_STAGE_BRANDED_ORIGINS?: string;
  PKR_RELEASE_COMMIT?: string;
  PKR_HOST_FEATURES_APPROVED_COMMIT?: string; // separate exact pre-game/private host feature approval
  PKR_COMMERCIAL_APPROVED_COMMIT?: string; // separately approved exact production release, not a deploy flag
  // Enable only after native OAuth migration and device acceptance.
  PKR_NATIVE_GOOGLE?: string;
  // Staging-only development candidate until device JWT fencing and migration acceptance.
  PKR_APPROVED_DEVICES_V1?: string;
  // Activated only after the isolated RSVP schema is verified.
  PKR_RSVP_V2?: string;
  // Staging-first unified invitations; requires independently enabled additive schema.
  PKR_INVITATIONS_V1?: string;
  // Additive mobile-first private directory; fail-closed until staging migration.
  PKR_PHONE_MEMBERS_V1?: string;
  // Additive multi-room push mapping; enable only after applying 20261026_push_rooms.sql.
  PKR_PUSH_ROOMS_V2?: string;
  // Additive and disabled until migration is tested and applied.
  PKR_NOTIFICATION_CENTRE_V1?: string;
  // Explicitly enable only after additive notification delivery migration and isolated acceptance.
  PKR_NOTIFICATION_DELIVERY_V2?: string;
  // Enable only after the additive payment-reminder observation migration is accepted.
  PKR_PAYMENT_REMINDER_HISTORY_V1?: string;
  // Native Expo/Apple/Android push stays off until signed builds and
  // APNs/FCM credentials have passed real-device tests.
  PKR_NATIVE_PUSH_ENABLED?: string;
  // Optional Expo enhanced push security; store in Worker secrets, never git.
  EXPO_ACCESS_TOKEN?: string;
  // Only enable after applying/validating 20261027_settlement_v2.sql in D1.
  PKR_SETTLEMENT_V2?: string;
  // Additive payment history migration and isolated acceptance required before enabling.
  PKR_PAYMENT_HISTORY_V1?: string;
  // Additive club polls, queues, requests and seasons; off until staged D1 migration.
  PKR_CLUB_PLANNING_V1?: string;
  // Both require isolated D1 migration, explicit staging acceptance, and rollout.
  PKR_CLUB_EXTRAS_V1?: string;
  PKR_CLUB_COORDINATION_V1?: string;
  PKR_TOURNAMENT_ADVANCED_V1?: string;
  PKR_FREE_FIRST_GAME_V1?: string;
  PKR_CONTACT_KEY?: string;
  // Hosts manually send personal WhatsApp messages. No messaging provider secrets.
  // Disabled by default; only enable after verifying optional D1 migration.
  PKR_FINANCIAL_ACTOR_AUDIT?: string;
  PKR_HISTORICAL_IMPORT_V1?: string;
  // 'migrating' freezes legacy link writes; '1' requires verified D1 cutover.
  PKR_ROOM_MERGES_D1?: string;
  PKR_INTEGRITY_REVISIONS?: string;
  // Disabled until verified hand_stack_baselines migration and host confirmation.
  PKR_INTEGRITY_STACKS?: string;
  // Enable only after the additive immutable hand_blind_terms migration.
  PKR_HAND_TERMS_V1?: string;
  // Enable only after both hand-term migrations and full acceptance.
  PKR_HAND_ANTE_V1?: string;
  PKR_HAND_STAGE_V1?: string;
  PKR_OFFLINE_GUESTS_V1?: string;
  PKR_TOURNAMENT_LATE_POLICY_V1?: string;
  GOOGLE_CLIENT_ID: string;
  GOOGLE_CLIENT_SECRET: string;
  JWT_SECRET: string;
  VAPID_PUBLIC_KEY: string;
  VAPID_PRIVATE_KEY: string;
  VAPID_EMAIL: string;
  STRIPE_SECRET_KEY: string;       // sk_live_... or sk_test_...
  PKR_LEGAL_APPROVED_VERSION?: string;
  PKR_LEGAL_WEB_SCOPE_APPROVED?: string;
  PKR_PRIVACY_OPERATIONS_APPROVED?: string;
  PKR_STRIPE_NEW_CHECKOUT_V1?: string; // explicitly enabled only after merchant and sandbox acceptance
  PKR_STRIPE_FINANCIAL_POLICY_APPROVED?: string;
  PKR_STRIPE_TAX_MODE?: 'not_registered'|'au_gst_inclusive';
  PKR_STRIPE_GST_RATE_ID?: string;
  PKR_STRIPE_ACCOUNT_ID?: string; // approved PKR merchant, never a different business
  STRIPE_PRICE_STARTER?: string;
  STRIPE_PRICE_PRO?: string;
  STRIPE_WEBHOOK_SECRET: string;   // whsec_...
}

export interface User {
  id: string;
  google_sub: string;
  email: string;
  name: string;
  avatar_url: string | null;
  created_at: number;
  // Subscription fields (added by migration)
  plan: 'trial' | 'starter' | 'pro' | 'lifetime';
  trial_started_at: number | null;
  plan_expires_at: number | null;
  stripe_customer_id: string | null;
  stripe_subscription_id: string | null;
}

export interface JWTPayload {
  sub: string;
  email: string;
  name: string;
  iat: number;
  exp: number;
}

export interface SettleRequest {
  idempotency_key: string;
  results: Array<{
    user_id: string;
    display_name: string;
    whatsapp?: string;
    buy_ins: number;
    buy_in_total?: number; // cents; optional only for legacy default-buy-in clients
    cashout: number;
  }>;
}

export interface Transfer {
  from: string;
  from_name: string;
  to: string;
  to_name: string;
  amount: number;
}

export interface GamePlayer {
  game_id: string;
  user_id: string;
  display_name: string;
  whatsapp: string | null;
  seat_number: number | null;
  buy_ins: number;
  cashout: number | null;
  net: number | null;
  settled_at: number | null;
}

export interface GameRsvp {
  id: string;
  game_id: string;
  display_name: string;
  whatsapp: string | null;
  status: 'yes' | 'no' | 'maybe';
  created_at: number;
}

export interface EventPlayer {
  id: string;
  event_id: string;
  display_name: string;
  whatsapp: string | null;
  games_played: number;
}
