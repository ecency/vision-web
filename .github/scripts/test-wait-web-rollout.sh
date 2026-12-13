#!/usr/bin/env bash
set -euo pipefail

script_dir=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
waiter="$script_dir/wait-web-rollout.sh"
test_dir=$(mktemp -d)
trap 'rm -rf "$test_dir"' EXIT
mkdir -p "$test_dir/bin"

# Mock docker. Each MOCK_* variable is a space-separated sequence of answers, one per
# call; the last answer repeats. "-" stands for an empty answer.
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
case "$1 $2" in
  "service inspect") next update "${MOCK_UPDATE:--}"; echo ;;
  "service ls") echo "vision_web $(next replicas "${MOCK_REPLICAS:-1/1}")" ;;
  "service ps")
    # Desired state of each task of the service, then its current state.
    printf '%s\n' "${MOCK_TASKS:-Running Running}" | tr ',' '\n' ;;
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
  out=$(env PATH="$test_dir/bin:$PATH" MOCK_DIR="$mock_dir" WAIT_TRIES=4 WAIT_SLEEP=0 WAIT_SETTLE=0 "$@" 2>&1)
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

check "created, replicas converge" pass "converged" \
  env MOCK_UPDATE="-" MOCK_REPLICAS="0/1 1/1" MOCK_TASKS="Running Running" bash "$waiter" staging 1 1
check "created, replicas never converge" fail "did not converge" \
  env MOCK_UPDATE="-" MOCK_REPLICAS="0/1" MOCK_TASKS="Running Starting" bash "$waiter" staging 1 1
check "created, a task failed" fail "failed" \
  env MOCK_UPDATE="-" MOCK_REPLICAS="1/1" MOCK_TASKS="Running Running,Shutdown Failed" bash "$waiter" staging 1 1
check "created, a task was rejected" fail "failed" \
  env MOCK_UPDATE="-" MOCK_REPLICAS="1/1" MOCK_TASKS="Running Running,Shutdown Rejected" bash "$waiter" staging 1 1
check "created, replicas drop while settling" fail "dropped after starting" \
  env MOCK_UPDATE="-" MOCK_REPLICAS="1/1 0/1" MOCK_TASKS="Running Running" bash "$waiter" staging 1 1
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
check "no change, replicas fine" pass "no rollout expected" \
  env MOCK_REPLICAS="6/6" bash "$waiter" prod 0 0
check "no change, replicas short" fail "replicas did not converge" \
  env MOCK_REPLICAS="5/6" bash "$waiter" prod 0 0
check "update completes, replicas short" fail "replicas did not converge" \
  env MOCK_UPDATE="completed" MOCK_REPLICAS="2/3" bash "$waiter" prod 0 1

echo "$pass passed, $fail failed"
[ "$fail" -eq 0 ]
