#!/bin/bash
# Kept so the old path still works; everything lives in safari.py (commands: safari.sh help).
exec /usr/bin/env python3 "$(dirname "$0")/safari.py" "$@"
