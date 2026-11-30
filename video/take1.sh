#!/usr/bin/env bash
set -e
cd "$(dirname "$0")"
export MSYS_NO_PATHCONV=1 STUDENT_EMAIL=rahul.kapoor.100.a@synthetic.test
export PLAYWRIGHT_BROWSERS_PATH=D:/praman/video/.cache/browsers TEMP=D:/praman/video/.cache/tmp TMP=D:/praman/video/.cache/tmp
until curl -s -m 3 localhost:4100/x -o /dev/null -w "%{http_code}" | grep -q 404; do sleep 3; done
rm -f .cache/demo-state.json .cache/solution.py
npx tsx src/setup-demo.ts
npx tsx src/warm.ts
npx tsx src/record.ts s04 s05 s06 s07 s08 s09
npx tsx src/advance.ts aptitude && npx tsx src/warm.ts | tail -14 && npx tsx src/record.ts s10
npx tsx src/advance.ts coding
echo TAKE1-DONE
