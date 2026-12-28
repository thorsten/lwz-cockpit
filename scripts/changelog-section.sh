#!/usr/bin/env bash
# Gibt den Abschnitt einer Version aus CHANGELOG.md aus, ohne die Überschrift und ohne leere Zeilen am Rand.
# Daraus entstehen die Nachricht des Tags (scripts/release.sh) und der Text des GitHub-Release (release.yml).
# Aufruf: scripts/changelog-section.sh 0.1.0     Fehlt der Abschnitt oder ist er leer: Status 1.
set -euo pipefail
cd "$(dirname "$0")/.."

version=${1:?Aufruf: scripts/changelog-section.sh <x.y.z>}
notes=$(awk -v v="$version" '
  /^## \[/ { on = (index($0, "## [" v "]") == 1); next }
  on && /^[[:space:]]*$/ { blank++; next }
  on { if (seen) for (; blank > 0; blank--) print ""; blank = 0; seen = 1; print }
' CHANGELOG.md)

if [ -z "$notes" ]; then
  echo "CHANGELOG.md hat keinen Abschnitt „## [$version]“ mit Inhalt." >&2
  exit 1
fi
printf '%s\n' "$notes"
