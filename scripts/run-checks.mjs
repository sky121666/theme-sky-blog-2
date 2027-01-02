import { spawn } from "node:child_process";
import { readdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { performance } from "node:perf_hooks";

const testFiles = readdirSync("scripts")
  .filter((name) => name.endsWith(".test.mjs"))
  .sort()
  .map((name) => join("scripts", name));

const tasks = [
  {
    args: [
      "--experimental-test-coverage",
      "--test-coverage-include=src/**/*.ts",
      "--test-coverage-lines=95",
      "--test-coverage-branches=85",
      "--test-coverage-functions=92",
      "--test",
      ...testFiles,
    ],
    cmd: process.execPath,
    name: "test:coverage",
  },
  {
    args: ["scripts/plugin-contracts.mjs"],
    cmd: process.execPath,
    name: "verify:plugin-contracts",
  },
  {
    args: [
      "--check",
      "README.md",
      "docs/**/*.md",
      "templates/**/*.html",
      "src/**/*.{ts,css}",
      "scripts/**/*.{js,mjs}",
      "*.{ts,js,mjs,css,json,yaml,yml}",
      ".github/workflows/*.{yaml,yml}",
    ],
    cmd: resolve("node_modules/.bin/prettier"),
    name: "prettier:check",
  },
  {
    args: ["scripts/verify-theme-updates.mjs"],
    cmd: process.execPath,
    name: "verify:theme-updates",
  },
  {
    args: ["."],
    cmd: resolve("node_modules/.bin/eslint"),
    name: "lint",
  },
];

function runTask({ args, cmd, name }) {
  return new Promise((resolveTask) => {
    const startedAt = performance.now();
    const child = spawn(cmd, args, { stdio: ["ignore", "pipe", "pipe"] });
    const stdout = [];
    const stderr = [];
    child.stdout.on("data", (chunk) => stdout.push(chunk));
    child.stderr.on("data", (chunk) => stderr.push(chunk));
    child.on("error", (error) => {
      resolveTask({
        code: 1,
        durationMs: performance.now() - startedAt,
        name,
        output: error.message,
      });
    });
    child.on("close", (code, signal) => {
      resolveTask({
        code: code ?? 1,
        durationMs: performance.now() - startedAt,
        name,
        output: Buffer.concat([...stdout, ...stderr])
          .toString("utf8")
          .trim(),
        signal,
      });
    });
  });
}

const totalStartedAt = performance.now();
const results = await Promise.all(tasks.map(runTask));
const totalMs = performance.now() - totalStartedAt;

let failed = false;
for (const result of results) {
  const status = result.code === 0 ? "PASS" : "FAIL";
  console.log(`[${status}] ${result.name} (${result.durationMs.toFixed(0)}ms)`);
  if (result.code !== 0) {
    failed = true;
    if (result.output) console.error(result.output);
  }
}

console.log(`Checks finished in ${totalMs.toFixed(0)}ms (parallel)`);
if (failed) process.exit(1);
