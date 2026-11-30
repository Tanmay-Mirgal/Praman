#!/usr/bin/env bash
set -e
cd "$(dirname "$0")"
export MSYS_NO_PATHCONV=1 STUDENT_EMAIL=rahul.kapoor.100.a@synthetic.test
export PLAYWRIGHT_BROWSERS_PATH=D:/praman/video/.cache/browsers TEMP=D:/praman/video/.cache/tmp TMP=D:/praman/video/.cache/tmp
npx tsx src/record.ts s11
npx tsx src/advance.ts lobby && npx tsx src/record.ts s12 && mv -f raw/s12.mp4 raw/s12.full.mp4
npx tsx src/advance.ts end
curl -s "localhost:4100/boost?email=$STUDENT_EMAIL"; echo
npx tsx src/record.ts s14
npx tsx src/appeal.ts
npx tsx src/record.ts s15 s16 s17 s18 s19
echo TAKE2-DONE
