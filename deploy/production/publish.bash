#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/../.."
: "${DOCKERHUB_USERNAME:?Set DOCKERHUB_USERNAME}"
: "${DOCKERHUB_TOKEN:?Set DOCKERHUB_TOKEN}"
repo=docker.io/dtntq1/c12-internalapp-release
sha=$(git rev-parse HEAD)
release="$sha-0-1"

if ! git diff --quiet HEAD || [ -n "$(git ls-files --others --exclude-standard -- backend frontend database deploy/nginx deploy/frontend.Dockerfile .dockerignore)" ]; then
  echo 'Commit the release source before publishing.' >&2
  exit 1
fi
remote_head() {
  git ls-remote --exit-code origin refs/heads/main | cut -f1
}
if [ "$(remote_head)" != "$sha" ]; then
  echo 'Only the current origin/main commit can be published.' >&2
  exit 1
fi

printf '%s' "$DOCKERHUB_TOKEN" | docker login --username "$DOCKERHUB_USERNAME" --password-stdin
unset DOCKERHUB_TOKEN

for component in backend frontend; do
  image="$repo:$component-$release"
  if result=$(docker buildx imagetools inspect "$image" 2>&1); then
    echo "Already published: $image"
    continue
  fi
  if ! grep -Eqi 'not found|manifest unknown' <<<"$result" || grep -Eqi 'unauthorized|denied|insufficient_scope' <<<"$result"; then
    printf '%s\n' "$result" >&2
    exit 1
  fi
  if [ "$component" = backend ]; then
    file=backend/Dockerfile
  else
    file=deploy/frontend.Dockerfile
  fi
  docker build --platform linux/amd64 --label "org.opencontainers.image.revision=$sha" --label "io.c12.release=$release" -f "$file" -t "$image" .
  if [ "$component" = backend ]; then
    docker run --rm --entrypoint npm "$image" audit --omit=dev --package-lock=false --audit-level=high
  else
    docker run --rm --add-host backend:127.0.0.1 "$image" nginx -t
  fi
  docker push "$image"
done

if [ "$(remote_head)" != "$sha" ]; then
  echo 'main changed. Leaving the current production pointer in place.'
  exit 0
fi
frontend="$repo:frontend-$release"
pointer="$repo:frontend-production"
if current=$(docker buildx imagetools inspect "$pointer" --format '{{json .Manifest.Digest}}' 2>&1); then
  expected=$(docker buildx imagetools inspect "$frontend" --format '{{json .Manifest.Digest}}')
  if [ "$current" = "$expected" ] && [ "$expected" != 'null' ] && [ -n "$expected" ]; then
    echo "Production already points to $release"
    exit 0
  fi
elif ! grep -Eqi 'not found|manifest unknown' <<<"$current" || grep -Eqi 'unauthorized|denied|insufficient_scope' <<<"$current"; then
  printf '%s\n' "$current" >&2
  exit 1
fi
docker buildx imagetools create --tag "$pointer" "$frontend"
docker buildx imagetools inspect "$pointer"
