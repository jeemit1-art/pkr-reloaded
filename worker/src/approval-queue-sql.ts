// Exact active pending claims; do not derive the queue from the truncated
// activity register or recent invitation list. One consistent D1 SELECT.
export const UNIFIED_PENDING_SQL=`WITH active_invites AS (
 SELECT i.* FROM pkr_invitations i JOIN events e ON e.id=i.event_id
 WHERE i.event_id=? AND e.status='active' AND i.revoked_at IS NULL AND i.expires_at>?
 AND (i.game_id IS NULL OR EXISTS(SELECT 1 FROM games g WHERE g.id=i.game_id AND g.event_id=i.event_id AND g.status IN ('scheduled','lobby')))
 AND (SELECT count(*) FROM pkr_invitation_claims c WHERE c.invitation_id=i.id AND c.status='accepted')<i.max_uses
)
SELECT 'account' AS source,c.user_id AS request_id,i.id AS invitation_id,c.user_id AS account_id,NULL AS contact_id,
 i.event_id,u.name AS name,i.recipient_name AS expected_member,NULL AS phone,i.scope,i.game_id,i.role,
 c.created_at AS requested_at,0 AS recovery,0 AS rejoin,i.expires_at,'pending' AS state
 FROM active_invites i JOIN pkr_invitation_claims c ON c.invitation_id=i.id JOIN users u ON u.id=c.user_id
 WHERE c.status='pending'
 UNION ALL
SELECT 'phone' AS source,p.invitation_id AS request_id,i.id AS invitation_id,p.account_id,NULL AS contact_id,
 i.event_id,p.requested_name,i.recipient_name,NULL,i.scope,i.game_id,i.role,
 p.created_at,p.recovery,0,i.expires_at,'pending'
 FROM active_invites i JOIN pkr_invitation_phone_claims p ON p.invitation_id=i.id
 WHERE p.status='pending'
 ORDER BY requested_at,invitation_id,request_id LIMIT 2001`;
// If this operational limit is exceeded, the caller reports unavailable,
// not a smaller total or an apparently empty queue.
export const APPROVAL_LIMIT=2000;
