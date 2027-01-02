// Read-only current-account notification registration inventory.
type ApprovedClub={id:string;name:string;role:'host'|'cohost'|'member'};
export type ClubRegistration=ApprovedClub&{registered:boolean|null};
function approved(raw:unknown):ApprovedClub[]{
 if(!Array.isArray(raw)||raw.length>200)throw Error('Current club inventory could not be verified.');
 const seen=new Set<string>(),rows:ApprovedClub[]=[];
 for(const r of raw){
  if(!r||typeof r.id!=='string'||!r.id||r.id.length>128||typeof r.name!=='string'||!r.name.trim()||seen.has(r.id))throw Error('Current club inventory could not be verified.');
  seen.add(r.id);
  if(!['host','cohost','member'].includes(r.role)||['ended','archived'].includes(r.status))continue;
  rows.push({id:r.id,name:r.name,role:r.role});
 }
 return rows.sort((a,b)=>a.id<b.id?-1:a.id>b.id?1:0);
}
type ReadOptions={viewer:string;readAccount:()=>Promise<{id:string}>;readClubs:()=>Promise<unknown>;readStatus:(roomId:string)=>Promise<boolean|null>;active:()=>boolean};
export async function checkClubRegistrations(o:ReadOptions):Promise<ClubRegistration[]>{
 const verify=async()=>{
  if(!o.viewer||!o.active())throw Error('Current account changed.');
  const [me,clubs]=await Promise.all([o.readAccount(),o.readClubs()]);
  if(!o.active()||me?.id!==o.viewer)throw Error('Current account changed.');
  return approved(clubs);
 };
 const before=await verify(),rows:ClubRegistration[]=[];
 for(let offset=0;offset<before.length;offset+=4){
  if(!o.active())throw Error('Current account changed.');
  rows.push(...await Promise.all(before.slice(offset,offset+4).map(async r=>{
   let registered:boolean|null=null;
   try{const v=await o.readStatus(r.id);if(typeof v==='boolean')registered=v}catch{/* unavailable is not off */}
   return {...r,registered};
  })));
 }
 if(JSON.stringify(await verify())!==JSON.stringify(before))throw Error('Club membership changed. Recheck registrations.');
 return rows;
}
type RestoreOptions={active:()=>boolean;preference:()=>Promise<string|null>;authorise:()=>Promise<void>;status:()=>Promise<{registered:boolean}>;register:()=>Promise<{registered:boolean}>};
// Reconcile a previously chosen opt-in only. Never prompt or override an opt-out.
export async function restorePreferredRegistration(o:RestoreOptions){
 if(!o.active()||await o.preference()!=='on'||!o.active())return 'skipped' as const;
 await o.authorise();
 if(!o.active()||await o.preference()!=='on'||!o.active())return 'skipped' as const;
 const saved=await o.status();
 if(!o.active())return 'skipped' as const;
 if(saved?.registered===true)return 'verified' as const;
 if(saved?.registered!==false)throw Error('Saved registration could not be verified.');
 await o.authorise();
 if(!o.active()||await o.preference()!=='on'||!o.active())return 'skipped' as const;
 const result=await o.register();
 if(!o.active())return 'skipped' as const;
 if(result?.registered!==true||(await o.status()).registered!==true)throw Error('Registration could not be verified.');
 return o.active()?'restored' as const:'skipped' as const;
}
