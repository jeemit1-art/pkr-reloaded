export type NoticeFilter={room:string;category:string;state:'all'|'unread'|'action'|'archived';from:string;to:string};
export type NoticeRecord={id:string;event_id:string;category:string;created_at:number;read_at:number|null;actioned_at:number|null};
export const initialNoticeFilter:NoticeFilter={room:'',category:'',state:'all',from:'',to:''};
export function noticeDay(epoch:number){if(!Number.isSafeInteger(epoch)||epoch<=0||epoch>253402264799)throw Error('Invalid alert date');return new Date(epoch*1000+36000000).toISOString().slice(0,10)}
export function validNoticeDates(from:string,to:string){const valid=(s:string)=>{if(!s)return true;if(!/^\d{4}-\d{2}-\d{2}$/.test(s))return false;const date=new Date(s+'T00:00:00Z');return Number.isFinite(date.getTime())&&date.toISOString().slice(0,10)===s};return valid(from)&&valid(to)&&(!from||!to||from<=to)}
export function filteredNotices<T extends NoticeRecord>(items:T[],filter:NoticeFilter){
 if(!validNoticeDates(filter.from,filter.to))return [];
 return items.filter(n=>(!filter.room||n.event_id===filter.room)&&(!filter.category||n.category===filter.category)&&(filter.state==='all'||(filter.state==='unread'?n.read_at===null:filter.state==='archived'?n.actioned_at!==null:n.actioned_at===null))&&(!filter.from||noticeDay(n.created_at)>=filter.from)&&(!filter.to||noticeDay(n.created_at)<=filter.to)).slice().sort((a,b)=>b.created_at-a.created_at||a.id.localeCompare(b.id));
}
export function verifiedNoticeAction(before:NoticeRecord,after:NoticeRecord|undefined,action:'read'|'actioned'){
 return !!after&&after.id===before.id&&after.event_id===before.event_id&&after.category===before.category&&after.created_at===before.created_at&&Number.isSafeInteger(after.read_at)&&after.read_at!==null&&after.read_at>0&&(action!=='actioned'||Number.isSafeInteger(after.actioned_at)&&after.actioned_at!==null&&after.actioned_at>0);
}
