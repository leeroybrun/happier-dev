#!/usr/bin/env bash
# Worker-side implementation. The controller streams this program over SSH.
set -euo pipefail

fail() { printf '%s\n' "$*" >&2; exit 1; }
seat_slice=happier-qa.slice
seat_refresh_ref=refs/worktree/happier-last-successful-refresh

seat_unit() {
  local role=metro
  if [[ $2 != app ]]; then role=server; fi
  printf 'app-seat-%s-%s.service\n' "$1" "$role"
}

require_owner() {
  local recorded_owner
  [[ -f "$1/owner" ]] && { IFS= read -r recorded_owner < "$1/owner"; } &&
    [[ $recorded_owner == "$2" ]] || fail 'Seat does not belong to this lane'
}

prepare() {
  local state="$1/app-seats" owner=$2 mode=$3 label=$4 seat="$1/app-seats/$4"
  umask 077
  mkdir -p "$state"
  (
    flock 7
    if ! git -C "$state/source.git" rev-parse --is-bare-repository >/dev/null 2>&1; then
      git init --quiet --bare "$state/source.git"
    fi
  ) 7>"$state/source-init.lock"
  mkdir "$seat"
  printf '%s\n%s\n' "$owner" "$mode" > "$seat/owner"
}

seat_upstream=https://github.com/happier-dev/happier.git

fetch_base() {
  local repo="$1/app-seats/source.git" base=$2
  (
    flock 7
    if ! git -C "$repo" cat-file -e "$base^{commit}" 2>/dev/null; then
      GIT_TERMINAL_PROMPT=0 GIT_CONFIG_GLOBAL=/dev/null GIT_CONFIG_SYSTEM=/dev/null \
        git -C "$repo" -c credential.helper= fetch --no-tags --depth=1 \
        "$seat_upstream" "$base:refs/app-seats/bases/$base"
    fi
  ) 7>"$repo/app-seat-shallow.lock"
}

list_seats() {
  local state="$1/app-seats" owner=$2 filter=${3-} metadata label recorded mode unit status entry age home_url app_url
  local -a journal_units
  for metadata in "$state"/*/owner; do
    [[ -f "$metadata" ]] || continue
    { read -r recorded && read -r mode; } < "$metadata" || continue
    [[ $recorded == "$owner" && ( $mode == app || $mode == home || $mode == both ) ]] || continue
    label=${metadata%/owner}; label=${label##*/}
    [[ -z "$filter" || $label == "$filter" ]] || continue
    unit=$(seat_unit "$label" "$mode")
    status=$(systemctl --user is-active "$unit" || true)
    journal_units=(-u "$unit")
    if [[ $mode == both ]]; then journal_units+=(-u "$(seat_unit "$label" app)"); fi
    entry=$(journalctl --user "${journal_units[@]}" -n 1 -o short-unix --no-pager -q | head -n 1)
    age=unknown
    if [[ $entry =~ ^([0-9]+)\. ]]; then age="$(( $(date +%s) - BASH_REMATCH[1] ))s"; fi
    home_url=- app_url=-
    if [[ -f "${metadata%/owner}/urls" ]]; then
      read -r home_url app_url _ < "${metadata%/owner}/urls"
    fi
    printf '%s\t%s\t%s\t%s\t%s\t%s\n' "$label" "$mode" "${status:-unknown}" "$age" "$home_url" "$app_url"
  done
}

require_inactive_seat_units() {
  local label=$1 unit properties key value active main_pid control_pid
  for unit in "$(seat_unit "$label" home)" "$(seat_unit "$label" app)" "app-seat-$label-install.service"; do
    active= main_pid= control_pid=
    properties=$(systemctl --user show "$unit" -p ActiveState -p MainPID -p ControlPID) ||
      fail "Could not verify unit $unit"
    while IFS='=' read -r key value; do
      case "$key" in
        ActiveState) active=$value ;;
        MainPID) main_pid=$value ;;
        ControlPID) control_pid=$value ;;
      esac
    done <<< "$properties"
    if [[ ( $active != inactive && $active != failed ) || $main_pid != 0 || $control_pid != 0 ]]; then
      local pid=$main_pid
      if [[ -z "$pid" || $pid == 0 ]]; then pid=$control_pid; fi
      if [[ -z "$pid" || $pid == 0 ]]; then pid=unavailable; fi
      fail "Seat $label has a live or unverified unit $unit (PID $pid, state $active)"
    fi
  done
}

require_unused_seat_resources() {
  local seat=$1 label=$2 action=${3-}
  [[ -d "$seat/checkout" || -f "$seat/urls" ]] || return 0
  local process_source=${HAPPIER_QA_CHECKOUT_PATHNAMES-} consumer_source=${HAPPIER_QA_SEAT_CONSUMERS-}
  if [[ -z $process_source || -z $consumer_source ]]; then
    local here
    here=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
    process_source=$(<"$here/../utils/proc/process_pathnames.mjs")
    consumer_source=$(<"$here/app-seat-consumers.mjs")
  fi
  local program='
    const [processSource, consumerSource, seat, ownerUid, procRoot, ...ownUnits] = process.argv.slice(1);
    const load = source => import("data:text/javascript;base64," + Buffer.from(source).toString("base64"));
    try {
      const { findSeatConsumer } = await load(consumerSource);
      const consumer = findSeatConsumer({
        seat, ownerUid: ownerUid === "-" ? undefined : Number(ownerUid), ownUnits, procRoot,
      }, await load(processSource));
      if (consumer) {
        const unit = consumer.unit ? " (" + consumer.unit + ")" : "";
        console.error("HSTACK_SEAT_IN_USE: PID " + consumer.pid + unit + " uses seat " + consumer.resource);
        process.exitCode = 1;
      }
    } catch (error) {
      console.error("HSTACK_SEAT_OBSERVATION_UNAVAILABLE: " + error.message);
      process.exitCode = ["EACCES", "EPERM"].includes(error.code) ? 3 : 1;
    }
  '
  local uid=$EUID result observation
  if [[ $action == --retire-legacy ]]; then uid=-; fi
  local -a observer=("$(command -v node)" --input-type=module -e "$program" --
    "$process_source" "$consumer_source" "$seat" "$uid" "${HAPPIER_QA_SEAT_PROC_ROOT:-/proc}"
    "$(seat_unit "$label" home)" "$(seat_unit "$label" app)" "app-seat-$label-install.service")
  # The legacy administrative path also checks borrowers under other accounts.
  if [[ $action != --retire-legacy ]]; then
    observation=$("${observer[@]}" 2>&1) && return 0
    result=$?
    if [[ $result != 3 ]]; then
      printf '%s\n' "$observation" >&2
      return "$result"
    fi
  fi
  sudo -n -- "${observer[@]}"
}

retire_legacy_checkout() (
  local state=$1 seat=$2 label=$3 checkout="$2/checkout"
  flock 8 || fail "Could not lock legacy seat $label"
  [[ -f "$seat/stopped" && ! -e "$seat/checkout.lock" && ! -L "$seat/checkout.lock" ]] ||
    fail "Seat $label must be stopped and have a legacy checkout"
  [[ -d "$checkout" && ! -L "$checkout" ]] || fail "No legacy checkout for $label"
  require_inactive_seat_units "$label"
  require_unused_seat_resources "$seat" "$label" --retire-legacy || return "$?"
  git -C "$state/source.git" worktree remove --force "$checkout" || return "$?"
  printf 'Retired legacy checkout %s\n' "$label"
) 8>>"$2/operation.lock"

valid_seat_port() {
  [[ $1 =~ ^[0-9]{4}$ ]] && (( 10#$1 >= 9480 && 10#$1 <= 9599 ))
}

seat_route_kind() {
  local port=$1 backend=$2 config
  config=$(sudo -n tailscale serve status --json) || return
  node -e '
    const [json, port, backend] = process.argv.slice(1);
    const config = JSON.parse(json) ?? {};
    const rules = Object.entries(config.Web ?? {}).filter(([key]) => key.endsWith(":" + port));
    const tcp = config.TCP?.[port];
    if (!tcp && rules.length === 0) console.log("absent");
    else if (tcp?.HTTPS === true && rules.length === 1 && !config.AllowFunnel?.[rules[0][0]] &&
      Object.keys(rules[0][1].Handlers ?? {}).length === 1 &&
      rules[0][1].Handlers["/"]?.Proxy === "http://127.0.0.1:" + backend) console.log("seat");
    else console.log("foreign");
  ' "$config" "$port" "$backend"
}

# The caller holds the same pair lock as claim_seat_port until teardown settles.
release_seat_ingress() {
  local state=$1 port=$2 backend=$3 action=$4 kind sockets record pairs
  kind=$(seat_route_kind "$port" "$backend") || fail "Could not inspect Serve on $port"
  if [[ $kind == foreign ]]; then
    [[ $action == stop ]] || fail "Port $port has a different or shared Serve route"
    return
  fi
  if [[ $kind == absent && $action == stop ]]; then return; fi
  for record in "$state"/*/ports; do
    [[ -f "$record" && ! -e "${record%/ports}/stopped" ]] || continue
    pairs=$(<"$record") || fail "Could not read the seat claim in $record"
    if [[ $'\n'"$pairs"$'\n' == *$'\n'"$port $backend"$'\n'* ]]; then
      # The stopped seat can retire its checkout after another seat claims this pair.
      [[ $action == stop ]] && return 0
      fail "Port pair $port/$backend belongs to an unstopped seat: ${record%/ports}"
    fi
  done
  sockets=$(ss -ltnH "sport = :$backend") || fail "Could not inspect listeners on $backend"
  [[ -z "$sockets" ]] || fail "Port pair $port/$backend still has a backend listener"
  if [[ $kind == seat ]]; then
    sudo -n tailscale serve --bg "--https=$port" off >&2 || fail "Could not remove Serve on $port"
    printf 'Released Serve pair %s/%s\n' "$port" "$backend"
  fi
}

release_seat_stack_ports() {
  local storage=$1 stack=$2 expected_pin=${3-}
  [[ -d "$storage/$stack" ]] || return 0
  node --input-type=module - "${HAPPIER_QA_SEAT_STACK_REPO:?Missing Stack port owner checkout}" "$storage" "$stack" "$expected_pin" <<'JS'
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
const [, , repo, storage, stack, expectedPin] = process.argv;
const stackModule = path => import(pathToFileURL(join(repo, 'apps/stack/scripts', path)));
const [
  { ensureEnvFilePruned },
  { readPinnedServerPortFromEnvFile },
  { releaseStackServicePortReservations },
] = await Promise.all([
  stackModule('utils/env/env_file.mjs'),
  stackModule('utils/server/port.mjs'),
  stackModule('utils/stack/runtime_ports.mjs'),
]);
const envPath = join(storage, stack, 'env');
if (expectedPin) {
  const actualPin = await readPinnedServerPortFromEnvFile(envPath);
  if (actualPin === null) process.exit(0);
  if (actualPin !== Number(expectedPin)) throw new Error(`${stack} holds port ${actualPin}, not ${expectedPin}`);
}
await releaseStackServicePortReservations({ stackStorageDir: storage, stackName: stack });
await ensureEnvFilePruned({ envPath, removeKeys: ['HAPPIER_STACK_SERVER_PORT'] });
if (expectedPin) console.log(`Released Stack pin ${expectedPin} for ${stack}`);
JS
}

reclaim_seat_ports() {
  local root=$1 state="$1/app-seats" port backend label result=0
  shift
  local -a orphan_labels=()
  while [[ $# -gt 0 && $1 != -- ]]; do
    [[ $1 =~ ^[a-z0-9]+(-[a-z0-9]+)*$ && ${#1} -le 40 ]] || fail 'Invalid orphan Stack label'
    orphan_labels+=("$1")
    shift
  done
  [[ $# -ge 2 && $1 == -- ]] || fail 'Pass at least one seat ingress port'
  shift
  (( ${#orphan_labels[@]} == 0 || $# == 1 )) || fail 'Orphan Stack pins require one ingress port'
  for port; do valid_seat_port "$port" || fail "Invalid seat port $port"; done
  for port; do
    backend=$((port + 10000))
    (
      flock 9 || fail "Could not lock port pair $port/$backend"
      for label in "${orphan_labels[@]}"; do
        [[ ! -e "$state/$label" && ! -L "$state/$label" ]] || fail "Seat $label has a record"
        require_inactive_seat_units "$label"
      done
      release_seat_ingress "$state" "$port" "$backend" reclaim
      for label in "${orphan_labels[@]}"; do
        release_seat_stack_ports "$root/stack-state" "app-seat-$label" "$backend" ||
          fail "Could not release the Stack pin for $label"
      done
    ) 9>"$state/port-$port.lock" || result=1
  done
  return "$result"
}

stop_seat() {
  local state="$1/app-seats" owner=$2 label=$3 mode unit port backend
  local keep_checkout=${4-}
  local seat="$state/$label" stack="app-seat-$label"
  local storage="$1/stack-state"
  require_owner "$seat" "$owner"
  if [[ $keep_checkout == --retire-legacy ]]; then
    retire_legacy_checkout "$state" "$seat" "$label"
    return
  fi
  mode=$(sed -n '2p' "$seat/owner")
  unit=$(seat_unit "$label" "$mode")
  (
    flock 8 || fail "Could not lock seat $label"
    require_unused_seat_resources "$seat" "$label" || exit "$?"
    touch "$seat/stopped" || fail "Could not mark seat $label stopped"
    if systemctl --user is-active --quiet "app-seat-$label-install.service"; then
      systemctl --user stop "app-seat-$label-install.service" || fail "Could not stop the $label installer"
    fi
    if systemctl --user is-active --quiet "$unit"; then
      systemctl --user stop "$unit" || fail "Could not stop $unit"
    fi
    if [[ $mode == both ]] && systemctl --user is-active --quiet "$(seat_unit "$label" app)"; then
      systemctl --user stop "$(seat_unit "$label" app)" || fail "Could not stop the $label Metro unit"
    fi
    rm -f -- "$seat/urls"
  ) 8>"$seat/operation.lock" || return "$?"
  if [[ -f "$seat/ports" ]]; then
    while read -r port backend; do
      valid_seat_port "$port" && [[ $backend == "$((port + 10000))" ]] || fail "Invalid port pair recorded for $label"
      (
        flock 9 || fail "Could not lock port pair $port/$backend"
        release_seat_ingress "$state" "$port" "$backend" stop >&2
      ) 9>"$state/port-$port.lock" || return "$?"
    done < "$seat/ports"
  fi
  release_seat_stack_ports "$storage" "$stack" || fail "Could not release the Stack ports for $label"
  rm -f -- "$seat/ports" || fail "Could not remove the port claim for $label"
  # Older checkouts may have borrowers that do not take a checkout lock.
  if [[ $keep_checkout != --keep-checkout && -f "$seat/checkout.lock" ]]; then (
    if ! flock -n 7; then
      printf 'Seat %s checkout is in use. Retry stop after its user exits.\n' "$label" >&2
    elif [[ -d "$seat/checkout" ]] && ! git -C "$state/source.git" worktree remove --force "$seat/checkout"; then
      printf 'Seat %s checkout could not be retired. Retry stop.\n' "$label" >&2
    fi
  ) 7<"$seat/checkout.lock"
  fi
  printf 'Stopped %s\n' "$label"
}

claim_seat_port() {
  local state=$1 reserved_ports=$2 port backend lock serve_config
  local -n selected_port=$3
  # Hold each chosen pair until its service has bound and Serve has claimed it.
  for port in {9480..9599}; do
    backend=$((port + 10000))
    [[ " $reserved_ports " != *" $backend "* ]] || continue
    exec {lock}>"$state/port-$port.lock"
    if flock -n "$lock" && [[ -z $(ss -ltnH "( sport = :$port or sport = :$backend )") ]]; then
      serve_config=$(sudo -n tailscale serve status --json)
      if node -e 'const c = JSON.parse(process.argv[1]); process.exit(c?.TCP?.[process.argv[2]] ? 1 : 0)' "$serve_config" "$port"; then
        selected_port=$port
        return
      fi
    fi
    exec {lock}>&-
  done
  fail 'No free seat port pair'
}

publish_seat_ingress() {
  local kind=$1 unit=$2 dns=$3 seat=$4 https_port=$5 backend=$6
  local status_route="http://127.0.0.1:$backend/status" response cgroup pid found=false
  if [[ $kind == home ]]; then status_route="http://127.0.0.1:$backend/health"; fi
  printf 'Waiting for %s on port %s\n' "$unit" "$backend" >&2
  while :; do
    systemctl --user is-active --quiet "$unit" ||
      fail "$unit exited. On $dns run journalctl --user -u $unit -n 100 --no-pager."
    if response=$(curl -fsS --max-time 2 "$status_route" 2>/dev/null); then
      if [[ $kind == home || $response == packager-status:running ]]; then break; fi
    fi
    sleep 2
  done
  cgroup=$(systemctl --user show "$unit" --property=ControlGroup --value)
  while read -r pid; do
    [[ -n "$pid" ]] || continue
    [[ -n "$cgroup" ]] && awk -F: -v unit="$cgroup" '$3 == unit || index($3, unit "/") == 1 { found = 1 } END { exit !found }' "/proc/$pid/cgroup" ||
      fail "Listener PID $pid on port $backend is outside $unit"
    found=true
  done < <(ss -ltnpH "sport = :$backend" | grep -oE 'pid=[0-9]+' | cut -d= -f2 | sort -u)
  "$found" || fail "No listener PID identified on seat port $backend"

  flock 8
  [[ ! -e "$seat/stopped" ]] || fail "Seat ${seat##*/} was stopped"
  sudo -n tailscale serve --bg "--https=$https_port" "http://127.0.0.1:$backend" >&2
  flock -u 8
}

# Uses the calling launch or refresh's variables.
publish_seat() {
  if [[ $mode == both ]]; then
    publish_seat_ingress home "$unit" "$dns" "$seat" "$https_port" "$backend"
    publish_seat_ingress app "$unit" "$dns" "$seat" "$app_https" "$app_backend"
  else
    publish_seat_ingress "$mode" "$unit" "$dns" "$seat" "$https_port" "$backend"
  fi
}

# Install the seat's dependencies in its checkout (the current directory).
# Uses the calling launch or refresh's seat, label, mode, revision, report and
# warning variables.
install_seat_checkout() {
  local pinned_pnpm
  pinned_pnpm=$(node -p "require('./package.json').packageManager.match(/^pnpm@([^+]+)\\+/)[1]")
  if [[ $(cd / && pnpm --version) != "$pinned_pnpm" ]]; then
    export npm_config_prefix="$seat/pnpm"
    export PATH="$npm_config_prefix/bin:$PATH"
    node scripts/ci/setup-pnpm.mjs >&2
  fi

  local -a install_flags=(--filter '@happier-dev/stack...')
  if [[ $mode != app ]]; then install_flags+=(--filter '@happier-dev/server...' --ignore-scripts); fi
  if [[ $mode != home ]]; then install_flags+=(--filter '@happier-dev/app...'); fi
  [[ ! -e "$seat/stopped" ]] || fail "Seat $label was stopped"
  if systemd-run --user --slice="$seat_slice" --unit="app-seat-$label-install" --wait --pipe --collect \
      -p "WorkingDirectory=$checkout" --setenv="PATH=$PATH" --setenv="HOME=$HOME" --setenv=CI=1 \
      --setenv="pnpm_config_store_dir=$pnpm_config_store_dir" \
      --setenv=HAPPIER_INSTALL_SCOPE=agents,cli-common,connection-supervisor,model-packs,peer-mediation,plugin-sdk,protocol,release-runtime,session-core,transfers \
      pnpm "${install_flags[@]}" install --frozen-lockfile "--store-dir=$pnpm_config_store_dir" \
      2>&1 | tee "$report" >&2; then
    :
  else
    local install_exit=$?
    [[ $mode == app ]] || fail "Home install failed (exit $install_exit). See $report."
    [[ -d node_modules/.pnpm ]] &&
      node -e "for (const name of ['expo', 'react-native', 'react-dom']) require.resolve(name, { paths: ['./apps/ui'] })" &&
      grep -Eq 'ELIFECYCLE|ERR_PNPM_RECURSIVE_RUN_FIRST_FAIL|ERR_PNPM_EXECUTOR_LIFECYCLE_SCRIPT_FAILED' "$report" &&
      ! grep -Eq 'ERR_PNPM_(FETCH|NO_MATCHING_VERSION|LOCKFILE|OUTDATED_LOCKFILE)|ENOSPC' "$report" ||
      fail "Install failed before a usable App dependency tree was established (exit $install_exit). See $report."
    warning="postinstall exit $install_exit ($report)"
    printf 'Warning: %s\n' "$warning" >&2
  fi

  # PDFJS-GEN-DRIFT-1218: Stack preparation can regenerate this tracked output
  # after the scoped install, so apply the exception before starting Stack.
  local pdf_bundle=apps/ui/sources/components/ui/media/pdf/pdfjsWebViewBundle.generated.ts
  if [[ $mode != home ]] && git ls-files --error-unmatch -- "$pdf_bundle" >/dev/null 2>&1; then
    git update-index --assume-unchanged -- "$pdf_bundle"
  fi
  [[ $(git rev-parse HEAD) == "$revision" && -z $(git status --porcelain) ]] ||
    fail "App checkout must be clean at $revision"
}

# Start the seat's Stack service. Uses the calling launch or refresh's unit,
# seat, checkout, hstack, stack and service_args variables.
start_seat_service() {
  systemd-run --user --slice="$seat_slice" --unit="$unit" -p KillMode=control-group -p "WorkingDirectory=$checkout" \
    --setenv="PATH=$PATH" --setenv="HOME=$HOME" --setenv="HAPPIER_STACK_STORAGE_DIR=$HAPPIER_STACK_STORAGE_DIR" \
    --setenv="pnpm_config_store_dir=$pnpm_config_store_dir" \
    flock --shared --no-fork "$seat/checkout.lock" "$(command -v node)" "$hstack" stack dev "$stack" "${service_args[@]}" \
    --no-daemon --no-dev-targets --no-browser --no-watch >&2
}

# Set hstack and service_args for a seat's Stack service.
set_seat_service_command() {
  local mode=$1 checkout=$2 public_url=$3 peer_origin=$4 home_ui=$5
  if [[ $mode == app ]]; then
    hstack="$checkout/apps/stack/bin/hstack.mjs"
    service_args=(--no-server "--server-url=$peer_origin")
  else
    hstack="$checkout/apps/stack/scripts/repo_local.mjs"
    service_args=(--loopback "--server-public-url=$public_url")
    if [[ $mode == home && $home_ui == false ]]; then service_args+=(--no-ui); fi
  fi
}

launch() {
  local target_home=$1 owner=$2 mode=$3 label=$4 revision=$5 peer_origin=$6 home_wait=$7 dns=$8 home_ui=$9
  shift 9
  local seat="$target_home/app-seats/$label" checkout_guard
  local repo="$target_home/app-seats/source.git" stack="app-seat-$label"
  local unit
  unit=$(seat_unit "$label" "$mode")
  local https_port backend app_https app_backend
  local report="$seat/install.log" warning=none

  require_owner "$seat" "$owner"
  umask 077
  local checkout="$seat/checkout"
  # The launch process protects the worktree until systemd has taken over.
  exec {checkout_guard}>>"$seat/checkout.lock"
  flock -s "$checkout_guard"
  [[ ! -e "$seat/stopped" ]] || fail "Seat $label was stopped"
  export PATH="$target_home/cache/pnpm-toolchain/bin:$PATH"
  export HAPPIER_STACK_STORAGE_DIR="$target_home/stack-state"
  if [[ -f "$seat/source.bundle" ]]; then
    git -C "$repo" -c gc.auto=0 fetch --no-tags "$seat/source.bundle" "refs/heads/seat:refs/app-seats/revisions/$revision"
    rm "$seat/source.bundle"
  fi
  git -C "$repo" worktree add --detach "$checkout" "$revision" >&2
  cd "$checkout"
  install_seat_checkout

  local reserved_ports
  reserved_ports=$(node --input-type=module -e '
    import { collectReservedStackPorts } from "./apps/stack/scripts/stack/port_reservation.mjs";
    console.log([...await collectReservedStackPorts()].join(" "));
  ')
  claim_seat_port "$target_home/app-seats" "$reserved_ports" https_port
  backend=$((https_port + 10000))

  local hstack="$checkout/apps/stack/bin/hstack.mjs"
  local url="https://$dns:$https_port" home_url=- app_url=-
  local -a service_args expo_env=()
  if [[ $mode == both ]]; then
    claim_seat_port "$target_home/app-seats" "$reserved_ports $backend" app_https
    app_backend=$((app_https + 10000))
    app_url="https://$dns:$app_https"
    peer_origin=$app_url
  elif [[ $mode == app ]]; then
    app_url=$url
    app_backend=$backend
  fi
  if [[ $app_url != - ]]; then
    expo_env=("HAPPIER_STACK_EXPO_DEV_PORT=$app_backend"
      HAPPIER_STACK_EXPO_HOST=localhost "EXPO_PACKAGER_PROXY_URL=$app_url")
  fi
  exec 8>"$seat/operation.lock"
  flock 8
  [[ ! -e "$seat/stopped" ]] || fail "Seat $label was stopped"
  printf '%s %s\n' "$https_port" "$backend" > "$seat/ports"
  if [[ $mode == both ]]; then printf '%s %s\n' "$app_https" "$app_backend" >> "$seat/ports"; fi
  # Attach the configured peer to the existing seat record. A consumer is
  # considered live only if its actual service cgroup still holds a process.
  printf '%s %s %s\n' - - "$peer_origin" > "$seat/urls"
  if [[ $mode != app ]]; then
    home_url=$url
    local public_url=$url pair
    local -a stack_env=()
    for pair; do
      case "$pair" in
        HAPPIER_PUBLIC_SERVER_URL=*) public_url=${pair#*=} ;;
        *) stack_env+=("$pair") ;;
      esac
    done
    set_seat_service_command "$mode" "$checkout" "$public_url" "$peer_origin" "$home_ui"
    node packages/protocol/scripts/generate-embedded-feature-policies.mjs >&2
    node "$hstack" stack new "$stack" --repo="$checkout" --server=happier-server-light --db-provider=sqlite \
      "--port=$backend" --no-copy-auth --non-interactive >&2
    node "$hstack" stack env "$stack" set HAPPIER_STACK_RUNTIME_MODE=direct \
      "HAPPIER_PUBLIC_SERVER_URL=$public_url" "HAPPIER_WEBAPP_URL=${peer_origin/#self/$url}" "${expo_env[@]}" "${stack_env[@]}" >&2
    if [[ $mode == home ]]; then printf '%s\n' "$home_ui" > "$seat/home-ui"; fi
  else
    node "$hstack" stack new "$stack" --repo="$checkout" --server=happier-server-light --db-provider=sqlite --no-copy-auth --non-interactive >&2
    node "$hstack" stack env "$stack" set HAPPIER_STACK_RUNTIME_MODE=direct "${expo_env[@]}" >&2
    if [[ $home_wait != default ]]; then
      node "$hstack" stack env "$stack" set "HAPPIER_STACK_SERVER_READY_TIMEOUT_MS=$home_wait" >&2
    fi
    set_seat_service_command "$mode" "$checkout" - "$peer_origin" "$home_ui"
  fi
  start_seat_service
  flock -u 8
  publish_seat

  flock 8
  [[ ! -e "$seat/stopped" ]] || fail "Seat $label was stopped"
  git -C "$checkout" update-ref "$seat_refresh_ref" "$revision"
  printf '%s %s %s\n' "$home_url" "$app_url" "$peer_origin" > "$seat/urls"
  printf '%s\n%s\n%s\n' "$url" "$backend" "$warning"
  if [[ $mode == both ]]; then printf '%s\n%s\n' "$app_url" "$app_backend"; fi
}

# Move a seat to another revision. Its checkout moves in place, then its running
# Stack takes the change: it restarts the Home and installs dependencies only when
# that revision changed them. Metro follows its files. A seat whose service is
# down, or whose launch predates this, starts again with its ports and routes.
reload_seat() {
  local wish="$HAPPIER_STACK_STORAGE_DIR/$stack/reload-now"
  touch "$wish"
  while [[ -e "$wish" ]]; do
    systemctl --user is-active --quiet "$unit" ||
      fail "$unit exited. Run journalctl --user -u $unit -n 100 --no-pager on its worker."
    sleep 0.2
  done
  if [[ -e "${wish%now}failed" ]]; then fail "$(<"${wish%now}failed")"; fi
}

restart_seat() {
  local checkout_guard
  require_unused_seat_resources "$seat" "$label" || exit "$?"
  if systemctl --user is-active --quiet "$unit"; then
    systemctl --user stop "$unit" || fail "Could not stop $unit"
  fi
  exec {checkout_guard}>>"$seat/checkout.lock"
  flock -s "$checkout_guard"
  git -C "$checkout" checkout --quiet --force --detach "$revision"
  cd "$checkout"
  install_seat_checkout
  set_seat_service_command "$mode" "$checkout" "$public_url" "$peer_origin" "$home_ui"
  node packages/protocol/scripts/generate-embedded-feature-policies.mjs >&2
  node "$hstack" stack env "$stack" set HAPPIER_STACK_RUNTIME_MODE=direct >&2
  node "$hstack" stack env "$stack" unset HAPPIER_STACK_EXPO_PINNED_REVISION >&2
  start_seat_service
  flock -u 8
  publish_seat
  flock 8
  [[ ! -e "$seat/stopped" ]] || fail "Seat $label was stopped"
}

refresh_seat() {
  local target_home=$1 owner=$2 mode=$3 label=$4 revision=$5
  local state="$1/app-seats" seat="$1/app-seats/$4" stack="app-seat-$4"
  local repo="$state/source.git" checkout="$seat/checkout" report="$seat/install.log"
  local warning=none recorded_mode previous unit home_url app_url peer_origin dns
  local home_ui=false public_url=- hstack https_port backend app_https app_backend
  local -a service_args port_lines
  require_owner "$seat" "$owner"
  recorded_mode=$(sed -n '2p' "$seat/owner")
  [[ $recorded_mode == "$mode" ]] || fail "Seat $label is a $recorded_mode seat"
  [[ ! -e "$seat/stopped" && -f "$seat/urls" && -f "$seat/ports" ]] || fail "Seat $label is not running. Start a new seat instead."
  if [[ $mode == home ]]; then
    [[ -f "$seat/home-ui" ]] || fail "Seat $label predates refresh. Start a new seat instead."
    read -r home_ui < "$seat/home-ui"
  fi
  if [[ $revision == current ]]; then
    # Resolve on the controller after the worker's startup grant, as start does.
    printf 'HSTACK_SEAT_GENERATED_CUT\n'
    IFS= read -r revision || fail 'No source revision returned by the controller'
    if [[ $revision == current ]]; then
      read -r revision _ < <(GIT_TERMINAL_PROMPT=0 GIT_CONFIG_GLOBAL=/dev/null GIT_CONFIG_SYSTEM=/dev/null \
        git -c credential.helper= ls-remote --exit-code "$seat_upstream" refs/heads/v0.3)
    fi
  fi
  [[ $revision =~ ^[0-9a-f]{40}$ ]] || fail 'Pass a full published commit to refresh to'
  if ! git -C "$repo" cat-file -e "$revision^{commit}" 2>/dev/null; then fetch_base "$target_home" "$revision"; fi
  read -r home_url app_url peer_origin < "$seat/urls"
  mapfile -t port_lines < "$seat/ports"
  read -r https_port backend <<< "${port_lines[0]}"
  if [[ $mode == both ]]; then read -r app_https app_backend <<< "${port_lines[1]}"; fi
  dns=${home_url#https://}
  if [[ $mode == app ]]; then dns=${app_url#https://}; fi
  dns=${dns%%:*}
  export PATH="$target_home/cache/pnpm-toolchain/bin:$PATH"
  export HAPPIER_STACK_STORAGE_DIR="$target_home/stack-state"
  if [[ $mode != app ]]; then
    public_url=$(sed -n 's/^HAPPIER_PUBLIC_SERVER_URL=//p' "$HAPPIER_STACK_STORAGE_DIR/$stack/env")
    [[ -n $public_url ]] || fail "Stack $stack has no public Home URL"
  fi
  unit=$(seat_unit "$label" "$mode")
  umask 077
  exec 8>"$seat/operation.lock"
  flock 8
  if ! previous=$(git -C "$checkout" rev-parse --verify "$seat_refresh_ref" 2>/dev/null); then
    # Save the baseline of a pre-existing seat before its first attempted cut.
    previous=$(git -C "$checkout" rev-parse HEAD)
    git -C "$checkout" update-ref "$seat_refresh_ref" "$previous"
  fi
  if systemctl --user is-active --quiet "$unit" &&
      grep -qx 'HAPPIER_STACK_RUNTIME_MODE=direct' "$HAPPIER_STACK_STORAGE_DIR/$stack/env"; then
    git -C "$checkout" checkout --quiet --force --detach "$revision"
    reload_seat
  else
    restart_seat
  fi
  if [[ $mode != app ]]; then (
    cd "$checkout"
    node --conditions=happier-source --import ./packages/cli-common/registerSourceRuntime.mjs \
      apps/stack/scripts/qa/app-seat-computers.mjs "$stack" "$previous" >&2
  ) fi
  git -C "$checkout" update-ref "$seat_refresh_ref" "$revision"
  printf '%s\n' "$warning"
  printf 'SOURCE %s\n' "$revision"
}

cleanup_failed_start() {
  local status=$1 target_home=$2 owner=$3 label=$4
  trap - EXIT
  rm -f -- "$target_home/app-seats/$label/source.bundle" || printf 'Could not discard the source bundle for %s\n' "$label" >&2
  stop_seat "$target_home" "$owner" "$label" >&2 || printf 'Could not stop failed seat %s\n' "$label" >&2
  exit "$status"
}

start_seat() {
  local -a launch_args=("${@:1:9}")
  local target_home=$1 owner=$2 mode=$3 label=$4 revision=$5 base=${10} acquired_ref=
  local repo="$target_home/app-seats/source.git" seat="$target_home/app-seats/$label" cleanup_args
  if [[ $revision == current && $base == current ]]; then
    # Resolve on the controller after the worker's existing startup grant.
    printf 'HSTACK_SEAT_GENERATED_CUT\n'
    IFS= read -r revision || fail 'No source revision returned by the controller'
    if [[ $revision == current ]]; then
      acquired_ref=$(GIT_TERMINAL_PROMPT=0 GIT_CONFIG_GLOBAL=/dev/null GIT_CONFIG_SYSTEM=/dev/null \
        git -c credential.helper= ls-remote --exit-code "$seat_upstream" refs/heads/v0.3)
      read -r revision _ <<< "$acquired_ref"
    fi
    acquired_ref=$revision
  elif [[ $revision == home-cut && $base == home-cut ]]; then
    # This subprocess runs only after the finite startup grant.
    printf 'HSTACK_SEAT_HOME_CUT\n'
    IFS= read -r revision || fail 'No ready revision returned for the named Home'
    acquired_ref=$revision
  fi
  if [[ -n "$acquired_ref" ]]; then
    [[ $revision =~ ^[0-9a-f]{40}$ ]] || fail 'No full commit for the acquired seat'
    launch_args[4]=$revision
    base=$revision
  fi
  prepare "$target_home" "$owner" "$mode" "$label"
  shift 10
  # On failed or interrupted startup, stop detached writers before cleanup.
  printf -v cleanup_args ' %q' "$target_home" "$owner" "$label"
  trap 'cleanup_failed_start "$?"'"$cleanup_args" EXIT
  trap 'exit 129' HUP
  trap 'exit 130' INT
  trap 'exit 143' TERM
  if ! git -C "$repo" cat-file -e "$revision^{commit}" 2>/dev/null; then
    fetch_base "$target_home" "$base"
    if [[ $base != "$revision" ]]; then cat > "$seat/source.bundle"; fi
  fi
  # Release the launch subprocess's port and operation locks before cleanup.
  (launch "${launch_args[@]}" "$@")
  trap - EXIT HUP INT TERM
  if [[ -n "$acquired_ref" ]]; then printf 'SOURCE %s\n' "$revision"; fi
}

case "$1" in
  start) shift; start_seat "$@" ;;
  list) shift; list_seats "$@" ;;
  stop) shift; stop_seat "$@" ;;
  refresh) shift; refresh_seat "$@" ;;
  reclaim-ports) shift; reclaim_seat_ports "$@" ;;
  *) fail 'Unknown seat operation' ;;
esac
