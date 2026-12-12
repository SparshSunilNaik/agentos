// Configuration matrix: which operations work at each limits.reactor.maxBridgeResponseBytes?
// Env: AGENTOS_DIST, AGENTOS_SIDECAR_BIN. Prints one JSON line per configured limit.
import { pathToFileURL } from "node:url";
import { z } from "zod";

const { AgentOs } = await import(pathToFileURL(process.env.AGENTOS_DIST).href);
const MiB = 1024 * 1024;
const limits = (process.argv[2] ?? `${16 * MiB},${8 * MiB},${4 * MiB},${4 * MiB - 1},${2 * MiB},${MiB},${512 * 1024}`)
	.split(",")
	.map(Number);

const guest = `
const cp = require("node:child_process"); const fs = require("node:fs"); const { promisify } = require("node:util");
const out = {};
const t = async (k, f) => { try { await f(); out[k] = "ok"; } catch (e) { out[k] = String(e.message).split("\\n")[0].slice(0, 90); } };
await t("asyncHostFnSmall", () => promisify(cp.execFile)("agentos-demo", ["save", "--text", "hi"]));
await t("asyncOrdinarySmall", () => promisify(cp.execFile)("node", ["-e", "0"]));
await t("asyncHostFn300k", () => promisify(cp.execFile)("agentos-demo", ["save", "--text", "a".repeat(300000)]));
await t("execFileSyncSmall", () => cp.execFileSync("agentos-demo", ["save", "--text", "hi"]));
await t("readFileSyncSmall", () => { fs.writeFileSync("/tmp/x", "hi"); fs.readFileSync("/tmp/x", "utf8"); });
console.log(JSON.stringify(out));`;

for (const limit of limits) {
	let calls = 0;
	let vm;
	const row = { maxBridgeResponseBytes: limit };
	try {
		vm = await AgentOs.create({
			defaultSoftware: false,
			limits: { reactor: { maxBridgeResponseBytes: limit } },
			hostFunctions: { demo: { save: { inputSchema: z.object({ text: z.string() }), execute: () => { calls++; return "ok"; } } } },
		});
		const plain = await vm.javascript.execute(`console.log("plain-ok")`, { output: { capture: "all" } });
		row.plainGuest = (plain.stdout ?? "").includes("plain-ok") ? "ok" : `fail ${(plain.stderr ?? plain.error?.message ?? "").toString().split("\n")[0].slice(0, 90)}`;
		const r = await vm.javascript.execute(guest, { output: { capture: "all" } });
		try { Object.assign(row, JSON.parse((r.stdout ?? "").trim())); } catch { row.guestError = `${(r.stderr ?? "").split("\n")[0].slice(0, 120)}`; }
		row.hostCalls = calls;
	} catch (error) {
		row.createError = String(error?.message ?? error).split("\n")[0].slice(0, 120);
	} finally {
		await vm?.dispose().catch(() => {});
	}
	console.log(JSON.stringify(row));
}
