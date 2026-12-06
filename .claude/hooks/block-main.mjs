// Blocks file edits while the git repo that contains the edited file is on the main branch
// (CLAUDE.md: "Never work on main").
// It finds the repo by walking UP from the edited file's own path, so it works no matter which
// folder the session was started in. It reads .git/HEAD directly, so git need not be on PATH.
// Files that are not inside any git repo are allowed.
//
// OFF SWITCH: create an empty file named .claude/allow-main inside the repo folder (it is git-ignored).
// Delete that file to turn the guard back on.
import { existsSync, readFileSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";

function stop(why) {
  process.stderr.write(
    `BLOCKED by the main-branch guard: ${why}\n` +
      "CLAUDE.md says never work on main. In GitHub Desktop use Current Branch > New Branch, then ask again.\n" +
      "To allow edits on main on purpose, create an empty file named .claude/allow-main (delete it afterwards).\n",
  );
  process.exit(2);
}

// Walks up from `start` to the first folder holding .git. Returns { root, gitDir } or null.
function findRepo(start) {
  let dir = resolve(start);
  for (;;) {
    const dotGit = join(dir, ".git");
    if (existsSync(dotGit)) {
      if (statSync(dotGit).isDirectory()) return { root: dir, gitDir: dotGit };
      const pointer = /^gitdir:\s*(.+)$/m.exec(readFileSync(dotGit, "utf8"));
      if (!pointer) throw new Error("unreadable .git file");
      return { root: dir, gitDir: resolve(dir, pointer[1].trim()) };
    }
    const parent = dirname(dir);
    if (parent === dir) return null;
    dir = parent;
  }
}

let raw = "";
process.stdin.setEncoding("utf8");
process.stdin.on("data", chunk => (raw += chunk));
process.stdin.on("end", () => {
  try {
    const input = JSON.parse(raw.replace(/^﻿/, "")); // tolerate a byte-order mark
    const file = String((input.tool_input && input.tool_input.file_path) || "");
    const start = file ? dirname(resolve(file)) : process.env.CLAUDE_PROJECT_DIR || process.cwd();
    const repo = findRepo(start);
    if (!repo) process.exit(0); // not inside a git repo: nothing to protect
    if (existsSync(join(repo.root, ".claude", "allow-main"))) process.exit(0);
    const head = readFileSync(join(repo.gitDir, "HEAD"), "utf8").trim();
    const branch = /^ref: refs\/heads\/(.+)$/.exec(head);
    if (!branch) stop("git is not on a named branch right now (detached), so I blocked to be safe.");
    if (branch[1] === "main" || branch[1] === "master") stop(`this repo is on the "${branch[1]}" branch.`);
  } catch {
    stop("the guard hit an unexpected error, so it blocked to be safe.");
  }
});
