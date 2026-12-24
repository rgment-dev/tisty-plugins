contained() {
  local network=$1
  shift
  docker run --rm --init --network "$network" \
    --user "$(id -u):$(id -g)" --cap-drop ALL --security-opt no-new-privileges \
    --pids-limit 1024 --memory 6g --read-only --env HOME=/tmp --env CI=true "$@"
}
