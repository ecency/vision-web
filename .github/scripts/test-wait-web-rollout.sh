#!/usr/bin/env bash
set -euo pipefail

script_dir=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
waiter="$script_dir/wait-web-rollout.sh"
test_dir=$(mktemp -d)
trap 'rm -rf "$test_dir"' EXIT
mkdir -p "$test_dir/bin"

# Mock docker. Each MOCK_* variable is a space-separated sequence of answers, one per
# call; the last answer repeats. "-" is an empty answer, "ERR" a failing command.
#   MOCK_NAMES     `service ls` with the name only (probe): service names, "," between
#   MOCK_REPLICAS  `service ls` with replicas: "running/desired"
#   MOCK_UPDATE    `service inspect`: UpdateStatus state
#   MOCK_TASKS     `service ps`: task lines split by ",", "_" for a space
#                  (task ID, desired state, current state)
cat > "$test_dir/bin/docker" <<'MOCK'
#!/usr/bin/env bash
set -euo pipefail
next() {
  local name="$1" seq="$2" count_file="$MOCK_DIR/$1.count" n i=0 item last=""
  n=$(cat "$count_file" 2>/dev/null || echo 0)
  echo $((n + 1)) > "$count_file"
  for item in $seq; do
    last="$item"
    if [ "$i" -eq "$n" ]; then break; fi
    i=$((i + 1))
  done
  [ "$last" = "-" ] && last=""
  printf '%s' "$last"
}
fail_if_err() {
  if [ "$1" = ERR ]; then echo "Error response from daemon: rpc error: $2" >&2; exit 1; fi
}
case "$1 $2" in
  "service inspect") next update "${MOCK_UPDATE:--}"; echo ;;
  "service ls")
    if [ "${*: -1}" = '{{.Name}}' ]; then
      a="$(next names "${MOCK_NAMES:-vision_web}")"; fail_if_err "$a" names
      printf '%s\n' "$a" | tr ',' '\n'
    else
      a="$(next replicas "${MOCK_REPLICAS:-1/1}")"; fail_if_err "$a" replicas
      echo "vision_web $a"
    fi ;;
  "service ps")
    a="$(next tasks "${MOCK_TASKS:-t1_Running_Running}")"; fail_if_err "$a" tasks
    printf '%s\n' "$a" | tr ',_' '\n ' ;;
  *) echo "Unexpected docker command: $*" >&2; exit 1 ;;
esac
MOCK
chmod +x "$test_dir/bin/docker"

pass=0
fail=0
check() {
  local name="$1" expect="$2" pattern="$3"
  shift 3
  local out rc mock_dir
  mock_dir=$(mktemp -d "$test_dir/case.XXXX")
  set +e
  out=$(env PATH="$test_dir/bin:$PATH" MOCK_DIR="$mock_dir" WAIT_TRIES=4 WAIT_SLEEP=0 WAIT_SETTLE_SAMPLES=4 "$@" 2>&1)
  rc=$?
  set -e
  if { [ "$expect" = pass ] && [ "$rc" -eq 0 ]; } || { [ "$expect" = fail ] && [ "$rc" -ne 0 ]; }; then
    if printf '%s' "$out" | grep -q -- "$pattern"; then
      pass=$((pass + 1)); echo "ok   $name"; return
    fi
  fi
  fail=$((fail + 1))
  echo "FAIL $name (exit $rc, expected $expect, wanted output matching: $pattern)"
  printf '%s\n' "$out" | sed 's/^/     /'
}

# probe: does vision_web exist before the deploy?
check "probe, service exists" pass "^0$" \
  env MOCK_NAMES="vision_web" bash "$waiter" probe
check "probe, no services" pass "^1$" \
  env MOCK_NAMES="-" bash "$waiter" probe
check "probe, only a name sharing the prefix" pass "^1$" \
  env MOCK_NAMES="vision_web_old,vision_vapi" bash "$waiter" probe
check "probe, docker error then answer" pass "^0$" \
  env MOCK_NAMES="ERR vision_web" bash "$waiter" probe
check "probe, docker keeps failing" fail "cannot tell whether vision_web exists: Error response" \
  env MOCK_NAMES="ERR" bash "$waiter" probe

# created service
check "created, replicas converge and stay" pass "converged" \
  env MOCK_REPLICAS="0/1 1/1" bash "$waiter" staging 1 1
check "created, replicas never converge" fail "did not converge" \
  env MOCK_REPLICAS="0/1" bash "$waiter" staging 1 1
check "created, failure before converging is tolerated" pass "converged" \
  env MOCK_TASKS="t2_Running_Running,t1_Shutdown_Failed" bash "$waiter" staging 1 1
check "created, task fails while settling" fail "stopped running after it started: t1" \
  env MOCK_TASKS="t1_Running_Running t1_Running_Running t2_Running_Running,t1_Shutdown_Failed" bash "$waiter" staging 1 1
check "created, task exits cleanly while settling" fail "stopped running after it started: t1" \
  env MOCK_TASKS="t1_Running_Running t1_Running_Running t2_Running_Running,t1_Shutdown_Complete" bash "$waiter" staging 1 1
check "created, replicas drop for one sample" fail "dropped after starting (0/1)" \
  env MOCK_REPLICAS="1/1 1/1 0/1 1/1" bash "$waiter" staging 1 1
check "created, docker hiccup while settling" pass "converged" \
  env MOCK_TASKS="t1_Running_Running ERR t1_Running_Running" bash "$waiter" staging 1 1
check "created, docker down at the end of settling" fail "cannot check vision_web while it settles: Error response" \
  env MOCK_TASKS="t1_Running_Running t1_Running_Running ERR" bash "$waiter" staging 1 1
check "created, no task running and no docker error" fail "cannot list running vision_web tasks: none running" \
  env MOCK_TASKS="ERR -" bash "$waiter" staging 1 1
check "created, baseline waits for every replica" pass "converged (2/2)" \
  env MOCK_REPLICAS="2/2" MOCK_TASKS="t1_Running_Running t1_Running_Running,t2_Running_Running" bash "$waiter" staging 1 1
check "created, a replica never joins the baseline" fail "cannot list running vision_web tasks" \
  env MOCK_REPLICAS="2/2" MOCK_TASKS="t1_Running_Running" bash "$waiter" staging 1 1
check "created, cannot list tasks" fail "cannot list running vision_web tasks: Error response" \
  env MOCK_TASKS="ERR" bash "$waiter" staging 1 1

# update
check "update completes" pass "UpdateStatus=completed" \
  env MOCK_UPDATE="updating completed" bash "$waiter" staging 0 1
check "update rolls back" fail "rolled back (UpdateStatus=rollback_started); staging" \
  env MOCK_UPDATE="updating rollback_started" bash "$waiter" staging 0 1
check "update paused" fail "rolled back (UpdateStatus=paused); prod" \
  env MOCK_UPDATE="paused" bash "$waiter" prod 0 1
check "update never reports" fail "UpdateStatus=empty" \
  env MOCK_UPDATE="-" bash "$waiter" staging 0 1
check "update stuck updating" fail "UpdateStatus=updating" \
  env MOCK_UPDATE="updating" bash "$waiter" staging 0 1
check "update completes, replicas short" fail "replicas did not converge" \
  env MOCK_UPDATE="completed" MOCK_REPLICAS="2/3" bash "$waiter" prod 0 1

# no change
check "no change, replicas fine" pass "no rollout expected" \
  env MOCK_REPLICAS="6/6" bash "$waiter" prod 0 0
check "no change, replicas short" fail "replicas did not converge" \
  env MOCK_REPLICAS="5/6" bash "$waiter" prod 0 0
check "docker hiccup inside the replica wait" pass "converged (1/1)" \
  env MOCK_REPLICAS="ERR 1/1" bash "$waiter" prod 0 0
check "docker down after one short reading" fail "cannot read vision_web replicas: Error response" \
  env MOCK_REPLICAS="0/1 ERR" bash "$waiter" prod 0 0
check "docker down for the whole replica wait" fail "cannot read vision_web replicas: Error response" \
  env MOCK_REPLICAS="ERR" bash "$waiter" prod 0 0

echo "$pass passed, $fail failed"
[ "$fail" -eq 0 ]
