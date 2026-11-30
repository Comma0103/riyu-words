#!/bin/sh
cd "$(dirname "$0")" || exit 1
nohup python3 launcher.py </dev/null >/dev/null 2>&1 &

if [ "$TERM_PROGRAM" = "Apple_Terminal" ] && [ -t 0 ]; then
    osascript - "$(tty)" >/dev/null 2>&1 <<'APPLESCRIPT'
on run argv
    tell application "Terminal"
        repeat with w in windows
            if tty of selected tab of w is item 1 of argv then
                set miniaturized of w to true
                exit repeat
            end if
        end repeat
    end tell
end run
APPLESCRIPT
fi
