# Jobs for Women | AWS Linux handoff

Use a dedicated directory on the existing Docker host. This is a source release. Docker builds the app on the host. Never replace an existing production database or secrets with a fresh installation.

## Before first deployment

- Use Linux Docker Engine with Compose v2.24+, Bash, OpenSSL, curl and sudo. Check CPU compatibility with MongoDB 8, free disk and memory for MongoDB and the build. Allow outbound image pulls, npm, and SMTP port 587.
- Confirm both domains route to Traefik. Check websecure, letsencrypt and the HTTP redirect. Identify the exact Docker network shared with Traefik using docker network ls and docker inspect on the proxy. TRUST_PROXY=1 assumes a single trusted proxy hop. Keep untrusted containers off this network.
- Confirm Amazon SES production access and sender verification in ap-south-1. Use regional SMTP credentials. Verify support@jobsforwomen.info receives replies separately. Domain verification alone does not create a mailbox.
- Keep persistent encrypted storage for Docker volumes and /srv/jobsforwomen/resumes. The script creates a missing resume directory for UID/GID 1000. Adjust for user namespace mapping if needed. Never publish it via Traefik.
- A fresh installation starts empty. No laptop accounts, database records or resumes are included.

## Run from the unpacked project root

    bash deployment/setup.sh
    bash deployment/deploy.sh

Setup prompts for network, SMTP username and password. Preserve .env and .env.production with permissions 600. Do not rerun setup for updates. Never share their contents or full docker compose config output. The deploy script checks Compose, builds the image, waits for healthy services, checks a database transaction and contacts the public readiness URL. If readiness fails, services may still be running.

MongoDB uses the official mongo:8.0 image, private network and volume jfw_database_data. The health check initializes rs0 once and creates the jfw readWrite user for jobsforwomen. A single member supports transactions without failover. No external MongoDB URI is required.

## First administrator

In a trusted Bash terminal, set the administrator email and enter a strong unique password.

    read -rp 'Admin email: ' ADMIN_EMAIL
    read -rsp 'Admin password: ' ADMIN_PASSWORD; echo
    export ADMIN_EMAIL ADMIN_PASSWORD
    docker compose run --rm --no-deps -e ADMIN_EMAIL -e ADMIN_PASSWORD jobsforwomen node dist-api/backend/server/seed.js
    unset ADMIN_EMAIL ADMIN_PASSWORD

## Redirect www before login

The four redirect labels in `docker-compose.yml` apply only to the www router. Traefik redirects browsers to `https://jobsforwomen.info` before login and preserves the path and query string. Keep HTTPS certificates valid for both domains. Compose passes the escaped capture reference `$${2}` to Traefik as `${2}`.

On an existing server with local Compose edits, merge only the four labels containing `jobsforwomen-redirect` under the application service. Preserve the server's environment file, resume mount and networks. Confirm that Traefik can reach the recreated container through a shared network. For this label-only update, run these commands from the deployed project directory.

    docker compose config -q && docker compose up -d --no-deps --no-build --force-recreate --wait jobsforwomen
    curl -sS -IL --max-redirs 3 'https://www.jobsforwomen.info/login?next=%2Fapp%2Fprofile'
    curl -sS -I https://jobsforwomen.info/login

Expect a 301 to `https://jobsforwomen.info/login?next=%2Fapp%2Fprofile` followed by a 200. Direct visits to the main login page should return 200. Reload any previously opened www tabs before signing in.

## Acceptance checks

    docker compose ps
    docker compose logs --tail=50 mongo jobsforwomen
    curl -I https://www.jobsforwomen.info/
    curl -fsS https://jobsforwomen.info/api/v1/ready

Check that Traefik uses the shared network and excludes unlabeled services by default. With approval, send one test to a controlled address using the following command after replacing the example recipient.

    docker compose exec -e SMTP_TEST_TO=recipient@example.com jobsforwomen node dist-api/backend/server/test-email.js

Check delivery, OTP, login and administrator access. Upload a valid resume and confirm an invalid PDF is rejected. On staging, recreate the app and confirm private download and database persistence. PDF validation does not detect malware. Treat every uploaded resume as untrusted.

## Updates, backups and rollback

Back up both secret files securely, MongoDB and resume files together with writes paused. Keep encrypted backups outside the instance and test a restore. Monitor disk space and available RAM. Do not run docker compose down -v. Changing generated passwords in .env alone does not rotate existing users.

Keep the last release. Update source in the same project directory preserving both hidden configuration files. Run bash deployment/deploy.sh. If the previous application is compatible with current data and configuration, run bash deployment/rollback.sh to reuse the last running image. This does not revert database changes, proxy changes or files. The first installation has no previous image.

