#!/usr/bin/env bash
# v2 take against a freshly started api-record server (fresh seed). Everything on D:.
set -e
cd "$(dirname "$0")"
export MSYS_NO_PATHCONV=1 STUDENT_EMAIL=rahul.kapoor.100.a@synthetic.test
export PLAYWRIGHT_BROWSERS_PATH=D:/praman/video/.cache/browsers TEMP=D:/praman/video/.cache/tmp TMP=D:/praman/video/.cache/tmp
until curl -s -m 3 -o /dev/null -w "%{http_code}" localhost:4000/api/auth/me | grep -qE "^(200|401)"; do sleep 3; done
rm -f .cache/demo-state.json
npx tsx src/setup-demo.ts
npx tsx src/record.ts s04 s05 s06 s07 s08 s09
npx tsx src/advance.ts aptitude && npx tsx src/record.ts s10
npx tsx src/advance.ts coding && npx tsx src/record.ts s11
npx tsx src/advance.ts lobby && npx tsx src/record.ts s12
npx tsx src/advance.ts end
curl -s "localhost:4100/boost?email=$STUDENT_EMAIL"; echo
npx tsx src/record.ts s14
npx tsx src/appeal.ts
npx tsx src/record.ts s15 s16 s17 s18 s19
echo TAKE-DONE
