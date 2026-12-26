import {describe,it,expect,vi} from 'vitest';
import {roomMergeLinks,roomMergeMode,changeRoomMerge} from './room-merge-store';
import type {Env} from './types';
const link={from_user_id:'old',to_user_id:'new',from_name:'Old',to_name:'New',created_at:1,created_by:'host'};
function fixture(ready:boolean){
 const list=vi.fn(()=>{throw Error('KV quota');});
 const db={prepare:vi.fn((sql:string)=>({first:async()=>ready?{ready:1}:null,bind:()=>({all:async()=>({results:sql.includes('pkr_room_merges')?[link]:[]})})}))};
 return {env:{PKR_ROOM_MERGES_D1:'1',DB:db,KV:{list}} as unknown as Env,list};
}
describe('indexed player aliases',()=>{
 it('uses D1 instead of KV listing after verified cutover',async()=>{const {env,list}=fixture(true);expect(await roomMergeLinks(env,'room')).toEqual([link]);expect(list).not.toHaveBeenCalled();});
 it('refuses an unverified empty index',async()=>{const {env,list}=fixture(false);await expect(roomMergeLinks(env,'room')).rejects.toThrow(/not verified/);expect(list).not.toHaveBeenCalled();});
 it('freezes writes during migration',async()=>{const {env}=fixture(true);env.PKR_ROOM_MERGES_D1='migrating';expect(roomMergeMode(env)).toBe('migrating');await expect(changeRoomMerge(env,'room','host','merge',link,[])).rejects.toThrow(/paused/);});
});
