// Keep the private pilot install separate from the eventual production binary.
const STAGING='https://pkr-reloaded-worker-staging.jeemit1.workers.dev';
module.exports=({config})=>{
 const stage=(process.env.EXPO_PUBLIC_API_URL||'').replace(/\/$/,'')===STAGING;
 const ios=process.env.PKR_NATIVE_BUILD_PLATFORM==='ios'||process.env.EAS_BUILD_PLATFORM==='ios';
 const plugins=(config.plugins||[]).map(p=>Array.isArray(p)&&p[0]==='expo-notifications'?[p[0],{...p[1],sounds:[ios?'./assets/pkr-alert.wav':'./assets/pkr_alert.wav']}]:p);
 return {...config,plugins,
  name:stage?'PKR Test':'PKR',
  slug:'pkr-mobile',
  scheme:stage?'pkr-test':'pkr',
  ios:{...config.ios,bundleIdentifier:stage?'app.mypkr.mobile.staging':'app.mypkr.mobile'},
  android:{...config.android,package:stage?'app.mypkr.mobile.staging':'app.mypkr.mobile'},
  extra:{...config.extra,environment:stage?'staging':process.env.EXPO_PUBLIC_API_URL==='https://pkr-reloaded-worker.jeemit1.workers.dev'?'production':'unconfigured'}
 };
};
