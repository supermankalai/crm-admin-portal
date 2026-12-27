# Deploying to an Ubuntu server

This guide sets up one Ubuntu 24.04 server running everything:
- the web portal and mobile API (Next.js, run by PM2);
- the background jobs (alerts, reminders, push, live-room cleanup);
- PostgreSQL;
- Nginx with a free Let's Encrypt certificate.

The LiveKit video server is separate and stays where it is.

Commands are run on the server over SSH. Lines starting with `sudo` need an admin account. The
others run as the `fitcrm` user created in step 4. Replace `gympilot.aatralx.com` with your domain
throughout.

| What | Where on the server |
|---|---|
| App code (git checkout) | `/srv/fitcrm/app` |
| Settings and secrets | `/srv/fitcrm/app/.env` (never in git) |
| Uploaded files | `/srv/fitcrm/storage` |
| Firebase key (push) | `/srv/fitcrm/secrets/firebase-service-account.json` |
| Backups | `/var/backups/fitcrm` |

The repo files used here are:
- `deploy/ecosystem.config.cjs`: the PM2 processes.
- `deploy/nginx/fitcrm.conf`: the Nginx site.
- `deploy/deploy.sh`: updates and restarts the app.
- `deploy/backup.sh`: daily backups.
- `npm run platform:bootstrap`: creates the first administrator and the plans.

## 0. Before you start

- **The server:** Ubuntu 24.04 with at least 2 CPUs, 4 GB RAM and 40 GB disk. The build needs
  memory; step 1 adds swap for headroom.
- **The cloud firewall** (AWS security group, Azure NSG and so on) allows inbound **22** (SSH),
  **80** and **443**. Nothing else. PostgreSQL and the app are never exposed.
- **DNS:** an **A record** for `gympilot.aatralx.com` points at the server's public IP. Check with
  `nslookup gympilot.aatralx.com` before step 8, or the certificate can't be issued.
- **The code is on GitHub** on the branch you deploy (this guide uses `main`). Merge your
  feature branches into it first.
- **From your PC:** the Firebase service-account key (`firebase/service-account.json`), your
  LiveKit URL, key and secret, and an SMTP account for email (Gmail/Google Workspace, Zoho, SES…).

## 1. Base system and firewall

```bash
sudo apt update && sudo apt -y upgrade
sudo apt -y install git curl build-essential ufw ca-certificates gnupg

# 4 GB of swap, so `npm run build` never runs out of memory.
sudo fallocate -l 4G /swapfile && sudo chmod 600 /swapfile && sudo mkswap /swapfile && sudo swapon /swapfile
echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab

sudo ufw allow OpenSSH
sudo ufw allow 80/tcp
sudo ufw allow 443/tcp
sudo ufw --force enable

sudo timedatectl set-timezone UTC   # the app works in UTC and converts per gym
```

## 2. Node.js 22 and PM2

```bash
curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
sudo apt -y install nodejs
sudo npm install -g pm2
node -v   # v22.x
```

## 3. PostgreSQL 18

```bash
sudo install -d /usr/share/postgresql-common/pgdg
sudo curl -fsSL -o /usr/share/postgresql-common/pgdg/apt.postgresql.org.asc https://www.postgresql.org/media/keys/ACCC4CF8.asc
echo "deb [signed-by=/usr/share/postgresql-common/pgdg/apt.postgresql.org.asc] https://apt.postgresql.org/pub/repos/apt $(lsb_release -cs)-pgdg main" | sudo tee /etc/apt/sources.list.d/pgdg.list
sudo apt update && sudo apt -y install postgresql-18

# A strong password for the owner role (used only for migrations, backups and the bootstrap).
sudo -u postgres psql -c "ALTER USER postgres PASSWORD 'PUT-A-LONG-RANDOM-PASSWORD-HERE';"
sudo -u postgres createdb gym_saas
```

PostgreSQL listens on `localhost` only by default. Keep it that way.

## 4. The app user and the code

```bash
sudo adduser --disabled-password --gecos "" fitcrm
sudo mkdir -p /srv/fitcrm/storage /srv/fitcrm/secrets
sudo chown -R fitcrm:fitcrm /srv/fitcrm
sudo chmod 700 /srv/fitcrm/secrets
sudo -iu fitcrm
```

You're now the `fitcrm` user. The server needs read-only access to the GitHub repo through a
**deploy key**:

```bash
ssh-keygen -t ed25519 -C "fitcrm server" -f ~/.ssh/id_ed25519 -N ""
cat ~/.ssh/id_ed25519.pub
```

On GitHub, open the repository's **Settings → Deploy keys → Add deploy key**, paste the line,
and leave "Allow write access" off. Then:

```bash
git clone git@github.com:supermankalai/crm-admin-portal.git /srv/fitcrm/app
cd /srv/fitcrm/app
git checkout main
npm ci --include=dev
```

## 5. Settings (`.env`)

Generate fresh secrets on the server. They must not be the ones from your PC:

```bash
npm run keys:generate
```

Then create `/srv/fitcrm/app/.env` with `nano .env`. The `CHANGE_ME` values come from the
`keys:generate` output and from step 3:

```ini
NODE_ENV=production
APP_URL=https://gympilot.aatralx.com
# Gym pages at <gym>.aatralx.com (see "Gym subdomains"); leave out to keep /g/<gym>/ paths.
NEXT_PUBLIC_GYM_DOMAIN=aatralx.com

MIGRATION_DATABASE_URL=postgresql://postgres:POSTGRES_PASSWORD_FROM_STEP_3@localhost:5432/gym_saas?schema=gym-admin-portal
DATABASE_URL=postgresql://gym_app:APP_DB_PASSWORD@localhost:5432/gym_saas?schema=gym-admin-portal
DATABASE_SCHEMA=gym-admin-portal
APP_DB_PASSWORD=CHANGE_ME            # from keys:generate (the same value as in DATABASE_URL)

AUTH_SECRET=CHANGE_ME
AUTH_TRUST_HOST=true
ENCRYPTION_KEYS=1:CHANGE_ME
ENCRYPTION_ACTIVE_KEY_VERSION=1
BLIND_INDEX_KEY=CHANGE_ME
BLIND_INDEX_KEY_VERSION=1
MOBILE_SECRET=CHANGE_ME

# One proxy (nginx) in front of the app.
TRUSTED_PROXY_HOPS=1
STORAGE_DIR=/srv/fitcrm/storage
LOG_LEVEL=info

# Email: sign-up confirmations, welcome mails, alerts to the platform team.
EMAIL_PROVIDER=smtp
EMAIL_FROM=GymPilot <no-reply@aatralx.com>
SMTP_HOST=smtp.example.com
SMTP_PORT=587
SMTP_USER=CHANGE_ME
SMTP_PASSWORD=CHANGE_ME
# Where new trial requests and demo requests (Book a demo) are announced. Unset = no team email.
# TRIAL_REQUEST_NOTIFY_EMAIL=you@aatralx.com

# SMS for member app invites and one-time codes (dev-outbox = not sent). Twilio when ready:
SMS_PROVIDER=dev-outbox
# SMS_PROVIDER=twilio
# TWILIO_ACCOUNT_SID=AC...
# TWILIO_AUTH_TOKEN=...
# TWILIO_FROM=+1...

# Push alerts to the mobile app.
PUSH_PROVIDER=live
FIREBASE_SERVICE_ACCOUNT_FILE=/srv/fitcrm/secrets/firebase-service-account.json

# Live sessions (LiveKit).
LIVEKIT_URL=wss://YOUR-LIVEKIT-HOST
LIVEKIT_API_KEY=CHANGE_ME
LIVEKIT_API_SECRET=CHANGE_ME
```

Lock the file down, and copy the Firebase key over **from your PC**:

```bash
chmod 600 .env
# On your PC (PowerShell), not on the server:
#   scp firebase\service-account.json fitcrm@SERVER_IP:/srv/fitcrm/secrets/firebase-service-account.json
```

> **Save these somewhere safe now, such as a password manager:** `ENCRYPTION_KEYS`,
> `BLIND_INDEX_KEY`, `AUTH_SECRET`, `MOBILE_SECRET` and both database passwords. Without the
> encryption keys, members' personal data in the database and in backups can't be read.

## 6. Database: roles, tables, first administrator

```bash
npm run db:setup-roles    # creates the restricted gym_app role the app connects as
npm run db:migrate        # creates the tables, row-level security, functions and grants
npm run platform:bootstrap -- --email you@aatralx.com --name "Your Name"
```

The bootstrap adds the Starter, Growth and Pro plans and creates your platform administrator
account, asking for its password. **Don't run `npm run db:seed` on the server**: it deletes
everything and loads demo data.

## 7. Start the app

```bash
./deploy/deploy.sh main
```

This installs packages, applies migrations, builds and starts two PM2 processes, `fitcrm-web`
and `fitcrm-jobs`. It ends with "✔ Deployed …". Then make PM2 start on boot:

```bash
pm2 startup systemd -u fitcrm --hp /home/fitcrm
# PM2 prints a command starting with "sudo env PATH=…": run it from an admin account (type exit
# to get back to it, then sudo -iu fitcrm again).
pm2 save
```

Useful commands: `pm2 status`, `pm2 logs fitcrm-web`, `pm2 logs fitcrm-jobs`, `pm2 restart all`.

## 8. Nginx and HTTPS

From your admin account (`exit` the fitcrm shell first):

```bash
sudo apt -y install nginx certbot
sudo rm -f /etc/nginx/sites-enabled/default

# The certificate, by webroot: Nginx keeps running, so other sites on the server stay up.
# A temporary port-80 site answers Let's Encrypt's check.
sudo mkdir -p /var/www/letsencrypt
printf 'server {\n listen 80;\n server_name gympilot.aatralx.com;\n location ^~ /.well-known/acme-challenge/ { root /var/www/letsencrypt; }\n}\n' | sudo tee /etc/nginx/sites-enabled/fitcrm-acme >/dev/null
sudo nginx -t && sudo systemctl reload nginx
sudo certbot certonly --webroot -w /var/www/letsencrypt -d gympilot.aatralx.com --agree-tos -m you@aatralx.com -n
sudo rm /etc/nginx/sites-enabled/fitcrm-acme

sudo sed "s/gym.example.com/gympilot.aatralx.com/g" /srv/fitcrm/app/deploy/nginx/fitcrm.conf | sudo tee /etc/nginx/sites-available/fitcrm >/dev/null
sudo ln -sf /etc/nginx/sites-available/fitcrm /etc/nginx/sites-enabled/fitcrm
sudo nginx -t && sudo systemctl reload nginx
```

The certificate renews itself through the same webroot (the site config keeps the
`/.well-known/acme-challenge/` location), without stopping Nginx. To test the
renewal: `sudo certbot renew --dry-run`.

## 9. Check it works

1. Open **https://gympilot.aatralx.com/login** and sign in with the administrator from step 6.
2. In **Admin → Plans**, review prices, limits and features, including **Live video sessions**.
3. Gyms sign up at **https://gympilot.aatralx.com/signup**. You approve them in **Admin → Trial requests**,
   and their owner then sets a password.
4. On the server, as `fitcrm`, in `/srv/fitcrm/app`, run `npm run live:check`. It should
   report the key accepted, the test room working and the webhook URL rejecting unsigned calls.
5. On the **LiveKit server**, set the webhook to `https://gympilot.aatralx.com/api/livekit/webhook`, using
   the same API key. Set up TURN as described in docs/LIVE_SESSIONS.md.
6. `pm2 logs fitcrm-jobs --lines 20` should show a `jobs:run` line every minute.

## 10. Backups

From your admin account:

```bash
sudo chmod +x /srv/fitcrm/app/deploy/backup.sh
sudo /srv/fitcrm/app/deploy/backup.sh          # once by hand: it should print "backup ok"
sudo crontab -e
# add this line: every night at 02:15 UTC, keeping 30 days
15 2 * * * /srv/fitcrm/app/deploy/backup.sh >> /var/log/fitcrm-backup.log 2>&1
```

The backups sit on the same server, so also copy `/var/backups/fitcrm` somewhere else
regularly: object storage, another provider, or your PC. Test a restore now and then (README §8).

## 11. Updating to a new version

Push or merge to `main` on GitHub, then on the server:

```bash
sudo -iu fitcrm
cd /srv/fitcrm/app && ./deploy/deploy.sh main
```

The new version is built while the old one keeps serving. The switch-over takes a few seconds.
Database migrations run on every deploy, and only ever add things. If a deploy fails partway,
the previous version keeps running; fix the problem and deploy again.

## 12. The mobile app

The app's builds must point at the server. In `mobile/.env.production` (and
`mobile/.env.staging` if you use one), set:

```ini
EXPO_PUBLIC_API_URL=https://gympilot.aatralx.com
```

Then make new builds with EAS (`npx eas-cli build --profile production`). See mobile/README.md.

## Attendance devices (eSSL / ZKTeco)

When the biometric attendance feature is deployed, set each device's **Cloud/ADMS server** to
`gympilot.aatralx.com`, port **80**. Nginx passes `/iclock/*` over plain HTTP, because most device
firmware can't use HTTPS. Everything else is redirected to HTTPS.

## Gym subdomains (`<gym>.aatralx.com`)

Each gym is served from its own address, e.g. `https://runandfit.aatralx.com/marketing`, while
`gympilot.aatralx.com` keeps login, signup, admin, the legal pages, `/api` and `/iclock`. Old
`/g/<gym>/…` links redirect to the gym's address. Design:
`docs/superpowers/specs/2026-12-20-gym-subdomains-design.md`.

1. **DNS.** A wildcard record `*` → the server's IP. A wildcard certificate needs a DNS challenge,
   so the domain's DNS must be at a provider certbot can drive (aatralx.com uses Cloudflare, all
   records "DNS only").
2. **Certificate.** Put a Cloudflare API token (template *Edit zone DNS*, this zone only) in
   `/root/.secrets/cloudflare.ini` as `dns_cloudflare_api_token = …`, `chmod 600`, then:
   ```bash
   sudo apt -y install python3-certbot-dns-cloudflare
   sudo certbot certonly --dns-cloudflare --dns-cloudflare-credentials /root/.secrets/cloudflare.ini \
     --cert-name gym-wildcard -d "*.aatralx.com" -d aatralx.com --agree-tos -n
   printf '#!/bin/sh\nnginx -t -q && systemctl reload nginx\n' | sudo tee /etc/letsencrypt/renewal-hooks/deploy/reload-nginx.sh
   sudo chmod 755 /etc/letsencrypt/renewal-hooks/deploy/reload-nginx.sh
   ```
3. **Nginx.** Install `deploy/nginx/fitcrm.conf` with both replacements (see its first lines); it
   adds a `*.aatralx.com` block. The company site's exact names keep their own block.
4. **Settings.** Add `NEXT_PUBLIC_GYM_DOMAIN=aatralx.com` to `.env`, then deploy: the value is
   built into the pages, so a restart alone is not enough. Everyone signs in again once, because
   the sign-in cookie now covers `.aatralx.com`.
5. **Meta.** In the Meta app's *App settings → Basic → App domains*, use `aatralx.com`.

## Meta lead ads (marketing part 2)

Only when you want gyms to connect Facebook and Instagram. Steps to get the Meta app approved:
https://claude.ai/artifact/VS42JP9yGZF1tMeeQobcFS.

1. Add to `.env` (the app secret goes **only** here, never in chat, email or git):

   ```ini
   META_APP_ID=<from the Meta app dashboard>
   META_APP_SECRET=<App settings → Basic → App secret>
   META_LOGIN_CONFIG_ID=<Facebook Login for Business → Configurations>
   META_WEBHOOK_VERIFY_TOKEN=<any random string of 16+ characters, e.g. openssl rand -hex 24>
   ```

2. In the Meta app dashboard, use these URLs (replace the host with yours):
   - Valid OAuth redirect URI: `https://gympilot.aatralx.com/api/meta/callback`
   - Webhooks → Page → `leadgen`: callback `https://gympilot.aatralx.com/api/meta/webhook`, verify token = `META_WEBHOOK_VERIFY_TOKEN`
   - Privacy policy `https://gympilot.aatralx.com/privacy`, terms `https://gympilot.aatralx.com/terms`
   - Data deletion callback `https://gympilot.aatralx.com/api/meta/data-deletion`
3. `pm2 restart all --update-env`. The jobs worker (`fitcrm-jobs`) does the polling, sending and spend sync; its
   log line includes a `meta` object with counts.

## WhatsApp messages (marketing part 3)

Needs the Meta lead-ads settings above.

1. Add to `.env`: `META_WA_CONFIG_ID=<Facebook Login for Business → Configurations → "GymPilot WhatsApp connect">`.
2. In the Meta app dashboard:
   - *Facebook Login for Business → Settings*: add `gympilot.aatralx.com` to **Allowed domains for the JavaScript SDK**, and turn on *Login with the JavaScript SDK*.
   - *WhatsApp → Configuration → Webhook*: callback `https://gympilot.aatralx.com/api/whatsapp/webhook`, verify token = `META_WEBHOOK_VERIFY_TOKEN`. Subscribe to the fields `messages`, `message_template_status_update`, `template_category_update`, `account_update`, `phone_number_quality_update` and `phone_number_name_update`.
3. `pm2 restart all --update-env`. The jobs worker sends the messages; its log line includes a `whatsapp` object with counts.

Real gyms can connect only after Meta's App Review (both WhatsApp permissions), business verification and Tech Provider access. Until then only people with a role on the Meta app can connect.

## When something goes wrong

| Symptom | Look at |
|---|---|
| The site shows 502 Bad Gateway | `pm2 status` (is `fitcrm-web` online?) and `pm2 logs fitcrm-web --lines 100` |
| "Invalid environment configuration" in the logs | The named `.env` setting. Values are never printed, only names. Fix it, then run `pm2 restart all --update-env`. |
| Sign-in works but sessions drop, or links say http | `APP_URL` must be `https://…`; `AUTH_TRUST_HOST=true` |
| Rate limits hit everyone at once | `TRUSTED_PROXY_HOPS=1`, and Nginx must send `X-Forwarded-For` (it does with the provided config) |
| No push alerts | `pm2 logs fitcrm-jobs`, the Firebase key path and file permissions (`chmod 600`, owner `fitcrm`) |
| Video calls don't connect on mobile data | TURN on the LiveKit server (docs/LIVE_SESSIONS.md) |
| Nginx won't reload | `sudo nginx -t` names the line |
