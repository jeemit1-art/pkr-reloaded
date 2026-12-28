export const FORMATS=['cash','tournament','rebuy','freezeout'] as const;
export type GameSetup={location:string;notes:string;seats:string;format:string;small_blind:string;big_blind:string;starting_chips:string};
export type GameTemplate={id:string;name:string;setup:GameSetup;arrivalTimes:string[]};
export type ChipRow={value:number;available:number;perPlayer:number};
export type ChipPlan={players:number;rows:ChipRow[]};
export type ImportPlayer={player:string;buyIn:number;cashOut:number};
export type ImportedSession={id:string;date:string;venue:string;players:ImportPlayer[]};
export type ImportReview={sessions:ImportedSession[];errors:string[]};
const safeText=(v:unknown,max:number)=>typeof v==='string'&&v.length<=max&&!/[\u0000-\u001f\u007f]/.test(v);
const whole=(v:unknown,min:number,max:number)=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=min&&v<=max;
export const moneyCents=(raw:string):number|null=>{
 if(!/^\d{1,7}(?:\.\d{1,2})?$/.test(raw.trim()))return null;
 const [d,c='']=raw.trim().split('.');
 return Number(d)*100+Number(c.padEnd(2,'0'));
};
export function parseTemplate(value:unknown):GameTemplate|null {
 if(!value||typeof value!=='object')return null;
 const t=value as GameTemplate,s=t.setup;
 if(!safeText(t.id,80)||!t.id||!safeText(t.name,60)||!t.name.trim()||!s||
 !safeText(s.location,180)||!safeText(s.notes,400)||!FORMATS.includes(s.format as typeof FORMATS[number])||
 typeof s.seats!=='string'||!/^(?:[6-9]|1[0-5])$/.test(s.seats)||!safeText(s.small_blind,12)||!safeText(s.big_blind,12)||
 !safeText(s.starting_chips,12)||!Array.isArray(t.arrivalTimes)||t.arrivalTimes.length<1||t.arrivalTimes.length>8||
 t.arrivalTimes.some(x=>typeof x!=='string'||!/^([01]\d|2[0-3]):[0-5]\d$/.test(x))||new Set(t.arrivalTimes).size!==t.arrivalTimes.length)return null;
 const a=s.small_blind===''?null:moneyCents(s.small_blind),b=s.big_blind===''?null:moneyCents(s.big_blind);
 if((s.small_blind!==''&&(a===null||a<=0))||(s.big_blind!==''&&(b===null||b<=0))||(a!==null&&b!==null&&a>b))return null;
 if(s.starting_chips!==''&&(!/^\d+$/.test(s.starting_chips)||!whole(Number(s.starting_chips),100,1000000000)))return null;
 // Explicit allow-list: passwords, dates, recurrence and extra properties are never retained.
 return {id:t.id,name:t.name.trim(),setup:{location:s.location,notes:s.notes,seats:s.seats,format:s.format,
 small_blind:s.small_blind,big_blind:s.big_blind,starting_chips:s.starting_chips},arrivalTimes:[...t.arrivalTimes]};
}
export function parseTemplates(v:unknown):GameTemplate[] {
 if(!Array.isArray(v)||v.length>30)throw Error('Invalid saved templates');
 const list=v.map(parseTemplate);
 if(list.some(t=>!t)||new Set(list.map(t=>t?.id)).size!==list.length)throw Error('Invalid saved template');
 return list as GameTemplate[];
}
export function parseChipPlan(v:unknown):ChipPlan {
 const p=v as ChipPlan;
 if(!p||!whole(p.players,1,15)||!Array.isArray(p.rows)||p.rows.length<1||p.rows.length>12||
 p.rows.some(r=>!r||!whole(r.value,1,1000000)||!whole(r.available,0,1000000)||!whole(r.perPlayer,0,1000000))||
 new Set(p.rows.map(r=>r.value)).size!==p.rows.length)throw Error('Enter distinct positive denominations and whole chip quantities.');
 return {players:p.players,rows:p.rows.map(r=>({value:r.value,available:r.available,perPlayer:r.perPlayer}))};
}
export function chipSummary(p:ChipPlan) {
 const plan=parseChipPlan(p);
 const rows=plan.rows.map(r=>({...r,required:r.perPlayer*plan.players,remaining:r.available-r.perPlayer*plan.players}));
 return {rows,stack:rows.reduce((s,r)=>s+r.value*r.perPlayer,0),totalValue:rows.reduce((s,r)=>s+r.value*r.available,0),ready:rows.some(r=>r.perPlayer>0)&&rows.every(r=>r.remaining>=0)};
}
