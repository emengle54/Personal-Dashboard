import { spawn } from "node:child_process";
import os from "node:os";
import path from "node:path";

const cargoTargetDir = process.env.CARGO_TARGET_DIR || path.join(os.tmpdir(), "master-agent-dashboard-tauri-target");
const command = process.platform === "win32" ? process.env.ComSpec || "cmd.exe" : "npx";
const args = process.platform === "win32" ? ["/d", "/c", "npx tauri dev"] : ["tauri", "dev"];

const child = spawn(command, args, {
  env: {
    ...process.env,
    CARGO_TARGET_DIR: cargoTargetDir
  },
  stdio: "inherit"
});

child.on("exit", (code, signal) => {
  if (signal) {
    process.kill(process.pid, signal);
    return;
  }
  process.exit(code ?? 0);
});

child.on("error", (error) => {
  console.error(error);
  process.exit(1);
});
