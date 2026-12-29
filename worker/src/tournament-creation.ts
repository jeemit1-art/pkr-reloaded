import {validatedTournamentPreset,type TournamentPresetConfig} from './club-extras-utils';
export function tournamentCreation(value:unknown,cutoff:unknown,format:string,seats:number,count:number,starting:unknown):{config:TournamentPresetConfig;cutoff:number}|null{
 const c=validatedTournamentPreset(value);
 if(!c||c.format!==format||c.starting_chips!==starting||c.levels.length>40||count*(c.levels.length+4)>100||c.payout_structure.length>seats||c.rebuy_allowed!==(format==='rebuy')||format==='freezeout'&&c.addon_allowed||!c.addon_allowed&&c.addon_chips!==0||!c.rebuy_allowed&&c.rebuy_levels!==1||!Number.isSafeInteger(cutoff)||Number(cutoff)<0||Number(cutoff)>100)return null;
 if(c.levels[0].is_break||c.levels.some((l,i)=>l.is_break&&(i===c.levels.length-1||i===0||c.levels[i-1].is_break||l.small_blind!==0||l.big_blind!==0||l.ante!==0)))return null;
 if(Number(cutoff)!==0&&!c.levels.some(l=>l.level_num===cutoff&&!l.is_break)||c.rebuy_allowed&&!c.levels.some(l=>l.level_num===c.rebuy_levels&&!l.is_break))return null;
 return {config:c,cutoff:Number(cutoff)};
}
