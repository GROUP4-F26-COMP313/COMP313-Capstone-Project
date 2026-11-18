# Automatic deployment to the existing Lightsail instance

`.github/workflows/deploy-main.yml` validates pull requests and deploys every push to `main`, including merged PRs. The Actions page also offers a manual run on `main`. PR builds never receive deployment credentials or update the server. Deployments are serialized so a newer push cannot interrupt a running release switch.

## Target and required setup

This workflow owns only the existing HolaThere deployment:

- AWS account `985798501475`, region `us-east-1`.
- Lightsail instance `holathere-temp-20261023-b2685e`, static IPv4 `184.193.82.193`.
- Restricted SSH user `holathere-deploy`; app user and PostgreSQL database `holathere`.
- Application `/opt/holathere/app`; services `holathere-api` and `holathere-web`.

The repository Actions secret **`HOLATHERE_DEPLOY_SSH_KEY`** contains a separate Ed25519 deployment key. The existing administrator key is not shared with Actions. Never commit the private key or `.env`. The checked-in `scripts/deploy/known_hosts` contains only the previously trusted public host key; SSH host verification stays enabled. If the instance is replaced, verify and update the host key and target together.

The owner authorized the separate key, which has been generated and saved in the repository secret. Its public-key installation is still pending because SSH is unreachable from the current laptop network. Until that installation is completed, the server will not accept the new key and deployment cannot run.

### One-time server installation

Using the existing administrator connection, copy the reviewed files in `scripts/deploy/` and the new **public** `.pub` key to the owned instance, then run:

```sh
sudo bash /path/to/scripts/deploy/install-key.sh /path/to/github-actions-deploy-ed25519.pub
```

The installer creates the dedicated `holathere-deploy` login, root-owned command helpers and a sudo rule for only `/usr/local/libexec/holathere/deploy-release`. The key has `restrict` and a forced command: it accepts only `check` or `deploy <commit-sha> <archive-sha256>`. Interactive shells, arbitrary commands, SCP/SFTP, PTYs, and forwarding are unavailable. The deployment login cannot edit its authorized key or the root-owned helper. No general sudo or AWS account credentials are granted.

The installed helper receives a source archive on stdin, checks its digest and 64 MiB limit, and runs application-controlled build/migration code as `holathere`, not root. Privileged operations are confined to the fixed HolaThere paths, database backup and two app services. Deployment authority inherently includes application code and its normal environment/database access.

After installation, verify access with `ssh -i <deployment-private-key> holathere-deploy@184.193.82.193 check`; an attempted command such as `uname` must be refused. Changes to the privileged helper require an administrator to rerun the installer; a normal app deployment cannot replace its own command limiter.

No AWS access keys, IAM roles, new cloud resources, firewall changes, or changes to unrelated projects are needed. The existing Caddy, PostgreSQL, and public-tunnel services are retained. The server's production `.env` remains the source of runtime settings; new environment variables still need to be configured on that server when a feature requires them.

## Release process

1. On GitHub's Ubuntu runner, check Bash syntax and deployment tests, install locked dependencies, type-check the backend, run backend tests, and build the production client. Actions are pinned to full commit SHAs.
2. Archive exactly the triggering commit and stream it to the restricted SSH deployment command. The root-owned helper receives it in a private incoming directory, checks its SHA-256 and size, and rejects unexpected paths or an archive containing a root `.env`.
3. On the server, verify the existing app/service layout, take the deployment lock, and unpack into a new directory under `/opt/holathere/releases/`.
4. Preserve the existing environment in `/opt/holathere/shared/.env`, link it into the staged release, and install, test, and build as the app user. The current app keeps running during this work. Development dependencies are included because the API starts TypeScript using `tsx`.
5. Create a private PostgreSQL custom-format backup under `/opt/holathere/backups/`, then run the normal migration runner against the preserved database. The deployment never resets or seeds that database.
6. Stop only the API and web services, retain the previous app under `/opt/holathere/previous-ci-*`, switch the staged app into place, and restart those two services.
7. Require the local authenticated API to return 401 without a login and the web server to return 200. If activation or local health checks fail, restore the previous application directory and restart its services. A successful run records the source SHA, previous release, and backup path in `/opt/holathere/deployment-records/current-ci.json`, then checks public HTTPS from the runner.

The installed Next.js version can stop after displaying an upgrade reminder that explicitly requests a retry. `build-client.sh` permits that specific retry once; compiler failures and failures on the retry fail deployment.

## Operational limits

- Restarting the API resets in-memory queues and active calls. The database and existing environment are preserved.
- Rollback restores application code. It does **not** automatically restore the database, because doing so could discard writes made after the backup. Migrations should remain compatible with the previous app; a destructive migration needs a separate recovery plan.
- Previous/failed releases and database backups are retained for recovery. Monitor the instance's disk and remove only deliberately selected old HolaThere artifacts when no longer needed.
- Public HTTPS is checked after the local release succeeds. A later external networking failure is reported by Actions and does not automatically reverse healthy local services.
- A successful PR validation is not a live deployment test. The first authorized `main` deployment verifies the actual SSH/service integration.

## Test locally

```sh
bash -n scripts/deploy/lightsail.sh scripts/deploy/build-client.sh scripts/deploy/entrypoint.sh scripts/deploy/install-key.sh
python3 -m unittest discover -s scripts/deploy/tests -p 'test_*.py' -v
```

The tests replace the fixed deployment paths with an owned temporary fixture and mock privileged commands. They exercise successful release switching, environment preservation, backup/migration ordering, rollback, invalid input, forced-command restrictions, the read-only access check, and the one-time build reminder retry. They never connect to AWS or modify the real app/database.

On Windows with Git for Windows installed, set `DEPLOY_TEST_BASH` to `C:\Program Files\Git\bin\bash.exe` before running the Python tests.
