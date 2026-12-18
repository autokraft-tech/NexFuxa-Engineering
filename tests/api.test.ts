import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { build } from "../server/app.ts";
import { csv } from "../packages/engineering-core/index.ts";
import devices from "../devices.sanitized.json" with { type: "json" };
import valve from "../valve.v1.json" with { type: "json" };
test("migration, revision, immutable models, isolated exports and restart", async () => {
  const file = join(mkdtempSync(join(tmpdir(), "eng-")), "test.db");
  let app = await build(file);
  const post = async (url: string, payload?: object, status = 200) => {
    const r = await app.inject({ url, method: "POST", payload });
    assert.equal(r.statusCode, status, r.body.slice(0, 300));
    return r.json();
  };
  const instances = csv(readFileSync("valves.csv", "utf8"));
  const p = { name: "one", devices, instances };
  const base = "/api/projects";
  const a = `${base}/${(await post(base, p)).id}`,
    b = `${base}/${(await post(base, p)).id}`;
  const first = await post(`${a}/1/preview`);
  assert.equal(first.rows.length, 40);
  assert.equal(first.rows.filter((r: { action: string }) => r.action === "保留").length, 8);
  assert.equal((await app.inject({ method: "PUT", url: `${a}/1`, payload: p })).statusCode, 200);
  assert.equal((await app.inject({ method: "PUT", url: `${a}/1`, payload: p })).statusCode, 409);
  await post(`${a}/runs/${first.id}/confirm`, undefined, 409);
  const second = await post(`${a}/2/preview`);
  assert.deepEqual(second.rows, first.rows);
  const path = `/runs/${second.id}`;
  await post(`${b + path}/confirm`, undefined, 409);
  await post(`${a + path}/confirm`);
  assert.equal((await app.inject(`${b + path}/devices.json`)).statusCode, 404);
  await post("/api/models", [valve], 409);
  const backup = (await app.inject(`${a}/backup`)).json();
  const restored = `${base}/${(await post(base, backup)).id}`;
  const runs = (await app.inject(`${restored}/runs`)).json();
  assert.equal(runs.length, 2);
  assert.deepEqual(
    (await app.inject(`${restored}/runs/${runs[0].id}/devices.json`)).json(),
    (await app.inject(`${a + path}/devices.json`)).json(),
  );
  assert.deepEqual((await post(`${a}/2/preview`)).rows, second.rows);
  backup.history.runs[0].ids = [];
  await post(base, backup, 400);
  const broken = await post(base, { ...p, instances: instances.map((i) => ({ ...i, profile: "Control" })) });
  const invalid = await post(`${base}/${broken.id}/1/preview`);
  assert.ok(invalid.objects[0].errors.includes("缺失 Sts.Extended"));
  await post(`${base}/${broken.id}/runs/${invalid.id}/confirm`, undefined, 409);
  assert.equal((await app.inject({ method: "DELETE", url: `${base}/${broken.id}/1` })).statusCode, 200);
  await app.close();
  app = await build(file);
  assert.equal((await app.inject("/api/state")).json().projects.length, 3);
  const tags = (await app.inject(`${a + path}/devices.json`)).json()[1].tags;
  for (const row of second.rows) assert.deepEqual(tags[row.id], row.proposed);
  assert.ok((await app.inject("/openapi.json")).json().paths[base]);
  await app.close();
});
test("shared models cannot be overwritten or deleted while referenced", async () => {
  const app = await build();
  try {
    const m = { ...valve, version: "2.0.0" };
    const url = "/api/models/Valve@2.0.0";
    const publish = () => app.inject({ method: "POST", url: "/api/models", payload: [m] });
    assert.equal((await publish()).statusCode, 200);
    assert.equal((await publish()).statusCode, 409);
    const instances = csv(readFileSync("valves.csv", "utf8")).map((i) => ({ ...i, model: "Valve@2.0.0" }));
    const p = await app.inject({
      method: "POST",
      url: "/api/projects",
      payload: { name: "Plant", devices, instances },
    });
    assert.equal(p.statusCode, 200);
    assert.equal((await app.inject({ method: "DELETE", url })).statusCode, 409);
    assert.equal((await app.inject({ method: "PATCH", url })).statusCode, 200);
    assert.equal((await app.inject("/api/state")).json().refs.length, 2);
    assert.equal(
      (await app.inject({ method: "DELETE", url: `/api/projects/${p.json().id}/1` })).statusCode,
      200,
    );
    assert.equal((await app.inject({ method: "DELETE", url })).statusCode, 200);
  } finally {
    await app.close();
  }
});
test("reject cross-origin access, conflicting names, injected Restore and bad ADS ports", async () => {
  const app = await build();
  try {
    assert.equal(
      (await app.inject({ url: "/api/state", headers: { origin: "http://other.invalid" } })).statusCode,
      403,
    );
    const post = (patch: object) =>
      app.inject({
        method: "POST",
        url: "/api/projects",
        payload: { name: "invalid", devices: [devices[0], { ...devices[1], ...patch }] },
      });
    assert.equal((await post({ property: { address: "x", port: 99999 } })).statusCode, 400);
    assert.equal((await post({ name: devices[0].name })).statusCode, 400);
    const tags = structuredClone(devices[1].tags);
    Object.values(tags)[0].daq.restored = true;
    assert.equal((await post({ tags })).statusCode, 400);
    assert.equal((await app.inject("/api/state")).json().projects.length, 0);
  } finally {
    await app.close();
  }
});
