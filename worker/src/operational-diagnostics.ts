// Strict allow-list: never emit input URLs, identifiers, headers, payloads,
// provider messages or raw exceptions. Diagnostics are observational only.
export function operationArea(path:string){
 const p=path.split('?')[0];
 if(/^\/health\/?$/.test(p))return 'availability';
 if(/^\/billing(?:\/|$)/.test(p))return 'billing';
 if(/^\/auth(?:\/|$)/.test(p))return 'account';
 if(/^\/events\/[^/]+\/(?:reporting-page|history|leaderboard|results)(?:\/|$)/.test(p))return 'reporting';
 if(/^\/payments(?:\/|$)/.test(p)||/^\/(?:events|games)\/[^/]+\/(?:payments|ledger|settlement|payment-history|transfers)(?:\/|$)/.test(p))return 'payments';
 if(/^\/invitations(?:\/|$)/.test(p))return 'invitations';
 if(/^\/notifications(?:\/|$)/.test(p)||/^\/events\/[^/]+\/(?:push|test-push|native-test-push|native-push|notification)[^/]*(?:\/|$)/.test(p))return 'notifications';
 if(/^\/events(?:\/|$)/.test(p))return 'membership';
 if(/^\/games(?:\/|$)/.test(p))return 'games';
 return 'other';
}
export function statusCategory(status:number){return status>=500?'service':status===429?'rate_limited':status===409?'conflict':status>=400?'rejected':'ok'}
const whole=(x:unknown):x is number=>typeof x==='number'&&Number.isSafeInteger(x)&&x>=0;
export function operationRecord(o:{client:unknown;environment:unknown;release:unknown;area:unknown;category:unknown;reference:unknown;method:unknown;status:unknown;elapsedMs:unknown;bytes?:unknown}){
 const client=['web','native','worker'].find(v=>v===o.client),area=['account','billing','membership','reporting','payments','invitations','notifications','games','availability','other'].find(v=>v===o.area),category=['transport','service','unreadable','rate_limited','conflict','rejected','ok'].find(v=>v===o.category);
 const environment=['production','staging','development','production-rehearsal','unconfigured'].find(v=>v===o.environment)||'unverified';
 if(!client||!area||!category||typeof o.reference!=='string'||!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(o.reference))return null;
 const release=typeof o.release==='string'&&(/^[a-f0-9]{40}$/.test(o.release)||/^\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(o.release))?o.release:'unverified';
 const method=['GET','POST','PUT','PATCH','DELETE','OPTIONS'].find(v=>v===o.method)||'OTHER';
 return {kind:'PKR_OPERATION_V1',client,environment,release,area,category,reference:o.reference,method,status:whole(o.status)&&o.status>=100&&o.status<=599?o.status:null,elapsed_ms:whole(o.elapsedMs)?Math.min(o.elapsedMs,3600000):null,response_bytes:whole(o.bytes)?o.bytes:null};
}
export function observeOperation(record:Parameters<typeof operationRecord>[0],sink:(value:string)=>void=console.info){
 try{const value=operationRecord(record);if(value)sink(JSON.stringify(value))}catch{}
}
export function contentBytes(response:Response){const h=response.headers.get('content-length');return h&&/^\d{1,12}$/.test(h)?Number(h):null}
export async function observeTransport<T extends Response>(work:()=>Promise<T>,base:{client:'web'|'native';environment:unknown;release:unknown;area:string;method:string},reference:()=>string){
 const started=Date.now();
 const emit=(response:T|null)=>{try{observeOperation({...base,reference:reference(),category:response?statusCategory(response.status):'transport',status:response?.status??null,elapsedMs:Math.max(0,Date.now()-started),bytes:response?contentBytes(response):null})}catch{}};
 try{const response=await work();if(response.status>=500||response.status===429)emit(response);return response}catch(e){emit(null);throw e}
}
