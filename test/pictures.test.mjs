import test from "node:test";
import assert from "node:assert/strict";
import { scriptedGateway, call } from "./helpers.mjs";
import { picturesOut } from "../lib/surfaces/api.mjs";
import { runAgent } from "../lib/agent.mjs";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createCliSurface } from "../lib/surfaces/cli.mjs";

const PNG = "iVBORw0KGgo" + "A".repeat(200);

test("api: base64 pictures in a JSON answer become markers, and the pictures are kept", () => {
  const raw = JSON.stringify({ data: { views: [{ device: "desktop", screens: [{ index: 1, mime: "image/jpeg", data_base64: PNG }] }] } });
  const { body, images } = picturesOut(raw);
  assert.equal(images.length, 1);
  assert.equal(images[0].mime, "image/jpeg");
  assert.ok(!body.includes(PNG));
  assert.match(body, /picture 1, shown to you below/);
  assert.deepEqual(picturesOut("plain text"), { body: "plain text", images: [] });
});

test("agent: pictures a tool returned follow its results in one user message", async () => {
  const gw = await scriptedGateway([call("1", "look", {}), { content: "## Score\n8/10." }]);
  const surface = {
    tools: [{ name: "look", description: "Look", inputSchema: { type: "object", properties: {} } }],
    limitKey: (n) => n, coverageKey: (n) => n, check: () => null, record() {},
    async call() { return { text: "[picture 1, shown to you below]", isError: false, images: [{ mime: "image/png", data: PNG }] }; },
  };
  const result = await runAgent({ surface, target: {}, mission: "Test the {{surface}}.", model: "fake/model" });
  gw.server.close();
  const second = gw.requests[1].messages;
  const tool = second.findIndex((m) => m.role === "tool");
  const pictures = second[tool + 1];
  assert.equal(pictures.role, "user");
  assert.equal(pictures.content[1].image_url.url, `data:image/png;base64,${PNG}`);
  assert.equal(result.totals.pictures, 1);
});

test("cli: a picture a command wrote to the temporary folder opens by its absolute path", async () => {
  const surface = createCliSurface({ cli: { command: ["node", "-e", "process.stdout.write(process.env.TMPDIR)"], name: "fake-cli" } }, { credential: "x" });
  const read = surface.tools.find((tool) => tool.name === "read_file");
  assert.match(read.description, /temporary folder/);
  assert.match(read.description, /picture/);
  const tmp = (await surface.call("run_cli", { args: [] })).text.split("\n")[0];
  const shots = join(tmp, "shots");
  mkdirSync(shots, { recursive: true });
  writeFileSync(join(shots, "page.png"), Buffer.from(PNG, "base64"));
  const opened = await surface.call("read_file", { path: join(shots, "page.png") });
  assert.equal(opened.isError, false);
  assert.equal(opened.images.length, 1);
  assert.equal(opened.images[0].mime, "image/png");
  await surface.close();
});
