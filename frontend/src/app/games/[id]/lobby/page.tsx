'use client';
import { useEffect, useState, useCallback } from 'react';
import { useParams, useRouter } from 'next/navigation';
import PkrGlyph from '@/components/PkrGlyph';
import {api,type LobbyData,type GameDetail,fmt,fmtSign,fmtDate,waLink,getToken} from '@/lib/api';
import {useSavedView} from '@/lib/use-saved-view';
import {recordedPlayer,recordedBank} from '@/lib/saved-view-records';
import {PkrEntryBrand,SavedViewStatus,SavedViewEmpty} from '@/components/SavedRoleSurface';
import {
  isPWAInstalled, isIOS, isSafari, canUsePush,
  getNotificationPermission, isPushSubscribedToEvent, subscribePush,
} from '@/lib/push';

type InstallState = 'checking' | 'not_installed' | 'installed_no_push' | 'push_denied' | 'subscribed';

export default function LobbyPage() {
  const { id } = useParams<{id:string}>();
  const read=useCallback(async(signal:AbortSignal)=>{
    const g=await api.games.get(id,{signal,cache:'no-store'});
    if(!g||g.id!==id||!g.event_id||!Array.isArray(g.players)||!Array.isArray(g.rsvps))throw Error('Saved game response could not be verified.');
    recordedBank(g.players,g.buy_in);
    return {game:g,event:{id:g.event_id,name:g.event_name||'Your poker club'},players:g.players,rsvps:g.rsvps} as LobbyData&{game:GameDetail};
  },[id]);
  const saved=useSavedView(id,read,10000),{data,status,checkedAt,refresh}=saved;
  const fresh=status==='ready';
  const [name, setName]         = useState('');
  const [wa, setWa]             = useState('');
  const [sending, setSending]   = useState(false);
  const [done, setDone]         = useState(false);
  const [installState, setInstallState] = useState<InstallState>('checking');
  const [subscribing, setSubscribing]   = useState(false);
  const [showInstallHelp, setShowInstallHelp] = useState(false);
  const [isHost, setIsHost]     = useState(false);
  const [starting, setStarting] = useState(false);
  const router = useRouter();
  const appUrl = typeof window !== 'undefined' ? window.location.origin : '';

  useEffect(()=>{
    let active=true;setIsHost(false);
    if(data?.event.id&&getToken())Promise.all([api.auth.me(),api.events.get(data.event.id)])
      .then(([u,ev])=>{if(active)setIsHost(ev.members.some(m=>m.id===u.id&&(m.role==='host'||m.role==='cohost')))}).catch(()=>{});
    return()=>{active=false};
  },[id,data?.event.id]);

  // Determine install + push state
  const checkState = useCallback(async () => {
    if (typeof window === 'undefined') return;
    const installed = isPWAInstalled();
    if (!installed) { setInstallState('not_installed'); return; }
    if (!canUsePush()) { setInstallState('installed_no_push'); return; }
    const perm = getNotificationPermission();
    if (perm === 'denied') { setInstallState('push_denied'); return; }
    if(!data?.event?.id)return;
    const subscribed = await isPushSubscribedToEvent(data.event.id);
    setInstallState(subscribed ? 'subscribed' : 'installed_no_push');
  }, [data?.event?.id]);

  useEffect(() => { checkState(); }, [checkState]);

  // Handle push subscribe (called after RSVP when we have a name)
  async function handleSubscribe(playerName: string) {
    if (!canUsePush()) return;
    setSubscribing(true);
    try {
      const perm = await Notification.requestPermission();
      if (perm !== 'granted') { setInstallState('push_denied'); return; }
      // Use the verified account rather than a typed player name.
      const account=await api.auth.me();
      const ok = await subscribePush(data!.event.id,account.id,account.name);
      if (ok) setInstallState('subscribed');
    } catch(e) { console.error(e); }
    finally { setSubscribing(false); }
  }

  async function handleRsvp(status: string) {
    if (!name.trim()||!fresh||sending||data?.game.status!=='scheduled') return;
    setSending(true);
    try {
      await api.games.rsvp(id, { display_name: name.trim(), whatsapp: wa || undefined, status });
      refresh(true);
      setDone(true);
      // After RSVP, try to subscribe for push if PWA is installed
      if (isPWAInstalled() && canUsePush() && installState !== 'subscribed') {
        await handleSubscribe(name.trim());
      }
    } catch(e: any) {
      // If the verified RSVP board is enabled, legacy public RSVP submissions
      // are intentionally rejected. Take the player to the supported board.
      if(String(e.message||'').includes('updated RSVP board'))
        router.push('/games/'+id+'/rsvp');
      else {refresh(true);alert((e.message||'RSVP could not be confirmed')+' Check the saved RSVP before retrying.');}
    }
    finally { setSending(false); }
  }

  if(!data)return <SavedViewEmpty title="Game lobby" refresh={()=>refresh()}>{status==='loading'?'Loading your game…':saved.error}</SavedViewEmpty>;

  const { game, event, rsvps, players } = data;
  const gameWithToken = game as typeof game & { live_token?: string; lobby_views?: number; format?: string };
  const yesCount = rsvps.filter(r => r.status === 'yes').length;
  const maybeCount = rsvps.filter(r => r.status === 'maybe').length;
  const isLive = game.status === 'active' || game.status === 'settled';
  const canRsvp=game.status==='scheduled'&&fresh;
  const ios = isIOS();
  const safari = isSafari();

  return (
    <div className="pkr-classic-lobby pkr-role-surface pkr-modern-lobby" style={{minHeight:'100vh',background:'var(--bg)',paddingBottom:80}}>
      <div style={{position:'fixed',bottom:-60,right:-40,fontSize:420,opacity:0.018,
        color:'var(--gold)',lineHeight:1,userSelect:'none',pointerEvents:'none',fontFamily:'serif',zIndex:0}}><PkrGlyph name="spade" size={420}/></div>

      {/* Header */}
      <div style={{background:'var(--bg2)',borderBottom:'1px solid var(--border-sub)',position:'relative',overflow:'hidden'}}>
        <div style={{position:'absolute',top:0,left:0,right:0,height:1,background:'linear-gradient(90deg,transparent,var(--pkr-personal-accent-line),transparent)'}}/>
        <div className="pkr-classic-lobby-top" style={{maxWidth:960,margin:'0 auto',padding:'16px 20px'}}>
          <PkrEntryBrand label="GAME LOBBY"/>
          <div style={{display:'flex',alignItems:'flex-start',justifyContent:'space-between',gap:12}}>
            <div>
              <div style={{fontSize:9,letterSpacing:'0.22em',textTransform:'uppercase',color:'var(--gold)',fontFamily:'var(--font-body),sans-serif',fontWeight:500,marginBottom:6}}>
                {game.status==='active'?'LIVE GAME':game.status==='settled'?'SAVED GAME':'UPCOMING GAME'}
              </div>
              <div className="display" style={{fontSize:22,color:'var(--white)',fontWeight:500,lineHeight:1.1}}>{event.name}</div>
            </div>
            <div style={{textAlign:'right',flexShrink:0}}>
              <div style={{fontSize:13,color:'var(--ivory)',fontFamily:'var(--font-display),serif'}}>
                {fmtDate(game.scheduled_at)}
              </div>
              {game.location && <div style={{fontSize:11,color:'var(--muted)',marginTop:2}}>{game.location}</div>}
            </div>
          </div>
          {/* Stats */}
          <div style={{display:'flex',gap:20,marginTop:14,paddingTop:12,borderTop:'1px solid var(--border-sub)'}}>
            {[
              {label:'Seats', value:game.seats, color:'var(--white)'},
              {label:'Attending', value:yesCount, color:'var(--green)'},
              {label:'Maybe', value:maybeCount, color:'var(--amber)'},
              ...(gameWithToken.lobby_views ? [{label:'Link Opens', value:gameWithToken.lobby_views, color:'var(--faint)'}] : []),
            ].map((s:any)=>(
              <div key={s.label}>
                <div className="display" style={{fontSize:20,color:s.color,fontWeight:500,lineHeight:1}}>{s.value}</div>
                <div style={{fontSize:9,letterSpacing:'0.18em',textTransform:'uppercase',color:'var(--muted)',marginTop:3,fontFamily:'var(--font-body),sans-serif',fontWeight:500}}>{s.label}</div>
              </div>
            ))}
          </div>
        </div>
      </div>

      <div className="pkr-classic-lobby-main" style={{maxWidth:960,margin:'0 auto',padding:'18px 16px',position:'relative',zIndex:1}}>
        <SavedViewStatus status={status} checkedAt={checkedAt} refresh={()=>refresh()} label="game records"/>

        {/* ── HOST CONTROLS ── */}
        {isHost && game.status === 'scheduled' && (
          <div style={{marginBottom:16}}>
            <button
              className="btn btn-primary"
              style={{width:'100%',fontSize:14,padding:'14px',marginBottom:8,
                background:'var(--pkr-personal-primary)',color:'var(--pkr-personal-on-dark)'}}
              disabled={starting||!fresh}
              onClick={async () => {
                setStarting(true);
                try {
                  await api.games.start(id);
                  router.push(`/games/${id}/play`);
                } catch(e:any) { alert(e.message); setStarting(false); }
              }}>
              <PkrGlyph name="cards"/> {starting ? 'Starting…' : 'Start Game'}
            </button>
            <div style={{fontSize:11,color:'var(--faint)',textAlign:'center',
              fontFamily:'var(--font-body),sans-serif'}}>
              This opens the live table for seating and buy-ins
            </div>
          </div>
        )}
        {isHost && game.status === 'active' && (
          <div style={{marginBottom:16}}>
            <button
              className="btn btn-primary"
              style={{width:'100%',fontSize:14,padding:'14px',
                background:'var(--pkr-personal-primary)',color:'var(--pkr-personal-on-dark)'}}
              onClick={() => { window.location.href = `/games/${id}/play`; }}>
              <PkrGlyph name="cards"/> Open Table
            </button>
          </div>
        )}

        {isLive&&<LiveScoreboard game={game} fresh={fresh}/>}
        {/* ── INSTALL + PUSH BANNER ── */}
        {installState === 'not_installed' && !isLive && (
          <div style={{background:'var(--bg2)',border:'1px solid var(--pkr-personal-accent-line)',borderRadius:3,
            marginBottom:16,position:'relative',overflow:'hidden'}}>
            <div style={{position:'absolute',top:0,left:0,right:0,height:1,background:'linear-gradient(90deg,transparent,var(--pkr-personal-accent-line),transparent)'}}/>
            <div style={{padding:'16px 16px 0'}}>
              <div style={{display:'flex',alignItems:'center',gap:10,marginBottom:10}}>
                <div style={{width:36,height:36,borderRadius:8,background:'var(--bg3)',border:'1px solid var(--border)',
                  display:'flex',alignItems:'center',justifyContent:'center',fontSize:18,flexShrink:0}}><PkrGlyph name="spade" size={22}/></div>
                <div>
                  <div style={{fontSize:14,color:'var(--white)',fontFamily:'var(--font-display),serif',fontWeight:500}}>
                    Install PKR on your phone
                  </div>
                  <div style={{fontSize:11,color:'var(--muted)',marginTop:1,fontFamily:'var(--font-body),sans-serif'}}>
                    Get notified when games start & when your chips move
                  </div>
                </div>
              </div>
              {/* Feature list */}
              <div style={{display:'grid',gap:8,marginBottom:14}}>
                {[
                  {icon:<PkrGlyph name="cards"/>, title:'New games', desc:'Instant alert when the host schedules a game'},
                  {icon:<PkrGlyph name="arrow-down-left"/>, title:'Your buy-ins', desc:'Notified when the host records your buy-in'},
                  {icon:<PkrGlyph name="arrow-up-right"/>, title:'Your cashout', desc:'Notified when your chips are cashed out'},
                  {icon:<PkrGlyph name="insights"/>, title:'Results', desc:'Push when the game is settled — see your P&L'},
                ].map(f=>(
                  <div key={f.title} style={{display:'flex',alignItems:'flex-start',gap:10,padding:'8px 10px',
                    background:'var(--bg3)',borderRadius:2,border:'1px solid var(--border-sub)'}}>
                    <span style={{fontSize:16,flexShrink:0,lineHeight:1.3}}>{f.icon}</span>
                    <div>
                      <div style={{fontSize:12,color:'var(--ivory)',fontWeight:500,fontFamily:'var(--font-body),sans-serif'}}>{f.title}</div>
                      <div style={{fontSize:11,color:'var(--muted)',lineHeight:1.4,fontFamily:'var(--font-body),sans-serif'}}>{f.desc}</div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
            {/* Install instructions */}
            <div style={{borderTop:'1px solid var(--border-sub)',padding:'14px 16px'}}>
              <div style={{fontSize:10,letterSpacing:'0.18em',textTransform:'uppercase',color:'var(--gold)',marginBottom:10,fontFamily:'var(--font-body),sans-serif',fontWeight:500}}>
                How to install
              </div>
              {ios ? (
                <div style={{display:'grid',gap:6}}>
                  {[
                    {step:'1', text: safari ? 'Tap the Share button at the bottom of Safari (the box with an arrow)' : 'Open this page in Safari (not Chrome) for the best experience'},
                    {step:'2', text:'Scroll down and tap "Add to Home Screen"'},
                    {step:'3', text:'Tap "Add" in the top-right corner'},
                    {step:'4', text:'Open PKR from your home screen and allow notifications'},
                  ].map(s=>(
                    <div key={s.step} style={{display:'flex',alignItems:'flex-start',gap:8}}>
                      <div style={{width:18,height:18,borderRadius:'50%',background:'var(--pkr-personal-accent-surface)',
                        border:'1px solid var(--pkr-personal-accent-line)',display:'flex',alignItems:'center',
                        justifyContent:'center',fontSize:9,color:'var(--gold)',fontWeight:600,flexShrink:0,marginTop:1}}>{s.step}</div>
                      <div style={{fontSize:12,color:'var(--ivory)',lineHeight:1.5,fontFamily:'var(--font-body),sans-serif'}}>{s.text}</div>
                    </div>
                  ))}
                </div>
              ) : (
                <div style={{display:'grid',gap:6}}>
                  {[
                    {step:'1', text:'Tap the ⋮ menu in the top-right of Chrome'},
                    {step:'2', text:'Tap "Add to Home screen" or "Install app"'},
                    {step:'3', text:'Open PKR from your home screen and allow notifications'},
                  ].map(s=>(
                    <div key={s.step} style={{display:'flex',alignItems:'flex-start',gap:8}}>
                      <div style={{width:18,height:18,borderRadius:'50%',background:'var(--pkr-personal-accent-surface)',
                        border:'1px solid var(--pkr-personal-accent-line)',display:'flex',alignItems:'center',
                        justifyContent:'center',fontSize:9,color:'var(--gold)',fontWeight:600,flexShrink:0,marginTop:1}}>{s.step}</div>
                      <div style={{fontSize:12,color:'var(--ivory)',lineHeight:1.5,fontFamily:'var(--font-body),sans-serif'}}>{s.text}</div>
                    </div>
                  ))}
                </div>
              )}
              <div style={{marginTop:12,display:'flex',gap:8}}>
                <button className="btn btn-ghost" style={{flex:1,fontSize:11,padding:'8px'}}
                  onClick={() => {
                    if (navigator.share) navigator.share({title:'PKR — Install', url:appUrl, text:`Install PKR to get notified about ${event.name} games`});
                    else navigator.clipboard.writeText(appUrl).then(() => alert('Link copied!'));
                  }}>
                  Share install link
                </button>
                <button className="btn btn-ghost" style={{fontSize:11,padding:'8px 12px',color:'var(--faint)'}}
                  onClick={() => setShowInstallHelp(v => !v)}>
                  {showInstallHelp ? 'Less' : 'Help'}
                </button>
              </div>
              {showInstallHelp && (
                <div style={{marginTop:10,padding:'10px 12px',background:'var(--pkr-personal-raised)',
                  border:'1px solid var(--pkr-personal-line)',borderRadius:2}}>
                  <div style={{fontSize:11,color:'var(--muted)',lineHeight:1.7,fontFamily:'var(--font-body),sans-serif'}}>
                    PKR is a PWA (Progressive Web App) — it installs like a native app directly from your browser, no App Store needed.
                    Once installed and notifications are allowed, you'll receive alerts on your lock screen whenever there's
                    activity on this table: new games, your buy-ins, cashouts, and final results.
                  </div>
                </div>
              )}
            </div>
          </div>
        )}

        {/* Installed but push not yet enabled */}
        {(installState === 'installed_no_push') && (
          <div style={{background:'var(--bg2)',border:'1px solid var(--pkr-personal-gain-line)',borderRadius:3,
            padding:'14px 16px',marginBottom:16,display:'flex',alignItems:'center',gap:12,position:'relative',overflow:'hidden'}}>
            <div style={{position:'absolute',top:0,left:0,right:0,height:1,background:'linear-gradient(90deg,transparent,var(--pkr-personal-gain-line),transparent)'}}/>
            <div style={{fontSize:22,flexShrink:0}}><PkrGlyph name="bell" size={26}/></div>
            <div style={{flex:1}}>
              <div style={{fontSize:13,color:'var(--white)',fontFamily:'var(--font-display),serif',fontWeight:500}}>Enable notifications</div>
              <div style={{fontSize:11,color:'var(--muted)',marginTop:2,fontFamily:'var(--font-body),sans-serif',lineHeight:1.4}}>
                Get alerted for new games, buy-ins, cashouts & results.
                {!name.trim() && ' Enter your name first.'}
              </div>
            </div>
            <button
              className="btn btn-primary"
              style={{fontSize:11,padding:'8px 12px',flexShrink:0}}
              disabled={!name.trim() || subscribing}
              onClick={() => handleSubscribe(name.trim())}>
              {subscribing ? '…' : 'Allow'}
            </button>
          </div>
        )}

        {installState === 'push_denied' && (
          <div style={{background:'var(--bg2)',border:'1px solid var(--pkr-personal-warning-line)',borderRadius:3,
            padding:'12px 16px',marginBottom:16}}>
            <div style={{fontSize:12,color:'var(--amber)',fontFamily:'var(--font-body),sans-serif',lineHeight:1.6}}>
              <strong>Notifications blocked.</strong> To re-enable: open your browser settings → find PKR → allow notifications.
            </div>
          </div>
        )}

        {installState === 'subscribed' && (
          <div style={{background:'var(--pkr-personal-gain-surface)',border:'1px solid var(--pkr-personal-gain-line)',borderRadius:3,
            padding:'10px 14px',marginBottom:16,display:'flex',alignItems:'center',gap:8}}>
            <span style={{fontSize:14,color:'var(--green)'}}><PkrGlyph name="check" size={18}/></span>
            <div style={{fontSize:12,color:'var(--green)',fontFamily:'var(--font-body),sans-serif'}}>
              Notifications enabled — you'll be alerted for all activity on this table.
            </div>
          </div>
        )}

        {game.status === 'settled' && (
          <div style={{background:'var(--bg3)',border:'1px solid var(--border)',borderRadius:3,
            padding:'12px 16px',marginBottom:16,textAlign:'center'}}>
            <span style={{fontSize:13,color:'var(--green)',fontFamily:'var(--font-display),serif',fontWeight:500}}>
              <PkrGlyph name="check"/> Game Settled
            </span>
          </div>
        )}

        {canRsvp&&<button type="button" className="btn btn-primary"
          style={{width:'100%',padding:'12px',marginBottom:12,borderRadius:9}}
          onClick={()=>router.push('/games/'+id+'/rsvp')}>
          <PkrGlyph name="table"/> View live RSVP & choose your seat →
        </button>}

        {/* RSVP form */}
        {!done && canRsvp && (
          <div className="card-gold" style={{padding:'20px',marginBottom:14}}>
            <div style={{fontSize:10,letterSpacing:'0.18em',textTransform:'uppercase',color:'var(--gold)',
              fontFamily:'var(--font-body),sans-serif',fontWeight:500,marginBottom:14}}>Your RSVP</div>
            <div style={{display:'grid',gap:10,marginBottom:14}}>
              <div>
                <div style={{fontSize:9,letterSpacing:'0.16em',textTransform:'uppercase',color:'var(--muted)',
                  fontFamily:'var(--font-body),sans-serif',fontWeight:500,marginBottom:5}}>Name *</div>
                <input className="inp" placeholder="Your name" value={name} onChange={e => setName(e.target.value)}
                  onBlur={e => {
                    // When name is filled and push is ready but not subscribed — nudge
                    if (e.target.value.trim() && installState === 'installed_no_push') {
                      // State already shows the "Allow" button — no extra action needed
                    }
                  }}/>
              </div>
              <div>
                <div style={{fontSize:9,letterSpacing:'0.16em',textTransform:'uppercase',color:'var(--muted)',
                  fontFamily:'var(--font-body),sans-serif',fontWeight:500,marginBottom:5}}>WhatsApp (optional)</div>
                <input className="inp" placeholder="+61 4xx xxx xxx" value={wa} onChange={e => setWa(e.target.value)}/>
              </div>
            </div>
            <div style={{display:'grid',gridTemplateColumns:'2fr 1fr 1fr',gap:8}}>
              <button className="btn btn-primary" style={{fontSize:12}} disabled={!name.trim() || sending}
                onClick={() => handleRsvp('yes')}><PkrGlyph name="check" size={16}/> I'm In</button>
              <button className="btn btn-ghost" style={{fontSize:11}} disabled={!name.trim() || sending}
                onClick={() => handleRsvp('maybe')}><PkrGlyph name="help" size={16}/> Maybe</button>
              <button className="btn btn-ghost" style={{fontSize:11,color:'var(--red)'}} disabled={!name.trim() || sending}
                onClick={() => handleRsvp('no')}><PkrGlyph name="close" size={16}/> Can't</button>
            </div>
          </div>
        )}

        {done && (
          <div style={{background:'var(--bg3)',border:'1px solid var(--border)',borderRadius:2,
            padding:'14px 16px',marginBottom:14,textAlign:'center'}}>
            <div style={{fontSize:13,color:'var(--ivory)',fontFamily:'var(--font-display),serif'}}>
              <PkrGlyph name="check"/> RSVP saved — see you at the table.
            </div>
            {installState === 'installed_no_push' && (
              <div style={{marginTop:10}}>
                <button className="btn btn-outline" style={{fontSize:11,padding:'7px 14px'}}
                  disabled={subscribing} onClick={() => handleSubscribe(name.trim())}>
                  <PkrGlyph name="bell" size={16}/> {subscribing ? 'Enabling…' : 'Enable notifications for this table'}
                </button>
              </div>
            )}
          </div>
        )}

        {/* RSVPs */}
        {rsvps.length > 0 && (
          <div className="card" style={{marginBottom:14}}>
            <div className="section-header">RSVPs</div>
            {rsvps.map(r => (
              <div key={r.id} style={{display:'flex',alignItems:'center',gap:12,padding:'10px 16px',
                borderBottom:'1px solid var(--border-sub)'}}>
                <span role="img" aria-label={r.status==='yes'?'Attending':r.status==='maybe'?'Maybe':'Not coming'} style={{fontSize:13,
                  color:r.status==='yes'?'var(--green)':r.status==='maybe'?'var(--amber)':'var(--red)',width:16}}>
                  <PkrGlyph name={r.status==='yes'?'check':r.status==='maybe'?'help':'close'} size={16}/>
                </span>
                <span style={{flex:1,fontSize:14,color:'var(--white)',fontFamily:'var(--font-display),serif'}}>
                  {r.display_name}
                </span>
                {r.whatsapp && (
                  <a href={waLink(r.whatsapp, `Game on — ${fmtDate(game.scheduled_at)}`)}
                    target="_blank" rel="noopener noreferrer"
                    style={{fontSize:11,color:'var(--gold)',textDecoration:'none',
                      fontFamily:'var(--font-body),sans-serif',letterSpacing:'0.06em'}}>WA</a>
                )}
              </div>
            ))}
          </div>
        )}

        {/* Seated players */}
        {players.length > 0 && !isLive && (
          <div className="card">
            <div className="section-header">At the Table</div>
            {players.map((p, i) => (
              <div key={i} style={{display:'flex',alignItems:'center',gap:12,padding:'10px 16px',
                borderBottom:'1px solid var(--border-sub)'}}>
                <span style={{fontSize:11,color:'var(--faint)',width:20,textAlign:'center'}}>
                  {p.seat_number || i+1}
                </span>
                <span style={{flex:1,fontSize:14,color:'var(--ivory)',fontFamily:'var(--font-display),serif'}}>
                  {p.display_name}
                </span>
                <span style={{fontSize:11,color:'var(--muted)',fontFamily:'var(--font-body),sans-serif'}}>
                  ×{p.buy_ins}
                </span>
              </div>
            ))}
          </div>
        )}

      </div>
    </div>
  );
}

// Read the same snapshot as the lobby, never a separate scoreboard poll.
function LiveScoreboard({game,fresh}:{game:GameDetail;fresh:boolean}){
 const rows=[...game.players].sort((a,b)=>(a.seat_number??999)-(b.seat_number??999));
 const bank=recordedBank(rows,game.buy_in),money=(n:number|null)=>n===null?'Not verified':fmt(n);
 return <section className="pkr-role-card pkr-lobby-scoreboard" data-testid="pkr-lobby-scoreboard">
  <div className="pkr-role-heading"><div><span className="pkr-role-kicker">{game.status==='settled'?'SAVED RESULTS':fresh?'LIVE TABLE':'LAST CONFIRMED TABLE'}</span><h2>At the table</h2></div>
   {game.status==='settled'&&game.results_token?<a className="btn btn-outline" href={'/games/results/'+encodeURIComponent(game.results_token)}>View results</a>:game.live_token?<a className="btn btn-outline" href={'/games/live/'+encodeURIComponent(game.live_token)}>Full table</a>:null}
  </div>
  <div className="pkr-role-metrics">{[{label:'Buy-ins',v:bank.invested},{label:'Cashed out',v:bank.cashed},{label:'Bank remaining',v:bank.bank}].map(x=><div key={x.label}><span>{x.label}</span><strong>{money(x.v)}</strong></div>)}</div>
  {bank.legacy&&<p className="pkr-role-note">Some older buy-ins use the saved club default where a recorded total is missing. These amounts are estimates; unverified net results are not inferred.</p>}
  {rows.map((p,i)=>{const a=recordedPlayer(p,game.buy_in);return <article className="pkr-role-player" key={p.user_id||i} data-testid="pkr-lobby-player">
   <span className="pkr-role-avatar" aria-hidden="true">{p.display_name.split(/\s+/).map(w=>w[0]).join('').slice(0,2).toUpperCase()}</span>
   <div><strong>{p.display_name}</strong><small>{p.seat_number===null?'Unseated':'Seat '+p.seat_number} · {p.buy_ins} buy-in{p.buy_ins===1?'':'s'}</small></div>
   <div className="pkr-role-player-money"><span>{a.legacy?'Estimated in':'Recorded in'}</span><strong>{money(a.invested)}</strong></div>
   <div className={'pkr-role-player-money '+(a.net===null?'':a.net>0?'gain':a.net<0?'loss':'')}><span>{a.cashed?'Net result':'Status'}</span><strong>{a.cashed?a.net===null?'Not verified':fmtSign(a.net):p.buy_ins>0?'In play':'Seated'}</strong></div>
  </article>})}
  {!rows.length&&<p className="pkr-role-note">No saved player records yet.</p>}
 </section>;
}
