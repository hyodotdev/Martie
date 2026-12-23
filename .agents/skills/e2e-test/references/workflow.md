# E2E UX Test (physical Android device)

End-to-end UX flow validation on a physical Android device. Runs the canonical
first-time-user → daily-quiz → result → league flow, taking screenshots at
each gate and reporting PASS/FAIL with evidence.

**Use when**: verifying that a PR (especially anything touching home /
first-quiz modal / daily-quiz / league) hasn't broken the core retention
loop.

**Don't use for**: pure backend/Convex changes, schema migrations, or work
that doesn't touch user-facing screens.

---

## Prerequisites

- A physical Android phone or tablet is attached over USB with USB
  debugging on. **Never use an emulator or simulator**, and never create an
  AVD: an emulator run is not E2E evidence. If no device is attached, stop
  and ask the user to connect one.
- App package: `dev.hyo.martie`, MainActivity: `dev.hyo.martie/.MainActivity`.
- A debug build is installed (`dumpsys package dev.hyo.martie` lists
  `DEBUGGABLE`). Installing one over a store build needs an uninstall, which
  wipes the user's app data, so ask first.

## Reasonable assumptions you can make

- If `adb devices` shows several devices, pick the phone or tablet (its
  serial never starts with `emulator-`; skip headsets and TV sticks) and
  export `ANDROID_SERIAL` so every `adb` call targets it.
- If Metro is not running on port 8081, start it (`bun start`) in the
  background and wait until `http://localhost:8081/status` answers.
- App data is wiped at the start of every run via `pm clear` so each run
  starts from a clean fresh-install state. On a physical device this wipes
  that device's Martie data, so do it only on a test device or after the user
  agrees.
- Tap coordinates below were measured on a 1280x2856 screen. Scale them by
  the device's `adb shell wm size` (x × width/1280, y × height/2856), or
  read positions from a screenshot.
- Take screenshots with `adb exec-out screencap -p > <file>.png`. Avoid
  `uiautomator dump` on quiz screens: the commentator's looping animation
  keeps the UI from going idle, so it stalls and can return a stale dump.
- Debug toasts ("Open debugger to view warnings", "[Expo-IAP]
  initConnection failed") may obscure buttons in dev builds — dismiss them
  before tapping by sending `input tap 1160 2440` and `input tap 1160 2640`
  (the X icon coords).

---

## Procedure

For each scenario: send the input(s) → `sleep N` → take a screenshot →
Read it → mark PASS/FAIL based on the visible UI. Use `TodoWrite` to track
all 7 scenarios from the start so the user sees progress.

### 0. Setup

```bash
# physical device only
adb devices -l | grep -v "^emulator-" | grep " device "
export ANDROID_SERIAL=<serial>
adb shell dumpsys package dev.hyo.martie | grep pkgFlags   # must list DEBUGGABLE

# metro (only if not already up)
# the pid file exists only when this run started it; Cleanup reads it
rm -f /tmp/martie-e2e-metro.pid
if ! curl -sf http://localhost:8081/status >/dev/null; then
  bun start > /tmp/martie-e2e-metro.log 2>&1 &
  echo $! > /tmp/martie-e2e-metro.pid
  until curl -sf http://localhost:8081/status >/dev/null; do sleep 2; done
fi

# dev build talking to local metro
adb reverse tcp:8081 tcp:8081

# fresh state
adb shell pm clear dev.hyo.martie
adb shell am start -n dev.hyo.martie/.MainActivity
sleep 12   # cold-start + JS bundle download
```

### 1. Fresh install → home (no onboarding)

Take screenshot. Expect: Martie logo, "0 day streak", bulb count, speech
bubble. **MUST NOT** show onboarding screens (Greeting / Intro).

### 2. First-quiz bottom sheet auto-shows

```bash
sleep 4   # 600ms trigger + animation
```

Take screenshot. Expect: bottom sheet sliding up with Martie image, "Try
your first quiz!" heading, "5 questions, 2 minutes. No cost." subtitle,
red Try Now button.

### 3. Try Now → /daily-quiz

```bash
# dismiss debug toasts first
adb shell input tap 1160 2440
sleep 1
adb shell input tap 1160 2640
sleep 1
# now tap Try Now (bottom-center after toast cleared)
adb shell input tap 640 2640
sleep 5
```

Take screenshot. Expect: progress bar at top, timer (~13s), question text
bubble, Martie image, 4 answer options. **MUST NOT** still be on home.

### 4. Hardware back blocked + completeToLeave toast

```bash
adb shell input keyevent KEYCODE_BACK
sleep 1
```

Take screenshot. Expect: toast at top reading "Finish today's quiz to
leave this screen." (or its locale equivalent), and the daily-quiz screen
still rendered (NOT home). Note: the timer may have advanced to the answer
reveal — that's fine; the key is "still on /daily-quiz".

### 5. Complete 5 questions → /daily-result with default header

Power through questions by alternately answering and tapping Next
Question. Use `sleep 14` between Next Questions to let the timer expire on
unanswered ones (faster than computing answer coords). Final screen:

Take screenshot. Expect:
- Header: only a back arrow on the left, **no title text** (matches the
  default stack header used by `article-detail`, `quiz-results`, etc.).
- Body: Martie image, score (e.g. "1/5"), "Today's Martie #N" with check/X
  marks, Share Text / Share Image buttons, Return button.

### 6. Re-enter home → modal does NOT re-trigger

```bash
adb shell input keyevent KEYCODE_BACK
sleep 5
```

Take screenshot. Expect: home tab with "✅ Completed!" Today's Quiz card.
Wait an extra `sleep 4` and screenshot again — modal must still be absent.
Both `wasShown` (Zustand session flag) and `dailyChallenge.isCompleted`
guards should keep it suppressed.

### 7. Guest league tap → toast + SignInRequireModal

```bash
adb shell input tap 640 1640   # "Join the league to compete!" card
sleep 2
```

Take screenshot. Expect **both**:
- Top: black toast "Sign in is required to join the league." (locale
  variant OK).
- Bottom: SignInRequireModal sheet with "Don't lose your data!" heading
  and Later / Sign In buttons.

### Cleanup

```bash
# leave the device connected, drop the port reverse, and stop the metro we
# started (don't kill the user's pre-existing metro)
adb reverse --remove tcp:8081
if [ -f /tmp/martie-e2e-metro.pid ]; then
  kill "$(cat /tmp/martie-e2e-metro.pid)" 2>/dev/null
  rm -f /tmp/martie-e2e-metro.pid
fi
```

---

## Reporting format

Report results as a markdown table:

```
| # | Scenario | Result | Evidence |
|---|----------|--------|----------|
| 1 | Fresh install → home | ✅ PASS | <one-line observation> |
| ... |
```

Then summarize: `N/7 PASS`. If any FAIL, include a short root-cause guess
and the screenshot path. Do **not** auto-fix — surface the failure to the
user first.

## Out-of-scope (acknowledge but skip)

- **Login + signed-in league join** — not part of this guest loop. `SKILL.md`
  ("Logged-In Replay Path") says how to sign in on the dev backend. Note it in
  the report as skipped when you do not run it.
- **Long localized answer wrap** — depends on whether today's daily has
  long options; visual verification only when applicable. The unit-style
  CSS check (`min-height` + `padding-top/bottom` in QuizView mobile/tablet)
  is the source of truth.
- **Time-shifted scenarios** ("tomorrow's daily") — Convex backend won't
  honor a fake device clock, so don't attempt.

## Failure modes & recovery

- **Red error screen "Unable to load script"** → Metro isn't reachable.
  Check `adb reverse tcp:8081 tcp:8081`, confirm Metro log shows it's
  serving, then `adb shell input keyevent KEYCODE_BACK` to dismiss the
  RedBox and retry the launch.
- **Tap missed Try Now** → debug toasts are obscuring the button. Run the
  X-icon dismiss taps (1160, 2440) and (1160, 2640) and re-tap.
- **Modal didn't appear in S2** → `dailyChallenge.isCompleted` may already
  be true (you've run E2E earlier today as a guest with the same data
  blob). Confirm with `adb shell run-as dev.hyo.martie ls
  /data/data/dev.hyo.martie/mmkv` is wiped, or just re-run after `pm
  clear`.
- **Coordinates drift** on every device with a different screen size.
  Re-derive from `wm size` or the screenshot: actual = displayed ×
  (screenWidth/imageWidth).
