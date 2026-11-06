#!/usr/bin/env bash
# Runs the Go suite with a coverage profile for `make test-coverage`.
#
# The full test output streams as usual and is also saved to go-test.log. On failure the
# script ends with a short summary of what failed (failing tests with their messages, panics,
# build errors), so the cause is not buried under thousands of lines of test output.
set -uo pipefail

log=go-test.log
profile=coverage.out

go test -race -coverprofile="$profile" ./server/... 2>&1 | tee "$log"
status=${PIPESTATUS[0]}

if [[ $status -eq 0 ]]; then
	go tool cover -func="$profile" | tail -1
	exit 0
fi

{
	echo
	echo "==================== Go test failure summary ===================="
	# A failing test prints "--- FAIL: Name" followed by its indented t.Error lines.
	# Build errors print "# pkg" followed by "file.go:line: message" lines.
	awk '
		/^--- FAIL:/ || /^panic:/ || /^# / || /\[build failed\]/ || /\[setup failed\]/ { show = 1; print; next }
		show && (/^[ \t]/ || /\.go:[0-9]+/) { print; next }
		{ show = 0 }
	' "$log"
	echo
	echo "Failed packages:"
	grep -E '^FAIL[[:space:]]+[^[:space:]]+' "$log" | sed 's/^/  /'
	echo
	echo "Full output: $log. Re-run one test with: go test ./server/<pkg> -run '<TestName>' -v"
	echo "Set LOG_LEVEL=info or LOG_LEVEL=debug to see server logs (tests default to warn)."
	echo "=================================================================="
} >&2
exit "$status"
