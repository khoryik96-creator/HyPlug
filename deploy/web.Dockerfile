# The web app: built once, served by nginx, which also forwards /v1 to the API.
FROM node:26-slim AS build
WORKDIR /web
COPY web/package.json web/pnpm-lock.yaml ./
# pnpm in the version package.json names: Node 26 no longer brings corepack, which saw to it before.
RUN npm install --global "$(node -p 'require("./package.json").packageManager')"
RUN pnpm install --frozen-lockfile
COPY web/ ./
# vite.config.ts reads HyPlug's version (shown in the top bar) and the security headers (for `vite preview`).
COPY VERSION /VERSION
# What's new in each version, shown in the app after an update (web/whatsNew.ts).
COPY docs/whats-new.md /docs/whats-new.md
COPY deploy/security-headers.conf /deploy/security-headers.conf
# The LinkedIn companion, zipped into the app for its download button, and
# packaged for the Chrome Web Store with its icons (extension/store).
COPY extension/linkedin-companion /extension/linkedin-companion
COPY extension/store /extension/store
RUN pnpm run build

# nginx's stable branch (even minor number), which gets security fixes; a
# mainline branch (odd) stops getting them once the next one is out.
FROM nginx:1.30-alpine
# Alpine's security fixes released since the base image was made.
RUN apk upgrade --no-cache
COPY deploy/nginx.conf /etc/nginx/conf.d/default.conf
COPY deploy/security-headers.conf /etc/nginx/security-headers.conf
COPY --from=build /web/dist /usr/share/nginx/html
