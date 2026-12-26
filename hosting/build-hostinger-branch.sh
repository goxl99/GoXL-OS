#!/usr/bin/env bash
# Builds the `hostinger` deploy branch: web/goxlos + hosting/hostinger/.htaccess at the branch root,
# for Hostinger Git deploy into public_html/goxlos. Usage: hosting/build-hostinger-branch.sh
set -euo pipefail
cd "$(dirname "$0")/.."
T=$(mktemp -d)
cp -r web/goxlos/. "$T"/ && cp hosting/hostinger/.htaccess "$T"/.htaccess
python3 hosting/public_vision.py "$T"/visionboard
git -C "$T" init -q -b hostinger && git -C "$T" add -A
git -C "$T" -c user.name=GoXL -c user.email=dev@goxl.in commit -q -m "Hostinger deploy build"
git -C "$T" push -f "$(git remote get-url origin)" hostinger
