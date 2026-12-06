// Blocks edits that would write a .env file or something that looks like an API key.
// Runs before every Write / Edit / MultiEdit. Exit code 2 = blocked; anything else = allowed.
import { basename } from "node:path";

function stop(why) {
  process.stderr.write(
    `BLOCKED by the secrets guard: ${why}\n` +
      "Secrets live in Vercel, never in the repo (see CLAUDE.md). Use the variable NAME only " +
      "(for example GEMINI_API_KEY), never its value.\n" +
      "If this is a false alarm, tell the user. The guard is .claude/hooks/block-secrets.mjs.\n",
  );
  process.exit(2);
}

const PATTERNS = [
  ["an Anthropic API key", /sk-ant-[A-Za-z0-9_-]{20,}/],
  ["a Google API key", /AIza[0-9A-Za-z_-]{35}/],
  ["an OpenAI-style API key", /sk-[A-Za-z0-9]{32,}/],
  ["a GitHub token", /gh[pousr]_[A-Za-z0-9]{36,}|github_pat_[A-Za-z0-9_]{40,}/],
  ["an AWS access key", /AKIA[0-9A-Z]{16}/],
  ["a Slack token", /xox[abprs]-[A-Za-z0-9-]{10,}/],
  ["a Stripe live key", /[sr]k_live_[A-Za-z0-9]{16,}/],
  ["a private key", /-----BEGIN [A-Z ]*PRIVATE KEY-----/],
  [
    "a key, secret, token or password with a long value",
    /(api[_-]?key|secret|token|passw(or)?d)["']?\s*[:=]\s*["'][A-Za-z0-9_\-+/=]{24,}["']/i,
  ],
];

let raw = "";
process.stdin.setEncoding("utf8");
process.stdin.on("data", chunk => (raw += chunk));
process.stdin.on("end", () => {
  try {
    const input = JSON.parse(raw.replace(/^﻿/, "")); // tolerate a byte-order mark
    const tool = input.tool_input || {};
    const name = basename(String(tool.file_path || "").replace(/\\/g, "/"));
    if (/^\.env(\..+)?$/i.test(name) && name.toLowerCase() !== ".env.example") {
      stop(`"${name}" is an environment file, which must never be written by Claude.`);
    }
    const texts = [
      tool.content,
      tool.new_string,
      ...(Array.isArray(tool.edits) ? tool.edits.map(edit => edit && edit.new_string) : []),
    ].filter(text => typeof text === "string");
    for (const text of texts) {
      for (const [label, pattern] of PATTERNS) {
        if (pattern.test(text)) stop(`the text I was about to write looks like ${label}.`);
      }
    }
  } catch {
    stop("the guard could not read this edit request, so it blocked to be safe.");
  }
});
