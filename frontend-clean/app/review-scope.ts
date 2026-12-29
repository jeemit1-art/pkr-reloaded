// Exact environment-scoped shared workspace. Production rehearsal is not a release approval.
export const sameOriginReview=process.env.NEXT_PUBLIC_PKR_SAME_ORIGIN_REVIEW==='1';
export const productionWorkspace=process.env.NEXT_PUBLIC_PKR_PRODUCTION_WORKSPACE==='1';
if(productionWorkspace&&(!sameOriginReview||process.env.NEXT_PUBLIC_PKR_ENV!=='production'||process.env.NEXT_PUBLIC_API_URL!=='https://pkr-reloaded-worker.jeemit1.workers.dev'))throw Error('Invalid production workspace scope');
export const workspaceOrigin=productionWorkspace?'https://mypkr.app':'https://staging.mypkr.app';
export const workspaceAssetBase=productionWorkspace?'/pkr-app/':'/pkr-review/';
export const reviewPath=workspaceAssetBase+'index.html';
export const referenceAsset=(name:string)=>(sameOriginReview?workspaceAssetBase:'/')+name;
export const originalDashboard=sameOriginReview?'/dashboard?workspace=legacy':'/dashboard';
export const invitationOrigins=productionWorkspace?[workspaceOrigin]:[workspaceOrigin,'https://pkr-reloaded-frontend-staging.jeemit1.workers.dev'];
export function sameWorkspaceLink(raw:string){try{const u=new URL(raw);return invitationOrigins.includes(u.origin)&&!u.username&&!u.password?u:null}catch{return null}}
