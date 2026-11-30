#!/usr/bin/env bash

# Print the UDID of the simulator to use: VISIONOS_SIMULATOR_UDID when it is set, else the first
# booted visionOS device. Booted devices of other platforms (iOS, watchOS) are ignored.
# With --filter, read a `simctl list devices` listing from stdin (used to check the filter).

set -euo pipefail

filter_booted_visionos() {
  awk '
    /^-- / { vision = ($0 ~ /visionOS|xrOS/) }
    vision && !found && match($0, /\([0-9A-F-]+\) \(Booted\)/) {
      print substr($0, RSTART + 1, 36)
      found = 1
    }'
}

if [[ "${1:-}" == "--filter" ]]; then
  filter_booted_visionos
elif [[ -n "${VISIONOS_SIMULATOR_UDID:-}" ]]; then
  printf '%s\n' "$VISIONOS_SIMULATOR_UDID"
else
  xcrun simctl list devices available | filter_booted_visionos
fi
