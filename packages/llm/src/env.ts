/**
 * For command-line scripts: load the one .env at the repo root, wherever pnpm runs the script
 * from. Variables already set in the shell win. Next.js loads .env files itself, so app code
 * doesn't need this.
 */
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";

export function loadRootEnv(startDir: string = process.cwd()): string | undefined {
  let dir = startDir;
  while (!existsSync(join(dir, "pnpm-workspace.yaml"))) {
    const parent = dirname(dir);
    if (parent === dir) return undefined;
    dir = parent;
  }
  const file = join(dir, ".env");
  if (!existsSync(file)) return undefined;
  process.loadEnvFile(file);
  return file;
}
