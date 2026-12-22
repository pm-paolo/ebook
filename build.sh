#!/usr/bin/env bash
# 배포용 폴더(dist/) 생성: .git / .DS_Store / __MACOSX 제외 + 캐시 무효화 버전 자동 부여
# 사용법: ./build.sh   →  dist/ 안의 내용을 그대로 서버(GitHub Pages 등)에 올리면 됩니다.
set -euo pipefail
cd "$(dirname "$0")"
V=$(date +%Y%m%d%H%M%S)
rm -rf dist && mkdir dist
tar --exclude=./dist --exclude=.git --exclude=__MACOSX --exclude=.DS_Store --exclude=./build.sh --exclude=./.gitignore -cf - . | tar -xf - -C dist
sed -i.bak "s/v=dev/v=$V/g" dist/index.html && rm dist/index.html.bak
sed -i.bak "s/version: 'dev'/version: '$V'/" dist/config.js && rm dist/config.js.bak
touch dist/.nojekyll
echo "dist/ 생성 완료 (version $V, $(du -sh dist | cut -f1))"
