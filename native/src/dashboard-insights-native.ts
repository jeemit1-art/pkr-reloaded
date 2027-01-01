import {getMe,getRooms,getGames,getNativeHistory,getLeaders,getSavedGame,getRoomLedger,getRoomDetail,getApprovalQueue} from './api';
import {inviteApi} from './invitation-api';
import type {DashboardIO} from './dashboard-insights';
export const nativeDashboardIO:DashboardIO={
 person:getMe,rooms:getRooms,games:getGames,history:getNativeHistory,leaders:getLeaders,detail:getSavedGame,ledger:getRoomLedger,members:getRoomDetail,attendance:inviteApi.homeAttendance,inbox:()=>inviteApi.inbox(),approvals:(id,member)=>getApprovalQueue(id,member).then(q=>q.count),
};
