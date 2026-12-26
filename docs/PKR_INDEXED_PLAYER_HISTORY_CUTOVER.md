# Indexed player history cutover
Routine standings no longer require KV.list when PKR_ROOM_MERGES_D1=1. The
flag remains off until the full existing alias inventory is copied. Never
silently treat a missing index as zero aliases. Financial source rows are not
changed.

1. Test staging migration and reviewed Worker code; perform production backup
   and private restore using the protected deployment workflow.
2. Set PKR_ROOM_MERGES_D1 to migrating on the matching Worker; verify /health
   reports migrating; allow prior requests to drain. Merge/undo writes are
   frozen. Reads remain legacy.
3. List all KV keys under room-player-merge:v1: including pagination; read each
   value privately. Validate source key, field types, event ID, uniqueness,
   and max 80 per room. Copy exact values to pkr_room_merges with bound SQL;
   preserve original KV records and audit. Never print or commit player data.
4. Compare the entire sorted SQL copy with a second frozen KV scan, including
   empty rooms. Only after exact verification insert pkr_room_merge_cutover
   (id=1, ready=1, migrated_at=unixepoch()). Set PKR_ROOM_MERGES_D1 to 1.
5. Verify authenticated standings and existing links, merge/undo with fictional
   staging data, and observe no KV.list calls on D1 standings. Monitor D1 and
   other account quotas, including native push scans. Do not revert to stale
   legacy storage after SQL changes without reconciling the stores.
