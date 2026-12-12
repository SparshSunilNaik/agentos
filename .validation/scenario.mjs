// One #2188 scenario per process. Usage: node scenario.mjs <scenario>
// Env: AGENTOS_DIST (path to packages/core/dist/index.js), AGENTOS_SIDECAR_BIN.
// Emits one JSON line per observation on stdout; never keeps itself alive.
import { execFileSync } from "node:child_process";
import { pathToFileURL } from "node:url";
import { z } from "zod";

const { AgentOs } = await import(pathToFileURL(process.env.AGENTOS_DIST).href);
// Linux validation copy: zod resolves from packages/core when run from there.
const scenario = process.argv[2] ?? "hang";
const viaExec = scenario.endsWith("-exec");
const mode = scenario.replace(/-exec$/, "");
const t0 = performance.now();
const ms = () => Math.round(performance.now() - t0);
const log = (event, extra = {}) =>
	process.stdout.write(`${JSON.stringify({ t: ms(), event, ...extra })}\n`);
const sidecarChildren = () => {
	try {
		return execFileSync("ps", ["-o", "pid=,ppid=,command=", "-ax"], { encoding: "utf8" })
			.split("\n")
			.filter((line) => line.includes("agentos-sidecar") && line.trim().split(/\s+/)[1] === String(process.pid))
			.map((line) => Number(line.trim().split(/\s+/)[0]));
	} catch {
		return [];
	}
};
process.on("exit", (code) => log("process-exit", { code }));

const started = Promise.withResolvers();
let releaseLate;
const lateGate = new Promise((resolve) => {
	releaseLate = resolve;
});
let calls = 0;
const vm = await AgentOs.create({
	defaultSoftware: viaExec,
	permissions: { hostFunction: "allow" },
	hostFunctions: {
		demo: {
			wait: {
				inputSchema: z.object({}),
				execute: () => {
					calls++;
					started.resolve();
					// "hang": never settles. "late": settles only after dispose.
					return mode === "late" ? lateGate.then(() => "late-result") : new Promise(() => {});
				},
			},
		},
	},
});
log("vm-created", { sidecarChildren: sidecarChildren() });

const run = viaExec
	? vm.process.exec("agentos-demo wait")
	: vm.process.spawn("agentos-demo", ["wait"]).then((p) => vm.process.wait(p.pid));
const exec = run.then(
	(result) => log("exec-settled", { ok: true, result: JSON.stringify(result).slice(0, 400) }),
	(error) => log("exec-settled", { ok: false, name: error?.name, code: error?.code, message: String(error?.message ?? error).slice(0, 300) }),
);
await started.promise;
log("host-function-started", { calls });

const d0 = performance.now();
let disposeError;
try {
	await vm.dispose();
} catch (error) {
	disposeError = String(error?.message ?? error).split("\n")[0].slice(0, 300);
}
log("dispose-settled", { disposeMs: Math.round(performance.now() - d0), disposeError });

if (mode === "twice") {
	const d1 = performance.now();
	try {
		await vm.dispose();
		log("second-dispose", { ok: true, ms: Math.round(performance.now() - d1) });
	} catch (error) {
		log("second-dispose", { ok: false, message: String(error?.message ?? error).slice(0, 200) });
	}
}
if (mode === "late") {
	releaseLate();
	await new Promise((resolve) => setImmediate(resolve));
	log("late-result-released");
}
await Promise.race([exec, new Promise((resolve) => setTimeout(resolve, 200).unref())]);
log("after-dispose", {
	activeResources: process.getActiveResourcesInfo(),
	sidecarChildren: sidecarChildren(),
	hostFunctionCalls: calls,
});
// Nothing else keeps the process alive; the parent measures natural exit.
