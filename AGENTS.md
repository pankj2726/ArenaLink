# AGENTS.md

Read this file completely before doing anything. A fresh agent with no environment set up starts here, then follows docs/PLAN.md in order. If this file and any other file disagree, this file wins.

## 1. What you are building

ArenaLink Free is a personal model gateway. Each member of a small friend group (at most ten people) runs one gateway on their own device, either Android with Termux or a Windows PC. The gateway:

- keeps the member's provider API keys in an encrypted local vault;
- routes requests from the member's apps to the member's own provider accounts;
- offers a local web UI with a prompt library, manual imports and manual blind comparisons;
- optionally sends daily usage counts (never prompts, responses or keys) to a shared Firebase dashboard for the group.

Read docs/ARCHITECTURE.md next, then docs/PLAN.md.

## 2. Hard rules

Violating any rule below fails the task. If a task seems to require a violation, do not implement it. Write docs/gates/BLOCKED.md describing the conflict, stop that task, and continue with tasks that do not depend on it.

- R1. No cookie or session-header connections of any kind. Do not build Cookie headers, read browser cookies, store session cookies, or add cookie fields to any schema, form or API.
- R2. Arena is manual only. The URL https://arena.ai/ may appear only inside src/arenalink/arena/ and android/app/src/main/java/org/arenalink/arena/. No code may make a network request to any Arena host.
- R3. No browser automation and no clipboard capture. Do not import or use playwright, selenium, puppeteer, pyautogui or pyperclip. Do not read the clipboard.
- R4. No Antigravity credentials. Never use, store or accept Antigravity OAuth tokens.
- R5. No sharing, pooling or rotation. A key or account belongs to one member. The router never switches to another connection of the same provider after a rate-limit or credit error (CG-7).
- R6. Localhost only. The gateway binds to 127.0.0.1 and refuses any other host value. Do not add port forwarding, tunnels or public listeners.
- R7. Secrets stay in the vault. Provider keys, refresh tokens and passphrases never appear in logs, error messages, git history, the dashboard, or any file other than the encrypted vault.
- R8. Summaries are minimal. Only the fields in docs/GROUP_FIREBASE.md section 3 may leave the device. Prompts, responses, keys and connection labels never leave the device.
- R9. Terms first. Do not write a provider adapter until docs/providers/<provider-id>.md exists with a retrieval date and a decision (CG-4).
- R10. Decisions belong to the owner. See docs/DECISIONS.md. Do not change a decision or its status yourself.

## 3. How to work

1. Pick the first unfinished task in docs/PLAN.md whose phase is open. Do not skip ahead.
2. Create a branch named feature/<task-id>-<short-slug>.
3. Write or update the tests the task names, before the implementation.
4. Implement the smallest change that passes them. Keep diffs under about 300 lines. Do not rewrite whole files unless the task says so.
5. Run `python scripts/check.py`. It must pass before you commit.
6. Update the docs the task names, and add one line to CHANGELOG.md.
7. Commit with a conventional message, for example `feat(vault): add scrypt key derivation (P2-02)`.
8. Report the task using section 5.

Do not start a phase until the previous gate file exists in docs/gates/.

## 4. Setup

Follow docs/SETUP.md. Choose the environment in its section 1. Install only what SETUP lists, or what a task names. Record installed versions as described in SETUP section 4.

## 5. Report format

At the end of each task, report:

- task ID and branch name;
- files created or changed;
- commands run, with pass or fail and counts;
- the output of `python scripts/check_compliance.py`;
- any deviation from the plan, and why;
- anything you could not verify.

## 6. Things you must not do

- Do not rewrite docs written by the owner. You may tick checklist items and add dated notes.
- Do not commit .env, the data/ folder, databases, or vault files.
- Do not add dependencies that the task or SETUP does not list.
- Do not disable or weaken a check in scripts/ or tests/ to make a build pass.
