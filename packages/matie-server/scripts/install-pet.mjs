#!/usr/bin/env node
import { readFile, lstat } from "node:fs/promises";
import { join } from "node:path";
import { homedir } from "node:os";
import { parseArgs } from "node:util";
import { installMatiePet } from "./pet-install.mjs";
 try {
  const { values } = parseArgs({ options: { bundle: { type: "string" }, "pets-dir": { type: "string" }, update: { type: "boolean", default: false } } });
  if (!values.bundle) throw new Error("Usage: matie-pet --bundle <downloaded-matie-pet.json> [--pets-dir <directory>] [--update]");
  const stat = await lstat(values.bundle);
  if (!stat.isFile() || stat.size > 14_000_000) throw new Error("Choose a local Matie Pet file up to 14 MB.");
  const bundle = JSON.parse(await readFile(values.bundle, "utf8"));
  const petsDirectory = values["pets-dir"] ?? join(process.env.CODEX_HOME || join(homedir(), ".codex"), "pets");
  console.log(JSON.stringify(await installMatiePet({ bundle, petsDirectory, update: values.update }), null, 2));
  console.log("Refresh Settings > Pets and choose this Matie, or use /pets in a supported Codex terminal. Connect its private MCP separately; installation does not grant memory access.");
 } catch (error) { console.error(error.message); process.exitCode = 1; }
