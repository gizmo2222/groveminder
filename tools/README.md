# Tools

Scripts for working on and deploying GroveMinder. Run them from the repo root in Windows PowerShell 5.1.

- `setup.ps1`: read-only checklist for a new theme repo (README steps 1-8); `-DeployRules` publishes the Firestore rules. Example: `.\tools\setup.ps1 -Theme ..\my-site -DeployRules -WhatIf`
- `preview.ps1`: serves a temporary copy of the demo, a theme or this folder's own config at `http://localhost:8080/`. Example: `.\tools\preview.ps1 -Theme ..\my-site`
- `csp-hashes.mjs`: rewrites (or with `--check` verifies) the sha256 CSP hash list in `index.html` and `admin.html`. Example: `node tools/csp-hashes.mjs`
- `deploy.sh`: SFTP upload used by the deploy workflows (env-driven, run by GitHub Actions, not by hand). Example: `bash tools/deploy.sh`
- `tests/mutate.mjs`: mutation runner for `tests/mutations.json` (page ones on scratch copies, rules and PHP in place and restored); `--check` only lists entries whose `find` does not match exactly once (B47). Example: `node tests/mutate.mjs tests/mutations.json --check`
