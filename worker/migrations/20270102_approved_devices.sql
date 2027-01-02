-- Additive device-renewal registry. Do not enable PKR_APPROVED_DEVICES_V1
-- until this schema, protected rollout and all-device access-token fencing
-- have been separately reviewed. Existing KV credentials are not migrated.
CREATE TABLE IF NOT EXISTS pkr_approved_devices (
 id TEXT PRIMARY KEY NOT NULL,
 user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 credential_hash TEXT NOT NULL UNIQUE CHECK(length(credential_hash)=64),
 created_at INTEGER NOT NULL CHECK(created_at>0),
 renewed_at INTEGER NOT NULL CHECK(renewed_at>=created_at),
 expires_at INTEGER NOT NULL CHECK(expires_at>renewed_at),
 revoked_at INTEGER CHECK(revoked_at IS NULL OR revoked_at>=created_at),
 revision INTEGER NOT NULL DEFAULT 1 CHECK(revision>=1)
);
CREATE INDEX IF NOT EXISTS idx_pkr_approved_devices_owner
 ON pkr_approved_devices(user_id,revoked_at,expires_at,id);
