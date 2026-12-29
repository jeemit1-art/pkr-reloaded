# Payments workspace redesign
## Scope
Staging-only candidate. One verified settlement-ledger view replaces the Overview / Ledger & Tools split. Existing settlement calculations, saved game records, worker permissions and gameplay are unchanged. No actual funds are transferred.
## Market patterns
Splitwise and Settle Up: visible personal/group balances and settlement history. Poker Now: traceable player ledger and export. Poker Ledger: compact status-bearing transactions. Poker Boss: distinction between recorded obligations and actual receipts. These patterns inform PKR's own design, not copied interfaces.
## Web and native
Outstanding, Confirmations, History and manager-only Reconciliation; personal/club scope, exact record drilldowns, search, direction/status/date filtering, partial/historical evidence warnings, payer and recipient confirmation, verified manager corrections and bulk status updates, private reminders, and links to original games. Native host integrity review/export opens the authorised web workspace.
Legacy ledger links remain supported with role-appropriate routing. No new payments processor or settlement algorithm. Existing gameplay and backend financial logic are out of scope.
## Verification
Isolated synthetic browser navigation, identity/status and native tests; typecheck/build, viewport regressions and native unsigned export. Physical-device and authenticated staging acceptance remain separate release gates. Do not merge or deploy on unverified results. Integration with parallel account and invitation PRs must be reviewed.
