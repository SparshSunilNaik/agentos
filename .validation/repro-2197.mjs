// repro.mjs
import http from "node:http";
import { AgentOs } from "../packages/core/dist/index.js";

// Case 1: plain timer, no network.
const timerCase = `
let fired = 0;
const t = setTimeout(() => { fired++; }, 50);
const until = Date.now() + 300;
while (Date.now() < until) {}          // stay busy past the 50 ms deadline
try {
  t.refresh();
  console.log("refresh: ok");
} catch (e) {
  console.log("refresh: threw " + e.name + ": " + e.message);
}
setTimeout(() => console.log("callback ran " + fired + " time(s)"), 500);
`;

// Case 2: streaming fetch with a CPU-busy consumer. undici refreshes an
// internal timer on every body chunk, so the same throw aborts the stream.
const fetchCase = (url) => `
const res = await fetch(${JSON.stringify(url)});
const reader = res.body.getReader();
let bytes = 0;
try {
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    bytes += value.length;
    const until = Date.now() + 1000;   // ~1 s of synchronous work per chunk
    while (Date.now() < until) {}
  }
  console.log("fetch: ok, " + bytes + " bytes");
} catch (e) {
  console.log("fetch: " + e.name + ": " + e.message + " (cause: " + e.cause?.name + ": " + e.cause?.message + ") after " + bytes + " bytes");
}
`;

// Local server: 20 chunks of 4 KiB, 50 ms apart.
const server = http.createServer(async (_req, res) => {
  res.writeHead(200, { "content-type": "text/plain" });
  for (let i = 0; i < 20; i++) {
    res.write("x".repeat(4096));
    await new Promise((r) => setTimeout(r, 50));
  }
  res.end();
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const { port } = server.address();

const vm = await AgentOs.create({
  loopbackExemptPorts: [port],
  limits: { jsRuntime: { cpuTimeLimitMs: 0 } }, // rule out the CPU budget
});
try {
  for (const [name, src] of [
    ["timer", timerCase],
    ["fetch", fetchCase(`http://127.0.0.1:${port}/`)],
  ]) {
    await vm.filesystem.writeFile(`/tmp/${name}.mjs`, src);
    const r = await vm.process.exec(`node /tmp/${name}.mjs`, { output: { capture: "all" } });
    console.log(`--- ${name} (exit ${r.exitCode})\n${(r.stdout ?? "").trim()}${r.stderr ? "\n" + r.stderr.trim() : ""}`);
  }
} finally {
  await vm.dispose();
  server.close();
}
