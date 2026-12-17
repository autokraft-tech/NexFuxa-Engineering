import { it, expect } from "vitest";
import { preview, csv } from "../packages/engineering-core/index.ts";
import sample from "../devices.sanitized.json" with { type: "json" };
import { device } from "../packages/contracts/index.ts";
const source = device.array().parse(sample);
import valve from "../valve.v1.json" with { type: "json" };
import { readFileSync } from "node:fs";
const [i] = csv(readFileSync("valves.csv", "utf8"));
it("20k indexed tags and hard cap", () => {
  const generate = (end: number) =>
    preview(
      {
        models: [valve],
        instances: [
          {
            ...i,
            adsSymbol: "GVL.x",
            tagPrefix: "X",
            namingTemplate: "",
            array: { mode: "range", dimensions: [{ start: 1, end }] },
          },
        ],
      },
      source,
    );
  expect(generate(1000).rows).toHaveLength(20000);
  expect(() => generate(1001)).toThrow();
});
it("reject address and type conflicts", () => {
  const devices = structuredClone(source);
  const tags = Object.values(devices[1].tags);
  tags[0].type = "number";
  const run = () => preview({ models: [valve], instances: [i] }, devices);
  expect(run).toThrow(/冲突/);
  tags[1].address = tags[0].address;
  expect(run).toThrow(/地址冲突/);
});
import { bindingCheck } from "../packages/fuxa-adapter/index.ts";
it("distinguish incompatible names, duplicates, wrong types and missing tags", () => {
  const p = { name: "fixture", instances: [i], devices: source };
  const result = preview({ models: [valve], instances: p.instances }, source);
  const tags = result.devices[1].tags;
  const tag = Object.values(tags).find((t) => t.name === "V101_sts_extending");
  if (!tag) throw Error("fixture");
  const errors = () => bindingCheck(p, result)[0].rows.map((r) => r.error);
  expect(errors()).toContain("名称不兼容");
  tags.duplicate = { ...tag, id: "duplicate" };
  expect(errors()).toContain("重复匹配");
  delete tags.duplicate;
  tag.type = "number";
  expect(errors()).toContain("类型错误");
  delete tags[tag.id];
  result.rows = result.rows.filter((r) => r.id !== tag.id);
  expect(errors()).toContain("缺失");
  expect(bindingCheck(p, result)[0].mapping).toBeUndefined();
});
it("reject an instance-specific profile reused for another prefix", () => {
  const instances = csv(readFileSync("valves.csv", "utf8"));
  const p = { name: "two", devices: source, instances };
  const result = preview({ models: [valve], instances }, source);
  const binding = bindingCheck(p, result)[0].mapping;
  expect(binding).toBeDefined();
  const [first, second] = bindingCheck({ ...p, binding }, result);
  expect(first.rows.every((r) => !r.error)).toBe(true);
  expect(second.rows.every((r) => r.error === "地址不一致")).toBe(true);
  expect(second.mapping).toBeUndefined();
});
it("check each Valve range element independently", () => {
  const instances = [
    {
      ...i,
      tagPrefix: "Block",
      namingTemplate: "",
      array: {
        mode: "range" as const,
        dimensions: [
          { start: 1, end: 2 },
          { start: 1, end: 2 },
        ],
      },
    },
  ];
  const result = preview({ models: [valve], instances }, source);
  const checks = bindingCheck({ devices: source, name: "range", instances }, result);
  expect(checks.map((c) => c.prefix)).toEqual(["Block_1_1", "Block_1_2", "Block_2_1", "Block_2_2"]);
  expect(checks[0].rows.every((r) => r.error === "名称不兼容")).toBe(true);
  expect(checks.slice(1).every((c) => c.rows.every((r) => !r.error))).toBe(true);
  const fresh = structuredClone(source);
  fresh[1].tags = {};
  const clean = bindingCheck(
    { devices: fresh, name: "range", instances },
    preview({ models: [valve], instances }, fresh),
  );
  expect(clean.every((c) => c.rows.every((r) => !r.error))).toBe(true);
});

import { assemble } from "../packages/fuxa-adapter/objects.ts";
import { objectManifest } from "../packages/contracts/index.ts";
import { z } from "zod";
import schema from "../packages/contracts/object-binding.schema.json" with { type: "json" };
it("versioned object schema, element naming, stable IDs and required Valve members", () => {
  expect(z.toJSONSchema(objectManifest)).toEqual(schema);
  const instances = csv(readFileSync("valves.csv", "utf8")).map((i) => ({
    ...i,
    instanceId: crypto.randomUUID(),
    namingTemplate: undefined as string | undefined,
  }));
  const p = { name: "A", devices: source, instances, models: [valve] };
  const result = preview(p, source);
  expect(assemble(p, [valve], result).map((s) => s.errors)).toEqual([[], []]);
  const manifest = objectManifest.parse(result.devices[1].nexfuxa);
  expect(objectManifest.safeParse({ ...manifest, schemaVersion: 3 }).success).toBe(false);
  const id = manifest.instances[1].members["Sts.Extended"].tagId;
  expect(result.devices[1].tags[id]).toMatchObject({
    address: "GVL.g_aValve_HMI[1,2].Sts.Extended",
    name: "V102_sts_extended",
  });
  const next = preview(p, result.devices);
  assemble(p, [valve], next);
  expect(next.devices).toEqual(result.devices);
  instances[0].profile = "Control";
  expect(assemble(p, [valve], preview(p, source))[0].errors).toContain("缺失 Sts.Extended");
  instances[0].profile = "Full";
  instances[1].tagPrefix = "v101";
  instances[1].namingTemplate = "other_{member}";
  expect(assemble(p, [valve], preview(p, source))[1].errors).toContain("Prefix 重复");
});
