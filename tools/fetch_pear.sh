#!/bin/sh
# Downloads the PEAR Data API files that tools/build_real_seasons.py reads.
#
#   PEAR_API_KEY=... sh tools/fetch_pear.sh <out dir> 2021 2022 ...
#
# The key is read from the environment and never written anywhere. The free
# tier allows 10 requests a minute, so calls are spaced out. Keep the output
# directory out of the repo; only the built js/real/<year>.js files are
# committed.
set -eu
[ -n "${PEAR_API_KEY:-}" ] || { echo "Set PEAR_API_KEY" >&2; exit 1; }
out=$1; shift
mkdir -p "$out"
for y in "$@"; do
  for e in teams schedule team-stats; do
    curl -sS -m 120 -H "X-API-Key: $PEAR_API_KEY" -o "$out/$e-$y.json" -w "$e $y %{http_code}\n" \
      "https://api.pearatings.com/v1/softball/d1/$e?season=$y"
    sleep 7
  done
done
echo "Now add the season's selection Sunday to SELECTION_SUNDAY in tools/build_real_seasons.py,"
echo "run: python3 tools/build_real_seasons.py $out <years>, and import js/real/<year>.js in js/real.js."
