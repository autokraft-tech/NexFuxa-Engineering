import type { Instance, Model, Device, Tag } from "../contracts/index.ts";
const primitive = new Map(
  Object.entries({
    BOOL: "boolean",
    STRING: "string",
    INT: "number",
    UINT: "number",
    DINT: "number",
    UDINT: "number",
    REAL: "number",
    LREAL: "number",
  }),
);
const ident = /^[a-z_]\w*$/i;
function check(ok: unknown, detail: unknown): asserts ok {
  if (!ok) throw Error(`检查失败 · ${detail}`);
}
export const key = (m: Model) => `${m.name}@${m.version}`;

function properties(p: Model["defaults"] = {}) {
  check(
    p &&
      Object.keys(p).every((k) =>
        [
          "description",
          "daq",
          "format",
          "scale",
          "unsPath",
          "scaleReadFunction",
          "scaleWriteFunction",
        ].includes(k),
      ),
    "Tag 属性",
  );
  for (const k of ["description", "unsPath", "scaleWriteFunction", "scaleReadFunction"])
    check(p[k as keyof typeof p] == null || typeof p[k as keyof typeof p] === "string", k);
  const d = p.daq ?? {};
  check(
    !d.restored &&
      Object.keys(d).every((k) =>
        k === "interval"
          ? Number.isSafeInteger(d[k as keyof typeof d]) && (d.interval ?? 0) > 0
          : ["enabled", "changed", "restored"].includes(k) && typeof d[k as keyof typeof d] === "boolean",
      ),
    "DAQ / Restore",
  );
  check(p.format == null || (Number.isInteger(p.format) && p.format >= 0 && p.format <= 100), "format");
  return p;
}

export function members(m: Model) {
  check(typeof m.name === "string" && ident.test(m.name) && /^\d+\.\d+\.\d+$/.test(m.version), key(m));
  const result = new Map<string, string>(),
    stack = new Set();
  function walk(type: string, path: string) {
    const kind = primitive.get(type);
    if (kind && path) {
      check(result.size < 500, "成员上限 500");
      result.set(path, kind);
      return;
    }
    check(Object.hasOwn(m.types, type) && !stack.has(type) && stack.size < 32, type);
    stack.add(type);
    const entries = Object.entries(m.types[type]);
    check(entries.length, type);
    for (const [name, child] of entries) {
      check(ident.test(name) && typeof child === "string", name);
      walk(child, path ? `${path}.${name}` : name);
    }
    stack.delete(type);
  }
  properties(m.defaults);
  walk(m.rootType, "");
  const component = m.components;
  if (component) {
    check(component.symbols.includes(component.defaultSymbol), "默认 Symbol 不在支持列表");
    for (const path of [
      ...component.symbolMembers,
      ...component.faceplateMembers,
      ...Object.keys(component.access),
    ])
      check(result.has(path) && Object.hasOwn(component.access, path), `组件成员或访问模式缺失 ${path}`);
  }
  for (const [name, paths] of Object.entries(m.profiles ?? {}))
    check(
      name !== "Full" &&
        Array.isArray(paths) &&
        paths.length &&
        new Set(paths).size === paths.length &&
        paths.every((p) => result.has(p)),
      name,
    );
  for (const [path, p] of Object.entries(m.memberDefaults ?? {}))
    check(result.has(path) && properties(p), path);
  return result;
}

function points(a: Instance["array"]) {
  if (a.mode === "scalar") return [[]];
  const valid = (n: number) => Number.isSafeInteger(n) && n >= -2147483648 && n <= 2147483647;
  if (a.mode === "element") {
    check([1, 2].includes(a.indices.length) && a.indices.every(valid), "单元素索引");
    return [a.indices];
  }
  check(a.mode === "range" && [1, 2].includes(a.dimensions.length), "维度");
  let grid: number[][] = [[]];
  for (const { start, end, step = 1 } of a.dimensions) {
    check(valid(start) && valid(end) && valid(step) && step !== 0 && (end - start) * step >= 0, "范围");
    const count = Math.floor((end - start) / step) + 1;
    check(count * grid.length <= 20000, "范围过大");
    grid = grid.flatMap((row) => Array.from({ length: count }, (_, i) => [...row, start + i * step]));
  }
  return grid;
}

export function preview(
  { models, instances }: { models: Model[]; instances: Instance[] },
  source: Device[],
  nextId: (deviceId: string, address: string, type: string) => string = () => `t_${crypto.randomUUID()}`,
) {
  const devices = structuredClone(source),
    rows = [],
    catalog = new Map<string, { model?: Model; paths: Map<string, string> }>(),
    ids = new Set(),
    used = new Set();
  check(Array.isArray(devices) && new Set(devices.map((d) => d.id)).size === devices.length, "设备 ID");
  const indexes = new Map<string, { names: Map<string, Tag>; addresses: Map<string, Tag> }>();
  for (const d of devices) {
    check(d.id && d.tags && !Array.isArray(d.tags), d.id);
    const names = new Map<string, Tag>(),
      addresses = new Map<string, Tag>();
    indexes.set(d.id, { names, addresses });
    for (const [id, t] of Object.entries(d.tags)) {
      check(id === t.id && !ids.has(id) && !t.daq?.restored && !t.restore, `ID / Restore ${id}`);
      ids.add(id);
      if (d.type === "ADSclient") {
        check(t.address && !addresses.has(t.address.toLowerCase()), `地址冲突 ${t.address}`);
        check(!names.has(t.name.toLowerCase()), `Ambiguous Tag / 名称冲突 ${t.name}`);
        addresses.set(t.address.toLowerCase(), t);
        names.set(t.name.toLowerCase(), t);
      }
    }
  }
  for (const m of models) {
    check(!catalog.has(key(m)), key(m));
    catalog.set(key(m), { model: m, paths: members(m) });
  }
  for (const [instanceIndex, c] of instances.entries()) {
    const device = devices.find((d) => d.id === c.deviceId);
    check(device?.type === "ADSclient" && device.property && typeof device.enabled === "boolean", c.deviceId);
    check(
      c.adsSymbol.split(".").every((s) => ident.test(s)) && c.tagPrefix && ident.test(c.tagPrefix),
      c.adsSymbol,
    );
    check(!c.valueKind || ["primitive", "structure"].includes(c.valueKind), c.valueKind);
    const entry: { model?: Model; paths: Map<string, string> } | undefined =
      c.valueKind === "primitive"
        ? { paths: new Map([["$value", primitive.get(c.plcType ?? "") ?? ""]]) }
        : catalog.get(c.model ?? "");
    check(entry && (entry.model || primitive.has(c.plcType ?? "")), c.model || c.plcType);
    const { model, paths } = entry;
    let selected = !c.profile || c.profile === "Full" ? [...paths.keys()] : model?.profiles?.[c.profile];
    check(Array.isArray(selected), c.profile);
    if (c.memberPaths !== undefined) {
      const list = c.memberPaths;
      check(
        Array.isArray(list) && new Set(list).size === list.length && list.every((p) => paths.has(p)),
        "memberPaths",
      );
      selected = selected.filter((p) => list.includes(p));
      check(selected.length, "Profile 中没有选中的成员");
    }
    for (const [p, v] of Object.entries(c.memberOverrides ?? {})) check(paths.has(p) && properties(v), p);
    for (const point of points(c.array))
      for (const p of selected) {
        const suffix = p === "$value" ? "" : `.${p}`;
        const address = c.adsSymbol + (point.length ? `[${point}]` : "") + suffix;
        const member = suffix
          .slice(1)
          .replaceAll(".", "_")
          .replace(/([A-Z])([A-Z][a-z])/g, "$1_$2")
          .replace(/([a-z0-9])([A-Z])/g, "$1_$2")
          .toLowerCase();
        const fields = { prefix: c.tagPrefix, index: point.join("_"), member };
        const template = c.namingTemplate ?? model?.namingTemplate;
        const name = template
          ? template.replace(/\{(prefix|index|member)\}/g, (_, k) => fields[k as keyof typeof fields])
          : [fields.prefix, c.array.mode === "range" ? fields.index : "", member].filter(Boolean).join("_");
        check(rows.length < 20000, "单次上限 20,000 Tags");
        check(ident.test(name) && name.length <= 128, name);
        const type = paths.get(p),
          index = indexes.get(device.id);
        check(type && index, p);
        const { names, addresses } = index;
        const old = addresses.get(address.toLowerCase()),
          owner = names.get(name.toLowerCase());
        for (const [kind, field] of Object.entries({ name, address })) {
          const ref = JSON.stringify([device.id, kind, field.toLowerCase()]);
          check(!used.has(ref), `冲突 · ${device.name} · ${kind} ${field}`);
          used.add(ref);
        }
        const conflict =
          owner && owner !== old
            ? owner
            : old && (old.address !== address || old.type.toLowerCase() !== type)
              ? old
              : undefined;
        if (conflict)
          throw Object.assign(
            Error(
              `冲突 · ${device.name} · ${address} · ${name} (${type}) · 已有 ${conflict.name} (${conflict.type})`,
            ),
            {
              conflict: {
                device: device.name,
                address,
                name,
                type,
                existing: conflict,
                proposed: { address, name, type },
              },
            },
          );
        const base = model?.memberDefaults?.[p],
          override = c.memberOverrides?.[p];
        const id = old?.id ?? nextId(device.id, address, type);
        if (!old) {
          check(/^t_[\w-]+$/.test(id) && !ids.has(id), "生成 ID 冲突");
          ids.add(id);
        }
        const daq = {
          enabled: false,
          changed: false,
          interval: 60,
          ...model?.defaults?.daq,
          ...base?.daq,
          ...override?.daq,
          restored: false,
        };
        const desired = { id, name, address, type, ...model?.defaults, ...base, ...override, daq };
        if (!old) device.tags[id] = desired;
        const configured = { ...model?.defaults, ...base, ...override };
        const differences = old
          ? Object.keys(configured).filter((k) =>
              k === "daq"
                ? Object.entries({ ...model?.defaults?.daq, ...base?.daq, ...override?.daq }).some(
                    ([field, v]) => old.daq?.[field] !== v,
                  )
                : JSON.stringify(old[k]) !== JSON.stringify(configured[k as keyof typeof configured]),
            )
          : [];
        const tag = device.tags[id];
        rows.push({
          ...tag,
          deviceId: device.id,
          device: device.name,
          enabled: device.enabled,
          action: old ? "保留" : "新增",
          expected: name,
          instanceIndex,
          instancePrefix: c.array.mode === "range" ? [c.tagPrefix, ...point].join("_") : c.tagPrefix,
          memberPath: p,
          member,
          existing: old,
          proposed: tag,
          changes: differences.length ? configured : undefined,
          warning: [
            old && old.name !== name ? "名称不兼容，保留原名称" : "",
            differences.length ? `未应用属性变更 ${differences.join(", ")}` : "",
          ]
            .filter(Boolean)
            .join(" · "),
        });
      }
  }
  return { rows, devices };
}

export function legacyRow(row: Record<string, string>): Instance {
  const index = row["Array Indices"];
  check(!index || /^\d+(,\d+)?$/.test(index), index);
  const model = row["Device Model"];
  return {
    tagPrefix: row["Device Name"],
    deviceId: row["PLC Device ID"],
    model: model.includes("@") ? model : `${model}@1.0.0`,
    adsSymbol: row["Array Symbol"],
    profile: row.Profile,
    namingTemplate: "{prefix}_{member}",
    array: index ? { mode: "element", indices: index.split(",").map(Number) } : { mode: "scalar" },
  };
}
export function csv(text: string) {
  const [header, ...lines] = text.trim().split(/\r?\n/);
  check(header === "Device Name,PLC Device ID,Device Model,Array Symbol,Array Indices,Profile", "CSV 表头");
  return lines.map((line) => {
    const parts = line.match(/^([^,]*),([^,]*),([^,]*),([^,]*),("[\d,]+"|\d*),([^,]*)$/);
    check(parts, line);
    return legacyRow(
      Object.fromEntries(header.split(",").map((k, i) => [k, parts[i + 1].replaceAll('"', "")])),
    );
  });
}
