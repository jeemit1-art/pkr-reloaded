// Current authorised per-game snapshot. No club-wide data or notification subscriptions.
// The exact guest grant is authoritative; removing it removes the inbox update.
export const GUEST_UPDATES_SQL=`SELECT g.id,g.event_id,g.scheduled_at,g.location,g.status,e.name AS club,
 w.status AS waitlist_status,w.expires_at AS waitlist_expires_at,unixepoch() AS checked_at
 FROM pkr_game_invite_access a JOIN games g ON g.id=a.game_id
 JOIN events e ON e.id=g.event_id
 LEFT JOIN game_waitlist w ON w.game_id=g.id AND w.user_id=a.user_id
 WHERE a.user_id=? AND a.revoked_at IS NULL
 ORDER BY g.scheduled_at DESC,g.id LIMIT 100`;
