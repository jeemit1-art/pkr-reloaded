'use client';
import {useState} from 'react';
import {fmtSign} from '@/lib/api';
import {profileMonths,type ProfileRecord} from '@/lib/player-profile';
import styles from './ProductWorkspace.module.css';
export type Period='30'|'90'|'all';
export function filterPeriod(rows:ProfileRecord[],period:Period,now=Date.now()){
 return period==='all'?rows:rows.filter(r=>r.game.scheduled_at*1000>=now-Number(period)*86400000);
}
export function PeriodControl({period,onChange}:{period:Period;onChange:(p:Period)=>void}){
 return <div className={styles.periodControl} role="group" aria-label="Performance period">
  {([['30','30 days'],['90','90 days'],['all','All time']] as const).map(([key,label])=><button key={key} type="button" aria-pressed={period===key} onClick={()=>onChange(key)}>{label}</button>)}
 </div>;
}
export default function PlayerTrend({rows,complete,period,onChange,onMonth}:{rows:ProfileRecord[];complete:boolean;period:Period;onChange:(p:Period)=>void;onMonth?:(month:string)=>void}){
 const shown=filterPeriod(rows,period),groups=profileMonths(shown).reverse();
 const buckets=groups.length>6?groups.slice(-6):groups;
 const max=Math.max(1,...buckets.map(g=>Math.abs(g.totals.net||0)));
 return <section className={styles.chartPanel} aria-label="Player performance chart">
  <header className={styles.chartHeader}><div><h2 className={styles.sectionTitle}>Recorded performance</h2><p className={styles.subtitle}>Monthly net result · saved games only</p></div><PeriodControl period={period} onChange={onChange}/></header>
  {!complete?<p className={styles.notice}>Verify linked game records before comparing overall results.</p>:!buckets.length?<p className={styles.subtitle}>No settled games in this period.</p>:
  <><div className={styles.chartColumns} style={{gridTemplateColumns:'repeat('+buckets.length+',minmax(0,1fr))'}}>
   {buckets.map(g=>{const value=g.totals.net??0;return <button key={g.label} type="button" className={styles.chartColumn} disabled={!onMonth}
     aria-label={g.label+', '+fmtSign(value)+', '+g.items.length+' saved games'} onClick={()=>onMonth?.(g.label)}>
    <strong data-tone={value<0?'loss':value>0?'gain':'neutral'}>{fmtSign(value)}</strong>
    <span className={styles.barTrack} data-direction={value<0?'negative':'positive'}><i className={value<0?styles.barLoss:styles.barGain} style={{height:Math.abs(value)/max*50+'%'}}/></span><small>{g.label.split(' ')[0]}<br/>{g.label.split(' ').slice(1).join(' ')}</small>
   </button>})}
  </div><p className={styles.meta}>{groups.length>6?'Latest six months with activity in this selection. ':''}Historical results, not a prediction. Select a month to inspect the records.</p></>}
 </section>;
}
