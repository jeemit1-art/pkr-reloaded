import type {NativeHand,TournamentReview} from './api';

export function playSnapshot(game:string,hands:NativeHand[],tour:TournamentReview|null){
 if(!Array.isArray(hands)||hands.some(h=>!h||h.game_id!==game||!Array.isArray(h.actions)||!Array.isArray(h.board)||
  h.board.some(c=>typeof c!=='string')||!Number.isSafeInteger(h.hand_no)||!Number.isSafeInteger(h.pot_chips)||h.pot_chips<0||
  h.actions.some(a=>!a||typeof a.display_name!=='string'||typeof a.action!=='string'||!Number.isSafeInteger(a.chips))))throw Error('Check the saved hand history.');
 const open=hands.filter(h=>!h.voided&&!h.result);
 if(open.length>1)throw Error('More than one active hand needs review.');
 if(tour&&(!tour.state||tour.state.game_id!==game||!Array.isArray(tour.levels)||!tour.levels.some(l=>l.level_num===tour.state?.current_level)))
  throw Error('Tournament clock unavailable.');
 return {hand:open[0] as NativeHand|undefined,tour};
}
export function clockText(t:TournamentReview,now:number){
 const s=t.state,level=t.levels.find(l=>l.level_num===s?.current_level);
 if(!s||!level)return 'Clock unavailable';
 const elapsed=s.status==='running'&&s.level_started_at?Math.max(0,Math.floor(now/1000)-s.level_started_at):(s.paused_elapsed??0);
 const left=Math.max(0,level.duration_secs-elapsed);
 return ['Stage '+s.current_level,level.is_break?'Break':level.small_blind+' / '+level.big_blind,s.status,Math.floor(left/60)+':'+String(left%60).padStart(2,'0')].join(' · ');
}
