// Staging-only entrypoint. Production continues to use src/index.ts.
// The three legacy bindings can coexist during a safe migration, but are
// NEVER used as a fallback. A mismatched value fails closed before any route.
import worker from './index';
import type { Env } from './types';
import {stageOriginPolicy,frontendForStageRequest} from './stage-origin-policy';

type LegacyKeys='GOOGLE_CLIENT_SECRET'|'JWT_SECRET'|'PKR_CONTACT_KEY';
export type StageBindings=Omit<Env,LegacyKeys>&Partial<Pick<Env,LegacyKeys>>&{
  PKR_STAGE_GOOGLE_CLIENT_SECRET?:string;
  PKR_STAGE_JWT_SECRET?:string;
  PKR_STAGE_CONTACT_KEY?:string;
  // Disabled on the currently deployed legacy staging profile.
  PKR_STAGE_BRANDED_ORIGINS?:string;
};

export function resolveStageBindings(raw:StageBindings):Env|null {
  if(raw.PKR_ENV!=='staging'||raw.STRIPE_SECRET_KEY||raw.STRIPE_WEBHOOK_SECRET||
     raw.PKR_STRIPE_NEW_CHECKOUT_V1==='1'||!stageOriginPolicy(raw.FRONTEND_URL,raw.PKR_STAGE_BRANDED_ORIGINS))return null;
  const pairs=[
    [raw.GOOGLE_CLIENT_SECRET,raw.PKR_STAGE_GOOGLE_CLIENT_SECRET],
    [raw.JWT_SECRET,raw.PKR_STAGE_JWT_SECRET],
    [raw.PKR_CONTACT_KEY,raw.PKR_STAGE_CONTACT_KEY],
  ];
  if(pairs.some(([legacy,secure])=>typeof secure!=='string'||!secure.trim()||
      (legacy!==undefined&&legacy!==secure)))return null;
  const {PKR_STAGE_GOOGLE_CLIENT_SECRET:google,PKR_STAGE_JWT_SECRET:jwt,
    PKR_STAGE_CONTACT_KEY:contact,PKR_STAGE_BRANDED_ORIGINS:_branded,...rest}=raw;
  return {...rest,GOOGLE_CLIENT_SECRET:google!,JWT_SECRET:jwt!,PKR_CONTACT_KEY:contact!};
}

export default {
  fetch(request:Request,raw:StageBindings,ctx:ExecutionContext){
    const env=resolveStageBindings(raw);
    if(!env)return new Response(JSON.stringify({error:'Staging authentication configuration unavailable'}),{
      status:503,headers:{'Content-Type':'application/json','Cache-Control':'no-store'},
    });
    const frontend=frontendForStageRequest(request.url,raw.FRONTEND_URL,raw.PKR_STAGE_BRANDED_ORIGINS);
    if(!frontend)return new Response(JSON.stringify({error:'Unapproved staging API origin'}),{
      status:421,headers:{'Content-Type':'application/json','Cache-Control':'no-store'},
    });
    return worker.fetch(request,{...env,FRONTEND_URL:frontend,PKR_STAGE_BRANDED_ORIGINS:raw.PKR_STAGE_BRANDED_ORIGINS},ctx);
  },
};
