"""The Docker deployment must not open private services to the network or
pin a published secret (deploy/docker-compose.yml, deploy/nginx.conf)."""

import pathlib
import re
import subprocess
import tempfile
import unittest

ROOT = pathlib.Path(__file__).resolve().parents[3]
COMPOSE = (ROOT / "deploy" / "docker-compose.yml").read_text(encoding="utf-8")
NGINX = (ROOT / "deploy" / "nginx.conf").read_text(encoding="utf-8")
PROD = (ROOT / "deploy" / "docker-compose.prod.yml").read_text(encoding="utf-8")
CADDY = (ROOT / "deploy" / "Caddyfile").read_text(encoding="utf-8")
REAL_IP = (ROOT / "deploy" / "real-ip.conf").read_text(encoding="utf-8")
CONTRACT = (ROOT / "contracts" / "openapi.yaml").read_text(encoding="utf-8")


def server_service(name):
    """What docker-compose.prod.yml says of a service."""
    return re.search(rf"^  {name}:\n((?:    .*\n|\n)+)", PROD, re.M).group(1)


class DeployFiles(unittest.TestCase):
    def test_only_the_web_app_listens_on_the_network(self):
        lines = [line for line in COMPOSE.splitlines() if line.strip().startswith("ports:")]
        published = re.findall(r'"((?:[\d.]+:)?\d+:\d+)"', "\n".join(lines))
        self.assertIn("3000:80", published, "the web app is what other computers open")
        for port in published:
            if port == "3000:80":
                continue
            self.assertTrue(
                port.startswith("127.0.0.1:"),
                f"{port}: the database, the API and the mail catcher listen on this machine only",
            )

    def test_secrets_and_passwords_can_be_set_without_editing_the_file(self):
        for name in ("HP_ENV", "HP_AUTH_JWT_SECRET", "HP_FILES_URL_SECRET", "HP_MAIL_KEYS_SECRET", "HP_AI_KEYS_SECRET"):
            self.assertRegex(COMPOSE, rf"{name}: \$\{{{name}:-", f"{name} comes from deploy/.env when set")
        for line in COMPOSE.splitlines():
            if "postgres://" in line:
                self.assertRegex(line, r"://\w+:\$\{HP_DB_\w+_PASSWORD:-", "database passwords come from deploy/.env when set")
        self.assertIn("POSTGRES_PASSWORD: ${HP_DB_ADMIN_PASSWORD:-", COMPOSE)

    def test_every_container_has_a_memory_limit_that_deploy_env_can_change(self):
        # A container that runs away is restarted alone, instead of starving
        # the database, the app and the other sites on the server.
        services_part = COMPOSE[COMPOSE.index("\nservices:\n"):COMPOSE.index("\nvolumes:\n")]
        services = re.findall(r"^  ([a-z-]+):\n((?:    .*\n|\n)+)", services_part, re.M)
        names = [name for name, _ in services]
        self.assertGreaterEqual(set(names), {"postgres", "bootstrap", "api", "worker", "ai-worker", "backup", "mailpit", "web"})
        example = (ROOT / ".env.example").read_text(encoding="utf-8")
        for name, body in [*services, ("speech", server_service("speech"))]:
            with self.subTest(service=name):
                limit = re.search(r"^    mem_limit: (.+)$", body, re.M)
                self.assertIsNotNone(limit, f"{name} has a memory limit")
                if name == "mailpit":  # a laptop's mail catcher only
                    continue
                setting = "HP_MEM_" + name.upper().replace("-", "_")
                m = re.fullmatch(r"\$\{(HP_MEM_[A-Z_]+):-(\d+[mg])\}", limit.group(1))
                self.assertIsNotNone(m, f"{name}: mem_limit: ${{{setting}:-<size>}}")
                self.assertEqual(m.group(1), setting)
                self.assertIn(f"\n{setting}={m.group(2)}\n", example, "the same default in .env.example")
        self.assertRegex(PROD, r"caddy:\n    image: [^\n]+\n    restart: unless-stopped\n    mem_limit: \$\{HP_MEM_CADDY:-512m\}\n")

    def test_the_limits_are_well_above_what_each_container_uses(self):
        # What each used on the owner's server (docker stats, Nov 2026), with
        # room for peaks: a limit too low would restart it in the middle of work.
        used_mb = {"postgres": 175, "api": 55, "worker": 34, "ai-worker": 3700, "backup": 13, "web": 8,
                   # The reader of recorded calls, six recordings read at once (measured, Dec 2026).
                   "speech": 3260,
                   # The Word-like editor after a few edits (measured in Docker, Nov 2026).
                   "office": 541}
        # The AI worker's peak, measured: two recordings read at once in full
        # precision (the AMD server's) with the meaning model loaded, 6.8 GB.
        peak_mb = {"ai-worker": 6821}
        for name, mb in used_mb.items():
            with self.subTest(service=name):
                body = re.search(rf"^  {name}:\n((?:    .*\n|\n)+)", COMPOSE + PROD, re.M).group(1)
                size = re.search(r"mem_limit: \$\{HP_MEM_[A-Z_]+:-(\d+)([mg])\}", body)
                limit_mb = int(size.group(1)) * (1024 if size.group(2) == "g" else 1)
                self.assertGreaterEqual(limit_mb, max(mb * 2.5, 256), f"{name}: {limit_mb} MB for {mb} MB in use")
                self.assertGreaterEqual(limit_mb, peak_mb.get(name, 0) * 1.5, f"{name}: room above its measured peak")

    def test_the_api_docs_page_is_not_served_on_the_apps_address(self):
        self.assertIn("location = /docs { return 404; }", NGINX, "the docs page loads an outside script: only on the API's own port")
        self.assertIn("location = /openapi.json { return 404; }", NGINX)
        self.assertNotRegex(NGINX, r"location = /(docs|openapi\.json) \{ proxy_pass")
        self.assertIn("location /internal/ { return 404; }", NGINX)

    def test_open_tabs_learn_of_an_update_and_reload_into_it(self):
        # An open tab asks /version.json which HyPlug the server has, and its
        # Reload must fetch the new app: neither may come from a cache.
        def block(path):
            m = re.search(rf"location {re.escape(path)} \{{([^}}]*)\}}", NGINX)
            self.assertIsNotNone(m, f"nginx has a location {path}")
            return m.group(1)
        version = block("= /version.json")
        self.assertIn('add_header Cache-Control "no-store" always;', version)
        self.assertIn("try_files $uri =404;", version)
        page = block("= /index.html")
        self.assertIn('add_header Cache-Control "no-cache" always;', page, "asked again on every visit (a 304 when unchanged)")
        # A page's code that an update removed is a 404, not the app's page in its place.
        self.assertIn("try_files $uri =404;", block("/assets/"))
        for body in (version, page, block("/assets/")):
            self.assertIn("include /etc/nginx/security-headers.conf;", body, "a location's own add_header drops the server's")

    def test_sign_in_codes_never_enter_the_access_log(self):
        # Every address a provider sends people back to carries a sign-in code
        # and signed state in its query: none may be written to nginx's log.
        callbacks = re.findall(r"^  (/v1/\S*/callback):$", CONTRACT, re.MULTILINE)
        self.assertIn("/v1/auth/microsoft/callback", callbacks)
        for path in callbacks:
            self.assertRegex(NGINX, rf"location = {re.escape(path)} \{{ access_log off;[^}}]*proxy_pass http://api;", path)

    def test_an_uptime_monitor_can_ask_whether_the_app_is_up(self):
        self.assertIn("location = /health/ready {", NGINX, "not the app's own page, which always loads")
        self.assertRegex(NGINX, r"location = /health/ready \{[^}]*proxy_pass http://api;")

    def test_the_api_is_found_again_at_another_address(self):
        # A name written out in proxy_pass is looked up once, as nginx starts.
        # After the server restarted the API stood at another address, and
        # every sign-in got a 502 until somebody restarted nginx too. (The
        # docker job in CI moves the API for real: web-finds-the-api.sh.)
        settings = re.sub(r"(?m)^\s*#.*$", "", NGINX)
        asked = re.findall(r"proxy_pass ([^;]+);", settings)
        self.assertGreaterEqual(len(asked), 9)
        self.assertEqual(set(asked), {"http://api"}, "the upstream, never a name and port of its own")
        upstream = re.search(r"(?m)^upstream api \{\n(.*?)^\}", NGINX, re.S).group(1)
        self.assertIn("server api:8080 resolve max_fails=0;", upstream, "looked up again while nginx runs")
        # Docker's name server says a name is good for ten minutes: valid=
        # is what has nginx ask again before that.
        self.assertRegex(upstream, r"resolver 127\.0\.0\.11 valid=[1-5]s ipv6=off;")

    def test_a_sign_in_never_leaves_for_a_stranger_while_the_api_is_away(self):
        # Docker asks the outside for a name it does not know (the API is
        # restarting). A name server that answers everything would be sent
        # what people type: passwords. With ndots set, Docker keeps names
        # without a dot inside.
        web = re.search(r"(?m)^  web:\n(.*?)^  \S", COMPOSE, re.S).group(1)
        self.assertRegex(web, r'(?m)^    dns_opt: \["ndots:1"\]')


def logged(uri: str) -> str:
    """The address as nginx's access log writes it (its map, run in Python)."""
    pattern, value = re.search(r'map \$request_uri \$logged_uri \{\n  "~(.*)" "(.*)";', NGINX).groups()
    m = re.match(pattern, uri)
    return value.replace("$1", m.group(1)).replace("$2", m.group(2)) if m else uri


class SecretLinksStayOutOfLogs(unittest.TestCase):
    """Booking pages, client shortlists, shared files and invitation or
    password links are opened by their secret: nginx never logs it."""

    def secret_api_paths(self):
        # The API's paths a secret opens: public, or a sign-in link, with a
        # token in the path.
        found = re.findall(r"^  (/v1/(?:public|auth/links)/[^:]*\{\w*[Tt]oken\}[^:]*):", CONTRACT, re.M)
        self.assertGreaterEqual(len(found), 5, "the shortlist, booking, shared file and sign-in link paths")
        return found

    def test_every_secret_in_a_path_is_starred_out(self):
        pages = ["/book/{token}", "/shortlist/{token}"]
        for path in pages + self.secret_api_paths():
            uri = re.sub(r"\{\w*[Tt]oken\}", "SECRET", path, count=1)
            uri = re.sub(r"\{\w+\}", "x", uri) + "?day=2026-12-07"
            self.assertNotIn("SECRET", logged(uri), path)
            self.assertTrue(logged(uri).endswith("?day=2026-12-07"), path)
        self.assertEqual(logged("/v1/candidates?page=2"), "/v1/candidates?page=2", "other addresses as they are")

    def test_the_log_has_no_whole_address_or_referer(self):
        self.assertIn("access_log /var/log/nginx/access.log without_secrets;", NGINX)
        log_format = re.search(r"log_format without_secrets '([^']*)';", NGINX).group(1)
        for whole in ("$request ", "$request_uri", "$http_referer", "$args", "$query_string"):
            self.assertNotIn(whole, log_format + " ")
        self.assertIn("$logged_uri", log_format)
        for prefix in ("/v1/public/", "/v1/auth/links/"):
            self.assertRegex(NGINX, rf"location {re.escape(prefix)} \{{ error_log /var/log/nginx/error.log crit;[^}}]*proxy_pass http://api;",
                             "its error log would name the whole address")
        for path in self.secret_api_paths():
            self.assertTrue(path.startswith(("/v1/public/", "/v1/auth/links/")), path)

    def test_a_secret_left_in_would_be_caught(self):
        self.assertIn("SECRET", logged("/v1/public/new-thing/SECRET"))
        self.assertIn("SECRET", logged("/v1/bookings/SECRET"))


class ProductionFiles(unittest.TestCase):
    """deploy/docker-compose.prod.yml: a server reached at its own address, with HTTPS."""

    def test_only_the_https_front_listens_on_the_network(self):
        published = re.findall(r'"(\d+:\d+(?:/udp)?)"', PROD)
        self.assertEqual(sorted(set(published)), ["443:443", "443:443/udp", "80:80"], "only Caddy is reached from outside")
        self.assertRegex(PROD, r"web:\n    ports: !reset \[\]", "the web app is no longer opened on port 3000")

    def test_the_web_app_trusts_the_visitors_address_only_behind_the_front(self):
        self.assertIn("include /etc/nginx/real-ip*.conf;", NGINX, "no such file on a laptop: forged addresses are ignored")
        self.assertIn("./real-ip.conf:/etc/nginx/real-ip.conf:ro", PROD)
        self.assertIn("real_ip_header X-Real-IP;", REAL_IP)
        self.assertIn("header_up X-Real-IP {remote_host}", CADDY, "Caddy replaces whatever the visitor sent")
        self.assertIn("Strict-Transport-Security", CADDY)

    def test_other_sites_on_the_server_are_added_without_editing_tracked_files(self):
        # The update script runs `git pull --ff-only`, which stops if the
        # Caddyfile was edited on the server: other sites go in their own files.
        self.assertIn("\nimport sites/*.caddy\n", CADDY)
        self.assertIn("./caddy-sites:/etc/caddy/sites:ro", PROD)
        self.assertRegex(PROD, r"caddy:\n(?:    .*\n)*?    networks: \[default, sites, office\]\n", "Caddy reaches the other apps")
        self.assertRegex(PROD, r"\nnetworks:\n(?:  #.*\n)*  sites:\n    name: hyplug-sites\n", "a fixed name other apps can join")
        sites = ROOT / "deploy" / "caddy-sites"
        tracked = subprocess.run(["git", "ls-files", "deploy/caddy-sites"], cwd=ROOT, check=True,
                                 capture_output=True, text=True).stdout.split()
        self.assertEqual(tracked, ["deploy/caddy-sites/00-none.caddy"], "the server's own site files are not in Git")
        self.assertTrue(all(line.startswith("#") or not line.strip()
                            for line in (sites / "00-none.caddy").read_text(encoding="utf-8").splitlines()),
                        "the placeholder serves nothing")
        ignore = (ROOT / ".gitignore").read_text(encoding="utf-8")
        self.assertIn("deploy/caddy-sites/*.caddy\n!deploy/caddy-sites/00-none.caddy", ignore)
        for name in ("web", "api", "db"):
            self.assertNotRegex(PROD, rf"\n  {name}:\n(?:    .*\n)*?    networks:", f"{name} stays off the shared network")

    def test_production_mode_with_the_apps_https_address_and_no_mail_catcher(self):
        self.assertIn("HP_ENV: production", PROD)
        self.assertIn("HP_PUBLIC_URL: https://${HP_DOMAIN:?", PROD, "a missing address stops the start, with a message")
        for service in ("bootstrap", "api", "worker", "backup"):
            self.assertRegex(PROD, rf"  {service}:\n    environment: \*production", f"{service} runs in production mode")
        self.assertRegex(PROD, r"mailpit:\n    profiles: \[laptop-only\]", "the mail catcher is not started on a server")

    def test_a_server_never_uses_the_published_database_passwords(self):
        # Required (":?"), not defaulted: compose stops before anything
        # restarts, so an update without them leaves the server as it was.
        for setting, url in (("HP_DATABASE_URL", "hp_api:${HP_DB_API_PASSWORD:?"),
                             ("HP_DATABASE_ADMIN_URL", "postgres:${HP_DB_ADMIN_PASSWORD:?"),
                             ("HP_AI_DATABASE_URL", "hp_ai:${HP_DB_AI_PASSWORD:?")):
            self.assertIn(f"  {setting}: postgres://{url}", PROD, setting)
            self.assertIn(f"  {setting}: postgres://{url.replace(':?', ':-')}", COMPOSE, "a laptop keeps its defaults")
        production = re.search(r"x-production: &production\n((?:  .*\n)+)", PROD).group(1)
        self.assertIn("HP_DB_ADMIN_PASSWORD:?", production, "every service in production mode gets them")
        self.assertRegex(PROD, r"\n  ai-worker:\n    environment:\n(?:      .*\n)*      HP_AI_DATABASE_URL: postgres://hp_ai:\$\{HP_DB_AI_PASSWORD:\?",
                         "the AI worker is not in production mode, so it gets its own")
        self.assertNotRegex(PROD, r"HP_DB_\w+_PASSWORD:-", "no default on a server")

    def test_the_speech_model_stays_loaded_on_a_server(self):
        # Loaded as the AI worker starts and kept: the mic's words come back
        # seconds after someone stops speaking, not after a model load.
        self.assertRegex(PROD, r"\n  ai-worker:\n    environment:\n      HP_AI_DICTATION_IDLE_MINUTES: \$\{HP_AI_DICTATION_IDLE_MINUTES:-1440\}\n")
        self.assertIn("HP_AI_DICTATION_IDLE_MINUTES: ${HP_AI_DICTATION_IDLE_MINUTES:-10}", COMPOSE, "a laptop frees it sooner")


    def test_every_setting_the_server_files_read_is_in_the_env_example(self):
        example = (ROOT / ".env.example").read_text(encoding="utf-8")
        listed = set(re.findall(r"^(HP_[A-Z0-9_]+)=", example, re.M))
        for name, text in (("docker-compose.yml", COMPOSE), ("docker-compose.prod.yml", PROD), ("Caddyfile", CADDY),
                           ("update-server.sh", (ROOT / "deploy" / "update-server.sh").read_text(encoding="utf-8"))):
            for setting in set(re.findall(r"\$\{?(HP_[A-Z0-9_]+)|env-value\.sh (HP_[A-Z0-9_]+)", text)):
                setting = setting[0] or setting[1]
                with self.subTest(file=name, setting=setting):
                    self.assertIn(setting, listed, f"{name} reads {setting}: add it to .env.example")


class WordEditor(unittest.TestCase):
    """The Word-like editor formatted CVs are edited in (ONLYOFFICE Docs): off
    unless turned on, signed with the secret the API shares, and reached by
    browsers only at /office/ through the HTTPS front, for its editing pages."""

    def office(self):
        return re.search(r"^  office:\n((?:    .*\n|\n)+)", COMPOSE, re.M).group(1)

    def test_it_starts_only_when_turned_on(self):
        body = self.office()
        self.assertIn("    profiles: [office]\n", body, "a server without COMPOSE_PROFILES=office runs as before")
        self.assertRegex(body, r"    image: onlyoffice/documentserver:\d+\.\d+\.\d+\n", "a fixed version")
        self.assertNotIn("ports:", body, "never reached directly: through the HTTPS front only")
        self.assertIn("HP_OFFICE_URL: ${HP_OFFICE_URL:-}", COMPOSE, "the API leaves it off unless it is set")

    def test_what_goes_between_it_and_the_api_is_signed_and_nothing_leaves(self):
        body = self.office()
        self.assertIn('JWT_ENABLED: "true"', body)
        self.assertIn("JWT_SECRET: ${HP_OFFICE_JWT_SECRET:-}", body)
        self.assertIn("HP_OFFICE_JWT_SECRET: ${HP_OFFICE_JWT_SECRET:-}", COMPOSE, "the API signs with the same secret")
        self.assertIn('PLUGINS_ENABLED: "false"', body, "no plugins (AI ones included): nothing in a CV goes elsewhere")
        self.assertRegex(body, r"volumes: \[office-db:/var/lib/postgresql, office-files:/var/lib/onlyoffice\]",
                         "edits not yet saved are kept across a restart")

    def test_browsers_reach_its_editing_pages_and_nothing_else(self):
        # An allowlist: the editor's own nginx takes ".", "-" and "|" between a
        # version and a path (/10.0.0|x/converter), so a list of what to block
        # is passed round; what is not the editor's pages is never passed on.
        block = re.search(r"\thandle_path /office/\* \{\n(.*?)\n\t\}\n", CADDY, re.S).group(1)
        allowed = re.compile(re.search(r"@outside not path_regexp (\S+)", block).group(1))
        for path in ("/web-apps/apps/api/documents/api.js", "/10.0.0-abc/web-apps/apps/documenteditor/main/index.html",
                     "/cache/files/data/doc_1_7/output.docx/output.docx", "/doc/doc_1/c/", "/10.0.0-abc/doc/doc_1/c/",
                     "/downloadas/doc_1", "/savefile/doc_1", "/upload/doc_1", "/plugins.json", "/sdkjs/word/sdk-all.js",
                     "/fonts/000", "/printfile/doc_1", "/themes.json", "/meta/formats", "/dictionaries/en_US.dic",
                     "/document_editor_service_worker.js", "/10.0.0.123/sdkjs-plugins/x"):
            self.assertIsNotNone(allowed.match(path), f"{path}: the editor needs it")
        for path in ("/", "/index.html", "/welcome/", "/healthcheck", "/example/", "/info/info.json", "/internal/cluster/inactive",
                     "/ai-proxy", "/coauthoring/CommandService.ashx", "/ConvertService.ashx", "/converter", "/docbuilder",
                     "/command", "/admin", "/hosting/discovery", "/10.0.0|x/converter", "/10.0.0|x/coauthoring/CommandService.ashx",
                     "/10.0.0-x/info/info.json", "/10.0.0-x/internal/x", "/Converter", "/docbuilder/x", "/fontsx", "/documents"):
            self.assertIsNone(allowed.match(path), f"{path} is not passed on")
        self.assertIn("respond @outside 404", block)
        self.assertIn("reverse_proxy office:80 {", block)
        self.assertIn("header_up X-Forwarded-Prefix /office", block, "its links are on this site, under /office/")
        self.assertRegex(CADDY, r"\n\thandle \{\n\t\treverse_proxy web:80 \{", "everything else goes to the web app, as before")
        self.assertIn("location /internal/ { return 404; }", NGINX, "the API's /internal/office/ is reached inside Docker only")

    def test_it_reaches_the_api_and_nothing_on_the_internet(self):
        body = self.office()
        self.assertIn("    networks: [office]\n", body, "on its own network only")
        self.assertNotIn("ALLOW_PRIVATE_IP_ADDRESS", body, "it fetches only what HyPlug's signed configuration names")
        self.assertRegex(COMPOSE, r"\nnetworks:\n(?:  #.*\n)*  office:\n    internal: true\n", "no way out to the internet")
        api = re.search(r"^  api:\n((?:    .*\n|\n)+)", COMPOSE, re.M).group(1)
        self.assertIn("    networks: [default, office]\n", api)
        self.assertRegex(PROD, r"caddy:\n(?:    .*\n)*?    networks: \[default, sites, office\]\n", "the HTTPS front reaches it")

    def test_a_changed_caddyfile_is_used_after_an_update(self):
        # Caddy reads the Caddyfile it started with (a file mounted alone stays
        # as it was): its fingerprint on the service makes an update start it again.
        import hashlib
        print_ = hashlib.sha256((ROOT / "deploy" / "Caddyfile").read_bytes()).hexdigest()[:12]
        self.assertIn(f"    labels: [hyplug.caddyfile={print_}]\n", PROD,
                      "the Caddyfile changed: set the label in docker-compose.prod.yml to its new fingerprint")


class ImagesGetSecurityFixes(unittest.TestCase):
    """Our images take the security fixes released since their base image was
    made, and leave out old programs they never run (deploy/*.Dockerfile)."""

    def final_stage(self, name: str) -> str:
        """What ends up in the image: the Dockerfile from its last FROM."""
        text = (ROOT / "deploy" / name).read_text(encoding="utf-8")
        return text[text.rindex("\nFROM "):]

    def test_the_web_app_runs_on_nginxs_stable_branch_with_alpines_fixes(self):
        stage = self.final_stage("web.Dockerfile")
        minor = re.match(r"\nFROM nginx:1\.(\d+)-alpine\n", stage)
        self.assertIsNotNone(minor, "nginx 1.x on Alpine")
        self.assertEqual(int(minor.group(1)) % 2, 0,
                         "an even minor version: the stable branch, which gets security fixes (an odd one stops getting them)")
        self.assertIn("\nRUN apk upgrade --no-cache\n", stage)

    def test_the_debian_images_install_debians_fixes(self):
        for name in ("ai.Dockerfile", "backup.Dockerfile"):
            with self.subTest(image=name):
                self.assertRegex(self.final_stage(name),
                                 r"\nRUN apt-get update \\\n && DEBIAN_FRONTEND=noninteractive apt-get upgrade -y \\\n")

    def test_old_programs_the_images_never_run_are_left_out(self):
        ai = self.final_stage("ai.Dockerfile")
        self.assertIn(" && python -m pip uninstall --yes --root-user-action=ignore pip\n", ai,
                      "the base image's pip (and the old packages it carries): the worker runs from uv's /app/.venv")
        self.assertNotRegex(ai, r"\bpip3? install\b", "nothing is installed with pip")
        self.assertIn('\nCMD ["/app/.venv/bin/hiringplug-ai"]\n', ai)
        backup = self.final_stage("backup.Dockerfile")
        self.assertRegex(backup, r"\n && rm -rf [^\n]*/usr/local/bin/gosu\n",
                         "gosu, which the start script needs only to start a database")
        self.assertIn('\nCMD ["/app/hp", "backup", "-every", "24h"]\n', backup, "this image never starts a database")

    def test_images_taken_as_they_are_name_an_exact_version(self):
        # A new version comes as a change someone reviews, never unseen. (The
        # database's pgvector:pg16 follows PostgreSQL 16's fixes on purpose.)
        self.assertRegex(PROD, r"\n    image: caddy:\d+\.\d+\.\d+-alpine\n")
        backup = (ROOT / "deploy" / "backup.Dockerfile").read_text(encoding="utf-8")
        self.assertRegex(backup, r"\nFROM golang:\d+\.\d+ AS rclone\n")
        self.assertRegex(backup, r" --branch v\d+\.\d+\.\d+ https://github\.com/rclone/rclone\.git ",
                         "rclone from an exact release's source")
        self.assertRegex(backup, r" go get golang\.org/x/net@v\d+\.\d+\.\d+ ", "with an exact golang.org/x/net")


class UpdatesLeaveTheAIWorkerRunning(unittest.TestCase):
    """An update that leaves the AI worker's code as it was must not rebuild
    or restart it (a recorded call's parts are being read): its image carries
    nothing that changes with every version, and it learns the version from
    bootstrap. Stopped, it gets time to finish what it reads."""

    def service(self, name):
        return re.search(rf"^  {name}:\n((?:    .*\n|\n)+?)(?=^  \S|^\S)", COMPOSE, re.M).group(1)

    def test_its_image_carries_no_version(self):
        ai = (ROOT / "deploy" / "ai.Dockerfile").read_text(encoding="utf-8")
        self.assertNotRegex(ai, r"\nCOPY [^\n]*\bVERSION\b", "a new version would make a new image, and restart it")
        self.assertIn("ENV HP_AI_VERSION_FILE=/app/version/VERSION", ai)

    def test_bootstrap_shares_the_version_it_deployed(self):
        bootstrap = self.service("bootstrap")
        self.assertIn("HP_VERSION_DIR: /version", bootstrap)
        self.assertIn("volumes: [version:/version]", bootstrap)
        self.assertIn("{ type: volume, source: version, target: /app/version, read_only: true, volume: { nocopy: true } }",
                      self.service("ai-worker"), "read only by the AI worker, and never filled from its image")
        backend = (ROOT / "deploy" / "backend.Dockerfile").read_text(encoding="utf-8")
        self.assertIn("COPY --from=build --chown=65532:65532 /version /version", backend, "a fresh volume bootstrap can write")

    def test_a_fresh_version_volume_is_bootstraps_to_write(self):
        # Docker fills an empty volume from the first image mounting it: the
        # AI worker's root-owned folder won, and bootstrap could not write.
        ai = (ROOT / "deploy" / "ai.Dockerfile").read_text(encoding="utf-8")
        self.assertRegex(ai, r"chown 65532:65532 /app/version\b", "should its image fill it, bootstrap's user owns it")
        self.assertNotRegex(ai + COMPOSE, r"chmod [0-7]*7[0-7]*7\b", "not open to everyone")

    def test_its_speech_check_is_kept_across_restarts(self):
        self.assertIn("ai-state:/var/lib/hyplug-ai", self.service("ai-worker"))
        self.assertIn("HP_AI_STATE_DIR=/var/lib/hyplug-ai", (ROOT / "deploy" / "ai.Dockerfile").read_text(encoding="utf-8"))

    def test_a_stopped_ai_worker_finishes_the_call_it_reads(self):
        self.assertIn("stop_grace_period: 3m", self.service("ai-worker"), "Docker's 10 seconds cut a reading short")

    def test_the_core_worker_does_not_hold_up_an_update(self):
        # Its jobs end with its context at once (rolled back, run again), so
        # a long grace period would only keep the app down while "up" waits.
        self.assertNotIn("stop_grace_period", self.service("worker"))

    def test_the_speech_reader_comes_first_for_the_processor(self):
        self.assertRegex(self.service("ai-worker"), r"\n    cpu_shares: \d{4,}\n")


class TheReaderOfRecordedCalls(unittest.TestCase):
    """On a server recorded calls are read in a container of their own
    (speech), and the AI worker reads only what that one leaves to Whisper."""

    SPEECH = server_service("speech")

    def test_the_ai_worker_leaves_recordings_to_it_on_a_server_only(self):
        self.assertIn("\n      HP_AI_SPEECH: apart\n", server_service("ai-worker"))
        self.assertNotIn("HP_AI_SPEECH", COMPOSE, "on a laptop the AI worker reads them")
        self.assertNotRegex(COMPOSE, r"\n  speech:")

    def test_it_is_the_ai_workers_image_with_a_command_of_its_own(self):
        ai = re.search(r"^  ai-worker:\n((?:    .*\n|\n)+)", COMPOSE, re.M).group(1)
        for part in ("dockerfile: deploy/ai.Dockerfile", 'args: { HP_AI_DICTATION_MODEL: "${HP_AI_DICTATION_MODEL:-turbo}" }'):
            self.assertIn(part, ai)
            self.assertIn(part, self.SPEECH, "the same build, so the same image and no second download of the models")
        self.assertIn('command: ["/app/.venv/bin/python", "-m", "hiringplug_ai.speech_worker"]', self.SPEECH)
        self.assertTrue((ROOT / "ai" / "src" / "hiringplug_ai" / "speech_worker.py").exists())
        self.assertIn("HP_AI_DICTATION_PARAKEET: ${HP_AI_DICTATION_PARAKEET:-on}", self.SPEECH)
        self.assertRegex(self.SPEECH, r"HP_AI_DATABASE_URL: postgres://hp_ai:\$\{HP_DB_AI_PASSWORD:\?")
        self.assertNotIn("SECRET", self.SPEECH, "it asks no AI provider, so it holds no key to the companies' keys")
        self.assertIn("source: version, target: /app/version, read_only: true", self.SPEECH, "it says which HyPlug it runs with")

    def test_two_of_them_can_run_in_an_update(self):
        for part in ("container_name", "hostname", "ports:"):
            self.assertNotIn(f"\n    {part}", self.SPEECH, part)
        self.assertIn("stop_grace_period: 1m", self.SPEECH, "it finishes the recordings it reads")
        self.assertRegex(self.SPEECH, r"healthcheck:\n      test: \[\"CMD-SHELL\", \"test -e /tmp/speech-ready\"\]\n",
                         "an update waits for it before the old one stops")
        self.assertIn("cat /tmp/speech-ready", (ROOT / "deploy" / "update-server.sh").read_text(encoding="utf-8"))
        self.assertNotIn("start_interval", self.SPEECH, "Docker before 25 refuses it")

    def test_it_comes_first_for_the_processor_then_the_pages_people_wait_for(self):
        def shares(body):
            m = re.search(r"\n    cpu_shares: (\d+)", "\n" + body)
            return int(m.group(1)) if m else 1024
        ai = shares(re.search(r"^  ai-worker:\n((?:    .*\n|\n)+)", COMPOSE, re.M).group(1))
        self.assertEqual(shares(self.SPEECH), 262144, "the most Docker takes")
        for name in ("postgres", "api", "web"):
            self.assertGreater(shares(server_service(name)), ai, f"{name} before the AI worker's other work")
        for name in ("worker", "backup", "caddy"):
            self.assertEqual(shares(server_service(name)), 1024, name)
        self.assertNotRegex(COMPOSE + PROD, r"\n    (cpus|cpuset):", "a server with fewer processors would refuse to start it")

    def test_when_memory_runs_out_the_ai_worker_goes_first(self):
        self.assertIn("\n    oom_score_adj: 500\n", server_service("ai-worker"))
        self.assertNotRegex(COMPOSE + PROD, r"oom_score_adj: -", "a server that gives Docker fewer rights would refuse to start it")

    def test_a_restore_stops_everything_that_takes_jobs(self):
        playbook = (ROOT / "docs" / "playbooks" / "deploy-to-a-server.md").read_text(encoding="utf-8")
        self.assertIn("-f deploy/docker-compose.prod.yml stop api worker ai-worker speech\n", playbook)
        self.assertNotRegex(playbook, r"docker-compose\.prod\.yml stop api worker ai-worker\n")


class EnvValues(unittest.TestCase):
    """deploy/env-value.sh reads deploy/.env the way Docker Compose does, so the
    update script asks the right address whatever editor wrote the file."""

    def value(self, text):
        with tempfile.NamedTemporaryFile("w", suffix=".env", delete=False, newline="") as f:
            f.write(text)
        out = subprocess.run(["sh", str(ROOT / "deploy" / "env-value.sh"), "HP_DOMAIN", f.name],
                             check=True, capture_output=True, text=True)
        pathlib.Path(f.name).unlink()
        return out.stdout.strip("\n")

    def test_every_way_of_writing_the_setting(self):
        for text in (
            "HP_DOMAIN=app.example.com\n",
            'HP_DOMAIN="app.example.com"\n',
            "HP_DOMAIN='app.example.com'\n",
            "HP_DOMAIN=app.example.com\r\n",
            "export HP_DOMAIN=app.example.com\n",
            "HP_DOMAIN = app.example.com   \n",
            "HP_DOMAIN=app.example.com # the address\n",
            "HP_DOMAIN=old.example.com\nHP_DOMAIN=app.example.com\n",
            "# HP_DOMAIN=commented.example.com\nHP_DOMAIN_OTHER=x\nHP_DOMAIN=app.example.com\n",
        ):
            with self.subTest(text=text):
                self.assertEqual(self.value(text), "app.example.com")

    def test_the_update_script_asks_it(self):
        script = (ROOT / "deploy" / "update-server.sh").read_text(encoding="utf-8")
        self.assertIn("sh deploy/env-value.sh HP_DOMAIN deploy/.env", script)



class WhisperCppBuild(unittest.TestCase):
    """deploy/whisper-cpp.sh builds whisper.cpp on the server while it serves."""

    SCRIPT = ROOT / "deploy" / "whisper-cpp.sh"

    def run_script(self, target: pathlib.Path) -> subprocess.CompletedProcess:
        """Runs it with a git that only says it was asked: no network, no build."""
        bin_dir = target.parent / "fakebin"
        bin_dir.mkdir(exist_ok=True)
        git = bin_dir / "git"
        git.write_text("#!/bin/sh\necho 'would fetch whisper.cpp' >&2\nexit 3\n", encoding="utf-8")
        git.chmod(0o755)
        env = {"PATH": f"{bin_dir}:/usr/bin:/bin"}
        return subprocess.run(
            ["bash", str(self.SCRIPT), str(target)], env=env, capture_output=True, text=True, check=False
        )

    def built(self, folder: pathlib.Path, stamp: str) -> pathlib.Path:
        target = folder / "whisper.cpp"
        for part in ("bin", "all", "avx2"):
            (target / part).mkdir(parents=True)
        cli = target / "bin" / "whisper-cli"
        cli.write_text("#!/bin/sh\n", encoding="utf-8")
        cli.chmod(0o755)
        (target / "VERSION").write_text(stamp + "\n", encoding="utf-8")
        return target

    def stamp(self) -> str:
        commit = re.search(r"^COMMIT=(\w+)$", self.SCRIPT.read_text(encoding="utf-8"), re.M)
        assert commit
        digest = subprocess.run(
            ["sha256sum", str(self.SCRIPT)], capture_output=True, text=True, check=True
        ).stdout.split()[0]
        return f"{commit.group(1)} {digest}"

    def test_a_whole_build_of_this_script_is_kept(self):
        with tempfile.TemporaryDirectory() as tmp:
            target = self.built(pathlib.Path(tmp), self.stamp())
            done = self.run_script(target)
            self.assertEqual(done.returncode, 0, done.stderr)
            self.assertIn("already in", done.stdout)

    def test_a_missing_part_or_a_changed_script_builds_it_again(self):
        with tempfile.TemporaryDirectory() as tmp:
            target = self.built(pathlib.Path(tmp), self.stamp())
            (target / "avx2").rmdir()
            done = self.run_script(target)
            self.assertEqual(done.returncode, 3, "built again: avx2/ was missing")
        with tempfile.TemporaryDirectory() as tmp:
            commit_only = self.stamp().split()[0]
            done = self.run_script(self.built(pathlib.Path(tmp), commit_only))
            self.assertEqual(done.returncode, 3, "built again: by another version of this script")

    def test_it_builds_with_half_the_cpus_and_at_most_4(self):
        script = self.SCRIPT.read_text(encoding="utf-8")
        self.assertIn('jobs=${WHISPER_CPP_JOBS:-$((half < 4 ? half : 4))}', script)
        self.assertIn('-j "$jobs"', script)
        self.assertNotIn("_NPROCESSORS_ONLN)\" >/dev/null", script, "never every CPU of a serving server")

if __name__ == "__main__":
    unittest.main()
