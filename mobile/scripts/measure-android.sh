#!/usr/bin/env bash
# Manual local device benchmark; not run in the Step 07 environment.
set -euo pipefail
package_id="${TRANSITGO_ANDROID_PACKAGE:-city.transitgo.app}"
if [[ ! "$package_id" =~ ^[a-zA-Z][a-zA-Z0-9_.]+$ ]]; then exit 2; fi
command -v adb >/dev/null || { echo 'adb and a connected, authorised device are required.'; exit 1; }
adb get-state >/dev/null
output_dir="${1:-device-results}"
mkdir -p "$output_dir"
adb shell am force-stop "$package_id"
adb shell am start -W -n "$package_id/.MainActivity" > "$output_dir/activity-start.txt"
adb shell dumpsys gfxinfo "$package_id" reset > /dev/null
read -r -p 'Use Map, Planner and lists on the device; return to TransitGo, then press Enter. ' _
adb shell dumpsys meminfo "$package_id" > "$output_dir/memory.txt"
adb shell dumpsys gfxinfo "$package_id" framestats > "$output_dir/frames.txt"
read -r -p 'Confirm the device shows TransitGo with no personal data before screenshot capture. Type capture: ' confirmation
if [[ "$confirmation" == 'capture' ]]; then adb exec-out screencap -p > "$output_dir/native-screen.png"; fi
printf '%s\n' 'Activity launch timing is not time-to-interactive. Native GPU map frames may need Perfetto profiling. Installed storage size must be checked separately in Android Settings. Do not publish screenshots containing private evaluation data.' > "$output_dir/measurement-notes.txt"
