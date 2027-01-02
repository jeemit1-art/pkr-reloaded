// Presentation only. The actual immutable identity remains the option value,
// selection key and API reference. Never infer that a historical identity is
// a guest, a former member or the same person as a similarly named record.
type Member={id:string;role:string};
type SavedLeader={user_id:string;display_name:string;games_played:number;total_net:number;identity_review_required?:boolean};
export function distinctIdentityLabels(rows:readonly {id:string;label:string}[]){
 const groups=new Map<string,{id:string;label:string}[]>();
 for(const row of rows){const key=row.label.trim().replace(/\s+/g,' ').toLocaleLowerCase('en-AU');const group=groups.get(key)||[];group.push(row);groups.set(key,group)}
 const result=new Map<string,string>();
 for(const group of groups.values()){
  const ordered=[...group].sort((a,b)=>a.id<b.id?-1:a.id>b.id?1:0);
  ordered.forEach((row,i)=>result.set(row.id,row.label+(ordered.length>1?' · Record '+(i+1)+' of '+ordered.length:'')));
 }
 return result;
}
export function historyNetLabel(cents:number){
 if(!Number.isSafeInteger(cents))return 'Net not verified';
 return (cents<0?'-':cents>0?'+':'')+'$'+(Math.abs(cents)/100).toLocaleString('en-AU',{minimumFractionDigits:Math.abs(cents)%100===0?0:2,maximumFractionDigits:2});
}
export function historyChoices<T extends SavedLeader>(leaders:readonly T[],members:readonly Member[]){
 const labels=distinctIdentityLabels(leaders.map(l=>{
  const role=members.find(m=>m.id===l.user_id)?.role;
  const status=role==='host'?'Host':role==='cohost'?'Co-host':role==='member'?'Club member':'Historical identity';
  return {id:l.user_id,label:l.display_name+' · '+status+' · '+l.games_played+' '+(l.games_played===1?'game':'games')+' · '+historyNetLabel(l.total_net)+(l.identity_review_required?' · Review required':'')};
 }));
 return leaders.map(row=>({row,label:labels.get(row.user_id)!})).sort((a,b)=>a.row.display_name.localeCompare(b.row.display_name,'en-AU',{sensitivity:'base'})||a.label.localeCompare(b.label,'en-AU')||(a.row.user_id<b.row.user_id?-1:a.row.user_id>b.row.user_id?1:0));
}
// The saved merge API uses Date.now() (milliseconds). Support plausible
// legacy seconds without reinterpreting ordinary game/audit timestamps.
// Reject unsupported values instead of displaying a fabricated year.
export function historyLinkDate(value:unknown){
 if(typeof value!=='number'||!Number.isSafeInteger(value))return 'Date not recorded';
 const min=Date.UTC(2000,0,1),max=Date.UTC(2100,0,1);
 const ms=value>=min&&value<max?value:value>=min/1000&&value<max/1000?value*1000:null;
 if(ms===null)return 'Date not recorded';
 return new Intl.DateTimeFormat('en-AU',{timeZone:'Australia/Brisbane',day:'numeric',month:'short',year:'numeric',hour:'numeric',minute:'2-digit'}).format(new Date(ms))+' (Brisbane)';
}
