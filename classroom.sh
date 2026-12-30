#!/bin/sh
set -eu
cd "$(dirname "$0")"
if ! docker compose version >/dev/null 2>&1; then
  echo 'Start Docker Desktop with Compose v2, then try again.' >&2
  exit 1
fi
compose() {
  docker compose --env-file .classroom.env "$@"
}
case "${1:-start}" in
  start)
    if [ ! -e .classroom.env ]; then
      umask 077
      secret=$(openssl rand -hex 32)
      (set -C; printf 'CLASSROOM_PASSWORD=%s\n' "$secret" > .classroom.env)
      unset secret
    fi
    compose up --build --detach --wait
    echo "Register ready at http://127.0.0.1:${REGISTER_PORT:-3000}"
    echo 'For first setup, run sh classroom.sh account create registrar admin'
    ;;
  account)
    shift
    compose exec register node staff.js "$@"
    ;;
  verify)
    if [ "$#" -ne 2 ] || [ ! -f "$2" ]; then
      echo 'Usage: sh classroom.sh verify /absolute/path/to/SmartAttendance.zip' >&2
      exit 2
    fi
    case "$2" in
      /*) file="$2" ;;
      *) file="$PWD/$2" ;;
    esac
    compose run --no-deps --rm --volume "$file:/tmp/register.zip:ro" register node restore.js /tmp/register.zip --verify
    ;;
  stop) compose down ;;
  status) compose ps ;;
  *) echo 'Usage: sh classroom.sh start | account | verify | stop | status' >&2; exit 2 ;;
esac
