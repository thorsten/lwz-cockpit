#!/usr/bin/env bash
# Macht aus dem Stand auf main ein Release: Version in package.json setzen, Commit "chore: release vX.Y.Z",
# make check über genau diesen Stand, dann der Tag vX.Y.Z mit dem Abschnitt aus CHANGELOG.md als Nachricht.
# Gepusht wird hier nicht: Der Push des Tags veröffentlicht das Image (docker.yml) und das GitHub-Release
# (release.yml) und lässt sich nicht zurücknehmen. Aufruf: make release VERSION=x.y.z
set -euo pipefail
cd "$(dirname "$0")/.."

fail() {
  echo "✗ $*" >&2
  exit 1
}

version=${1:-}
[[ $version =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]] || fail "Aufruf: make release VERSION=x.y.z (ohne v, drei Zahlen)"
tag="v$version"

[ "$(git branch --show-current)" = main ] || fail "Releases entstehen auf main, nicht auf $(git branch --show-current)."
# CHANGELOG.md darf geändert sein: Der neue Abschnitt kommt dann mit in den Release-Commit
[ -z "$(git status --porcelain | grep -v '^ M CHANGELOG\.md$' || true)" ] || fail "Der Arbeitsbaum ist nicht sauber (erlaubt ist nur ein geändertes CHANGELOG.md)."
if git rev-parse -q --verify "refs/tags/$tag" >/dev/null; then fail "Den Tag $tag gibt es schon."; fi
notes=$(scripts/changelog-section.sh "$version") || fail "Erst den Abschnitt „## [$version] – JJJJ-MM-TT“ in CHANGELOG.md schreiben."

npm version "$version" --no-git-tag-version --allow-same-version >/dev/null
if [ -n "$(git status --porcelain)" ]; then
  git commit -qam "chore: release $tag"
  echo "→ Commit: $(git log --oneline -1)"
fi

echo "→ make check über den Stand des Release"
make --no-print-directory check

# verbatim: Sonst streicht git die Überschriften des Abschnitts ("### Added") als Kommentare
git tag -a "$tag" --cleanup=verbatim -m "$tag" -m "$notes"
cat <<NEXT

✓ $tag steht lokal. Veröffentlichen (unumkehrbar: Image und GitHub-Release entstehen aus dem Tag):

    git push origin main $tag

NEXT
