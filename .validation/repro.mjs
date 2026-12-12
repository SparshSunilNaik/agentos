// #2186 characterization. Env: AGENTOS_DIST, AGENTOS_SIDECAR_BIN. Arg: mode.
//   boundary: async execFile with payload sizes around the response cap
//   paths:    one oversized payload through async execFile, execFileSync, async spawn
//             of an ordinary command, and a retry
//   unicode:  payloads whose JSON encoding is larger than their raw bytes
// Prints one JSON line per case. The host function only increments a counter.
import { pathToFileURL } from "node:url";
import { z } from "zod";

const { AgentOs } = await import(pathToFileURL(process.env.AGENTOS_DIST).href);
const mode = process.argv[2] ?? "boundary";
let calls = 0;
let lastLength = -1;
const vm = await AgentOs.create({
	defaultSoftware: false,
	hostFunctions: {
		demo: {
			save: {
				inputSchema: z.object({ text: z.string() }),
				execute: ({ text }) => {
					calls++;
					lastLength = text.length;
					return "ok";
				},
			},
		},
	},
});

async function guest(code) {
	const result = await vm.javascript.execute(code, { output: { capture: "all" } });
	return { stdout: (result.stdout ?? "").trim(), stderr: (result.stderr ?? "").trim().split("\n")[0] };
}

// Guest program: builds the payload inside the VM so the host request stays small.
const asyncCall = (expr) => `
const { promisify } = require("node:util");
const execFile = promisify(require("node:child_process").execFile);
const text = ${expr};
const argvBytes = ["agentos-demo","save","--text",text].reduce((n,a)=>n+Buffer.byteLength(a)+1,0);
const jsonArgsBytes = Buffer.byteLength(JSON.stringify(["save","--text",text]));
try { const r = await execFile("agentos-demo", ["save", "--text", text]); console.log(JSON.stringify({ok:true, argvBytes, jsonArgsBytes, stdout:r.stdout.trim()})); }
catch (e) { console.log(JSON.stringify({ok:false, argvBytes, jsonArgsBytes, error:String(e.message).split("\\n")[0].slice(0,220)})); }`;
const syncCall = (expr) => `
const { execFileSync } = require("node:child_process");
const text = ${expr};
try { const out = execFileSync("agentos-demo", ["save", "--text", text]).toString().trim(); console.log(JSON.stringify({ok:true, stdout:out})); }
catch (e) { console.log(JSON.stringify({ok:false, error:String(e.message).split("\\n")[0].slice(0,220)})); }`;

async function run(label, code) {
	const before = calls;
	const out = await guest(code);
	let parsed;
	try { parsed = JSON.parse(out.stdout); } catch { parsed = { raw: out.stdout, stderr: out.stderr }; }
	console.log(JSON.stringify({ label, hostCalls: calls - before, hostSawLength: calls > before ? lastLength : null, ...parsed }));
}

if (mode === "boundary") {
	for (const n of [250000, 262000, 262030, 262040, 262041, 262042, 262050, 262144, 300000, 524288, 1048000, 1048576]) {
		await run(`async a*${n}`, asyncCall(`"a".repeat(${n})`));
	}
} else if (mode === "paths") {
	await run("async execFile 262144", asyncCall(`"a".repeat(262144)`));
	await run("retry async execFile 262144", asyncCall(`"a".repeat(262144)`));
	await run("execFileSync 262144", syncCall(`"a".repeat(262144)`));
	// Ordinary command: does the child start although spawn reports failure?
	const ordinary = `
const { spawn } = require("node:child_process");
const fs = require("node:fs");
try { fs.unlinkSync("/tmp/started"); } catch {}
const big = "a".repeat(262144);
const child = spawn("node", ["-e", "require('fs').writeFileSync('/tmp/started','yes')", big]);
await new Promise((resolve) => { child.once("error", (e) => { console.error("SPAWN_ERROR " + e.message.slice(0,160)); resolve(); }); child.once("exit", resolve); });
await new Promise((r) => setTimeout(r, 1500));
console.log(JSON.stringify({ childStartedMarker: fs.existsSync("/tmp/started"), pid: child.pid ?? null }));`;
	const out = await guest(ordinary);
	console.log(JSON.stringify({ label: "async spawn ordinary node with 262144-byte arg", stdout: out.stdout, stderr: out.stderr }));
} else if (mode === "unicode") {
	// Raw argv bytes vs JSON-encoded bytes differ for escaped and multi-byte characters.
	await run(`async quote*140000`, asyncCall(`'"'.repeat(140000)`));
	await run(`async e-acute*140000`, asyncCall(`"\\u00e9".repeat(140000)`));
	await run(`async control*50000`, asyncCall(`"\\u0001".repeat(50000)`));
}
await vm.dispose();
