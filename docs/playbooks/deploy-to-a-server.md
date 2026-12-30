# Put HyPlug on a server (your agency online)

This puts HyPlug on a rented server so your team opens it in the browser
from anywhere, at your own web address, with the padlock (HTTPS). It takes an
afternoon. Your part is creating accounts; the commands below can be copied
as they are.

What you get:

- **HTTPS:** the certificate is obtained and renewed by itself.
- **Live mode:** the app refuses to start with a practice password, the test
  mail catcher, or an address that is not `https://`.
- **Backups:** every night, kept on the server (14 nights) and copied to
  storage somewhere else.
- **Alerts:** an email when something needs someone (a failed backup, a
  nearly full disk, background work failing), and an outside monitor that
  tells you if the server is down.

## 1. What you need first

| What | Example | Rough cost |
|---|---|---|
| A server: Ubuntu 24.04, 4 CPUs, 12 GB memory, 160 GB disk or more (200,000 CVs take 50–150 GB, and search by meaning about 15 GB more: 60–90 KB a candidate, not in backups). For 20 people on recorded calls at the same time: 8 CPUs, 16 GB | Hetzner, DigitalOcean, Vultr, AWS Lightsail; Singapore or Malaysia region (PDPA) | RM 250–500 / month |
| A web address | `app.youragency.com` | about RM 50 / year |
| Email sending (SMTP) | Google Workspace, Microsoft 365, Amazon SES, Brevo, Mailgun | often included, or RM 0–60 / month |
| Storage for the off-site backups (S3-compatible) | Wasabi, Backblaze B2, DigitalOcean Spaces, AWS S3 | RM 20–60 / month |
| An uptime monitor | UptimeRobot or Better Stack (free plans) | free |

## 2. Point your web address at the server

In your domain's DNS settings, add an **A record**: name `app` (or whatever
you chose), value the server's IP address (from the provider's page). It can
take up to an hour to work. HTTPS cannot start before it does.

## 3. Install Docker and get HyPlug

Sign in to the server (the provider shows how: `ssh root@<server-ip>`), then:

```bash
apt-get update && apt-get install -y git ufw
```

```bash
curl -fsSL https://get.docker.com | sh
```

```bash
ufw allow OpenSSH && ufw allow 80 && ufw allow 443 && ufw --force enable
```

The server's own security updates: installed every day by themselves, with a
restart at 4 in the morning when one needs it (HyPlug starts again on its
own: the API waits for its database, and the web app finds the API wherever
it comes back). The restart time is the server's clock, often UTC: first set it to your
own time zone (Malaysia below):

```bash
timedatectl set-timezone Asia/Kuala_Lumpur
```

```bash
apt-get install -y unattended-upgrades && cat >/etc/apt/apt.conf.d/52hyplug-updates <<'EOF'
APT::Periodic::Update-Package-Lists "1";
APT::Periodic::Unattended-Upgrade "1";
Unattended-Upgrade::Automatic-Reboot "true";
Unattended-Upgrade::Automatic-Reboot-Time "04:00";
EOF
```

Pick a restart time at least two hours away from the nightly backup (Settings
› Backups shows when the last one ran): a restart during a backup fails it.
(To check it works, see "Security fixes" in step 9.)

```bash
git clone https://github.com/<your-account>/hiringplug.git /opt/hiringplug && cd /opt/hiringplug
```

(For a private repository GitHub asks for a password: use a fine-grained
personal access token with read access to this repository only.)

## 4. Your settings: `deploy/.env`

Create the file and fill it in (`nano deploy/.env`). Never commit it or send
it to anyone. Make each secret with `openssl rand -hex 32` (a new one each
time) and each password with `openssl rand -hex 16`.

```ini
# Where people reach the app
HP_DOMAIN=app.youragency.com

# Secrets and passwords (each different; set the database ones before the first start)
HP_AUTH_JWT_SECRET=
HP_FILES_URL_SECRET=
HP_MAIL_KEYS_SECRET=
HP_AI_KEYS_SECRET=
HP_WEBHOOK_KEYS_SECRET=
HP_DB_ADMIN_PASSWORD=
HP_DB_API_PASSWORD=
HP_DB_AI_PASSWORD=

# Email from the app (your provider's SMTP settings; port 587 = starttls, 465 = tls)
HP_SMTP_HOST=smtp.yourprovider.com:587
HP_SMTP_USERNAME=
HP_SMTP_PASSWORD=
HP_SMTP_FROM=no-reply@youragency.com
HP_SMTP_TLS=starttls

# Who is emailed when the server needs someone (several: separate with commas)
HP_ALERT_EMAIL=you@youragency.com

# Off-site backups: your bucket and a key that may write to it only
HP_OFFSITE_S3_BUCKET=youragency-hiringplug-backups
HP_OFFSITE_S3_ENDPOINT=s3.ap-southeast-1.wasabisys.com
HP_OFFSITE_S3_REGION=ap-southeast-1
HP_OFFSITE_S3_ACCESS_KEY=
HP_OFFSITE_S3_SECRET_KEY=
HP_OFFSITE_PASSWORD=

# Filled in at step 6
HP_BACKUP_TENANT=
```

Notes:

- **Database passwords:** all three are required: without one, the server
  does not start (an update stops before restarting anything, and says
  which). The admin password is fixed when the database is first created.
  A server first started without `HP_DB_ADMIN_PASSWORD` has the laptop's
  admin password, `postgres`: change it inside the database first, then put
  the same in `deploy/.env`:
  `docker compose -f deploy/docker-compose.yml exec postgres psql -U postgres -c "ALTER USER postgres PASSWORD '<new>'"`.
  The other two are set by HyPlug itself at every start.
- **Email:** ask your provider for its SMTP settings. Also add the SPF and
  DKIM records it gives you to your domain's DNS, or emails land in spam.
- **Off-site storage:** make a private bucket in the provider's region
  nearest you, and a key limited to that bucket. For AWS itself, leave
  `HP_OFFSITE_S3_ENDPOINT` empty.
  - **Encrypted:** with `HP_OFFSITE_PASSWORD` (`openssl rand -hex 16`) each
    copy is encrypted on this server before it leaves, names included, so
    the storage company or a leaked key sees nothing. Keep the password in
    your password manager too: without it no backup comes back. Copies go to
    an `encrypted` folder; the unencrypted ones made before are deleted once
    as many encrypted ones are kept (`HP_BACKUP_KEEP`).
  - **Cannot be erased:** turn on **Object Lock** when you make the bucket
    (Wasabi, AWS, Backblaze B2 and most others offer it; it can only be
    chosen when the bucket is made), in compliance mode with a default
    retention of 30 days, and a lifecycle rule that removes old versions
    after 31 days. Then nobody, not this server's key, not someone who broke
    into the server, not even you, can delete or overwrite a copy for 30
    days: HyPlug's own clean-up of old backups only hides them, and they can
    be brought back.
- **AI (optional):** see `HP_AI_PROVIDER` in `.env.example`.
- **Dictation (speech to text):** the AI worker's image carries a Whisper
  speech model, read on this server (no audio leaves it). The default,
  `HP_AI_DICTATION_MODEL=turbo`, makes the image about 2.5 GB larger (the
  model for both speech engines; whisper.cpp's with 8-bit weights, read 1.5
  times as fast as 5-bit on a processor with AVX-512) and uses
  about 2 GB of memory while people dictate (freed after
  `HP_AI_DICTATION_IDLE_MINUTES`, a day, without use).
  With it come the fast readers (1.261.0: NVIDIA's Parakeet for English, and
  small models for Malay and, since 1.294.0, Chinese): 0.9 GB more in the
  image, and about 1.5 GB of memory (more while they read, below). Nothing is to
  be set or installed: an update brings it. An update that changes the worker's packages
  downloads all its models again (about 3 GB, while the app goes on serving),
  and waits a few minutes when the site they come from is busy or the
  connection breaks. `HP_AI_DICTATION_PARAKEET=off` in
  `deploy/.env` leaves it off (Whisper then reads everything, more slowly).
  Recordings are read in a container of its own, `speech` (1.290.0): three
  at the same time for every four CPUs, with up to 3.3 GB of memory when six
  are read at once, before everything else for the processor. All of HyPlug
  then uses about 8 GB at rest, and 10 GB with many calls at once or for a
  moment in an update: a server needs 12 GB. On one with less put `HP_AI_DICTATION_MODEL=small` in `deploy/.env`:
  Whisper then reads everything, with about 0.5 GB (slower, and weaker with
  accents); the next update builds the image with it.
  Browsers allow the microphone only over https (step 2), or on localhost.
  A recorded call is read as it goes on, in pieces of 12 to 28 seconds,
  whether it is in English, Malay or Chinese (1.294.0). Each takes one or two
  seconds, several at the same time: 40 calls at once keep up on 8 CPUs, 20
  on 4. **Settings › System › Speech reading** says how fast this
  server reads and whether it falls behind (the alert email says so too); each
  reading is in the AI worker's log as *recording read*
  (`docker compose -f deploy/docker-compose.yml -f deploy/docker-compose.prod.yml logs speech ai-worker | grep "recording read"`):
  a `speed` over 1 means it reads slower than people speak. If it does all
  day, use a server with more CPUs, or `small` (weaker with accents).
  To try the fast reader yourself:
  `docker compose -f deploy/docker-compose.yml -f deploy/docker-compose.prod.yml exec speech /app/.venv/bin/python -m hiringplug_ai.dictation.parakeet_check /app/parakeet-model alone`
  (a line for each of the three: *read the known clip
  right*, and how many times faster than speech with one CPU). Which one reads
  now: `docker compose -f deploy/docker-compose.yml -f deploy/docker-compose.prod.yml exec speech cat /tmp/speech-ready`
  (*parakeet*; *off*: turned off by you; *whisper*: it read the known clip
  wrong on this processor, so Whisper reads everything). An update whose reader
  says one of the last two where the one before says *parakeet* ends before
  anything restarts, unless you turned it off: calls never get slower with it.
  (With under 4 GB of memory free it cannot be tried beside the old one: the
  update goes on, and says so at its end.)
  The image also carries whisper.cpp (built once when the image is, a few
  minutes more, with half the CPUs and at most 4, so the app goes on
  serving): the same model read at full speed on AMD processors. As it starts,
  the AI worker checks which way reads right and fastest on this server's
  processor (*speech model checked* in its log, with each one's `speed`, and
  *speech model settings chosen*). To try whisper.cpp yourself:
  `docker compose -f deploy/docker-compose.yml -f deploy/docker-compose.prod.yml exec ai-worker /app/.venv/bin/python -m hiringplug_ai.dictation.cpp`
  (each line: *read it right*, and the seconds per second of speech; under 1
  keeps up with a call). It uses all the CPUs but one (two readings at once share them); another app busy on
  the same server still slows it, so stop what is not needed there (a staging
  copy's worker, say: `docker stop <its container>`).
- Every other setting is in `.env.example` with what it does.

## 5. Start it

```bash
sh deploy/update-server.sh
```

The first build takes 5–10 minutes. It ends with "HyPlug is running at
https://app.youragency.com". Should it then say that the reader of recorded
calls did not get ready, HyPlug works but reads calls slowly: the log it names
says why (too little memory, usually). If a setting is missing or still a practice one,
the app says which: read it with
`docker compose -f deploy/docker-compose.yml -f deploy/docker-compose.prod.yml logs api`.

## 6. Create your agency and your own sign-in

```bash
docker compose -f deploy/docker-compose.yml -f deploy/docker-compose.prod.yml run --rm bootstrap /app/hp tenant -name "Your Agency" -owner-email you@youragency.com -owner-name "Your Name"
```

It prints the agency's id (`tnt_...`) and a link to choose your password.
Open the link, choose a password, and sign in. Then put the id in
`deploy/.env` as `HP_BACKUP_TENANT=tnt_...` (so you can manage backups in
Settings › Backups) and run `sh deploy/update-server.sh` again. Invite your
team from Settings › Team.

## 7. The uptime monitor

In UptimeRobot (or Better Stack), add an HTTP monitor for
`https://app.youragency.com/health/ready`, every 5 minutes, alerting your
email (and phone, if you like). It answers while the app and its database
work; anything else means the server needs someone.

## 8. Check the backups, once (the restore drill)

The day after starting, Settings › System should say "Also copied off the
server". Then prove the copy comes back, on a **test** server (never the live
one): do steps 3–5 there with the same off-site settings, then:

```bash
docker compose -f deploy/docker-compose.yml -f deploy/docker-compose.prod.yml run --rm backup /app/hp fetch
```

Check the copy reads back before stopping anything (every backup is checked
as it is made; this checks the one brought back: its database copy against
the checksum it was made with and read to its end, and its files against
their count and size). A backup that fails its check as it is made is set
aside as `.failed-hiringplug-…` in the backups folder: it is not kept as a
backup and cannot be restored.

```bash
docker compose -f deploy/docker-compose.yml -f deploy/docker-compose.prod.yml run --rm backup /app/hp backup verify hiringplug-YYYYMMDD-HHMMSS
```

```bash
docker compose -f deploy/docker-compose.yml -f deploy/docker-compose.prod.yml stop api worker ai-worker speech
```

```bash
docker compose -f deploy/docker-compose.yml -f deploy/docker-compose.prod.yml run --rm backup /app/hp restore -yes hiringplug-YYYYMMDD-HHMMSS
```

```bash
docker compose -f deploy/docker-compose.yml -f deploy/docker-compose.prod.yml up -d
```

(`hp fetch` prints the backup's name for the restore; `-yes` may also come
after it.) The restore exits non-zero if anything fails, and prints what it
did:

- **Files**: they are given to the user the API and workers run as
  (`HP_FILES_OWNER`, 65532:65532 in compose), still private to it (folders
  0700, files 0600), before they replace the current ones: if that fails,
  nothing is replaced. Once the database and files are back, a sample is
  opened as that user; if that fails the restore exits non-zero and prints
  the command to run: `... run --rm backup /app/hp repair-files -apply`, with
  the API and workers still stopped (it refuses while they run, and never
  follows a link). The kept backups are never changed: the restore copies
  their files. A server restored before 1.47.0 whose CV previews say
  "permission denied" is fixed the same way (without `-apply` it only
  reports); Word CVs whose PDF copy failed meanwhile get theirs from the
  file's menu, **Make the PDF again**.
- **Jobs**: the database is brought up to date, and the jobs waiting in the
  backup that reach people or other systems (emails, interview reminders,
  digests, invoices, automations, calendar updates, webhooks, claim uploads,
  Apollo and mailbox checks, and the Outlook, calendar, job-board and
  company-website reads that use the restored sign-ins) are **held**: they
  may have happened already, and a test server must never email real
  candidates. Paid AI work waiting in the backup (fit scores, rankings, CV
  formatting, AI readings...) is held too, so nothing is billed twice.
  Settings › System lists them in each company, to release or cancel, each
  or all; the agency that runs the server (`HP_BACKUP_TENANT`) sees every
  company's. On the server, `... run --rm backup /app/hp jobs list` lists
  every company's, and `hp jobs release -yes` or `hp jobs cancel -yes` (add a
  job's id for one) settles them. A repeating job (a mailbox's sync, a
  calendar's refresh) cancelled with `-stop` is not run again until the
  person reconnects; with `-skip` only this run is cancelled. Cancelling them
  all stops them after a restore from another server (a staging copy must
  not keep reaching production's mailboxes) and skips them otherwise. After a restore from another server the
  alert email waits until none is held, 72 hours at most. Work that stays
  inside HyPlug (reading CVs, PDF copies, search by meaning) runs again
  by itself. `hp restore -yes -resume-outbound NAME` lets the outbound kinds
  run at once, and `-resume-paid-ai` the paid AI work (and leaves paid AI
  on): only when you know they did not happen.
- **Paid AI**: a backup from another server (the restore prints both) is
  put back with paid AI paused for every company, company keys included, so
  a copy spends nobody's credit. The agency that runs the server
  (`HP_BACKUP_TENANT`, or the only one) turns it back on in Settings ›
  System, or anyone on the server with `... run --rm backup /app/hp paid-ai
  on` (`HP_AI_PAID=off` in deploy/.env keeps it off whatever they say). CVs
  are still read, by the rules.

Sign in on the test server and check a few candidates and their CVs (open a
PDF, a Word CV's preview, upload a new one), then delete the test server.
If the live server is ever lost, the same four commands on a new server bring
everything back; then release the held jobs that still need doing and turn
paid AI back on.

Sharing the storage is safe: each server deletes there only its own oldest
backups (as many as it keeps), never another server's, and uploaded files
that are gone from a server are set aside there, not deleted, while any backup
kept there may need them. `hp fetch` picks the newest whole backup made by
another server (on a new server, its own first backups hold only an empty
database); name one to fetch it instead (`hp fetch hiringplug-YYYYMMDD-HHMMSS`).

## 9. Keeping it up to date

```bash
cd /opt/hiringplug && sh deploy/update-server.sh
```

Or, once it is set up, press the **Update the server** button on GitHub
instead of signing in to the server (see "The Update button on GitHub" below).

Updates keep your data; the database is updated by itself. People can keep
working: the new version is built while the old one runs, then the switch
takes a few seconds (a save in those seconds fails and is simply tried
again). A call being recorded goes on: each part is kept in the browser and
sent again until it is read, and the AI worker is restarted only when its own
code changed. Then the update stops it on its own first, while HyPlug goes on
serving: it finishes the parts of calls it is reading (up to three minutes;
a CV being formatted is left and taken up again by the new one), and it
remembers its speech check, so it reads again at once. The reader of recorded
calls (`speech`) is replaced without a pause: its new version starts beside
it, checks and loads its models, and the old one stops once the new one
reads. One that does not get ready in five minutes, or reads wrong on this
server, is taken away again and the update ends there, with nothing
restarted; with under 4 GB of memory free there is no room for two, and calls
wait about half a minute instead (one that reads wrong is then in use, and the
update ends with a failure that says so). Tabs left open show "HyPlug …
is ready: reload to use it" within a few minutes, and a page they had not
opened yet asks them to reload; nothing reloads by itself.

Once a week (the first update after a week) the update is built on the
newest base images and fetches the newest database and HTTPS front images
(the same versions, their latest builds), so their security fixes come in;
other updates build on the images already there, so what did not change is
not restarted. To fetch them now: `sh deploy/update-server.sh --fresh-images`.
If a build or download fails, the update stops there and the version running
keeps running.

**A large install updating past 1.55.0** (stale records, migration 00206):
that update works out when each contact and company was last touched by
reading every contact's and company's notes, emails and jobs, and writes every
contact and company row once. It runs as one step as the update prepares the
database, and the new version starts only once it is done: with hundreds of
thousands of contacts, emails or notes it can take minutes, while contacts
and companies cannot be changed. Take a backup first (Settings › Backups),
update outside working hours, and let it finish: stopped half-way, nothing of
it is kept and it starts again from the beginning next time.

**After an update that reads CVs better** (1.183.0): check the new CV reader
on the CVs recruiters corrected (Settings › System › CV readings corrected),
without them leaving the server:

```bash
docker compose -f deploy/docker-compose.yml -f deploy/docker-compose.prod.yml run --rm backup /app/hp cv-recheck
```

It reads them again with the current rules (never the AI; nothing on the CVs
or candidates changes) and prints, per field, how many now match what the
recruiter set and how many changed. Counts and document ids only. The AI
worker must be running; `-company tnt_...` checks one company, and what was
not read within `-wait` (10 minutes) is counted later with `-batch ID`.

**How the call outcome model stands** (1.195.0): how many calls with an
outcome the server counted, whether it suggests outcomes yet (from 200 calls
across its companies) and how it did on the calls held out:

```bash
docker compose -f deploy/docker-compose.yml -f deploy/docker-compose.prod.yml run --rm backup /app/hp call-outcomes
```

It learns by itself each week; `hp call-outcomes learn` learns again now (the
AI worker must be running; it waits up to `-wait`, 10 minutes). Counts only,
never a call's words.

**The CV reader learns from the corrections** (1.194.0) by itself once a week,
once the server has 200 of them. To train it now (after a large import of
corrected CVs, say) and see how each field did, run:

```bash
docker compose -f deploy/docker-compose.yml -f deploy/docker-compose.prod.yml run --rm backup /app/hp cv-learn
```

It prints whether CV readings use what it learned (trained on at least
`-min` corrections, 200, and better than the fixed rules on the CVs held
out) and, per field, how many held-out CVs each read right. `hp cv-accuracy`
prints, per field, how often readings say what candidates hold now, and how
often the AI's other reading was the one kept. Counts only, never values.

### Security fixes

- **HyPlug and the images it runs on:** press **Update the server** (or run
  the update by hand) at least once a month, and soon after a security fix
  is out: when a Dependabot pull request for one is merged into `main`, or
  when CI's weekly security check reports one in the database's or HTTPS
  front's image (updating fetches the fixed image).
  [SECURITY.md](../../SECURITY.md) says how fast each is due.
- **The server's own system** installs its security updates every day and
  restarts at 4 in the morning when one needs it (set up in step 3; on a
  server set up before 1.138.0, run the time-zone and unattended-upgrades
  commands under "The server's own security updates" in step 3 once). To
  check it: `unattended-upgrade --dry-run --debug 2>&1 | tail` lists what it
  would install, without errors;
  `tail /var/log/unattended-upgrades/unattended-upgrades.log` shows what it
  did; `ls /var/run/reboot-required` finds the file only while a restart is
  waiting for 4 in the morning.
- **Docker itself** comes from Docker's own source, which those daily updates
  leave alone: once a month, outside working hours, run
  `apt-get update && apt-get upgrade -y` (HyPlug stops for a minute while
  Docker restarts, then starts again on its own).

### Going back to the previous version

An update may change the database, and an older HyPlug does not start on a
newer database. So going back means the old code **and** the backup taken
just before the update. Before every update:

1. In HyPlug, Settings › Backups › **Back up now**, and note the backup's name
   (`hiringplug-YYYYMMDD-HHMMSS`).
2. Note the version you are on (`/opt/hiringplug` is the folder from step 3;
   use yours if it differs):

   ```bash
   cd /opt/hiringplug && git log --oneline -1
   ```

If the update goes wrong, go back to that commit and that backup:

```bash
cd /opt/hiringplug && git checkout <the commit you noted>
docker compose -f deploy/docker-compose.yml -f deploy/docker-compose.prod.yml up -d --build --remove-orphans
docker compose -f deploy/docker-compose.yml -f deploy/docker-compose.prod.yml run --rm backup /app/hp restore -yes hiringplug-YYYYMMDD-HHMMSS
```

(`--remove-orphans` takes away a container the older version does not have,
such as the reader of recorded calls before 1.290.0.) Anything added after
that backup is gone, as in any restore, and outgoing work is held until
released (see step 8). When the fixed version is out,
return to the normal updates with `git checkout main`, then
`sh deploy/update-server.sh`.

### The Update button on GitHub

Instead of signing in to the server, update from GitHub: your HyPlug
repository › **Actions** › **Update the server** › **Run workflow** (Branch:
main) › **Run workflow**. It works from a phone's browser too, and never runs
by itself. It:

- sends the newest `main`, and only once CI has passed on it (a green tick);
  pressed while CI is still checking it (CI takes 15-20 minutes after a
  merge), it waits for CI, up to 45 minutes, then sends it. If CI fails or
  is stopped by a newer push, it stops and changes nothing. A commit that
  changes only `docs/WORKING-ON.md` (the helpers' notes; CI does not run for
  it) goes on the CI of the version before it (1.144.1);
- signs in to the server with a key that can do nothing there but update
  HyPlug, and checks it is your server (by the server's own key), not a
  stand-in;
- runs the same `deploy/update-server.sh`, to exactly the version CI passed
  on, and waits until HyPlug answers.

The advice for updating by hand still applies: a backup first before a big
update, and not during a recorded call. A server set back to an earlier
version on purpose (above) is left alone until `git checkout main`.

**When it fails**, the run gets a red cross; the top of its page says in plain
words what went wrong and whether the server was changed, and GitHub emails
whoever pressed the button (on by default: GitHub › Settings › Notifications ›
Actions). If HyPlug did not come back, the uptime monitor (step 7) emails you
as well; going back is described above.

**The repository is public**, so anyone can read a run's output. The server's
address and key are GitHub secrets, hidden in the output, and the server
leaves its web address out of what it prints. Before it changes anything it
says when the server last started and since when each part has been running:
after a time when nobody could sign in, that tells what had happened.

**Setting it up, once** (after updating the usual way to 1.113.0 or later, so
the server has the scripts):

1. On the server (`/opt/hiringplug` is the folder from step 3; use yours if it
   differs):

   ```bash
   cd /opt/hiringplug && sh deploy/github-update-setup.sh
   ```

   It makes the button's key, lets it in for one thing only (the server runs
   `deploy/update-from-github.sh` for it, whatever it asks), and prints three
   values. The key itself is not kept on the server.
2. In GitHub: your repository › Settings › Secrets and variables › Actions ›
   **New repository secret**, once for each: `HYPLUG_SERVER` (the server's IP
   address), `HYPLUG_SERVER_KEY` (every line, BEGIN and END included) and
   `HYPLUG_SERVER_HOST_KEY`. Only if the server signs in as someone other than
   root, or SSH is on a port other than 22: under the **Variables** tab,
   `HYPLUG_SERVER_USER` or `HYPLUG_SERVER_PORT`.
3. Back on the server, clear the screen (`clear`), which still shows the key.

Running the setup again replaces the key (the old one stops working). To turn
the button off, delete the line ending `hyplug-github-update` from
`~/.ssh/authorized_keys` on the server.

## Memory: each container's limit

Each of HyPlug's containers may use at most a set amount of memory (1.77.0).
One that goes over (a runaway import, a fault) is stopped and restarted on its
own by Docker, and the rest go on: the database, the app and any other site on
the server keep their memory. The limits are several times what each uses at
work, and a limit is only a ceiling: memory is not set aside for it.

See what each uses against its limit:

```bash
docker stats --no-stream --format "table {{.Name}}\t{{.MemUsage}}\t{{.MemPerc}}"
```

A container near 100% of its limit, or restarting by itself (`docker ps`
shows *Up* a few minutes while the others show hours), needs a higher limit.
The limits are `HP_MEM_POSTGRES`, `HP_MEM_API`, `HP_MEM_WORKER`,
`HP_MEM_AI_WORKER`, `HP_MEM_BACKUP`, `HP_MEM_WEB`, `HP_MEM_CADDY`,
`HP_MEM_OFFICE`, `HP_MEM_CLAMAV` and `HP_MEM_BOOTSTRAP` (sizes like `512m` or `4g`; `0` removes a limit). Add the one
to change to `deploy/.env`, for example `HP_MEM_AI_WORKER=12g`, then apply it:

```bash
docker compose -f deploy/docker-compose.yml -f deploy/docker-compose.prod.yml up -d
```

## The Word-like editor for formatted CVs (optional)

Formatted and blind CVs can be edited as Word files, in the browser, inside
HyPlug (1.78.0): ✎ on a formatted CV opens it in ONLYOFFICE Docs (free
Community Edition, up to 20 people editing at once), and closing it saves the
edited file in the CV's place, the old one to the Bin. A blind CV is checked
for the candidate's name, email and phone first; one that shows any is not
saved, and the edit is kept to open again and fix. Without it, CV Studio's
formatted CVs are edited on their page, as before.

It is its own container (about 0.5 GB of memory; 3 GB on disk for its image),
started only when it is turned on. Browsers reach it at `/office/` on your own
address, through the HTTPS front, and only its editing pages (its admin, info
and other pages are not found from outside). It sits on a network of its own
with the API and the front only, with no way out to the internet. HyPlug and
the editor sign everything they send each other with a secret they share; it
has no plugins and runs no macros (no AI or other outside service sees a CV).
To turn it on, add to `deploy/.env`:

```bash
COMPOSE_PROFILES=office
HP_OFFICE_URL=http://office
HP_OFFICE_JWT_SECRET=
```

and put a long random secret after `HP_OFFICE_JWT_SECRET=`, for example from:

```bash
openssl rand -hex 32
```

Then start it (the first start downloads the editor and takes a few minutes):

```bash
docker compose -f deploy/docker-compose.yml -f deploy/docker-compose.prod.yml up -d
```

While a CV is open, and for up to a day after, the editor keeps a working copy
of it in its own storage (the volumes `office-db` and `office-files`), outside
the backups. An edit HyPlug could not save is kept by HyPlug itself until it is
saved or the CV is deleted, and goes with the candidate when they are deleted
for good.

To turn it off and remove what it kept, take the three lines out of
`deploy/.env`, then:

```bash
docker compose -f deploy/docker-compose.yml -f deploy/docker-compose.prod.yml --profile office rm -sf office
```

```bash
docker volume rm hiringplug_office-db hiringplug_office-files
```

## Virus checks on uploaded files (optional)

With it on, every file HyPlug keeps (CVs, job descriptions, receipts, email
attachments, recordings...) is first checked by ClamAV, a free virus checker
that runs in its own container on your server. A file with a virus is refused
with its name ("This file contains a virus (...) and was not kept") and nothing
is saved. While the checker cannot be reached (it is restarting, or still
loading its virus list after the first start), files are not taken in
unchecked: people are asked to try again in a minute.

Files go to it inside Docker only and never leave the server. It fetches its
virus list from ClamAV several times a day. It needs about 1.3 GB of memory
(twice that for a minute while it loads a new list). To turn it on, add to
`deploy/.env` (with the Word-like editor on too: `COMPOSE_PROFILES=office,antivirus`):

```bash
COMPOSE_PROFILES=antivirus
HP_CLAMAV_ADDR=clamav:3310
```

Then start it (the first start downloads the virus list and takes a few
minutes; uploads wait until it is ready):

```bash
docker compose -f deploy/docker-compose.yml -f deploy/docker-compose.prod.yml up -d
```

It checks files up to 25 MB: keep `HP_MAX_UPLOAD_BYTES` below that (the
default is 10 MB). To turn it off, take the two lines out of `deploy/.env`, then:

```bash
docker compose -f deploy/docker-compose.yml -f deploy/docker-compose.prod.yml --profile antivirus rm -sf clamav
```

## Another app on the same server

Only one program can answer on ports 80 and 443, and on this server that is
HyPlug's Caddy. Another app (for example a second tool at
`cvstudio.youragency.com`) is reached through it:

1. Point the other address at this server (an `A` record, as in step 2).
2. In the other app's compose file, put its web container on the
   `hyplug-sites` network, and publish no ports 80 or 443:

   ```yaml
   services:
     web:
       networks:
         default:
         hyplug-sites:
           aliases: [cvstudio-web]
   networks:
     hyplug-sites:
       external: true
   ```

   Give it a name of its own (`cvstudio-web` here), never `web`: Caddy is also
   on HyPlug's network, where `web` is HyPlug. Start HyPlug once first: it
   creates that network.
3. Add one file for that site in `deploy/caddy-sites/`, e.g.
   `deploy/caddy-sites/cvstudio.caddy` (the name from step 2 and the other
   app's port):

   ```
   cvstudio.youragency.com {
   	reverse_proxy cvstudio-web:8000
   }
   ```

4. Reload Caddy:

   ```bash
   docker compose -f deploy/docker-compose.yml -f deploy/docker-compose.prod.yml exec caddy caddy reload --config /etc/caddy/Caddyfile
   ```

Caddy gets that address's certificate by itself. Files in `deploy/caddy-sites/`
are the server's own: they are not kept in Git, and updates never change them.

Do not edit `deploy/Caddyfile` on the server: the next update stops at "Your
local changes would be overwritten". If it already has been edited, move the
added lines into a file in `deploy/caddy-sites/`, then run
`git checkout deploy/Caddyfile` and update again.

Never run `docker compose down -v` or `docker system prune --volumes` for
either app: `-v` deletes the volumes, and HyPlug's database, files and
certificates live in volumes.

## What the alerts email covers

The worker checks every 15 minutes and emails `HP_ALERT_EMAIL` when a problem
starts, once a day while it lasts, and once when it is fixed:

- the last backup failed, or none for two days while the nightly backup is on
- the last backup was not copied off the server
- the backup service stopped checking in
- background work (emails, CV reading...) failed for good in the last day, or
  waited over an hour
- the disk has less than a tenth (or 2 GB) free
- the AI worker (or the background worker) stopped checking in, or still runs
  the old version after an update (1.52.0): restart it
  (`docker compose ... up -d`)
- people hit problems in the app new since the version the server runs
  (1.185.0), every company's together: "New since 1.185.0: 3 problems, 11
  people". Each company's owners and admins see theirs in Settings › System ›
  Problems, with **Copy for the helper**

Settings › System › **Server checks** shows the same, live, with each
worker instance's version, the files folder and the free disk space. A
worker removed from the server for good shows as stopped until someone
clicks **Forget this worker** there. A repeating task (a mailbox's sync)
that failed five times in a row is no longer run, and is reported too.

A server that is down cannot email: the uptime monitor (step 7) covers that.
