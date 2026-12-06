---
name: done-check
description: Run the Bandwagon definition-of-done checks in order, then draft the commit message and phone test list. Only when the user types /done-check.
disable-model-invocation: true
argument-hint: "[dry-run]"
---

# /done-check

Arguments: $ARGUMENTS

If the argument is `dry-run`: print the numbered plan below with the exact command for each step, say what each
step reads or writes, and STOP. Run nothing. Do not edit files.

Otherwise run the steps in order. Stop at the first failure, show the last ~30 lines of its output, say what
failed in plain English, and do NOT fix anything or continue until the user says so.

1. Confirm the branch is not `main` and list changed files (`git branch --show-current`, `git status --short`).
2. `npm run lint`
3. `npm run format:check`
4. `npm run test:api`
5. `npm test`
6. CI=true build: in PowerShell, `$env:CI = "true"; npm run build; Remove-Item Env:CI`
   (the build script also runs `check:build`, so there is no separate step for it)
7. Report one line per step: PASS or FAIL.

Not run here: Playwright (CI runs it; it starts a server, and CLAUDE.md says no local preview servers).

If everything passed, draft (do not run git commit or push):

- Commit Summary: one line, about 70 characters, from the actual diff.
- Commit Description: a short plain-English paragraph from the actual diff, plus any limits or things not verified.
- Phone test list for the Vercel preview: plain-English steps a non-programmer can follow, based on what changed.

Never claim a step passed that you did not run. Remind the user that "tests fail when the fix is removed"
cannot be checked by this command.
