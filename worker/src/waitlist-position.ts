// Read-only projection of the existing ordered invitation queue.
export const OWN_WAITLIST_SQL=`
SELECT w.status,w.expires_at,
 CASE WHEN w.status='offered' AND w.expires_at>unixepoch() THEN 1
 WHEN w.status='waiting' THEN 1+(
 SELECT COUNT(*) FROM game_waitlist ahead
 WHERE ahead.game_id=w.game_id
 AND ((ahead.status='offered' AND ahead.expires_at>unixepoch())
 OR (ahead.status='waiting' AND (ahead.created_at<w.created_at
 OR (ahead.created_at=w.created_at AND ahead.user_id<w.user_id))))
 AND EXISTS(SELECT 1 FROM games g WHERE g.id=ahead.game_id AND
 (EXISTS(SELECT 1 FROM event_members m WHERE m.event_id=g.event_id AND m.user_id=ahead.user_id)
 OR EXISTS(SELECT 1 FROM pkr_game_invite_access a WHERE a.game_id=g.id AND a.user_id=ahead.user_id AND a.revoked_at IS NULL)))
 ) ELSE NULL END AS position
FROM game_waitlist w WHERE w.game_id=? AND w.user_id=?
`;
