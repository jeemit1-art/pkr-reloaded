// Fixed staging-only origin policy. Production has its own Worker entrypoint.
// No wildcard suffixes, forwarded host trust or production origins.
export const LEGACY_STAGE_API='https://pkr-reloaded-worker-staging.jeemit1.workers.dev';
export const LEGACY_STAGE_FRONTEND='https://pkr-reloaded-frontend-staging.jeemit1.workers.dev';
export const LEGACY_STAGE_PREVIEW='https://pkr-reloaded-git-release-pkr-store-0293f1-jeemit1-arts-projects.vercel.app';
export const BRANDED_STAGE_API='https://api-staging.mypkr.app';
export const BRANDED_STAGE_FRONTEND='https://staging.mypkr.app';
export function stageOriginPolicy(frontend:string,flag:string|undefined):ReadonlySet<string>|null{
 if(flag==='1')return frontend===BRANDED_STAGE_FRONTEND?new Set([LEGACY_STAGE_API,BRANDED_STAGE_API]):null;
 if(flag!==undefined&&flag!=='0')return null;
 return frontend===LEGACY_STAGE_FRONTEND||frontend===LEGACY_STAGE_PREVIEW?new Set([LEGACY_STAGE_API]):null;
}
export function acceptsStageRequest(url:string,origins:ReadonlySet<string>):boolean{
 try{const parsed=new URL(url);return parsed.protocol==='https:'&&!parsed.username&&!parsed.password&&origins.has(parsed.origin);}
 catch{return false;}
}

/** Preserve the initiating API host's paired frontend during OAuth migration. */
export function frontendForStageRequest(url:string,frontend:string,flag:string|undefined):string|null{
 const allowed=stageOriginPolicy(frontend,flag);
 if(!allowed||!acceptsStageRequest(url,allowed))return null;
 if(flag!=='1')return frontend;
 return new URL(url).origin===BRANDED_STAGE_API?BRANDED_STAGE_FRONTEND:LEGACY_STAGE_FRONTEND;
}
