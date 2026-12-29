import test from 'node:test';
import assert from 'node:assert/strict';
import {gameNeedsReview,isCurrentGame,upcomingGames} from '../src/records.ts';
const now=Date.parse('2027-01-05T00:00:00Z')/1000;
const day=86400;
const game=(id,status,scheduled_at)=>({id,status,scheduled_at,event_id:'club',location:null,seats:9,results_token:null});
test('live sessions take priority over future games, without mutating records',()=>{
 const games=[game('later','scheduled',now+day),game('next','lobby',now+60),game('live','active',now-60),game('stale','active',now-3*day),game('past','scheduled',now-2*day),game('done','settled',now-day)];
 assert.deepEqual(upcomingGames(games,now).map(g=>g.id),['live','next','later']);
 assert.deepEqual(games.map(g=>g.id),['later','next','live','stale','past','done']);
 assert.equal(gameNeedsReview(games[3],now),true);
 assert.equal(gameNeedsReview(games[4],now),true);
 assert.equal(gameNeedsReview(games[5],now),false);
 assert.equal(isCurrentGame(games[5],now),false);
});
