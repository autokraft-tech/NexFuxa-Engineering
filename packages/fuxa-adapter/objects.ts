import {
  association,
  objectManifest,
  type Model,
  type Project,
  type ObjectManifest,
} from "../contracts/index.ts";
import type { preview } from "../engineering-core/index.ts";
import definition from "./valve-components.json" with { type: "json" };
import valve from "../../valve.v1.json" with { type: "json" };

export const builtin = association.parse(definition);
const registry = new Map([["Valve@1.0.0", { components: builtin, model: valve as Model }]]);
export function componentsFor(model: Model) {
  return model.components ?? registry.get(`${model.name}@${model.version}`)?.components;
}
function plcType(m: Model, path: string) {
  return path.split(".").reduce((type, key) => m.types[type]?.[key], m.rootType);
}

export function assemble(p: Project, models: Model[], result: ReturnType<typeof preview>) {
  const catalog = new Map(models.map((m) => [`${m.name}@${m.version}`, m]));
  const grouped = new Map<string, typeof result.rows>();
  for (const row of result.rows) {
    const k = JSON.stringify([row.instanceIndex, row.instancePrefix]);
    const group = grouped.get(k);
    if (group) group.push(row);
    else grouped.set(k, [row]);
  }
  const devices = new Map(result.devices.map((d) => [d.id, d]));
  const manifests = new Map<string, ObjectManifest>();
  const prefixes = new Set<string>(),
    ids = new Set<string>();
  const statuses = [];
  for (const rows of grouped.values()) {
    const first = rows[0],
      i = p.instances[first.instanceIndex],
      prefix = first.instancePrefix;
    const model = catalog.get(i.model ?? "");
    if (!model || (model.name !== "Valve" && !model.components)) continue;
    const supported = registry.get(i.model ?? "");
    const components = componentsFor(model);
    const instanceId =
      i.instanceId + (i.array.mode === "range" ? `:${prefix.slice(i.tagPrefix.length + 1)}` : "");
    const errors: string[] = [];
    if (!i.label?.trim() && i.label !== undefined) errors.push("Label 不能为空白");
    if (!i.instanceId || ids.has(instanceId)) errors.push("实例 ID 缺失或重复");
    if (prefixes.has(prefix.toLowerCase())) errors.push("Prefix 重复");
    prefixes.add(prefix.toLowerCase());
    ids.add(instanceId);
    const device = devices.get(i.deviceId);
    if (!device) errors.push("设备不存在");
    if (!supported || !components || JSON.stringify(components) !== JSON.stringify(supported.components)) {
      errors.push("Runtime 未注册模型版本或组件定义不兼容");
    } else if (device) {
      const members: ObjectManifest["instances"][number]["members"] = {};
      for (const row of rows) {
        const path = row.memberPath,
          tag = device.tags[row.id],
          access = components.access[path],
          dataType = plcType(model, path);
        if (
          !access ||
          dataType !== plcType(supported.model, path) ||
          !tag ||
          tag.id !== row.id ||
          tag.type.toLowerCase() !== (dataType === "BOOL" ? "boolean" : "number")
        ) {
          errors.push(`${path} 类型、访问模式或 Tag ID 错误`);
          continue;
        }
        members[path] = { tagId: tag.id, dataType, access };
      }
      for (const path of new Set([...components.symbolMembers, ...components.faceplateMembers])) {
        if (!members[path]) errors.push(`缺失 ${path}`);
      }
      const manifest = manifests.get(device.id) ?? ({ schemaVersion: 2, instances: [] } as ObjectManifest);
      manifest.instances.push({
        instanceId,
        prefix,
        deviceId: device.id,
        modelId: model.name,
        modelVersion: model.version,
        label: i.label ?? prefix,
        description: i.description ?? "",
        symbolType: components.defaultSymbol,
        faceplateType: components.defaultFaceplate,
        members,
      });
      manifests.set(device.id, manifest);
    }
    statuses.push({ prefix, device: first.device, errors, warning: rows.some((r) => r.warning) });
  }
  // Keep imported objects outside the generated scope. A different ID with the same
  // Prefix must be reconciled explicitly instead of replacing the original object.
  const imported = new Set<string>();
  const targets = new Set<string>();
  for (const d of result.devices) {
    if (d.nexfuxa === undefined) continue;
    if (d.type === "FuxaServer") throw Error("服务器不能携带设备对象");
    const prior = objectManifest.parse(d.nexfuxa);
    const manifest = manifests.get(d.id) ?? ({ schemaVersion: 2, instances: [] } as ObjectManifest);
    const replacements = new Set(manifest.instances.map((v) => v.instanceId));
    for (const instance of prior.instances) {
      if (imported.has(instance.instanceId) || instance.deviceId !== d.id)
        throw Error(`导入对象设备或 ID 冲突 ${instance.prefix}`);
      imported.add(instance.instanceId);
      if (ids.has(instance.instanceId)) {
        if (!replacements.has(instance.instanceId)) throw Error(`实例跨设备冲突 ${instance.prefix}`);
        continue;
      }
      const key = instance.prefix.trim().toLowerCase();
      if (!instance.label.trim() || !instance.instanceId.trim())
        throw Error(`导入对象 ID 或 Label 为空 ${instance.prefix}`);
      if (!key || prefixes.has(key)) throw Error(`导入对象 Prefix 冲突 ${instance.prefix}`);
      const contract = registry.get(`${instance.modelId}@${instance.modelVersion}`);
      let base: string | undefined;
      if (
        !contract ||
        instance.symbolType !== contract.components.defaultSymbol ||
        instance.faceplateType !== contract.components.defaultFaceplate
      )
        throw Error(`导入对象版本或组件不兼容 ${instance.prefix}`);
      for (const path of new Set([
        ...contract.components.symbolMembers,
        ...contract.components.faceplateMembers,
        ...Object.keys(instance.members),
      ])) {
        const member = instance.members[path];
        if (
          !member?.tagId.trim() ||
          member.access !== contract.components.access[path] ||
          member.dataType !== plcType(contract.model, path) ||
          d.tags[member.tagId]?.type.toLowerCase() !== (member.dataType === "BOOL" ? "boolean" : "number")
        )
          throw Error(`导入对象成员无效 ${instance.prefix} ${path}`);
        if (d.type === "ADSclient") {
          const address = d.tags[member.tagId].address?.toLowerCase() ?? "";
          const suffix = `.${path.toLowerCase()}`;
          const root = address.slice(0, -suffix.length);
          if (!root || !address.endsWith(suffix) || (base && root !== base))
            throw Error(`导入对象成员地址不一致 ${instance.prefix} ${path}`);
          base = root;
        }
      }
      prefixes.add(key);
      ids.add(instance.instanceId);
      manifest.instances.push(instance);
    }
    manifests.set(d.id, manifest);
  }
  if (!statuses.some((s) => s.errors.length)) {
    for (const [id, manifest] of manifests) {
      for (const instance of manifest.instances)
        for (const { tagId } of Object.values(instance.members)) {
          if (targets.has(tagId)) throw Error(`实例共享 Tag ${tagId}`);
          targets.add(tagId);
        }
      const d = devices.get(id);
      if (d) d.nexfuxa = objectManifest.parse(manifest);
    }
  }
  if (manifests.size)
    for (const d of result.devices) {
      if (d.type === "FuxaServer") continue;
      if (!d.id.trim() || d.id in Object.prototype || d.id === "server" || d.id === "0" || !d.name.trim())
        throw Error(`Runtime 设备名称或 ID 无效 ${d.id}`);
      const names = new Set<string>();
      for (const tag of Object.values(d.tags)) {
        const name = tag.name.trim().toLowerCase();
        if (!tag.id.trim() || !name || names.has(name))
          throw Error(`Runtime Tag 名称或 ID 冲突 ${d.name} ${tag.name}`);
        names.add(name);
      }
      d.enabled = false;
    }
  return statuses;
}
