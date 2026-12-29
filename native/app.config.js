// Keep the private pilot install separate from the eventual production binary.
const STAGING='https://pkr-reloaded-worker-staging.jeemit1.workers.dev';
const BRANDED_STAGING='https://api-staging.mypkr.app';
const PRODUCTION='https://pkr-reloaded-worker.jeemit1.workers.dev';
module.exports=({config})=>{
 const api=(process.env.EXPO_PUBLIC_API_URL||'').replace(/\/$/,'');
 const stage=api===STAGING||api===BRANDED_STAGING;
 const channel=process.env.PKR_RELEASE_CHANNEL||'';
 if(channel&&(!['testflight','playtest','production'].includes(channel)||
    (channel==='production'?api!==PRODUCTION:api!==STAGING)))
  throw new Error('PKR store build profile and API environment do not match.');
 const projectId=process.env.EXPO_PUBLIC_EAS_PROJECT_ID||config.extra?.eas?.projectId;
 const ios=process.env.PKR_NATIVE_BUILD_PLATFORM==='ios'||process.env.EAS_BUILD_PLATFORM==='ios';
 const plugins=(config.plugins||[]).map(p=>Array.isArray(p)&&p[0]==='expo-notifications'?[p[0],{...p[1],sounds:[ios?'./assets/pkr-alert.wav':'./assets/pkr_alert.wav']}]:p);
 return {...config,plugins,
  name:stage?'PKR Test':'PKR',
  slug:'pkr-mobile',
  scheme:stage?['pkr-test','app.mypkr.mobile.staging']:['pkr','app.mypkr.mobile'],
  ios:{...config.ios,infoPlist:{...config.ios?.infoPlist,NSLocalNetworkUsageDescription:'Transfer encrypted PKR hand journals to a paired host device on your local network.'},bundleIdentifier:stage?'app.mypkr.mobile.staging':'app.mypkr.mobile'},
  android:{...config.android,package:stage?'app.mypkr.mobile.staging':'app.mypkr.mobile'},
  extra:{...config.extra,environment:stage?'staging':api===PRODUCTION?'production':'unconfigured',
   ...(projectId?{eas:{...config.extra?.eas,projectId}}:{})}
 };
};
