// The issue's other route: host vm.process.exec through the WASM guest shell.
import { pathToFileURL } from "node:url";
import { z } from "zod";
const { AgentOs } = await import(pathToFileURL(process.env.AGENTOS_DIST).href);
let calls = 0;
const vm = await AgentOs.create({ hostFunctions: { demo: { save: { inputSchema: z.object({ text: z.string() }), execute: () => { calls++; return "ok"; } } } } });
for (const n of [200000, 262144, 524288]) {
	const before = calls;
	const r = await vm.process.exec(`agentos-demo save --text ${"a".repeat(n)}`).catch((e) => ({ error: String(e.message).slice(0, 160) }));
	console.log(JSON.stringify({ label: `exec via sh a*${n}`, hostCalls: calls - before, exitCode: r.exitCode ?? null, stdout: (r.stdout ?? "").trim().slice(0, 80), stderr: (r.stderr ?? r.error ?? "").trim().slice(0, 160) }));
}
await vm.dispose();
