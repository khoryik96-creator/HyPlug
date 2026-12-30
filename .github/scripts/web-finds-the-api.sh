#!/usr/bin/env bash
# The web app's image (deploy/nginx.conf) finds the API again when it comes
# back at another address, as it can after the server restarts: with the name
# looked up only once, the pages opened and every sign-in got a 502 until
# somebody restarted the web app too. Run in CI on the image just built:
#   .github/scripts/web-finds-the-api.sh hiringplug-web
# A stand-in for the API answers with its own name, at two fixed addresses of
# a network of its own.
set -euo pipefail

image=${1:?the web image}
network=hyplug-finds-the-api
subnet=${2:-10.231.77.0/24}
address=${subnet%.*}

clean() {
  docker rm -f finds-web finds-api-1 finds-api-2 >/dev/null 2>&1 || true
  docker network rm "$network" >/dev/null 2>&1 || true
}
trap clean EXIT
clean

api() { # api <its name> <its address>
  # shellcheck disable=SC2016 # $1 is for the shell in the container
  docker run -d --name "$1" --network "$network" --network-alias api --ip "$2" "$image" sh -c '
    printf "server { listen 8080; location / { return 200 \"%s \$request_uri\"; } }" "$1" >/etc/nginx/conf.d/default.conf
    exec nginx -g "daemon off;"' sh "$1" >/dev/null
}
asked="/v1/auth/session?a=b%2Fc"
# answers <what> <when>: what the web app answers a request for the API, within ten seconds or so.
answers() {
  local got="" until=$((SECONDS + 10))
  while [ "$SECONDS" -lt "$until" ]; do
    got=$(docker exec finds-web wget -q -T 3 -O - "http://127.0.0.1$asked" 2>&1 || true)
    if [ "$got" = "$1 $asked" ]; then
      echo "$2: answered by $1"
      return 0
    fi
    sleep 0.5
  done
  echo "$2: no answer from $1 within ten seconds, but \"$got\"" >&2
  docker logs --tail 5 finds-web >&2 || true
  return 1
}

docker network create --subnet "$subnet" "$network" >/dev/null
# The web app is up first: its pages open while the API is still starting.
docker run -d --name finds-web --network "$network" --dns-opt ndots:1 "$image" >/dev/null
for _ in $(seq 1 20); do
  docker exec finds-web wget -q -O /dev/null http://127.0.0.1/ 2>/dev/null && break
  sleep 0.5
done
docker exec finds-web wget -q -O /dev/null http://127.0.0.1/ || { echo "the pages do not open without the API" >&2; exit 1; }
api finds-api-1 "$address.21"
answers finds-api-1 "The API started after the web app"
docker rm -f finds-api-1 >/dev/null
api finds-api-2 "$address.22"
answers finds-api-2 "The API came back at another address"
