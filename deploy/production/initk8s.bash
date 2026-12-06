#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
powershell.exe -NoProfile -File ./initk8s.ps1
