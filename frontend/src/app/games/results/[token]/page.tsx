'use client';
import {useCallback,useEffect,useRef,useState} from 'react';
import { useParams } from 'next/navigation';
import PkrGlyph from '@/components/PkrGlyph';
import { api, getToken, ResultsData, Transfer, fmt, fmtSign, fmtDate } from '@/lib/api';
import { subscribePush, canUsePush, isIOS, isPWAInstalled } from '@/lib/push';
import {buildResultsShare,whatsappUrl} from '@/lib/whatsapp-sharing';
import {useSavedView} from '@/lib/use-saved-view';
import {recordedPlayer,recordedBank} from '@/lib/saved-view-records';
import PaymentHistoryPanel from '@/lib/PaymentHistoryPanel';
import {validCorrectionReason} from '@/lib/payment-history-contract';
import {paymentReview} from '@/lib/payment-review';
import {paymentStateLabel} from '@/lib/payment-state';
import {PkrEntryBrand,SavedViewStatus,SavedViewEmpty} from '@/components/SavedRoleSurface';

export default function ResultsPage() {
  const { token } = useParams<{token:string}>();
  const read=useCallback(async(signal:AbortSignal)=>{
    const d=await api.games.results(token,{signal,cache:'no-store'});
    if(!d?.game?.id||d.game.status!=='settled'||!d.event?.name||!Array.isArray(d.players)||!Array.isArray(d.transfers))throw Error('Saved results could not be verified.');
    recordedBank(d.players);
    if(d.transfers.some(t=>!Number.isSafeInteger(t.amount)||t.amount<0))throw Error('A saved settlement amount needs review.');
    return d;
  },[token]);
  const saved=useSavedView<ResultsData>(token,read,20000),{data,status,checkedAt,refresh}=saved;
  const fresh=status==='ready',writeLock=useRef(false);
  const [copied, setCopied]   = useState<number|null>(null);
  const [busy, setBusy]       = useState<string|null>(null);
  const [isBanker,setIsBanker]=useState(false);
  const [myUserId,setMyUserId]=useState<string|null>(null);
  const [settlementNotice,setSettlementNotice]=useState('');
  const [collectionStarted,setCollectionStarted]=useState(false);

  useEffect(()=>{
    if(!data?.game?.id||!getToken()){setCollectionStarted(false);return}
    let active=true;
    api.games.settlementControl(data.game.id).then(info=>{
      if(active)setCollectionStarted(!!info.enabled);
    }).catch(()=>{if(active)setCollectionStarted(false)});
    return()=>{active=false};
  },[data?.game?.id]);
  useEffect(()=>{
    if(!getToken()){setMyUserId(null);return}
    api.auth.me().then(u=>setMyUserId(u?.id||null)).catch(()=>setMyUserId(null));
  },[token]);

  useEffect(()=>{
    if(!data?.game?.event_id||!getToken()){setIsBanker(false);return;}
    let active=true;
    api.events.list().then(events=>{
      if(active){
        const role=events.find(e=>e.id===data.game.event_id)?.role;
        setIsBanker(role==='host'||role==='cohost');
      }
    }).catch(()=>{if(active)setIsBanker(false);});
    return()=>{active=false};
  },[data?.game?.event_id]);

  if(!data)return <SavedViewEmpty title="Saved game results" refresh={()=>refresh()}>{status==='loading'?'Loading saved results…':saved.error}</SavedViewEmpty>;

  const { game, event, players, transfers } = data;
  const sorted = [...players].sort((a,b)=>a.net===null?b.net===null?0:1:b.net===null?-1:b.net-a.net);
  const bank=recordedBank(players);
  function buildShareText() {
    // Group sharing never includes transfer instructions or individual debts.
    return buildResultsShare({room:event.name,date:fmtDate(game.scheduled_at),players:players,includeAmounts:false});
  }

  function buildTransferMsg(t: typeof transfers[0]) {
    const link=typeof window!=='undefined'?window.location.origin+'/games/results/'+encodeURIComponent(token as string):'';
    if(t.status==='payer_claimed') {
      return 'Hi '+t.to_name+'! '+t.from_name+' marked '+fmt(t.amount)+' as sent for '+event.name+
        '. Please check your account and confirm receipt in PKR. '+link;
    }
    return 'Hi '+t.from_name+'! Your outstanding payment of '+fmt(t.amount)+' to '+t.to_name+
      ' from '+event.name+' is awaiting payment. Please mark it sent in PKR once paid. '+link;
  }

  async function respond(t:Transfer,action:'sent'|'received'|'not_received'){
    if(!t.id||busy||!fresh||writeLock.current)return;
    const confirmation=action==='sent'?'Confirm you have sent '+fmt(t.amount)+' to '+t.to_name+'?'
      :action==='received'?'Confirm you have received '+fmt(t.amount)+' from '+t.from_name+'?'
      :'Confirm that '+fmt(t.amount)+' has not been received?';
    if(!window.confirm(confirmation))return;
    writeLock.current=true;setBusy(t.id);setSettlementNotice('');
    try{
      await api.games.respondToTransfer(data!.game.id,t.id,action,paymentReview(data!.game,t));
      refresh(true);
      setSettlementNotice(action==='sent'
        ?'Marked as sent. The recipient must confirm receipt before the balance is treated as paid.'
        :action==='received'?'Receipt confirmed. This payment is now settled.'
        :'Not received recorded; the payer can review and send again.');
    }catch(e:any){setSettlementNotice((e?.message||'Could not update your transfer')+' Check the saved status before retrying.');refresh(true)}
    finally{writeLock.current=false;setBusy(null)}
  }

  async function bankerSet(t:Transfer,status:'owed'|'paid'|'not_received'){
    if(!t.id||t.status==='legacy'||!fresh||busy||writeLock.current)return;
    const reason=window.prompt('Administrative correction: '+fmt(t.amount)+' from '+t.from_name+' to '+t.to_name+'\nCurrent: '+paymentStateLabel(t.status)+' → Proposed: '+paymentStateLabel(status)+'\nEnter the verified correction reason (no sensitive information). PKR does not transfer funds.');
    if(!validCorrectionReason(reason))return;
    if(!window.confirm('Confirm administrative correction? '+paymentStateLabel(t.status)+' → '+paymentStateLabel(status)+'\nReason: '+reason.trim()))return;
    writeLock.current=true;setBusy(t.id);
    try{await api.games.setTransferStatus(data!.game.id,t.id,status,reason.trim(),paymentReview(data!.game,t));const saved=await api.games.get(data!.game.id,{cache:'no-store'});const after=saved.transfers.find(r=>r.id===t.id);if(saved.id!==data!.game.id||saved.event_id!==data!.game.event_id||saved.status!=='settled'||!after||after.amount!==t.amount||after.from!==t.from||after.to!==t.to||after.status!==status||(status==='paid'?!(typeof after.paid_at==='number'&&after.paid_at>0):after.paid_at!=null))throw Error('The saved payment could not be verified.');refresh(true);setSettlementNotice('Verified saved administrative correction.');}
    catch(e:any){setSettlementNotice((e.message||'Could not update')+' Check the saved status before retrying.');refresh(true);}
    finally{writeLock.current=false;setBusy(null);}
  }

  async function enableReminders() {
    if (isIOS() && !isPWAInstalled()) {
      alert('On iPhone: tap Share, then Add to Home Screen. Open PKR from the Home Screen to enable alerts.');
      return;
    }
    // Viewing a shared results link must not let somebody subscribe as another payer.
    const user=await api.auth.me().catch(()=>null);
    if(!user){
      alert('Sign in to PKR to enable notifications for your account.');
      return;
    }
    const ok=await subscribePush(data!.game.event_id,user.id,user.name);
    alert(ok
      ?'PKR room notifications enabled. Personal payment reminders require your game seat to be linked to this verified PKR account.'
      :'Could not enable notifications. Check room membership and browser settings.');
  }

  function share() {
    const text = buildShareText();
    if(navigator.share) navigator.share({title:`${event.name} Results`,text});
    else navigator.clipboard.writeText(text).then(()=>alert('Results copied!'));
  }

  function copyTransferMsg(t: typeof transfers[0], i: number) {
    navigator.clipboard.writeText(buildTransferMsg(t)).then(()=>{
      setCopied(i);
      setTimeout(()=>setCopied(null), 2000);
    });
  }

  return (
    <main className="pkr-role-surface pkr-shared-results" data-testid="pkr-shared-results" style={{background:'var(--bg)'}}>
      <div style={{position:'fixed',bottom:-60,right:-40,fontSize:420,opacity:0.018,
        color:'var(--gold)',lineHeight:1,userSelect:'none',pointerEvents:'none',fontFamily:'serif',zIndex:0}}><PkrGlyph name="spade" size={420}/></div>

      <div style={{background:'var(--bg2)',borderBottom:'1px solid var(--border-sub)'}}>
        <div className="pkr-shared-results-header" style={{maxWidth:1120,margin:'0 auto',padding:'16px 20px',
          display:'flex',alignItems:'center',justifyContent:'space-between'}}>
          <div>
            <PkrEntryBrand label="SAVED GAME RESULTS"/><h1 className="display" style={{fontSize:24,color:'var(--white)',fontWeight:700}}>{event.name}</h1>
            <div style={{fontSize:12,color:'var(--muted)',marginTop:2,fontFamily:'var(--font-display),serif',fontStyle:'italic'}}>
              {fmtDate(game.scheduled_at)}
            </div>
          </div>
          <span className="badge badge-settled">Settled</span>
        </div>
      </div>

      <div className="pkr-shared-results-inner" style={{maxWidth:1120,margin:'0 auto',padding:'20px 16px',position:'relative',zIndex:1}}>
        <SavedViewStatus status={status} checkedAt={checkedAt} refresh={()=>refresh()} label="results"/>
        <div className="pkr-role-metrics"><div><span>Player records</span><strong>{players.length}</strong></div><div><span>Recorded buy-ins</span><strong>{bank.invested===null?'Not verified':fmt(bank.invested)}</strong></div><div><span>Recorded cash-outs</span><strong>{players.every(p=>p.cashout!==null)?fmt(bank.cashed):'Incomplete'}</strong></div></div>

        <div style={{display:'flex',gap:8,marginBottom:16}}>
          <button className="btn btn-primary" style={{flex:1,fontSize:12}} onClick={share}>Share Results</button>
          <a href={`https://wa.me/?text=${encodeURIComponent(buildShareText())}`}
            target="_blank" rel="noopener noreferrer" className="btn btn-outline"
            style={{flex:1,fontSize:12,textDecoration:'none',display:'flex',alignItems:'center',justifyContent:'center'}}>
            WhatsApp
          </a>
        </div>

        {settlementNotice&&<div className="card" role="status" style={{padding:'12px 14px',fontSize:12,lineHeight:1.5,marginBottom:12}}>
          {settlementNotice}
        </div>}

        {(game.variance||0)!==0 && (
          <div className="card" style={{marginBottom:14,padding:'12px 16px',fontSize:12,color:'var(--amber)'}}>
            <PkrGlyph name="warning" size={18}/> Bank variance of {fmt(Math.abs(game.variance||0))}: chips cashed out did not match chips bought in. Transfers below are scaled pro-rata so they balance.
          </div>
        )}
        <div className="pkr-shared-results-grid">
        {/* Results */}
        <section className="card pkr-role-card pkr-shared-standings" style={{marginBottom:14}}>
          <div className="section-header">Results · {players.length} Players</div>
          {sorted.map((p,i)=>(
            <div key={p.user_id} style={{display:'flex',alignItems:'center',gap:14,padding:'14px 16px',
              borderBottom:i<sorted.length-1?'1px solid var(--border-sub)':'none'}}>
              <div style={{width:28,textAlign:'center',fontSize:i<3?16:12,
                color:i===0?'var(--gold)':i===1?'var(--ivory)':i===2?'var(--amber)':'var(--faint)'}}>
                {i<3?<span role="img" aria-label={'Place '+(i+1)}><PkrGlyph name={i===0?'trophy':'medal'} size={22}/></span>:`${i+1}`}
              </div>
              <div style={{flex:1}}>
                <div style={{fontSize:15,color:'var(--white)',fontFamily:'var(--font-display),serif',
                  fontWeight:i===0?600:400}}>{p.display_name}</div>
                <div style={{fontSize:11,color:'var(--muted)',marginTop:2,fontFamily:'var(--font-body),sans-serif'}}>
                  ×{p.buy_ins} buy-in{p.buy_ins!==1?'s':''} · in {recordedPlayer(p).invested===null?'Not verified':fmt(recordedPlayer(p).invested!)} · out {p.cashout===null?'Not recorded':fmt(p.cashout)}
                </div>
              </div>
              <div className="display" style={{fontSize:20,fontWeight:500,
                color:(p.net||0)>0?'var(--green)':(p.net||0)<0?'var(--red)':'var(--muted)'}}>
                {p.net===null?'Not recorded':fmtSign(p.net)}
              </div>
            </div>
          ))}
        </section>

        {/* Transfers — with copy + WA per row */}
        {transfers.length>0 && (
          <section className="card pkr-role-card pkr-shared-transfers">
            <div className="section-header">Who Pays Who</div>
            {transfers.map((t,i)=>{
              const recipient = players.find(p=>p.user_id===(t.status==='payer_claimed'?t.to:t.from));
              const waMsg = buildTransferMsg(t);
              return (
                <div key={i} style={{padding:'12px 16px',
                  borderBottom:i<transfers.length-1?'1px solid var(--border-sub)':'none'}}>
                  {/* Transfer row */}
                  <div style={{display:'flex',alignItems:'center',gap:10,marginBottom:8}}>
                    <div style={{flex:1,fontSize:13}}>
                      <span style={{color:'var(--red)',fontFamily:'var(--font-display),serif'}}>{t.from_name}</span>
                      <span style={{color:'var(--faint)',margin:'0 8px'}}>→</span>
                      <span style={{color:'var(--green)',fontFamily:'var(--font-display),serif'}}>{t.to_name}</span>
                    </div>
                    <span className="display" style={{fontSize:18,color:'var(--ivory)',fontWeight:500}}>
                      {fmt(t.amount)}
                    </span>
                  </div>
                  {t.status==='legacy' && (
                    <p role="note" style={{fontSize:12,lineHeight:1.55,color:'var(--ivory)',marginBottom:9}}>
                      Payment status requires review. Ask the host before changing this record.
                    </p>
                  )}
                  {/* Only the verified logged-in payer or recipient can
                      confirm the transfer. A name or public results link alone
                      never grants financial write permissions. */}
                  {collectionStarted&&t.id&&t.status!=='legacy'&&myUserId===t.from&&
                    ['owed','not_received'].includes(t.status||'owed')&&(
                    <button type="button" className="btn btn-primary" disabled={!!busy||!fresh}
                      style={{fontSize:12,padding:'9px 12px',marginBottom:9,width:'100%'}}
                      onClick={()=>void respond(t,'sent')}>I have paid {fmt(t.amount)} · Mark sent</button>
                  )}
                  {collectionStarted&&t.id&&t.status==='payer_claimed'&&myUserId===t.to&&(
                    <div style={{display:'flex',gap:8,marginBottom:9}}>
                      <button type="button" className="btn btn-primary" disabled={!!busy||!fresh}
                        style={{fontSize:12,padding:'9px 10px',flex:1}}
                        onClick={()=>void respond(t,'received')}>Confirm received</button>
                      <button type="button" className="btn btn-outline" disabled={!!busy||!fresh}
                        style={{fontSize:12,padding:'9px 10px',flex:1}}
                        onClick={()=>void respond(t,'not_received')}>Not received</button>
                    </div>
                  )}
                  {t.status && t.status!=='legacy' && (
                    <div style={{display:'flex',alignItems:'center',gap:6,marginBottom:8,flexWrap:'wrap'}}>
                      <span style={{fontSize:11,padding:'2px 10px',borderRadius:10,border:'1px solid var(--border-sub)',
                        color:t.status==='paid'?'var(--green)':t.status==='not_received'?'var(--red)':'var(--amber)'}}>
                        <PkrGlyph name={t.status==='paid'?'check':t.status==='payer_claimed'?'arrow-up-right':t.status==='not_received'?'warning':'clock'} size={14}/>{' '}
                        {t.status==='paid'?'Paid · recorded':t.status==='payer_claimed'?'Sent · awaiting confirmation':t.status==='not_received'?'Not received':'Owed'}
                      </span>
                      {!isBanker && t.status!=='paid' && (
                        <span style={{fontSize:11,color:'var(--muted)'}}>Ask the host to confirm payment</span>
                      )}
                      {t.status!=='paid' && (canUsePush() || isIOS()) && (
                        <button className="btn btn-ghost" onClick={()=>enableReminders()}
                          style={{fontSize:11,padding:'5px 10px'}}><PkrGlyph name="bell" size={16}/> Enable my alerts</button>
                      )}
                      {isBanker && t.status!=='paid' && (
                        <button className="btn btn-ghost" disabled={!!busy||!fresh} onClick={()=>bankerSet(t,'paid')}
                          style={{fontSize:11,padding:'5px 10px'}}><PkrGlyph name="check" size={16}/> Mark paid</button>
                      )}
                      {isBanker && t.status==='paid' && (
                        <button className="btn btn-ghost" disabled={!!busy||!fresh} onClick={()=>bankerSet(t,'not_received')}
                          style={{fontSize:11,padding:'5px 10px'}}>↶ Mark not received</button>
                      )}
                      {isBanker && !!t.reminder_count && (
                        <span style={{fontSize:10,color:'var(--faint)'}}>reminded ×{t.reminder_count}</span>
                      )}
                    </div>
                  )}
                  {t.id&&myUserId&&(isBanker||myUserId===t.from||myUserId===t.to)&&<PaymentHistoryPanel key={game.id+':'+t.id+':'+myUserId+':'+t.status} roomId={game.event_id} gameId={game.id} transferId={t.id} memberId={myUserId}/>}
                  {/* Recorded-as-paid and unreviewed transfers must not offer payment reminders. */}
                  {fresh&&game.variance===0&&t.status!=='paid'&&t.status!=='legacy'&&<div style={{display:'flex',gap:6}}>
                    <button
                      onClick={()=>copyTransferMsg(t,i)}
                      className="btn btn-ghost"
                      style={{flex:1,fontSize:11,padding:'5px 10px',
                        color:copied===i?'var(--green)':'var(--muted)',
                        borderColor:copied===i?'var(--pkr-personal-gain-line)':'var(--border-sub)'}}>
                      <PkrGlyph name={copied===i?'check':'copy'} size={16}/> {copied===i ? 'Copied!' : 'Copy reminder'}
                    </button>
                    {recipient?.whatsapp ? (
                      <a href={whatsappUrl(waMsg,recipient.whatsapp)} target="_blank" rel="noopener noreferrer"
                        className="btn btn-ghost"
                        style={{flex:1,fontSize:11,padding:'5px 10px',textDecoration:'none',
                          display:'flex',alignItems:'center',justifyContent:'center',color:'var(--muted)'}}>
                        <PkrGlyph name="share" size={16}/> Send via WA
                      </a>
                    ) : (
                      <a href={`https://wa.me/?text=${encodeURIComponent(waMsg)}`}
                        target="_blank" rel="noopener noreferrer"
                        className="btn btn-ghost"
                        style={{flex:1,fontSize:11,padding:'5px 10px',textDecoration:'none',
                          display:'flex',alignItems:'center',justifyContent:'center',color:'var(--muted)'}}>
                        <PkrGlyph name="share" size={16}/> WhatsApp
                      </a>
                    )}
                  </div>}
                </div>
              );
            })}
          </section>
        )}
        </div>

        <div style={{textAlign:'center',marginTop:24,fontSize:10,color:'var(--faint)',
          letterSpacing:'0.12em',textTransform:'uppercase',fontFamily:'var(--font-body),sans-serif'}}>
          PKR POWER PLAY · Recorded results and settlements
        </div>
      </div>
    </main>
  );
}
