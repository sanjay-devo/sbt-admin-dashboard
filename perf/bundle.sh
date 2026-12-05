#!/bin/sh
# usage: bundle.sh <label>  -> prints raw/gzip size per chunk + totals
cd "$(dirname "$0")/../dist/assets"
for f in *.js *.css; do printf "%s\t%s\t%s\n" "$f" "$(wc -c <"$f")" "$(gzip -9c "$f" | wc -c)"; done | sort -t"$(printf '\t')" -k2 -n
echo "TOTAL_JS_RAW $(cat *.js | wc -c)  TOTAL_JS_GZ(sum per-file) $(for f in *.js; do gzip -9c $f | wc -c; done | awk "{s+=\$1} END {print s}")"
