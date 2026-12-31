// Aggregate counts only. No recipient, device, endpoint, message or token fields.
export const deliveryChannels=['web','native'] as const;
export type DeliveryChannel=typeof deliveryChannels[number];
export type DeliveryCounts={attempted:number;accepted:number;failed:number;suppressed:number};
export type DeliveryRow=DeliveryCounts&{channel:DeliveryChannel};
export type DeliveryReport={event_id:string;available:boolean;from_day:string;to_day:string;rows:DeliveryRow[];reminders:{unresolved:number;not_confirmed:number}|null};
export const emptyCounts=():DeliveryCounts=>({attempted:0,accepted:0,failed:0,suppressed:0});
const nonnegative=(n:unknown):n is number=>typeof n==='number'&&Number.isSafeInteger(n)&&n>=0;
export function validCounts(v:DeliveryCounts){return v&&[v.attempted,v.accepted,v.failed,v.suppressed].every(nonnegative)&&v.attempted===v.accepted+v.failed}
export function countsFor(attempted:number,accepted:number,suppressed:number):DeliveryCounts{
 const result={attempted,accepted,failed:attempted-accepted,suppressed};if(!validCounts(result))throw Error('Invalid notification counts');return result;
}
export function utcDay(epoch=Date.now()){return new Date(epoch).toISOString().slice(0,10)}
export function reportRange(epoch=Date.now()){return {from_day:utcDay(epoch-6*86400000),to_day:utcDay(epoch)}}
const day=(v:unknown):v is string=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v+'T00:00:00Z'))&&utcDay(Date.parse(v+'T00:00:00Z'))===v;
export function verifyDeliveryReport(raw:unknown,eventId:string):DeliveryReport{
 if(!raw||typeof raw!=='object')throw Error('Delivery diagnostics unavailable');const r=raw as DeliveryReport;
 if(r.event_id!==eventId||typeof r.available!=='boolean'||!day(r.from_day)||!day(r.to_day)||Date.parse(r.to_day)-Date.parse(r.from_day)!==6*86400000||!Array.isArray(r.rows))throw Error('Invalid notification report');
 if(!r.available){if(r.rows.length||r.reminders!==null)throw Error('Unexpected report');return {event_id:eventId,available:false,from_day:r.from_day,to_day:r.to_day,rows:[],reminders:null}}
 if(!r.reminders||!nonnegative(r.reminders.unresolved)||!nonnegative(r.reminders.not_confirmed))throw Error('Reminder attention counts unavailable');
 if(r.rows.length!==deliveryChannels.length||deliveryChannels.some(channel=>r.rows.filter(v=>v.channel===channel).length!==1)||r.rows.some(v=>!validCounts(v)))throw Error('Unreconciled notification counts');
 // Deliberately project the allowlisted fields, never spread server records.
 return {event_id:eventId,available:true,from_day:r.from_day,to_day:r.to_day,reminders:{unresolved:r.reminders.unresolved,not_confirmed:r.reminders.not_confirmed},rows:deliveryChannels.map(channel=>{const v=r.rows.find(x=>x.channel===channel)!;return {channel,attempted:v.attempted,accepted:v.accepted,failed:v.failed,suppressed:v.suppressed}})};
}
export function deliveryReportCsv(raw:DeliveryReport,eventId:string){
 const r=verifyDeliveryReport(raw,eventId);if(!r.available)throw Error('Delivery diagnostics unavailable');
 // Event ID is deliberately omitted. The export contains only a fixed UTC
 // date range, allowlisted channels and numeric counts (no formula fields).
 return ['From UTC,To UTC,Channel,Attempted,Provider accepted,Failed or unconfirmed,Suppressed,Unresolved reminder reservations,Reminders without confirmed acceptance',...r.rows.map(v=>[r.from_day,r.to_day,v.channel,v.attempted,v.accepted,v.failed,v.suppressed,'',''].join(',')),[r.from_day,r.to_day,'reminder ledger','','','','',r.reminders!.unresolved,r.reminders!.not_confirmed].join(',')].join('\r\n')+'\r\n';
}
