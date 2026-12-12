// Runs scenario.mjs under a hard watchdog and reports natural exit.
// Usage: node run.mjs <scenario> [watchdogMs]
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

const scenario = process.argv[2] ?? "hang";
const watchdogMs = Number(process.argv[3] ?? 30000);
const child = spawn(process.execPath, [fileURLToPath(new URL("./scenario.mjs", import.meta.url)), scenario], {
	stdio: ["ignore", "pipe", "pipe"],
	env: process.env,
});
const started = Date.now();
let stdout = "";
let stderr = "";
child.stdout.on("data", (b) => (stdout += b));
child.stderr.on("data", (b) => (stderr += b));
let killedByWatchdog = false;
const watchdog = setTimeout(() => {
	killedByWatchdog = true;
	child.kill("SIGKILL");
}, watchdogMs);
child.on("exit", (code, signal) => {
	clearTimeout(watchdog);
	const events = stdout.trim().split("\n").filter(Boolean).map((line) => {
		try {
			return JSON.parse(line);
		} catch {
			return { raw: line };
		}
	});
	const disposed = events.find((e) => e.event === "dispose-settled");
	const exited = events.find((e) => e.event === "process-exit");
	console.log(JSON.stringify({
		scenario,
		wallMs: Date.now() - started,
		killedByWatchdog,
		exitCode: code,
		signal,
		naturalExitAfterDisposeMs: exited && disposed ? exited.t - disposed.t : null,
		events,
		stderrTail: stderr.split("\n").filter((l) => !/level=(info|debug)/.test(l)).slice(-6),
	}, null, 2));
});
