'use client';
import {fmt,fmtSign} from '@/lib/api';
import {profileMonths,type ProfileRecord} from '@/lib/player-profile';
import {WorkspaceAction} from '@/components/ProductWorkspace';
import styles from './ProductWorkspace.module.css';
export type Period='30'|'90'|'all';
export function filterPeriod(rows:ProfileRecord[],period:Period,now=Date.now()){
 return period==='all'?rows:rows.filter(r=>r.game.scheduled_at*1000>=now-Number(period)*86400000);
}
export function PeriodControl({period,onChange}:{period:Period;onChange:(p:Period)=>void}){
 return <div className={styles.periodControl+' v5-period-controls'} role="group" aria-label="Performance period">{([['30','30 days'],['90','90 days'],['all','All time']] as const).map(([key,label])=><button key={key} type="button" aria-pressed={period===key} onClick={()=>onChange(key)}>{label}</button>)}</div>;
}
/** Direct reference cumulative chart, calculated from linked saved game
 * records in cents, not monthly bars or demonstration records. */
function CumulativeGraph({rows,compact=false}:{rows:ProfileRecord[];compact?:boolean}){
 const list=[...rows].sort((a,b)=>a.game.scheduled_at-b.game.scheduled_at);
 let running=0;const values=[0,...list.map(row=>running+=row.net)];
 const min=Math.min(0,...values),max=Math.max(0,...values),step=Math.max(5000,Math.ceil((max-min)/4/5000)*5000);
 const low=Math.floor(min/step)*step,high=Math.max(low+step,Math.ceil(max/step)*step);
 const W=compact?340:560,H=compact?214:230,l=compact?58:66,r=14,t=18,b=30,w=W-l-r,h=H-t-b;
 const x=(i:number)=>l+w*i/(values.length-1),y=(v:number)=>t+(high-v)/(high-low)*h;
 const points=values.map((v,i)=>x(i).toFixed(2)+','+y(v).toFixed(2)).join(' ');
 const ticks:number[]=[];for(let v=low;v<=high;v+=step)ticks.push(v);
 const idx=[...new Set([0,Math.floor((values.length-1)/2),values.length-1])];
 const date=(i:number)=>new Date(list[Math.max(0,i-1)].game.scheduled_at*1000).toLocaleDateString('en-AU',{day:'numeric',month:'short',timeZone:'Australia/Brisbane'});
 return <svg className={'v5-performance-svg '+(compact?'compact':'wide')} viewBox={'0 0 '+W+' '+H} role="img" aria-label={'Cumulative recorded net result '+fmtSign(values[values.length-1])+' across '+list.length+' settled games. Individual values are available in game history.'}>
 {ticks.map(v=><g key={v}><line className={v===0?'baseline':'gridline'} x1={l} x2={W-r} y1={y(v)} y2={y(v)}/><text x={l-9} y={y(v)+4} textAnchor="end">{fmt(v)}</text></g>)}
 <polygon points={x(0)+','+y(0)+' '+points+' '+x(values.length-1)+','+y(0)} fill="var(--v5-active)" opacity=".065"/>
 <polyline className="trend" points={points}/>{values.map((v,i)=><circle key={i} className="point" cx={x(i)} cy={y(v)} r={i===values.length-1?4.5:2.8}><title>{i?date(i)+': '+fmtSign(v):'Start: $0'}</title></circle>)}
 {idx.map((i,j)=><text key={i} x={x(i)} y={H-5} textAnchor={j===0?'start':j===idx.length-1?'end':'middle'}>{date(i)}</text>)}</svg>;
}
export default function PlayerTrend({rows,complete,period,onChange,onMonth,title='Performance over time',onOpenRecords,showPeriod=true}:{rows:ProfileRecord[];complete:boolean;period:Period;onChange:(p:Period)=>void;onMonth?:(month:string)=>void;title?:string;onOpenRecords?:()=>void;showPeriod?:boolean}){
 const shown=filterPeriod(rows,period),groups=profileMonths(shown),net=shown.reduce((n,row)=>n+row.net,0);
 let running=0;const safe=Number.isSafeInteger(net)&&[...shown].sort((a,b)=>a.game.scheduled_at-b.game.scheduled_at).every(row=>Number.isSafeInteger(running+=row.net));
 return <section className={styles.chartPanel+' v5-chart-panel'} aria-label="Player performance chart">
 <header className="v5-chart-head"><div><h2>{title}</h2><p>Cumulative net · settled games only</p></div>{showPeriod&&<PeriodControl period={period} onChange={onChange}/>}</header>
 {!complete||!safe?<p className={styles.notice}>Verify linked game records before comparing overall results.</p>:!shown.length?<p className={styles.subtitle}>No settled games in this period.</p>:<>
 <div className="v5-chart-total"><strong data-tone={net<0?'loss':net>0?'gain':'neutral'}>{fmtSign(net)}</strong><span>{shown.length} reconciled saved games</span></div>
 <div className="v5-chart-visual"><CumulativeGraph rows={shown}/><CumulativeGraph rows={shown} compact/></div>
 {onOpenRecords&&<WorkspaceAction kind="quiet" onClick={onOpenRecords}>View underlying game records →</WorkspaceAction>}
 {onMonth&&<details className="v5-month-detail"><summary>Monthly records</summary>{groups.map(g=><button type="button" key={g.label} onClick={()=>onMonth(g.label)} aria-label={g.label+', '+fmtSign(g.totals.net??0)+', '+g.items.length+' saved games'}>{g.label} · {fmtSign(g.totals.net??0)}</button>)}</details>}
 <p className="v5-analysis-caption">Historical records, not predictions. The selected period starts at $0.</p></>}
 </section>;
}
