import release from './app-version.generated.json';
export {REFRESH_CONFIRMATION,refreshAppSafely,refreshOutcomeMessage,type RefreshOutcome} from './batch5-update-safety';

export const RUNNING_APP_VERSION=release.version;
export const APP_VERSION_URL='/app-version.json';
export type AppVersionCheck={runningVersion:string;latestVersion:string;updateAvailable:boolean};

/** Public release metadata only: no account, room or game information is sent. */
export async function checkAppVersion(fetcher:typeof fetch=fetch,signal?:AbortSignal):Promise<AppVersionCheck>{
  const response=await fetcher(APP_VERSION_URL,{
    cache:'no-store',credentials:'omit',redirect:'error',headers:{Accept:'application/json'},signal,
  });
  if(!response.ok||!/^application\/json(?:\s*;|$)/i.test(response.headers.get('content-type')||''))
    throw new Error('PKR could not verify the latest app version. Please try again.');
  const value:unknown=await response.json();
  if(!value||typeof value!=='object'||Array.isArray(value)||
    (value as {schema?:unknown}).schema!==1||
    typeof (value as {version?:unknown}).version!=='string'||
    !/^[a-f0-9]{64}$/.test((value as {version:string}).version))
    throw new Error('PKR could not verify the latest app version. Please try again.');
  const latestVersion=(value as {version:string}).version;
  return {runningVersion:RUNNING_APP_VERSION,latestVersion,updateAvailable:latestVersion!==RUNNING_APP_VERSION};
}
