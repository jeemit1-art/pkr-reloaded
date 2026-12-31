// React Native's Android share sheet reports sharedAction even on cancellation.
// Treat that result as unknown, never as a confirmed share, send or delivery.
// https://reactnative.dev/docs/share
export async function finishNativeShare(platform:string,action:string,record:()=>Promise<void>):Promise<string>{
 if(action==='dismissedAction')return 'Share cancelled. No delivery is recorded.';
 if(platform!=='ios'||action!=='sharedAction')return 'Share outcome unavailable on this device. No share or delivery was recorded.';
 await record();
 return 'Share initiated. PKR cannot confirm message delivery.';
}
