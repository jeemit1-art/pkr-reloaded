// Validate and explicitly allow-list non-financial host planning data.
const formats=['cash','tournament','rebuy','freezeout'];
const text=(v:unknown,max:number):v is string=>typeof v==='string'&&v.length<=max&&!/[\u0000-\u001f\u007f]/.test(v);
const whole=(v:unknown,min:number,max:number):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=min&&v<=max;
const cents=(v:string)=>/^\d{1,7}(?:\.\d{1,2})?$/.test(v.trim())?Math.round(Number(v)*100):null;
export function planningKind(kind:string){
 return kind==='templates'||kind==='chips'||/^readiness:[A-Za-z0-9_-]{1,100}$/.test(kind);
}
export function planningPayload(kind:string,value:unknown):unknown{
 if(!planningKind(kind))throw Error('Unsupported planning record.');
 if(kind==='templates'){
  if(!Array.isArray(value)||value.length>30)throw Error('Invalid templates.');
  const seen=new Set<string>();
  return value.map(t=>{
   const s=t?.setup;
   if(!t||!text(t.id,80)||!t.id||seen.has(t.id)||!text(t.name,60)||!t.name.trim()||
     !s||!text(s.location,180)||!text(s.notes,400)||!formats.includes(s.format)||
     typeof s.seats!=='string'||!/^(?:[6-9]|1[0-5])$/.test(s.seats)||
     !text(s.small_blind,12)||!text(s.big_blind,12)||!text(s.starting_chips,12)||
     !Array.isArray(t.arrivalTimes)||t.arrivalTimes.length<1||t.arrivalTimes.length>8||
     t.arrivalTimes.some((a:unknown)=>typeof a!=='string'||!/^([01]\d|2[0-3]):[0-5]\d$/.test(a))||
     new Set(t.arrivalTimes).size!==t.arrivalTimes.length)throw Error('Invalid template.');
   const a=s.small_blind===''?null:cents(s.small_blind),b=s.big_blind===''?null:cents(s.big_blind);
   if((s.small_blind!==''&&(a===null||a<=0))||(s.big_blind!==''&&(b===null||b<=0))||(a!==null&&b!==null&&a>b))throw Error('Invalid blinds.');
   if(s.starting_chips!==''&&(!/^\d+$/.test(s.starting_chips)||!whole(Number(s.starting_chips),100,1000000000)))throw Error('Invalid starting chips.');
   seen.add(t.id);
   return {id:t.id,name:t.name.trim(),setup:{location:s.location,notes:s.notes,seats:s.seats,format:s.format,
    small_blind:s.small_blind,big_blind:s.big_blind,starting_chips:s.starting_chips},arrivalTimes:[...t.arrivalTimes]};
  });
 }
 if(kind==='chips'){
  const p=value as {players:number;rows:Array<{value:number;available:number;perPlayer:number}>};
  if(!p||!whole(p.players,1,15)||!Array.isArray(p.rows)||p.rows.length<1||p.rows.length>12||
   p.rows.some(r=>!r||!whole(r.value,1,1000000)||!whole(r.available,0,1000000)||!whole(r.perPlayer,0,1000000))||
   new Set(p.rows.map(r=>r.value)).size!==p.rows.length)throw Error('Invalid chip plan.');
  return {players:p.players,rows:p.rows.map(r=>({value:r.value,available:r.available,perPlayer:r.perPlayer}))};
 }
 const p=value as {shared:boolean;attendance:boolean;physical:boolean};
 if(!p||typeof p.shared!=='boolean'||typeof p.attendance!=='boolean'||typeof p.physical!=='boolean')throw Error('Invalid preparation checklist.');
 return {shared:p.shared,attendance:p.attendance,physical:p.physical};
}
