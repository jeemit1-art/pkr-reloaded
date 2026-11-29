#!/usr/bin/env python3
"""Prepare version-only PKR production Worker release config for notifications.

This does not deploy or change production resources. Always use Wrangler
versions upload with keep-vars, compare bindings, then promote the exact
audited version. Never replace production Worker settings without validation.
"""
from pathlib import Path

root = Path(__file__).resolve().parents[1]
source_file = root / "wrangler.toml"
target = root / "wrangler.notification-production.toml"
source = source_file.read_text(encoding="utf-8")

required = (
    'name = "pkr-reloaded-worker"',
    'database_id = "e21a4823-ef28-496a-9f49-fa3e04dc73bf"',
    'id = "35132989116243c6b9a79f7a8151e328"',
    'PKR_ENV = "production"',
    'FRONTEND_URL = "https://mypkr.app"',
    '[triggers]',
    'crons = ["0 * * * *", "* * * * *"]',
)
for marker in required:
    if marker not in source:
        raise SystemExit("Refusing release: required production config item changed")
for forbidden in (
    "03577857-fc94-49ed-bd1b-5cd658aa0978",
    "pkr-reloaded-worker-staging",
    'PKR_ENV = "staging"',
    "PKR_NOTIFICATION_CENTRE_V1",
):
    if forbidden in source:
        raise SystemExit("Refusing release: staging or conflicting feature configuration")
if source.count("[vars]\n") != 1:
    raise SystemExit("Refusing release: expected exactly one [vars] section")

output = source.replace(
    "[vars]\n",
    '[vars]\nPKR_NOTIFICATION_CENTRE_V1 = "1"\n',
    1,
)
if output.count('PKR_NOTIFICATION_CENTRE_V1 = "1"') != 1:
    raise SystemExit("Refusing release: feature flag insertion failed")
target.write_text(output, encoding="utf-8")
print("PASS guarded production Worker config for version-only upload; live Worker untouched")
