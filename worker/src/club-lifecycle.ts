// Reversible owner-only lifecycle. No historical row, membership or payment
// is edited. The conditional UPDATE checks blockers in the same statement.
export const ARCHIVE_SQL=`UPDATE events SET status='ended'
 WHERE id=? AND host_id=? AND status='active'
 AND NOT EXISTS (SELECT 1 FROM games g WHERE g.event_id=events.id AND COALESCE(g.status,'') NOT IN ('settled','cancelled'))
 AND NOT EXISTS (SELECT 1 FROM settlement_transfers t JOIN games g ON g.id=t.game_id
   WHERE g.event_id=events.id AND (COALESCE(t.status,'')<>'paid' OR t.paid_at IS NULL))`;
export const REOPEN_SQL=`UPDATE events SET status='active'
 WHERE id=? AND host_id=? AND status='ended'
 AND (? IS NULL OR (SELECT COUNT(*) FROM events e WHERE e.host_id=events.host_id AND COALESCE(e.status,'active')<>'ended') < ?)`;
export type ClubArchiveStatus={club_id:string;status:'active'|'ended';unfinished_games:number;unresolved_transfers:number};
export async function readClubLifecycle(db:D1Database,id:string,owner:string):Promise<ClubArchiveStatus|null>{
 const r=await db.prepare(`SELECT e.id AS club_id,e.status,
 (SELECT COUNT(*) FROM games g WHERE g.event_id=e.id AND COALESCE(g.status,'') NOT IN ('settled','cancelled')) AS unfinished_games,
 (SELECT COUNT(*) FROM settlement_transfers t JOIN games g ON g.id=t.game_id WHERE g.event_id=e.id
 AND (COALESCE(t.status,'')<>'paid' OR t.paid_at IS NULL)) AS unresolved_transfers
 FROM events e WHERE e.id=? AND e.host_id=?`).bind(id,owner).first<ClubArchiveStatus>();
 if(!r||!['active','ended'].includes(r.status))return null;
 if(r.club_id!==id||![r.unfinished_games,r.unresolved_transfers].every(n=>Number.isSafeInteger(n)&&n>=0))throw Error('Unverified club status');
 return r;
}
