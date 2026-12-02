#!/usr/bin/env node
import { randomBytes, scryptSync } from "node:crypto";
import { readFileSync } from "node:fs";
import { createInterface } from "node:readline/promises";

async function readPassword() {
  const arg = process.argv[2];
  if (arg !== undefined) return arg;

  if (!process.stdin.isTTY) {
    return readFileSync(0, "utf8").replace(/\r?\n$/, "");
  }

  const rl = createInterface({
    input: process.stdin,
    output: process.stderr,
  });
  try {
    const answer = await rl.question("Enter admin password: ");
    return answer.replace(/\r?\n$/, "");
  } finally {
    rl.close();
  }
}

async function main() {
  const password = await readPassword();
  if (!password) {
    console.error("Password cannot be empty.");
    process.exit(1);
  }

  const salt = randomBytes(16);
  const hash = scryptSync(password, salt, 64);
  console.log(`ADMIN_PASSWORD_HASH=scrypt$${salt.toString("hex")}$${hash.toString("hex")}`);
}

main();
