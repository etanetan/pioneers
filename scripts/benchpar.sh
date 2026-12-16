#!/bin/bash
# Parallel bench for lower-noise A/B: scripts/benchpar.sh "<--ck or empty>" "<matchup substring>" <games per proc> <procs>
# Each proc uses a distinct seed range (1000 + i*10000); rows are summed.
cd "$(dirname "$0")/.."
FLAG="$1"; ONLY="$2"; G=${3:-150}; P=${4:-6}
T=$(mktemp -d)
for i in $(seq 0 $((P-1))); do
  npx tsx scripts/bench.ts $FLAG --games "$G" --seed $((1000+i*10000)) --only "$ONLY" 2>&1 | grep -E "^\| .*\| [0-9.]+% \|" | head -1 > "$T/$i.out" &
done
wait
cat "$T"/*.out | awk -F'|' -v only="$ONLY" '{split($4,a,"/"); w+=a[1]; n+=a[2]; d+=$5; c+=$6} END {printf "%s: wins %d/%d = %.1f%%  draws %d  capped %d\n", only, w, n, 100*w/n, d, c}'
rm -rf "$T"
