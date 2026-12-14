#!/usr/bin/env bash
# Checks the vision_web service around `docker stack deploy`.
#
#   wait-web-rollout.sh probe
#     Before the deploy: prints 1 when vision_web does not exist, 0 when it does.
#     Absence counts only when a docker query succeeds and lists no vision_web; a
#     query that keeps failing ends with an error, since guessing "created" would
#     skip the rollback check of an update.
#
#   wait-web-rollout.sh <label> <created 0|1> <rollout 0|1>
#     After the deploy: waits for the service to finish rolling out.
#       label    names the environment in error messages (staging, prod)
#       created  what `probe` printed before the deploy
#       rollout  1 when a new image was pulled or the task spec changed
#
# `docker stack deploy` returns as soon as the spec is committed to Raft, so a
# crash-on-start or a stuck rollout would otherwise pass silently.
#
# An update is followed through UpdateStatus: never accept an empty or `updating`
# reading as success, fail at once on rollback or pause, fail on timeout otherwise.
#
# A service that was just created never gets an UpdateStatus. For one, the wait is
# on its replicas; then the tasks running at that point are sampled through a settle
# period, and the check fails if any of them stops running, whatever its end state
# (Failed, Complete, Shutdown), or the replica count drops. A task that failed
# before the replicas first converged and was replaced is tolerated.
#
# Every run ends by waiting for all desired replicas to be running, since a
# replica-count change scales without a rolling update. A docker CLI error inside a
# wait counts as "not yet"; one that lasts to the end is reported as such.
set -euo pipefail

tries="${WAIT_TRIES:-60}"
pause="${WAIT_SLEEP:-5}"
# Longer than the image's health checks can take to stop a task that started:
# the watchdog's stale-heartbeat window, retries x (interval + timeout) of the
# HEALTHCHECK, the stop grace period, and a margin for Swarm to record the end
# state. Only a first deploy pays for it.
settle="${WAIT_SETTLE:-200}"
samples="${WAIT_SETTLE_SAMPLES:-$(( settle / (pause > 0 ? pause : 1) ))}"

# The last docker error, kept in a file because queries run in command substitutions.
err_file="$(mktemp)"
trap 'rm -f "$err_file"' EXIT
docker_err() { tail -n 1 "$err_file"; }
# Runs a docker query; on failure keeps its error and returns 1.
query() {
  local out
  if out="$("$@" 2>"$err_file.new")"; then
    rm -f "$err_file.new"
    : > "$err_file"
    printf '%s\n' "$out"
  else
    mv "$err_file.new" "$err_file"
    return 1
  fi
}

# Sets replicas, running and desired; returns 1 when docker could not be asked.
read_replicas() {
  local out
  out="$(query docker service ls --filter name=vision_web --format '{{.Name}} {{.Replicas}}')" || return 1
  replicas="$(printf '%s\n' "$out" | awk '$1=="vision_web"{print $2}')"
  running="${replicas%%/*}"; desired="${replicas#*/}"; desired="${desired%% *}"
}

converged() { [ -n "$replicas" ] && [ "$running" = "$desired" ]; }

# Sets tasks to the sorted IDs of the tasks running now; returns 1 on a docker error.
read_tasks() {
  local out
  out="$(query docker service ps vision_web --format '{{.ID}} {{.DesiredState}} {{.CurrentState}}')" || return 1
  tasks="$(printf '%s\n' "$out" | awk '$2=="Running" && $3=="Running"{print $1}' | sort)"
}

if [ "${1:-}" = probe ]; then
  for _ in $(seq 1 "$tries"); do
    if names="$(query docker service ls --filter name=vision_web --format '{{.Name}}')"; then
      if printf '%s\n' "$names" | grep -qx vision_web; then echo 0; else echo 1; fi
      exit 0
    fi
    sleep "$pause"
  done
  echo "::error::cannot tell whether vision_web exists: $(docker_err)" >&2
  exit 1
fi

label="$1"
created="$2"
rollout="$3"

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
last_read_ok=0
for _ in $(seq 1 "$tries"); do
  if read_replicas; then
    last_read_ok=1
    if converged; then break; fi
  else
    last_read_ok=0
  fi
  sleep "$pause"
done
if [ "$last_read_ok" = 0 ] || ! converged; then
  if [ "$last_read_ok" = 0 ]; then
    echo "::error::cannot read vision_web replicas: $(docker_err)"
  else
    echo "::error::vision_web replicas did not converge within ~5m (${replicas:-unknown})"
  fi
  exit 1
fi

if [ "$created" = 1 ]; then
  tasks=""
  for _ in $(seq 1 "$tries"); do
    # Every replica must be in the baseline, or a replacement started after the
    # replicas converged would go unwatched.
    if read_tasks && [ -n "$tasks" ] && [ "$(printf '%s\n' "$tasks" | grep -c .)" = "$desired" ]; then break; fi
    tasks=""
    sleep "$pause"
  done
  if [ -z "$tasks" ]; then
    reason="$(docker_err)"
    echo "::error::cannot list running vision_web tasks: ${reason:-none running}"
    exit 1
  fi
  baseline="$tasks"
  # A crash loop can show every replica running for a moment between restarts, so
  # sample all through the settle period rather than only at its end. A sample
  # docker cannot answer is skipped; the last one is retried until it is answered.
  sample=0
  retries=0
  while [ "$sample" -lt "$samples" ]; do
    sleep "$pause"
    if ! read_tasks || ! read_replicas; then
      if [ "$sample" -eq $((samples - 1)) ]; then
        retries=$((retries + 1))
        if [ "$retries" -ge "$tries" ]; then
          echo "::error::cannot check vision_web while it settles: $(docker_err)"
          exit 1
        fi
        continue
      fi
      sample=$((sample + 1))
      continue
    fi
    sample=$((sample + 1))
    gone="$(comm -23 <(printf '%s\n' "$baseline") <(printf '%s\n' "$tasks"))"
    if [ -n "$gone" ]; then
      echo "::error::vision_web task(s) stopped running after it started: $(printf '%s' "$gone" | tr '\n' ' '); $label is not stable"
      exit 1
    fi
    if ! converged; then
      echo "::error::vision_web replicas dropped after starting (${replicas:-unknown}); $label is not serving the new service"
      exit 1
    fi
  done
fi
echo "vision_web replicas converged ($replicas)"
