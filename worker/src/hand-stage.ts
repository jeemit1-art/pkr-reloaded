
/** Immutable schedule evidence for recorded hand boundaries. This is not
 * an automatic clock or an authority to execute payments. An observed
 * advance is reconciled to a paused stage; a remote change conflicts. */
export type StageLevel=[number,number,number,number,number,number];
export type StageStamp=['running'|'paused',number,number,number];
export type HandStage={levels:StageLevel[];before:StageStamp;after:StageStamp};
const n=(v:unknown):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=0;
const same=(a:unknown,b:unknown)=>JSON.stringify(a)===JSON.stringify(b);
export function readHandStage(raw:unknown,now=Math.floor(Date.now()/1000)):HandStage{
 if(!raw||typeof raw!=='object')throw Error('Review the prepared tournament stage.');
 const e=raw as HandStage,l=e.levels,b=e.before,a=e.after;
 if(!Array.isArray(l)||!l.length||l.length>100||l.some((x,i)=>!Array.isArray(x)||x.length!==6||!x.every(n)||x[0]!==i+1||x[4]<30||x[4]>7200||![0,1].includes(x[5])||!x[5]&&(x[1]<1||x[2]<=x[1]||x[2]>500000000||x[3]>500000000)))throw Error('Saved tournament stage structure is invalid.');
 const stamp=(x:unknown):x is StageStamp=>Array.isArray(x)&&x.length===4&&['running','paused'].includes(x[0])&&x.slice(1).every(n)&&x[1]>=1&&x[1]<=l.length&&x[2]>=1&&x[2]<=now+30&&x[3]<=l[x[1]-1][4];
 if(!stamp(b)||!stamp(a)||a[1]<b[1]||l[a[1]-1][5]!==0||a[1]===b[1]&&!same(a,b)||a[1]>b[1]&&(a[0]!=='paused'||a[2]<b[2]||a[3]!==0))throw Error('Confirm a forward observed playing stage, never a break or backward clock change.');
 return {levels:l.map(x=>x.slice() as StageLevel),before:b.slice() as StageStamp,after:a.slice() as StageStamp};
}
export function advanceHandStage(previous:HandStage,level:number,now=Math.floor(Date.now()/1000)){
 const p=readHandStage(previous,now),before=p.after;
 return readHandStage({levels:p.levels,before,after:level===before[1]?before:['paused',level,now,0]},now);
}
export function stageChanged(s:HandStage|undefined){return !!s&&s.after[1]!==s.before[1]}
export function stageTerms(s:HandStage,raw:{nominal_small_blind?:unknown;nominal_big_blind?:unknown;nominal_ante?:unknown}){
 const row=s.levels[s.after[1]-1];
 if(raw.nominal_small_blind!==row[1]||raw.nominal_big_blind!==row[2]||(raw.nominal_ante??0)!==row[3])throw Error('Hand blinds and nominal ante must match the observed prepared tournament stage.');
}
