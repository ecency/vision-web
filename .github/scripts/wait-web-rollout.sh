#!/usr/bin/env bash
# Waits for the vision_web service to finish rolling out after `docker stack deploy`.
# Usage: wait-web-rollout.sh <label> <created 0|1> <rollout 0|1>
#   label    names the environment in error messages (staging, prod)
#   created  1 when vision_web did not exist before `docker stack deploy`
#   rollout  1 when a new image was pulled or the task spec changed
#
# `docker stack deploy` returns as soon as the spec is committed to Raft, so a
# crash-on-start or a stuck rollout would otherwise pass silently. An update is
# followed through UpdateStatus: never accept an empty or `updating` reading as
# success, fail at once on rollback or pause, fail on timeout otherwise. A service
# that was just created never gets an UpdateStatus, so for one the wait is on its
# replicas instead, then a settle period that fails if its replicas drop or if more
# of its tasks fail (a task that failed once on start and came back is tolerated; a
# crash loop slower than the settle period is not caught). Every run ends by waiting
# for all desired replicas to be running, since a replica-count change scales without
# a rolling update. A docker CLI error inside a wait loop counts as "not yet".
set -euo pipefail

label="$1"
created="$2"
rollout="$3"
tries="${WAIT_TRIES:-60}"
pause="${WAIT_SLEEP:-5}"
# Longer than the image's health check can take to turn a started task unhealthy
# (retries x (interval + timeout)), so a task that passed its first check and then
# fails is still seen. Only a first deploy pays for it.
settle="${WAIT_SETTLE:-130}"

replica_count() {
  { docker service ls --filter name=vision_web --format '{{.Name}} {{.Replicas}}' 2>/dev/null || true; } | awk '$1=="vision_web"{print $2}'
}

# IDs of failed tasks. IDs, not a count: task history is capped, so a new failure
# can push out an old one and leave the count unchanged.
failed_tasks() {
  local out
  out="$(docker service ps vision_web --format '{{.ID}} {{.DesiredState}} {{.CurrentState}}')" || { echo "::error::cannot list vision_web tasks" >&2; return 1; }
  printf '%s\n' "$out" | awk '$3=="Failed"||$3=="Rejected"{print $1}' | sort
}

if [ "$created" = 1 ]; then
  echo "vision_web was created by this deploy; no UpdateStatus to follow, waiting for its tasks"
elif [ "$rollout" = 1 ]; then
  state=""
  for _ in $(seq 1 "$tries"); do
    state="$(docker service inspect vision_web --format '{{if .UpdateStatus}}{{.UpdateStatus.State}}{{end}}' 2>/dev/null || echo "")"
    case "$state" in
      completed) break ;;
      rollback_*|paused)
        echo "::error::vision_web rolled back (UpdateStatus=$state); $label still on the previous image"
        exit 1 ;;
    esac
    sleep "$pause"
  done
  if [ "$state" != "completed" ]; then
    echo "::error::vision_web did not converge within ~5m (UpdateStatus=${state:-empty}); $label may still be on the previous image"
    exit 1
  fi
  echo "vision_web converged (UpdateStatus=completed)"
else
  echo "vision_web image and task spec unchanged; no rollout expected"
fi

replicas=""
running=""
desired=""
for _ in $(seq 1 "$tries"); do
  replicas="$(replica_count)"
  running="${replicas%%/*}"; desired="${replicas#*/}"; desired="${desired%% *}"
  if [ -n "$replicas" ] && [ "$running" = "$desired" ]; then break; fi
  sleep "$pause"
done
if [ -z "$replicas" ] || [ "$running" != "$desired" ]; then
  echo "::error::vision_web replicas did not converge within ~5m (${replicas:-unknown})"
  exit 1
fi
if [ "$created" = 1 ]; then
  # A crash loop can show every replica running for a moment between restarts.
  failed_before="$(failed_tasks)" || exit 1
  sleep "$settle"
  replicas="$(replica_count)"
  running="${replicas%%/*}"; desired="${replicas#*/}"; desired="${desired%% *}"
  if [ -z "$replicas" ] || [ "$running" != "$desired" ]; then
    echo "::error::vision_web replicas dropped after starting (${replicas:-unknown}); $label is not serving the new service"
    exit 1
  fi
  failed_after="$(failed_tasks)" || exit 1
  new_failed="$(comm -13 <(printf '%s\n' "$failed_before") <(printf '%s\n' "$failed_after"))"
  new_failures="$(printf '%s\n' "$new_failed" | grep -c . || true)"
  if [ "$new_failures" -gt 0 ]; then
    echo "::error::vision_web tasks kept failing after it started ($new_failures new failed task(s)); $label is not stable"
    exit 1
  fi
fi
echo "vision_web replicas converged ($replicas)"
