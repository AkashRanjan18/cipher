#!/bin/sh
# Every Sana exam at once: sh scripts/street/all.sh [seed] [rounds]
cd "$(dirname "$0")/../.." || exit 1
npm test 2>&1 | grep -E "^# (pass|fail)|^not ok"
for f in street.jsonl fresh.jsonl fresh2.jsonl; do
  printf '%s ' "$f"
  node --experimental-strip-types scripts/street/score.ts --file "$f" 2>/dev/null | grep -E "^  (CORRECT|ASKED|REFUSED|MISREAD|WRONG) +[0-9]" | tr '\n' ' '
  echo
done
node --experimental-strip-types scripts/street/gen.ts --seed "${1:-1}" --n "${2:-10000}" --show 20 --friction 2>/dev/null | grep -v "PHONE ref\|PHONE ask\|MANNERS ref\|MANNERS ask"
