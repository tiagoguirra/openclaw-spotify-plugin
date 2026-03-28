#!/usr/bin/env node
import { runCli } from "./src/cli";

runCli(process.argv.slice(2)).catch((err: any) => {
  console.error(err?.message ?? err);
  process.exit(1);
});
