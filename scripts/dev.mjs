// Starts `next dev`. Arc Studio restarts the preview with Vite-style flags (--host, --port, --strictPort), which
// `next dev` rejects, so this wrapper reads the ones that map to Next (host and port) and drops the rest.
import { spawn } from "node:child_process";

const args = process.argv.slice(2);
const read = (names, fallback) => {
  for (const name of names) {
    const inline = args.find((arg) => arg.startsWith(`${name}=`));
    if (inline) return inline.slice(name.length + 1);
    const at = args.indexOf(name);
    if (at !== -1 && args[at + 1]) return args[at + 1];
  }
  return fallback;
};

const host = read(["--host", "-H", "--hostname"], "0.0.0.0");
const port = read(["--port", "-p"], "5173");

const child = spawn("bunx", ["next", "dev", "-H", host, "-p", port], { stdio: "inherit" });
child.on("exit", (code) => process.exit(code ?? 0));
for (const signal of ["SIGINT", "SIGTERM"]) process.on(signal, () => child.kill(signal));
