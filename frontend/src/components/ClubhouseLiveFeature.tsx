import PkrGlyph from '@/components/PkrGlyph';
import type {Game} from '@/lib/api';
export default function ClubhouseLiveFeature({game,action,onAction,onDetails}:{game:Game;action:string;onAction:()=>void;onDetails:()=>void}){
 const count=typeof game.player_count==='number'&&Number.isFinite(game.player_count)&&game.player_count>=0?game.player_count:null;
 const seats=Number.isFinite(game.seats)&&game.seats>0?game.seats:null;
 const segments=seats===null?0:Math.min(12,Math.floor(seats));
 const occupied=count===null||seats===null?0:Math.min(segments,Math.round(count/seats*segments));
 return <article className="pkr-ch-feature" data-testid={'session-'+game.id} data-live="true">
  <div className="pkr-ch-feature-copy"><span className="pkr-ch-live-label"><i/>Live session</span><h3>Poker session</h3>
   <p><PkrGlyph name="schedule" size={16}/>{new Date(game.scheduled_at*1000).toLocaleDateString('en-AU',{weekday:'long',day:'numeric',month:'long',timeZone:'Australia/Brisbane'})}</p><p>{game.location?.trim()||'Venue not specified'}</p>
   <div className="pkr-ch-feature-metrics"><div className="pkr-ch-metric"><strong>{count??'—'} {seats!==null&&<span>/ {seats}</span>}</strong><small>Players / seats</small></div>
    {count!==null&&seats!==null&&<><div className="pkr-ch-metric-line"/><div className="pkr-ch-seats" aria-label={count+' players and '+seats+' seats'}><div className="pkr-ch-seat-bar" aria-hidden="true">{Array.from({length:segments},(_,i)=><span key={i} data-filled={i<occupied?'true':'false'}/>)}</div><small>Table capacity</small></div></>}
   </div></div>
  <img className="pkr-ch-feature-figure" src="/brand/pkr-clubhouse-table.svg" alt="" aria-hidden="true"/>
  <div className="pkr-ch-feature-footer"><button type="button" className="pkr-ch-feature-primary" onClick={onAction}>{action}<PkrGlyph name="chevron-right" size={18}/></button><button type="button" className="pkr-ch-feature-quiet" onClick={onDetails}>Session details<PkrGlyph name="chevron-right" size={16}/></button></div><span className="pkr-ch-feature-tag"><PkrGlyph name="games" size={13}/>Live game</span>
 </article>;
}
