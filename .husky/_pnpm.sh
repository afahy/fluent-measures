if ! command -v pnpm >/dev/null 2>&1; then
  PATH="$(CDPATH='' cd -- "$(dirname -- "$0")" && pwd)/bin:$PATH"
  export PATH
fi
