import { profile, type Device, type Profile, type Project } from "../contracts/index.ts";
import type { preview } from "../engineering-core/index.ts";
import valve from "./valve.json" with { type: "json" };
export const valveProfile = profile.parse(valve);
export function readProfile(text: string) {
  const raw =
    text.match(/<metadata\s+data-fuxa-binding-profile="1">\s*<!\[CDATA\[([\s\S]*?)\]\]>/)?.[1] ?? text;
  return profile.parse(JSON.parse(raw));
}
export function connections(devices: Device[]) {
  if (new Set(devices.map((d) => d.name)).size !== devices.length) throw Error("设备名称重复");
  for (const d of devices.filter((d) => d.type === "ADSclient")) {
    const { address, router, port } = d.property;
    if (
      !address?.trim() ||
      (router != null && typeof router !== "string") ||
      /\s/.test(address) ||
      (port != null && port !== "" && (!Number.isInteger(+port) || +port < 1 || +port > 65535))
    )
      throw Error(`ADS 连接参数 ${d.name}`);
  }
}
type Result = ReturnType<typeof preview>;
export function bindingCheck(p: Project, result: Result) {
  const binding = p.binding ?? valveProfile;
  const contexts = new Map(
    result.rows.map((row) => [
      JSON.stringify([row.instanceIndex, row.instancePrefix]),
      { instance: p.instances[row.instanceIndex], prefix: row.instancePrefix, index: row.instanceIndex },
    ]),
  );
  if (Object.keys(binding.bindings).length * contexts.size > 120000)
    throw Error("Binding 预检上限 120,000 项");
  const names = new Map<string, Device["tags"][string][]>();
  const expected = new Map(
    result.rows.map((row) => [JSON.stringify([row.instanceIndex, row.instancePrefix, row.member]), row]),
  );
  for (const d of result.devices)
    for (const tag of Object.values(d.tags)) {
      const key = JSON.stringify([d.id, tag.name]);
      const found = names.get(key);
      if (found) found.push(tag);
      else names.set(key, [tag]);
    }
  return [...contexts.values()]
    .filter(({ instance: i }) => i.model?.startsWith("Valve@") || p.binding)
    .map(({ instance: i, prefix, index }) => {
      const rows = Object.entries(binding.bindings).map(([parameter, template]) => {
        const tagName = template.replaceAll("{#1}", prefix);
        const key = JSON.stringify([i.deviceId, tagName]);
        const tags = names.get(key) ?? [];
        const canonical = valve.bindings[parameter as keyof typeof valve.bindings];
        const target =
          typeof canonical !== "string"
            ? undefined
            : expected.get(JSON.stringify([index, prefix, canonical.replace("{#1}_", "")]));
        const tag = tags[0] ?? target;
        const literal = !template.includes("{#1}");
        const error =
          !Object.hasOwn(valve.bindings, parameter) || /[{}]/.test(tagName)
            ? "未验证的 Widget 参数"
            : tags.length > 1
              ? "重复匹配"
              : !tag
                ? "缺失"
                : !["boolean", "bool"].includes(tag.type.toLowerCase())
                  ? "类型错误"
                  : !tags.length
                    ? literal
                      ? "缺失"
                      : "名称不兼容"
                    : !target || target.id !== tag.id
                      ? "地址不一致"
                      : "";
        return { parameter, tagName, actual: tag?.name, id: tag?.id, error };
      });
      const mapping: Profile | undefined =
        rows.every((r) => !r.error || r.error === "名称不兼容") &&
        rows.length === Object.keys(valve.bindings).length
          ? {
              version: 1,
              bindings: Object.fromEntries(rows.map((r) => [r.parameter, r.actual ?? r.tagName])),
            }
          : undefined;
      return { prefix, device: i.deviceId, rows, mapping };
    });
}
export function tagCSV(rows: Result["rows"]) {
  const quote = (value: string) => `"${value.replace(/^[=+@-]/, "'$&").replaceAll('"', '""')}"`;
  return (
    "\ufeffDevice,Name,Address,Type,ID,Action\r\n" +
    rows
      .map((r) => [r.device, r.name, r.address ?? "", r.type, r.id, r.action].map(quote).join(","))
      .join("\r\n")
  );
}
