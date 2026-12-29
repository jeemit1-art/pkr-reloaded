import {readTournamentEntries,type ObservedTournamentEntry} from './tournament-entry-observations.ts';

/** Explicit observations at a completed tournament hand boundary.
 * Order is supplied by the host; no finishing-place or winner inference. */
export type ObservedElimination=[string,number,string]; // member, former seat, durable receipt ID
const validId=(v:unknown):v is string=>typeof v==='string'&&v.length>0&&v.length<=256;
const seat=(v:unknown):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=1&&v<=15;
export function readEliminations(raw:unknown):ObservedElimination[]{
 if(!Array.isArray(raw)||raw.length>14||raw.some(r=>!Array.isArray(r)||r.length!==3||!validId(r[0])||!seat(r[1])||typeof r[2]!=='string'||!/^native-elimination-[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(r[2]))||
 new Set(raw.map(r=>r[0])).size!==raw.length||new Set(raw.map(r=>r[1])).size!==raw.length||new Set(raw.map(r=>r[2])).size!==raw.length)throw Error('Confirm unique eliminated players in their observed finishing order.');
 return (raw as ObservedElimination[]).map(r=>[...r] as ObservedElimination);
}
export function tournamentContinuation<T extends [string,number,...unknown[]]>(before:T[],closing:[number,number][],raw:unknown,terminal=false,additional:ObservedTournamentEntry[]=[]){
 const eliminated=readEliminations(raw);
 if(before.length<2||before.length>15||closing.length!==before.length||new Set(before.map(p=>p[0])).size!==before.length||
 new Set(before.map(p=>p[1])).size!==before.length||new Set(closing.map(p=>p[0])).size!==closing.length||
 !before.every(p=>closing.some(c=>c[0]===p[1]&&Number.isSafeInteger(c[1])&&c[1]>=0&&c[1]<=1000000000)))throw Error('Previous tournament closing counts do not match the active players.');
 if(eliminated.some(e=>!before.some(p=>p[0]===e[0]&&p[1]===e[1])||closing.find(p=>p[0]===e[1])?.[1]!==0))throw Error('An eliminated player must have a verified zero closing stack and the same physical identity.');
 const entries=readTournamentEntries(additional);
 if(terminal&&entries.length||entries.some(e=>!before.some(p=>p[0]===e[1]&&p[1]===e[2])||eliminated.some(x=>x[0]===e[1])))throw Error('Additional entry requires a continuing registered player.');
 const roster=before.filter(p=>!eliminated.some(e=>e[0]===p[0]));
 if(terminal?roster.length!==1:roster.length<2)throw Error(terminal?'Confirm every final elimination and exactly one remaining player.':'Only one player remains. Record the observed tournament finish instead of preparing another hand.');
 const opening=closing.filter(p=>roster.some(r=>r[1]===p[0])).map(p=>[p[0],p[1]+entries.filter(e=>e[2]===p[0]).reduce((s,e)=>s+e[4],0)] as [number,number]).sort((a,b)=>a[0]-b[0]);
 if(opening.some(p=>!Number.isSafeInteger(p[1])||p[1]>1000000000))throw Error('Recorded opening chips exceed the supported count.');
 if(opening.some(p=>p[1]<1))throw Error('Review every exhausted player before starting the next tournament hand. Reconnect if an additional entry was recorded.');
 return {roster,opening,eliminated};
}
