# Nightly backups (hp backup -every 24h): the admin tool next to PostgreSQL's
# own pg_dump and pg_restore, of the same major version as the database, and
# rclone for the copies off the server.
FROM golang:1.27 AS build
WORKDIR /src/backend
COPY backend/go.mod backend/go.sum ./
RUN go mod download
COPY backend/ ./
RUN CGO_ENABLED=0 go build -trimpath -ldflags="-s -w" -o /out/hp ./cmd/hp

# rclone copies each backup off the server (HP_OFFSITE_*). Built from its
# release's own source with this Go and golang.org/x/net's newest fixes: the
# release image's build carries holes fixed in them since (1.209.1). The
# version is exact, so a new one comes as a change someone reviews.
FROM golang:1.27 AS rclone
WORKDIR /src/rclone
RUN git clone --quiet --depth 1 --branch v1.76.0 https://github.com/rclone/rclone.git . \
 && go get golang.org/x/net@v0.64.0 \
 && CGO_ENABLED=0 go build -trimpath -ldflags="-s -w -X github.com/rclone/rclone/fs.VersionSuffix=" -o /usr/local/bin/rclone . \
 && /usr/local/bin/rclone version

FROM postgres:16
# Debian's security fixes released since the base image was made (without
# questions: a setting file the image changed keeps its version). gosu goes:
# the image's start script uses it only to start a database as the postgres
# user, and this image never runs one (it runs hp); its old build of Go is
# what scanners flag.
RUN apt-get update \
 && DEBIAN_FRONTEND=noninteractive apt-get upgrade -y \
 && rm -rf /var/lib/apt/lists/* /usr/local/bin/gosu
COPY --from=build /out/hp /app/hp
COPY --from=rclone /usr/local/bin/rclone /usr/local/bin/rclone
CMD ["/app/hp", "backup", "-every", "24h"]
