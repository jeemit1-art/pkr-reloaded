import {netStatistics,reportDate} from './batch4-reporting.ts';
export type ClubIdentity={id:string;name:string;role?:string};
export type PersonalClubRow={gameId:string;roomId:string;ownerId:string;date:number;net:number};
export type ClubContribution={roomId:string;name:string;rows:PersonalClubRow[]|null;reason?:string};
export function verifyClubList(raw:ClubIdentity[]){
 if(!Array.isArray(raw)||raw.some(r=>!r||typeof r.id!=='string'||!r.id||typeof r.name!=='string'||!['host','cohost','member'].includes(r.role||''))||new Set(raw.map(r=>r.id)).size!==raw.length)throw Error('Approved club list could not be verified.');
 return raw;
}
export function sameClubScope(a:ClubIdentity[],b:ClubIdentity[]){return JSON.stringify(verifyClubList(a).map(r=>[r.id,r.role]).sort())===JSON.stringify(verifyClubList(b).map(r=>[r.id,r.role]).sort())}
export function personalContributions(clubs:ClubIdentity[],memberId:string,raw:ClubContribution[]){
 verifyClubList(clubs);
 if(!memberId||raw.length!==clubs.length||new Set(raw.map(c=>c.roomId)).size!==raw.length)throw Error('Cross-club coverage changed.');
 const result=clubs.map(club=>{
  const saved=raw.find(r=>r.roomId===club.id);
  if(!saved)throw Error('An approved club was omitted.');
  if(saved.rows===null)return {roomId:club.id,name:club.name,rows:null,stats:null,reason:saved.reason||'History unavailable'};
  const seen=new Set<string>();
  for(const r of saved.rows){if(!r.gameId||r.roomId!==club.id||r.ownerId!==memberId||seen.has(r.gameId)||!Number.isSafeInteger(r.date)||r.date<=0||!Number.isSafeInteger(r.net))throw Error('Unexpected or duplicate personal result.');seen.add(r.gameId)}
  const stats=netStatistics(saved.rows.map(r=>r.net));
  if(!stats)throw Error('Saved amounts exceed the verified range.');
  return {roomId:club.id,name:club.name,rows:saved.rows,stats,reason:''};
 });
 const complete=result.every(r=>r.rows!==null);
 const rows=result.flatMap(r=>r.rows||[]);
 if(new Set(rows.map(r=>r.gameId)).size!==rows.length)throw Error('A saved game occurs in more than one club.');
 const totals=complete?netStatistics(rows.map(r=>r.net)):null;
 if(complete&&!totals)throw Error('Combined amounts exceed the verified range.');
 return {clubs:result,complete,totals};
}
export type PersonalContribution=ReturnType<typeof personalContributions>;
export function monthlyAppearances(rows:PersonalClubRow[]){
 const months=new Map<string,number>(),seen=new Set<string>();
 for(const r of rows){if(seen.has(r.gameId))throw Error('Duplicate recorded appearance.');seen.add(r.gameId);const month=reportDate(r.date).slice(0,7);months.set(month,(months.get(month)||0)+1)}
 return [...months].sort(([a],[b])=>b.localeCompare(a)).map(([month,appearances])=>({month,appearances}));
}
