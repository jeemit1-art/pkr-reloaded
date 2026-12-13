// Mirrors the existing server preset contract; the server independently validates every write.
export type LevelPreset={
  level_num:number;small_blind:number;big_blind:number;ante:number;
  duration_secs:number;is_break:boolean;
};
export type TournamentPresetConfig={
  format:'tournament'|'rebuy'|'freezeout';starting_chips:number;
  buy_in_amount:number;rebuy_allowed:boolean;rebuy_levels:number;
  addon_allowed:boolean;addon_chips:number;
  payout_structure:Array<{place:number;pct:number}>;
  levels:LevelPreset[];
};
const integer=(n:unknown,min:number,max:number)=>Number.isSafeInteger(n)&&
  Number(n)>=min&&Number(n)<=max;
export function validatedTournamentPreset(value:unknown):TournamentPresetConfig|null{
  if(!value||typeof value!=='object'||Array.isArray(value))return null;
  const p=value as Record<string,unknown>;
  if(!['tournament','rebuy','freezeout'].includes(String(p.format))||
     !integer(p.starting_chips,100,1000000000)||
     !integer(p.buy_in_amount,0,10000000)||
     !integer(p.rebuy_levels,1,100)||
     !integer(p.addon_chips,0,1000000000)||
     typeof p.rebuy_allowed!=='boolean'||typeof p.addon_allowed!=='boolean'||
     (p.addon_allowed&&Number(p.addon_chips)===0))return null;
  const levels=p.levels,payouts=p.payout_structure;
  if(!Array.isArray(levels)||levels.length<1||levels.length>100||
     !Array.isArray(payouts)||payouts.length<1||payouts.length>20)return null;
  for(let i=0;i<levels.length;i++){
    const l=levels[i];
    if(!l||typeof l!=='object'||!integer(l.level_num,i+1,i+1)||
       !integer(l.duration_secs,30,7200)||
       !integer(l.small_blind,0,1000000000)||!integer(l.big_blind,0,1000000000)||
       !integer(l.ante,0,1000000000)||typeof l.is_break!=='boolean'||
       (!l.is_break&&(l.small_blind<1||l.big_blind<=l.small_blind)))return null;
  }
  if(payouts.some((r,i)=>!r||r.place!==i+1||
    typeof r.pct!=='number'||!Number.isFinite(r.pct)||r.pct<=0||r.pct>100||
    Math.abs(r.pct*100-Math.round(r.pct*100))>1e-7)||
    payouts.reduce((n,r)=>n+Math.round(r.pct*100),0)!==10000)return null;
  return value as TournamentPresetConfig;
}

export type TournamentSeat={user_id:string;display_name:string;seat_number:number|null;buy_ins:number;buy_in_total:number;cashout:number|null};
export type TournamentPosition={user_id:string;display_name:string;buy_ins:number;buy_in_total:number;cashout:number;net:number;place:number};
export type TournamentReview={game_id:string;event_id:string;game_status:string;state_status:string;seats:number;review_id:string;config:TournamentPresetConfig;players:TournamentSeat[];setup_allowed:boolean;setup_reason:string;entry_allowed:boolean;entry_reason:string;close_reason:string;close:null|{positions:TournamentPosition[];total_buyins:number;total_cashouts:number;variance:number}};
export type TournamentPreset={id:string;event_id:string;name:string;config:TournamentPresetConfig};
const whole=(v:string,min:number,max:number)=>{if(!/^\d+$/.test(v.trim())||!integer(Number(v),min,max))throw Error('Enter a valid whole number.');return Number(v)};
export type SetupForm={chips:string;fee:string;rebuy:boolean;rebuyLevels:string;addon:boolean;addonChips:string;levels:string;payouts:string};
export function setupForm(c:TournamentPresetConfig):SetupForm{return {chips:String(c.starting_chips),fee:(c.buy_in_amount/100).toFixed(2),rebuy:c.rebuy_allowed,rebuyLevels:String(c.rebuy_levels),addon:c.addon_allowed,addonChips:String(c.addon_chips),levels:c.levels.map(l=>l.is_break?'break,'+l.duration_secs:[l.small_blind,l.big_blind,l.ante,l.duration_secs].join(',')).join('\n'),payouts:c.payout_structure.map(p=>String(p.pct)).join(',')}}
export function parseSetup(f:SetupForm,seats:number):TournamentPresetConfig{
 if(!/^\d{1,6}(?:\.\d{1,2})?$/.test(f.fee.trim()))throw Error('Entry amount must be dollars and cents.');
 const [d,c='']=f.fee.trim().split('.');
 const rows=f.levels.trim().split(/\r?\n/).map(l=>l.trim()).filter(Boolean);
 if(rows.length<1||rows.length>100)throw Error('Enter between 1 and 100 saved stages.');
 const levels=rows.map((l,i)=>{
  const parts=l.split(',').map(x=>x.trim());
  if(parts[0]==='break'&&parts.length===2)return {level_num:i+1,small_blind:0,big_blind:0,ante:0,duration_secs:whole(parts[1],30,7200),is_break:true};
  if(parts.length!==4)throw Error('Each stage needs four comma-separated numbers, or break,seconds.');
  return {level_num:i+1,small_blind:whole(parts[0],1,1000000000),big_blind:whole(parts[1],2,1000000000),ante:whole(parts[2],0,1000000000),duration_secs:whole(parts[3],30,7200),is_break:false};
 });
 const payouts=f.payouts.split(',').map((v,i)=>{if(!/^\d{1,3}(?:\.\d{1,2})?$/.test(v.trim()))throw Error('Enter percentages with up to two decimals.');return {place:i+1,pct:Number(v)}});
 const config=validatedTournamentPreset({format:f.rebuy?'rebuy':'tournament',starting_chips:whole(f.chips,100,1000000000),buy_in_amount:Number(d)*100+Number(c.padEnd(2,'0')),rebuy_allowed:f.rebuy,rebuy_levels:whole(f.rebuyLevels,1,100),addon_allowed:f.addon,addon_chips:f.addon?whole(f.addonChips,1,1000000000):0,levels,payout_structure:payouts});
 if(!config||payouts.length>seats||config.rebuy_allowed&&config.rebuy_levels>levels.length)throw Error('Check stages, recorded entry settings and percentages totalling exactly 100%.');
 return config;
}
const cents=(v:unknown)=>typeof v==='number'&&integer(v,0,Number.MAX_SAFE_INTEGER);
const id=(v:unknown):v is string=>typeof v==='string'&&v.length>0&&v.length<=256;
export function verifyTournamentReview(r:TournamentReview,room:string,game:string){
 if(!r||r.game_id!==game||r.event_id!==room||!(/^[a-f0-9]{64}$/).test(r.review_id)||!integer(r.seats,2,15)||!validatedTournamentPreset(r.config)||typeof r.setup_allowed!=='boolean'||typeof r.entry_allowed!=='boolean'||!Array.isArray(r.players)||r.players.length>100||new Set(r.players.map(p=>p?.user_id)).size!==r.players.length||r.players.some(p=>!p||!id(p.user_id)||!id(p.display_name)||!cents(p.buy_ins)||!cents(p.buy_in_total)||!(p.cashout===null||cents(p.cashout))||!(p.seat_number===null||integer(p.seat_number,1,r.seats))))throw Error('Saved tournament review could not be verified.');
 const occupied=r.players.filter(p=>p.seat_number!==null);
 if(new Set(occupied.map(p=>p.seat_number)).size!==occupied.length||
    r.players.some(p=>p.buy_ins===0&&(p.buy_in_total!==0||p.cashout!==null)))throw Error('Check saved seats and entry records.');
 if(r.close!==null){
  const c=r.close,registered=r.players.filter(p=>p.buy_ins>0);
  if(r.game_status!=='active'||r.state_status!=='paused'||r.entry_allowed||r.setup_allowed||!c||!Array.isArray(c.positions)||c.positions.length<2||c.positions.length!==registered.length||!cents(c.total_buyins)||c.total_buyins!==c.total_cashouts||c.variance!==0||new Set(c.positions.map(p=>p?.user_id)).size!==c.positions.length||c.positions.some((p,i)=>!p||p.place!==i+1||!registered.some(s=>s.user_id===p.user_id&&s.display_name===p.display_name&&s.seat_number!==null&&
    (s.cashout===null||s.cashout===p.cashout)&&
    ((s.buy_ins===p.buy_ins&&s.buy_in_total===p.buy_in_total)||
     (s.buy_ins===1&&s.buy_in_total===r.config.buy_in_amount&&p.buy_ins>1&&p.buy_in_total>=s.buy_in_total&&(r.config.rebuy_allowed||r.config.addon_allowed))))||!cents(p.buy_ins)||!cents(p.buy_in_total)||!cents(p.cashout)||!Number.isSafeInteger(p.net)||p.net!==p.cashout-p.buy_in_total)||c.positions.reduce((sum,p)=>sum+p.buy_in_total,0)!==c.total_buyins||c.positions.reduce((sum,p)=>sum+p.cashout,0)!==c.total_cashouts)throw Error('Final results could not be reconciled.');
 }
 return r;
}
export function verifyTournamentPresets(r:{presets:TournamentPreset[]},room:string){
 if(!Array.isArray(r?.presets)||r.presets.length>30||new Set(r.presets.map(p=>p?.id)).size!==r.presets.length||r.presets.some(p=>!p||!id(p.id)||p.event_id!==room||!id(p.name)||!validatedTournamentPreset(p.config)))throw Error('Saved presets could not be verified.');
 return r.presets;
}

export function stageSummary(levels:string){
 const rows=levels.split('\n');
 const seconds=rows.map(row=>row.split(',').at(-1)??'');
 const total=seconds.every(s=>/^\d+$/.test(s)&&integer(Number(s),30,7200))?
  seconds.reduce((n,s)=>n+Number(s),0):null;
 const breaks=rows.filter(row=>row.startsWith('break,')).length;
 return {rounds:rows.length-breaks,breaks,total};
}
export function editStages(levels:string,index:number,action:'round'|'break'|'remove'){
 const rows=levels.split('\n');
 if(!integer(index,0,rows.length-1))return levels;
 if(action==='remove'){
  if(rows.length===1||(!rows[index].startsWith('break,')&&stageSummary(levels).rounds===1))return levels;
  rows.splice(index,1);
 }else{
  if(rows.length>=100)return levels;
  const previous=rows.slice(0,index+1).reverse().find(row=>!row.startsWith('break,'));
  rows.splice(index+1,0,action==='break'?'break,600':previous??'25,50,0,900');
 }
 return rows.join('\n');
}
