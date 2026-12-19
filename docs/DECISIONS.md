# DECISIONS

Only the owner changes a status. Agents may add dated notes and new entries marked PROPOSED.

| ID | Decision | Status | Default that applies until the owner changes it | Blocking for |
|---|---|---|---|---|
| D1 | First provider | Default applies | OpenRouter, API key, the member's own account | P3 |
| D2 | Key storage | Settled | Keys stay in the vault on each member's device | none |
| D3 | Battle code | Settled | Built in this repository. No code is reused from other projects. | none |
| D4 | Arena API adapter | Settled | Not built in v1.x | none |
| D5 | Remote access | Changed | Not needed. Local only. | none |
| D6 | Licence | Default applies | MIT | P0-01 |
| D7 | Second provider | Owner chooses | None until chosen | P6 |
| D12 | Firebase project | Owner action | New project, separate from other apps. Project ID recorded here by the owner. | P9 |
| D13 | Charter | Owner action | Members sign the charter in docs/GROUP_FIREBASE.md section 1 before sync | P9 launch |
| D14 | Summary retention | Default applies | 90 days | P9 |
| D15 | Dashboard format | Default applies | Static page on Firebase Hosting | P9 |
| D16 | Free-tier quotas | Owner check | Verify Auth, Firestore and Hosting quotas for ten members before launch | P9 launch |

Settled means the owner has decided it. A default applies until the owner changes it, so the agent may proceed with it.
