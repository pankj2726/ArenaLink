# SETUP: environment from zero

Nothing is installed when you start. Follow this file in order. If a step fails, stop, write docs/gates/BLOCKED.md with the exact command and output, and do not improvise a workaround that changes the plan.

## 1. Choose your environment

- Environment A (recommended for building): a Windows PC for development, with Termux on the phone as the runtime to test on.
- Environment B (phone only): Termux on Android for everything. Android Studio work (P8-04) is skipped in this case.

Check where you are. In Termux, `echo $PREFIX` prints a path containing com.termux. On Windows, PowerShell `$env:OS` prints Windows_NT.

## 2. Termux setup (Android phone)

1. Install Termux from F-Droid. Do not use the Google Play build, which is out of date.
2. Install Termux:API from F-Droid. It provides termux-wake-lock, which keeps the server running.
3. Open Termux and run:

```bash
pkg update -y && pkg upgrade -y
pkg install -y python git rust clang libffi openssl termux-api
python --version
```

The version must be 3.12 or newer. If it is older, stop and write docs/gates/BLOCKED.md.

4. Put the starter kit in a folder, for example `~/arenalink-free`, then:

```bash
cd ~/arenalink-free
git init -b main
python -m venv --system-site-packages .venv
. .venv/bin/activate
python -m pip install --upgrade pip
python -m pip install -e ".[dev]"
```

5. If a package fails to build, run `pkg search <package>` and look for a Termux package, for example python-cryptography or python-pydantic. Install it with pkg, then run the pip command again with the venv still active. Record the choice in docs/DECISIONS.md. Do not install build tools beyond those listed in step 2 without writing it down first.

6. Start the server for a test:

```bash
termux-wake-lock
python -m arenalink serve --port 8080
```

In a second Termux session, run `curl http://127.0.0.1:8080/health`. Expect {"status":"ok"}.

## 3. Windows setup (PC)

1. Install Python 3.12 from python.org. Tick "Add python.exe to PATH".
2. Install Git for Windows.
3. Install the Node.js LTS release. It is needed only for the Firebase rules tests and deployment.
4. Open PowerShell in the starter kit folder and run:

```powershell
py -3.12 --version
py -3.12 -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install --upgrade pip
python -m pip install -e ".[dev]"
npm install -g firebase-tools
git init -b main
```

If activation is blocked by the execution policy, stop and ask the owner before changing it.

## 4. Record what you installed

Run these from the activated venv and save the output:

```bash
python --version > docs/env/<platform>.txt
python -m pip freeze >> docs/env/<platform>.txt
```

Use termux or windows for <platform>. Commit the file.

## 5. Firebase project (owner steps)

The owner does these steps, not the agent. The agent records the results.

1. Open console.firebase.google.com and create a project. Note the project ID in docs/DECISIONS.md as D12.
2. Under Build, Authentication, Sign-in method, enable Email/Password.
3. Under Build, Firestore Database, create a database in Native mode. Choose the region carefully, because it cannot be changed later.
4. Under Build, Hosting, click Get started.
5. Under Project settings, General, add a web app. Copy the Web API key into .env as FIREBASE_WEB_API_KEY. Never commit .env.
6. Under Authentication, Users, add one account per member. Each member chooses and changes their password. Send credentials privately.
7. In Firestore, create the document groups/friends/members/<uid> for each member, where uid is shown in Authentication, Users. Give it one field, display_name, a string.
8. From the starter kit folder, the owner runs:

```bash
firebase login
firebase use --add
firebase deploy --only firestore:rules
```

## 6. Emulator for rules tests

Run the Firestore and Auth emulators, and the rules tests against them:

```bash
firebase emulators:exec --only firestore,auth "npm test --prefix firebase/tests"
```

The emulator ports are set in firebase.json: Firestore on 8181 and Auth on 9099. Port 8080 is left for the gateway.

## 7. Daily commands

- Run all checks: `python scripts/check.py`
- Run the compliance checks only: `python scripts/check_compliance.py`
- Run tests only: `python -m pytest -q`
- Lint only: `python -m ruff check src tests scripts`

## 8. Common problems

- ModuleNotFoundError for arenalink: the venv is not active, or `pip install -e ".[dev]"` did not run.
- The server exits with a host error: the host must be 127.0.0.1 (rule R6). Do not change this.
- Port 8080 in use: stop the other process, or run `python -m arenalink serve --port 8090` for testing.
- Firebase emulator port in use: stop the other emulator, then retry.
