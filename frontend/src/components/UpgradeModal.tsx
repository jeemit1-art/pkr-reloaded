'use client';
import AppDialog from '@/components/AppDialog';
import PkrGlyph from '@/components/PkrGlyph';

// frontend/src/components/UpgradeModal.tsx
// Drop this component into any page that uses gated actions.
// It listens for the global 'pkr:upgrade_required' event fired by api.ts on 402.
// Usage: <UpgradeModal /> anywhere in the component tree.

import { useState, useEffect } from 'react';
import { api } from '@/lib/api';
import {legalPolicyPublished,LEGAL_POLICY_VERSION} from '@/lib/billing-journey';

interface UpgradeDetail {
  preferredPlan?: 'starter'|'pro';
  error?: string;
  code?: string;
  feature?: string;
  plan?: string;
}

export default function UpgradeModal({viewportSafe=false}:{viewportSafe?:boolean}={}) {
  const [open, setOpen] = useState(false);
  const [detail, setDetail] = useState<UpgradeDetail>({});
  const [loading, setLoading] = useState<'starter'|'pro'|null>(null);
  const [hasSubscription, setHasSubscription] = useState(false);
  const [portalAvailable,setPortalAvailable]=useState(false);
  const [checkoutAvailable,setCheckoutAvailable]=useState(false);
  const [billingReady,setBillingReady]=useState(false);
  const [termsVersion,setTermsVersion]=useState<string|null>(null);
  const [adult,setAdult]=useState(false),[lawfulUse,setLawfulUse]=useState(false),[recurringPayment,setRecurringPayment]=useState(false);
  const [billingError,setBillingError]=useState('');

  useEffect(() => {
    const handler = (e: Event) => {
      const d = (e as CustomEvent<UpgradeDetail>).detail;
      setDetail(d || {});
      setOpen(true);
    };
    window.addEventListener('pkr:upgrade_required', handler);
    return () => window.removeEventListener('pkr:upgrade_required', handler);
  }, []);

  // Check if user already has a subscription (can go to portal instead)
  useEffect(() => {
    if(!open)return;
    let current=true;
    setTermsVersion(null);setAdult(false);setLawfulUse(false);setRecurringPayment(false);
    setBillingReady(false);setCheckoutAvailable(false);setPortalAvailable(false);setHasSubscription(false);setBillingError('');
    api.billing.plan().then(p=>{
      if(!current)return;
      setHasSubscription(p.has_payment);
      setPortalAvailable(p.billing_portal_available===true||p.has_payment);
      setCheckoutAvailable(p.new_checkout_available===true&&!p.has_payment&&p.plan!=='lifetime'&&p.legal_terms_version===LEGAL_POLICY_VERSION&&legalPolicyPublished(process.env.NEXT_PUBLIC_PKR_LEGAL_APPROVED_VERSION,process.env.NEXT_PUBLIC_PKR_LEGAL_OPERATOR,process.env.NEXT_PUBLIC_PKR_PRIVACY_EMAIL,process.env.NEXT_PUBLIC_PKR_SUPPORT_EMAIL));
      setTermsVersion(p.legal_terms_version||null);
      setBillingReady(true);
    }).catch(()=>{if(current){setBillingError('Could not verify billing availability. Reopen this window to retry.');setBillingReady(true);}});
    return()=>{current=false};
  }, [open]);

  async function checkout(plan: 'starter' | 'pro') {
    if(!checkoutAvailable||!billingReady||loading||!termsVersion||!adult||!lawfulUse||!recurringPayment)return;
    setBillingError('');setLoading(plan);
    try {
      const { url } = await api.billing.checkout(plan,{version:termsVersion,adult,lawfulUse,recurringPayment});
      window.location.href = url;
    } catch (e: any) {
      setBillingError(e.message || 'Failed to start checkout. Refresh your saved status before retrying.');
      setLoading(null);
    }
  }

  async function openPortal() {
    if(!portalAvailable||loading)return;
    setBillingError('');setLoading('starter');
    try {
      const { url } = await api.billing.portal();
      window.location.href = url;
    } catch (e: any) {
      setBillingError(e.message || 'Could not open billing portal.');
      setLoading(null);
    }
  }

  if (!open) return null;

  const featureLabel: Record<string, string> = {
    create_group: 'create another group',
    create_game: 'schedule new games',
    seat_limit: 'use more than 9 seats',
  };
  const blockedFeature = detail.feature ? featureLabel[detail.feature] || 'use this feature' : 'use this feature';

  const s: Record<string,any> = {
    overlay: {
      position:'fixed', inset:0, background:'rgba(0,0,0,0.88)', zIndex:9999,
      display:'flex', alignItems:'center', justifyContent:'center', padding:24,
      backdropFilter:'blur(4px)',
    },
    modal: {
      background:'var(--pkr-personal-surface,#0e0e0f)', border:'1px solid var(--pkr-personal-line,rgba(201,168,76,0.25))', borderRadius:8,
      width:'100%', maxWidth:460, position:'relative', overflow:'auto',maxHeight:'min(85dvh,760px)',overflowWrap:'anywhere',
    },
    topBar: {
      background:'var(--pkr-personal-raised,linear-gradient(135deg,rgba(201,168,76,0.08),rgba(201,168,76,0.03)))',
      borderBottom:'1px solid var(--pkr-personal-line,rgba(201,168,76,0.15))', padding:'24px 24px 20px',
      textAlign:'center' as const,
    },
    closeBtn: {
      position:'absolute', top:16, right:16, background:'none', border:'none',
      color:'var(--pkr-personal-muted,rgba(255,255,255,0.35))', fontSize:20, cursor:'pointer', padding:4,minWidth:44,minHeight:44,
      lineHeight:1,
    },
    body: { padding:'20px 24px 24px' },
    planCard: (active: boolean) => ({
      border: active ? '1.5px solid var(--pkr-personal-accent-line,rgba(201,168,76,0.6))' : '1px solid var(--pkr-personal-line,rgba(255,255,255,0.1))',
      borderRadius:6, padding:'16px 18px', marginBottom:12, cursor:'pointer',
      background: active ? 'var(--pkr-personal-accent-surface,rgba(201,168,76,0.04))' : 'var(--pkr-personal-raised,rgba(255,255,255,0.02))',
      position:'relative' as const,
    }),
    planName: { fontSize:15, fontWeight:600, color:'var(--pkr-personal-ink,#f5f0e8)', fontFamily:"'Playfair Display',serif" },
    planPrice: { fontSize:22, fontWeight:700, color:'var(--pkr-personal-accent,rgba(201,168,76,0.9))', fontFamily:"'Playfair Display',serif" },
    planPer: { fontSize:11, color:'var(--pkr-personal-muted,rgba(255,255,255,0.4))', fontFamily:'DM Sans,sans-serif' },
    planFeature: { fontSize:11, color:'var(--pkr-personal-muted,rgba(255,255,255,0.55))', fontFamily:'DM Sans,sans-serif', marginTop:2 },
    badge: {
      position:'absolute', top:12, right:14, fontSize:9, fontWeight:700,
      letterSpacing:'0.12em', textTransform:'uppercase' as const, color:'var(--pkr-personal-accent,rgba(201,168,76,0.8))',
      fontFamily:'DM Sans,sans-serif',
    },
    btn: (variant: 'gold'|'ghost') => ({
      width:'100%', padding:'13px 8px',minHeight:44,whiteSpace:'normal', borderRadius:4, fontSize:13, fontWeight:600,
      cursor:'pointer', border:'none', fontFamily:'DM Sans,sans-serif',
      background: variant==='gold'
        ? 'var(--pkr-personal-primary,linear-gradient(135deg,rgba(201,168,76,0.95),rgba(160,120,40,0.9)))'
        : 'transparent',
      color: variant==='gold' ? 'var(--pkr-personal-on-dark,#000)' : 'var(--pkr-personal-muted,rgba(255,255,255,0.45))',
      borderTop: variant==='ghost' ? '1px solid var(--pkr-personal-line,rgba(255,255,255,0.08))' : 'none',
      marginTop: variant==='ghost' ? 8 : 0,
    }),
  };

  return (
    <AppDialog viewportSafe={viewportSafe} className={viewportSafe?"pkr-pregame-plan-dialog":""} style={s.overlay} onClick={() => setOpen(false)} aria-label="Choose a PKR plan">
      <div style={s.modal} onClick={e => e.stopPropagation()}>
        <button style={s.closeBtn} onClick={() => setOpen(false)} aria-label="Close plan options"><PkrGlyph name="close" size={18}/></button>

        {/* Header */}
        <div style={s.topBar}>
          <div style={{fontSize:32, marginBottom:8}}><PkrGlyph name="spade" size={32}/></div>
          <div style={{
            fontSize:10, letterSpacing:'0.22em', textTransform:'uppercase',
            color:'var(--pkr-personal-accent,rgba(201,168,76,0.7))', fontFamily:'DM Sans,sans-serif', marginBottom:8, fontWeight:600,
          }}>Upgrade Required</div>
          <div style={{
            fontSize:18, fontWeight:600, color:'var(--pkr-personal-ink,#f5f0e8)',
            fontFamily:"'Playfair Display',serif", marginBottom:8,
          }}>
            To {blockedFeature}, choose a plan
          </div>
          <div style={{fontSize:12, color:'var(--pkr-personal-muted,rgba(255,255,255,0.4))', fontFamily:'DM Sans,sans-serif', lineHeight:1.6}}>
            {detail.error || 'A paid host subscription is required to create rooms and schedule games.'}
          </div>
        </div>

        <div style={s.body}>
          {billingError&&<p role="alert" style={{fontSize:13,lineHeight:1.5}}>{billingError}</p>}
          {!billingReady&&<p role="status">Checking your billing status…</p>}
          {hasSubscription ? (
            <>
              <div style={{fontSize:13, color:'var(--pkr-personal-muted,rgba(255,255,255,0.5))', textAlign:'center', marginBottom:16, fontFamily:'DM Sans,sans-serif'}}>
                You have an existing subscription record. Use billing management to view invoices, resolve payment issues or cancel.
              </div>
              <button style={s.btn('gold')} onClick={openPortal} disabled={!!loading||!portalAvailable}>
                {loading ? 'Opening…' : 'Manage Subscription'}
              </button>
            </>
          ) : (
            <>
              {detail.preferredPlan&&<div style={{fontSize:12,color:'var(--pkr-personal-accent,#f3dca9)',marginBottom:14,lineHeight:1.55}}>
                Selected on the website: <strong>{detail.preferredPlan==='pro'?'Pro':'Starter'}</strong>. Review both plans before subscribing.
              </div>}
              {billingReady&&!checkoutAvailable&&!billingError&&<p role="status">New subscriptions are not currently available. Existing billing records remain accessible.</p>}
              {portalAvailable&&<button style={s.btn('ghost')} onClick={openPortal} disabled={!!loading}>View existing billing and invoices</button>}
              {checkoutAvailable&&termsVersion&&<fieldset style={{border:'1px solid var(--pkr-personal-line)',padding:12,margin:'12px 0',display:'grid',gap:10,fontSize:13}}>
                <legend>Before subscribing</legend>
                <p>Read the <a href="/terms" target="_blank" rel="noopener noreferrer">subscription terms</a>, <a href="/privacy" target="_blank" rel="noopener noreferrer">privacy information</a> and <a href="/responsible-use" target="_blank" rel="noopener noreferrer">responsible use guidance</a>.</p>
                <label><input type="checkbox" checked={adult} onChange={e=>setAdult(e.target.checked)}/> I am at least 18 years old.</label>
                <label><input type="checkbox" checked={lawfulUse} onChange={e=>setLawfulUse(e.target.checked)}/> I will use PKR only for lawful private record-keeping in my location.</label>
                <label><input type="checkbox" checked={recurringPayment} onChange={e=>setRecurringPayment(e.target.checked)}/> I accept the current terms and recurring monthly subscription charges until cancelled.</label>
              </fieldset>}
              {/* Starter Plan */}
              <div style={s.planCard(detail.preferredPlan==='starter')}>
                <div style={{display:'flex', justifyContent:'space-between', alignItems:'flex-start',gap:10,flexWrap:'wrap'}}>
                  <div style={{minWidth:0}}>
                    <div style={s.planName}>Starter</div>
                    <div style={s.planFeature}>1 group · Up to 9 seats · Buy-ins, live view, leaderboard</div>
                  </div>
                  <div style={{textAlign:'right' as const}}>
                    <div style={s.planPrice}>$9.99</div>
                    <div style={s.planPer}>/month AUD</div>
                  </div>
                </div>
                <button
                  style={{...s.btn('ghost'), marginTop:12, padding:'9px 0', fontSize:12,
                    border:'1px solid var(--pkr-personal-line,rgba(201,168,76,0.25))', borderRadius:4, color:'var(--pkr-personal-accent,rgba(201,168,76,0.8))'}}
                  onClick={() => checkout('starter')}
                  disabled={!!loading||!checkoutAvailable||!billingReady||!termsVersion||!adult||!lawfulUse||!recurringPayment}
                >
                  {loading==='starter' ? 'Redirecting…' : 'Subscribe →'}
                </button>
              </div>

              {/* Pro Plan */}
              <div style={s.planCard(detail.preferredPlan!=='starter')}>
                <div style={s.badge}>Most Popular</div>
                <div style={{display:'flex', justifyContent:'space-between', alignItems:'flex-start'}}>
                  <div>
                    <div style={s.planName}>Pro</div>
                    <div style={s.planFeature}>Unlimited groups · 15 seats · Tournament mode · Player stats · Rabbit hunt</div>
                  </div>
                  <div style={{textAlign:'right' as const}}>
                    <div style={s.planPrice}>$19.99</div>
                    <div style={s.planPer}>/month AUD</div>
                  </div>
                </div>
                <button
                  style={{...s.btn('gold'), marginTop:12, padding:'9px 0', fontSize:12, borderRadius:4}}
                  onClick={() => checkout('pro')}
                  disabled={!!loading||!checkoutAvailable||!billingReady||!termsVersion||!adult||!lawfulUse||!recurringPayment}
                >
                  {loading==='pro' ? 'Redirecting…' : 'Subscribe →'}
                </button>
              </div>

              <div style={{
                fontSize:11, color:'var(--pkr-personal-muted,rgba(255,255,255,0.3))', textAlign:'center',
                fontFamily:'DM Sans,sans-serif', marginTop:8, lineHeight:1.6,
              }}>
                Recurring monthly AUD price, inclusive of applicable GST. Cancel future renewals through billing management. Plan changes and refunds are subject to reviewed billing terms.
              </div>
            </>
          )}

          <a href="/support" style={{display:'block',textAlign:'center',fontSize:12,lineHeight:1.5,marginTop:12,color:'var(--pkr-personal-accent,#f3dca9)'}}>Need help with billing?</a>
          <button style={s.btn('ghost')} onClick={() => setOpen(false)}>
            Maybe later
          </button>
        </div>
      </div>
    </AppDialog>
  );
}
