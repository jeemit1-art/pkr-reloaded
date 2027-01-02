import {api} from './api';
import {inviteApi} from './invitation-api';
import type {DashboardIO} from './dashboard-insights';
export const webDashboardIO:DashboardIO={
 person:()=>api.auth.me(),rooms:()=>api.events.list(),games:id=>api.games.list(id),history:id=>api.events.history(id),leaders:id=>api.events.leaderboard(id),detail:(id,signal)=>api.games.get(id,{cache:'no-store',signal}),reportPage:(id,offset,version,signal)=>api.events.reportPage(id,offset,version,signal),ledger:id=>api.events.settlementLedger(id),members:id=>api.events.get(id),attendance:id=>inviteApi.homeAttendance(id),inbox:()=>inviteApi.inbox(),approvals:(id,member)=>api.events.approvalQueue(id,member).then(q=>q.count),
};
