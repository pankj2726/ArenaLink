# PROVIDERS

## 1. Connection types

| Type | Status | Condition |
|---|---|---|
| API key from the member's own account | Allowed | Account belongs to the member; key stays on the member's device; terms note exists (CG-4) |
| OAuth | Allowed only where the provider documents third-party use for this purpose | Terms note; none approved yet |
| Manual source | Manual only | Used only through copy, paste and browser links. No connect control. |
| Cookie or session header | Excluded for every provider | Rule R1, CG-6 |
| Shared or pooled key or account | Excluded | Rule R5, charter |
| Antigravity OAuth | Excluded | Rule R4 |

## 2. Provider card

Each card in the local UI shows: provider name, connection type, terms note date, number of connections, and for each connection its label, purpose, spend cap (with whether it is enforced), status, and last error. Where the provider's API exposes remaining credits, the card shows them. Where it does not, the card says "not reported by this provider". The card never shows key material.

## 3. Several connections for one provider

Allowed: separate connections with separate labels, purposes and caps, all belonging to the same member.

Not allowed: switching to another connection of the same provider after a rate-limit or credit error. Some providers apply limits to the whole account or platform. Where a provider says extra keys do not add capacity, the card states that.

## 4. Terms note template

Create docs/providers/<provider-id>.md with this structure:

```text
# <Provider name>
Retrieved: YYYY-MM-DD
Sources: <URL of terms>, <URL of API limits docs>, <other URLs>
Connection type: api_key | oauth | manual
Relevant clauses (own words, no quotations longer than fifteen words):
- Use by the account holder through their own device: <allowed or not, clause>
- Third-party access or resale: <clause>
- Rate limits and multiple accounts: <clause>
- Training on inputs: <clause>
Decision: ALLOWED FOR OWN USE | NOT ALLOWED | HOLD (reason)
Reviewed by: <owner or agent> on YYYY-MM-DD
```

## 5. Provider status at the start of v1.1

| Provider | Connection | Status |
|---|---|---|
| OpenRouter (default first provider, D1) | API key | Terms note required in P0-04. Its docs say extra keys or accounts do not change rate limits, and that rate limits are applied globally. Its enterprise terms forbid multiple accounts to get around limits and forbid third-party access. Standard terms must be read before P3. |
| arena.ai (consumer site) | Manual only | Terms note required in P0-04. Automated access is prohibited (Terms section 5(vi)). |
| Arena Gateway API | Not built | Requires Arena's written answer on personal use (D4). |
| Antigravity | Excluded | Terms bar using its OAuth tokens or credentials in third-party software. |
| AgentRouter | On hold | No official terms or API documentation were found. Several "free credit" listings describe resold keys. Do not add until official documentation and terms are reviewed and the owner approves. |
| Second provider | Chosen by the member (D7) | Terms note required before the adapter. |
