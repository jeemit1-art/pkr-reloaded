// Permission, current-device registration and provider delivery are separate.
export type AlertState='checking'|'enabled'|'off'|'blocked'|'install'|'unsupported'|'unavailable'|'unknown';
export type DeviceFacts={permission:'default'|'granted'|'denied'|'unsupported';installed:boolean;ios:boolean;secure:boolean;worker:boolean;subscription:boolean;registered:boolean|null};
export function classifyDevice(f:DeviceFacts):AlertState{
 if(f.ios&&!f.installed)return 'install';
 if(!f.secure||f.permission==='unsupported')return 'unsupported';
 if(f.permission==='denied')return 'blocked';
 if(!f.worker)return 'install';
 if(f.permission!=='granted'||!f.subscription)return 'off';
 if(f.registered===null)return 'unknown';
 return f.registered?'enabled':'off';
}
// Once permission and server registration are confirmed, keep the full
// status/test controls in Account, not a permanent banner on Home.
export function showDeviceAlert(status:AlertState,account:boolean,dismissed:boolean){
 return account||(!dismissed&&status!=='checking'&&status!=='enabled');
}
export const alertCopy:Record<AlertState,{title:string;detail:string}>={
 checking:{title:'Checking notifications',detail:'Checking this device and the selected club.'},
 enabled:{title:'Notifications enabled',detail:'Permission granted and this device is registered for club alerts. Test delivery separately.'},
 off:{title:'Notifications not enabled',detail:'Turn on alerts for upcoming games, results and payments.'},
 blocked:{title:'Notifications blocked',detail:'Allow PKR notifications in your browser or phone settings, then check again.'},
 install:{title:'Notification setup required',detail:'Prepare the original PKR installation. On iPhone, open PKR from your Home Screen.'},
 unsupported:{title:'Device notifications unavailable',detail:'Use a supported browser or installed PKR app. Your saved inbox remains available.'},
 unavailable:{title:'Device delivery unavailable',detail:'Live push delivery is not configured for this environment. Saved alerts remain available.'},
 unknown:{title:'Notification status not verified',detail:'Check your connection and try again. PKR cannot confirm this device is registered.'},
};
