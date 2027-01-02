// Durable renewal-credential inventory; no raw secrets, fingerprints or IPs.
// Not an inventory of every bearer JWT, Google sign-in or historical device.
// A separate acceptance gate must fence already-issued access tokens.
const lifetime=45*24*60*60;
const tokenPattern=/^[a-f0-9]{64}$/;
const idPattern=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
const clock=()=>Math.floor(Date.now()/1000);
const randomToken=()=>Array.from(crypto.getRandomValues(new Uint8Array(32)),b=>b.toString(16).padStart(2,'0')).join('');
export async function registryHash(token:string){
 if(!tokenPattern.test(token))throw Error('Invalid renewal credential');
 const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(token));
 return Array.from(new Uint8Array(bytes),b=>b.toString(16).padStart(2,'0')).join('');
}
type StoredDevice={id:string;user_id:string;credential_hash:string;created_at:number;renewed_at:number;expires_at:number;revoked_at:number|null;revision:number};
type DeviceRead={id:string;created_at:number;renewed_at:number;expires_at:number;revision:number;current:boolean};
export type DeviceInventory={available:boolean;user_id:string;scope:'tracked_renewals_only';current_device_id:string|null;complete:false;devices:DeviceRead[]};
async function byHash(db:D1Database,hash:string){
 return db.prepare('SELECT id,user_id,credential_hash,created_at,renewed_at,expires_at,revoked_at,revision FROM pkr_approved_devices WHERE credential_hash=?').bind(hash).first<StoredDevice>();
}
const live=(d:StoredDevice|null,now:number):d is StoredDevice=>!!d&&d.revoked_at===null&&d.expires_at>now&&d.created_at<=d.renewed_at&&d.renewed_at<=now;
async function changed(stmt:D1PreparedStatement){
 const r=await stmt.run();
 if(!r.success||typeof r.meta.changes!=='number')throw Error('Device registry write not confirmed');
 return r.meta.changes===1;
}
export async function issueRegistrySession(db:D1Database,userId:string,now=clock()){
 if(!userId||!Number.isSafeInteger(now)||now<=0)throw Error('Verified account required');
 const refresh_token=randomToken(),hash=await registryHash(refresh_token);
 if(!await changed(db.prepare('INSERT INTO pkr_approved_devices(id,user_id,credential_hash,created_at,renewed_at,expires_at) VALUES(?,?,?,?,?,?)').bind(crypto.randomUUID(),userId,hash,now,now,now+lifetime)))throw Error('Device approval not confirmed');
 return {refresh_token,expires_in:lifetime};
}
export async function renewRegistrySession(db:D1Database,token:string,now=clock()){
 if(!tokenPattern.test(token))return {found:false,session:null};
 const hash=await registryHash(token),previous=await byHash(db,hash);
 if(!previous)return {found:false,session:null};
 if(!live(previous,now))return {found:true,session:null};
 const refresh_token=randomToken(),next=await registryHash(refresh_token);
 const ok=await changed(db.prepare('UPDATE pkr_approved_devices SET credential_hash=?,renewed_at=?,expires_at=?,revision=revision+1 WHERE id=? AND user_id=? AND credential_hash=? AND revision=? AND revoked_at IS NULL AND expires_at>? AND renewed_at<=?').bind(next,now,now+lifetime,previous.id,previous.user_id,hash,previous.revision,now,now));
 return {found:true,session:ok?{user_id:previous.user_id,refresh_token,expires_in:lifetime}:null};
}
export async function revokeRegistryCredential(db:D1Database,token:string,now=clock()){
 if(!tokenPattern.test(token))return false;
 const hash=await registryHash(token),d=await byHash(db,hash);
 if(!d)return false;
 if(d.revoked_at!==null)return true;
 // An old credential cannot revoke a separately renewed credential.
 if(!await changed(db.prepare('UPDATE pkr_approved_devices SET revoked_at=?,revision=revision+1 WHERE id=? AND credential_hash=? AND revision=? AND revoked_at IS NULL').bind(Math.max(now,d.created_at),d.id,hash,d.revision)))throw Error('Device credential changed; recheck');
 return true;
}
export async function deviceInventory(db:D1Database,userId:string,token:unknown,now=clock()):Promise<DeviceInventory>{
 const proof=typeof token==='string'&&tokenPattern.test(token)?await byHash(db,await registryHash(token)):null;
 const current=live(proof,now)&&proof.user_id===userId?proof.id:null;
 const r=await db.prepare('SELECT id,created_at,renewed_at,expires_at,revision FROM pkr_approved_devices WHERE user_id=? AND revoked_at IS NULL AND expires_at>? ORDER BY created_at,id LIMIT 101').bind(userId,now).all<Omit<DeviceRead,'current'>>();
 if(!r.success||r.results.length>100)throw Error('Device inventory unavailable');
 return {available:true,user_id:userId,scope:'tracked_renewals_only',current_device_id:current,complete:false,devices:r.results.map(d=>({...d,current:d.id===current}))};
}
export async function revokeOtherRenewal(db:D1Database,userId:string,token:unknown,target:unknown,revision:unknown,now=clock()){
 if(typeof token!=='string'||!tokenPattern.test(token)||typeof target!=='string'||!idPattern.test(target)||typeof revision!=='number'||!Number.isSafeInteger(revision)||revision<1)return false;
 const hash=await registryHash(token),current=await byHash(db,hash);
 if(!live(current,now)||current.user_id!==userId||current.id===target)return false;
 // Revalidate both the reviewed target revision and the exact current
 // credential atomically. Rotation, revocation, expiry and account changes
 // between review and write cannot silently revoke a different device.
 return changed(db.prepare('UPDATE pkr_approved_devices SET revoked_at=?,revision=revision+1 WHERE id=? AND user_id=? AND revision=? AND revoked_at IS NULL AND expires_at>? AND created_at<=? AND EXISTS(SELECT 1 FROM pkr_approved_devices c WHERE c.id=? AND c.user_id=? AND c.credential_hash=? AND c.revoked_at IS NULL AND c.expires_at>? AND c.renewed_at<=?)').bind(now,target,userId,revision,now,now,current.id,userId,hash,now,now));
}
