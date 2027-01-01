// worker/src/index.ts
import { Hono } from 'hono';
import { Env } from './types';
import {hostFeatureCapabilities} from './host-feature-release';
import {invitationsReady} from './invitation-system';
import { corsHeaders } from './middleware';
import {operationArea,statusCategory,observeOperation,contentBytes} from './operational-diagnostics';
import {monitorJob,reminderCounts,unknownJobCounts,type JobCounts} from './operational-jobs';
import auth    from './routes/auth';
import events  from './routes/events';
import memberProfiles from './routes/member-profiles';
import historicalVisibility from './routes/historical-visibility';
import games   from './routes/games';
import rsvpBoard from './routes/rsvp-board';
import unifiedInvitations from './routes/invitations';
import phoneMembers from './routes/phone-members';
import billing from './routes/billing';
import {newCheckoutConfigured} from './billing-stripe';
import hands      from './routes/hands';
import tournament from './routes/tournament';
import analysis   from './routes/analysis';
import clubPlanning from './routes/club-planning';
import clubExtras from './routes/club-extras';
import clubCoordination from './routes/club-coordination';
import tournamentAdvanced from './routes/tournament-advanced';
import smartHost from './routes/smart-host';
import historicalImport from './routes/historical-import';
import payments   from './routes/payments';
import notifications from './routes/notifications';
import privacy from './routes/privacy';
import {roomMergeMode} from './room-merge-store';
import { sendPaymentReminders,sendGameReminders } from './reminders';
import {reconcileNativeReceipts} from './native-push';
import { advanceExpiredTournamentLevels } from './tournament-clock';
import {archiveAccidentalHistoricalPlayersOnce,TEST_HISTORY_ARCHIVE_DONE} from './maintenance/archive-test-players';

const app = new Hono<{ Bindings: Env }>();

// CORS for every request
app.use('*', async (c, next) => {
  const origin = c.req.header('Origin') || '';
  const staging = c.env.PKR_ENV === 'staging';
  const headers = corsHeaders(origin, c.env.FRONTEND_URL, staging, staging && c.env.PKR_STAGE_BRANDED_ORIGINS === '1');
  if (c.req.method === 'OPTIONS') return new Response(null, { status:204, headers });
  await next();
  Object.entries(headers).forEach(([k,v]) => c.res.headers.set(k,v));
});

// Log only fixed area/category and aggregate transport measurements.
app.use('*',async(c,next)=>{
 const started=Date.now(),area=operationArea(c.req.path);
 await next();
 const response=c.res;
 if(response.status>=500||response.status===429||(c.req.method==='GET'&&['account','billing','membership','reporting','payments','availability'].includes(area))){
  try{observeOperation({client:'worker',environment:c.env.PKR_ENV,release:c.env.PKR_RELEASE_COMMIT,area,category:statusCategory(response.status),reference:crypto.randomUUID(),method:c.req.method,status:response.status,elapsedMs:Math.max(0,Date.now()-started),bytes:contentBytes(response)})}catch{}
 }
});
app.route('/auth',    auth);
app.route('/auth',    privacy);
app.route('/events',  memberProfiles);
app.route('/events',  historicalVisibility);
app.route('/events',  events);
app.route('/notifications', notifications);
// Staging cannot initiate payments, expose a billing portal, or accept webhooks.
app.use('/billing/*', async (c, next) => {
  if (c.env.PKR_ENV === 'staging' && c.req.path !== '/billing/plan') {
    return c.json({ error: 'Payments are disabled in PKR staging' }, 403);
  }
  await next();
});
app.use('/games/:id/analysis/*', async (c, next) => {
  if (c.env.PKR_ENV === 'staging' && c.req.method === 'POST') {
    return c.json({ error: 'Paid AI analysis is disabled in staging' }, 403);
  }
  await next();
});
app.route('/billing', billing);
app.route('/',        hands);
app.route('/',        payments);
app.route('/',        phoneMembers);
app.route('/',        unifiedInvitations);
app.route('/',        rsvpBoard);
app.route('/',        games);
app.route('/',        tournament);
app.route('/',        analysis);
app.route('/',        clubPlanning);
app.route('/',        clubExtras);
app.route('/',        clubCoordination);
app.route('/',        tournamentAdvanced);
app.route('/',        smartHost);
app.route('/',        historicalImport);

// Only public capability booleans: never credentials or player information.
// These report configuration, not proof of end-to-end device delivery.
app.get('/health', async (c) => {
  const historicalArchiveComplete=c.env.PKR_ENV==='production'&&!!c.env.KV
    ?await c.env.KV.get(TEST_HISTORY_ARCHIVE_DONE).then(value=>value==='done').catch(()=>false)
    :false;
  return c.json({
  ok:true, service:'pkr-reloaded-worker',
  environment:c.env.PKR_ENV === 'staging' ? 'staging' : 'production',
  release:'settlement-v2-github-20261028',
  ...(/^[a-f0-9]{40}$/.test(c.env.PKR_RELEASE_COMMIT??'')?{release_commit:c.env.PKR_RELEASE_COMMIT}:{}),
  ...(c.env.PKR_ENV==='staging'&&/^[a-f0-9]{40}$/.test(c.env.PKR_RELEASE_COMMIT??'')?{staging_commit:c.env.PKR_RELEASE_COMMIT,offline_pilot:{revisions:c.env.PKR_INTEGRITY_REVISIONS==='1',stacks:c.env.PKR_INTEGRITY_STACKS==='1',hand_terms:c.env.PKR_HAND_TERMS_V1==='1',ante_terms:c.env.PKR_HAND_ANTE_V1==='1',stages:c.env.PKR_HAND_STAGE_V1==='1',guests:c.env.PKR_OFFLINE_GUESTS_V1==='1',late_policy:c.env.PKR_TOURNAMENT_LATE_POLICY_V1==='1'}}:{}),
  host_features:{...hostFeatureCapabilities(c.env),invitations:await invitationsReady(c.env)},
  features:{
    settlement_v2:c.env.PKR_SETTLEMENT_V2==='1',
    financial_actor_audit:c.env.PKR_FINANCIAL_ACTOR_AUDIT==='1',
    historical_import:c.env.PKR_HISTORICAL_IMPORT_V1==='1'&&c.env.PKR_FINANCIAL_ACTOR_AUDIT==='1',
    push_rooms_v2:c.env.PKR_PUSH_ROOMS_V2==='1',
    notification_centre_v1:c.env.PKR_NOTIFICATION_CENTRE_V1==='1',
    native_push:c.env.PKR_NATIVE_PUSH_ENABLED==='1',
    phone_members_v1:c.env.PKR_PHONE_MEMBERS_V1==='1',
    club_planning_v1:c.env.PKR_CLUB_PLANNING_V1==='1',
    club_extras_v1:c.env.PKR_CLUB_EXTRAS_V1==='1',
    free_first_game_v1:c.env.PKR_FREE_FIRST_GAME_V1==='1',
    new_paid_checkout_configured:newCheckoutConfigured(c.env),
  },
  room_merge_store:roomMergeMode(c.env),
  ts:Date.now(),
  maintenance:{historical_roster_cleanup_complete:historicalArchiveComplete},
  });
});
app.get('/vapid-public-key',(c) => c.json({ key: c.env.VAPID_PUBLIC_KEY }));
app.notFound(               (c) => c.json({ error:'Not found' }, 404));
app.onError((_error,c)=>{console.warn('PKR request failed at service boundary');return c.json({error:'PKR service temporarily unavailable. Refresh the saved status before retrying.',code:'SERVICE_UNAVAILABLE'},503);});

export default {
  fetch: app.fetch,
  async scheduled(event: ScheduledEvent, env: Env, ctx: ExecutionContext) {
    if(env.PKR_ENV==='staging')return;
    // Preserve original frequencies and independent settlement.
    const scheduled=event.scheduledTime,release=env.PKR_RELEASE_COMMIT;
    if(event.cron==='* * * * *'){
      let clock:JobCounts=unknownJobCounts();
      ctx.waitUntil(Promise.allSettled([
        monitorJob('tournament_clock',scheduled,release,async()=>{
          const r=await advanceExpiredTournamentLevels(env.DB);
          clock={...unknownJobCounts(),scanned:r.checked,eligible:r.checked,accepted:r.advanced,failed:r.conflicts};
          if(r.advanced||r.conflicts)console.log('PKR tournament clock',r);
        },()=>clock),
        monitorJob('historical_cleanup',scheduled,release,async()=>{
          const status=await archiveAccidentalHistoricalPlayersOnce(env);
          if(status==='archived')console.log('PKR one-off historical roster cleanup completed.');
        }),
      ]).then(()=>{}));
      return;
    }
    if(event.cron==='0 * * * *'){
      const payments=reminderCounts(),games=reminderCounts();
      const paymentEnabled=env.PKR_SETTLEMENT_V2==='1';
      ctx.waitUntil(Promise.allSettled([
        monitorJob('native_receipts',scheduled,release,()=>reconcileNativeReceipts(env)),
        monitorJob('payment_reminders',scheduled,release,()=>sendPaymentReminders(env,undefined,payments),()=>paymentEnabled?payments:unknownJobCounts()),
        monitorJob('game_reminders',scheduled,release,()=>sendGameReminders(env,undefined,games),()=>games),
      ]).then(results=>{for(const [index,result] of results.entries())if(result.status==='rejected')console.error('PKR hourly job failed', ['native receipts','payment reminders','game reminders'][index]);}));
    }
  },
};
