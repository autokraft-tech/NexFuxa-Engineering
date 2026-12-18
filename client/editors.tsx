import { Button, Checkbox, Input, InputNumber, Select, Space, Tree } from "antd";
import { useState } from "react";
import { members, key } from "../packages/engineering-core/index.ts";
import type { Instance, Model, Project } from "../packages/contracts/index.ts";
import { model, instance } from "../packages/contracts/index.ts";
import { componentsFor } from "../packages/fuxa-adapter/objects.ts";
import { Advanced, Choice } from "./shared.tsx";
const primitives = ["BOOL", "INT", "UINT", "DINT", "UDINT", "REAL", "LREAL", "STRING"];
function Attributes({
  paths,
  value = {},
  set,
}: {
  paths: string[];
  value?: Model["memberDefaults"];
  set: (v: NonNullable<Model["memberDefaults"]>) => void;
}) {
  const [path, choose] = useState(paths[0]);
  const p = value[path] ?? {};
  const change = (patch: typeof p) => set({ ...value, [path]: { ...p, ...patch } });
  return (
    <details>
      <summary>
        {paths[0] === "默认" ? "默认 Tag 属性" : "成员属性"} · {Object.keys(value).length}
      </summary>
      <div className="form">
        <Choice label="成员" items={paths} value={path} set={choose} />
        <label>
          Description
          <Input value={p.description ?? ""} onChange={(e) => change({ description: e.target.value })} />
        </label>
        <label>
          Format
          <InputNumber
            min={0}
            max={100}
            value={p.format}
            onChange={(n) => change({ format: n ?? undefined })}
          />
        </label>
        <label>
          DAQ Interval
          <InputNumber
            min={1}
            value={p.daq?.interval}
            onChange={(n) => change({ daq: { ...p.daq, interval: n ?? undefined } })}
          />
        </label>
        <Checkbox
          checked={p.daq?.enabled}
          onChange={(e) => change({ daq: { ...p.daq, enabled: e.target.checked } })}
        >
          DAQ
        </Checkbox>
        <Button
          onClick={() => {
            const next = { ...value };
            delete next[path];
            set(next);
          }}
        >
          清除成员设置
        </Button>
      </div>
    </details>
  );
}
function leaves(m?: Model) {
  try {
    return m ? [...members({ ...m, profiles: {}, memberDefaults: {} }).keys()] : [];
  } catch {
    return [];
  }
}
export function ModelEditor({ initial, save }: { initial: Model; save: (m: Model) => void }) {
  const [m, set] = useState(initial);
  const [type, select] = useState(m.rootType);
  const [profile, choose] = useState("");
  const paths = leaves(m);
  const types = Object.keys(m.types);
  const patch = (v: Partial<Model>) => set({ ...m, ...v });
  const fields = m.types[type] ?? {};
  function tree(
    t: string,
    seen: string[] = [],
  ): { title: string; key: string; children?: ReturnType<typeof tree> }[] {
    if (seen.includes(t) || seen.length > 64 || !paths.length) return [];
    return Object.entries(m.types[t] ?? {}).map(([field, child]) => ({
      title: `${field} · ${child}`,
      key: [...seen, field, child].join("/"),
      children: tree(child, [...seen, t, field]),
    }));
  }
  function add(struct: boolean) {
    const name = prompt(struct ? "STRUCT 类型名" : "字段名");
    if (!name || !/^\w+$/.test(name)) return;
    if (struct && !types.includes(name)) {
      patch({ types: { ...m.types, [name]: {} } });
      select(name);
    }
    if (!struct && !Object.hasOwn(fields, name))
      patch({ types: { ...m.types, [type]: { ...fields, [name]: "BOOL" } } });
  }
  return (
    <>
      <div className="form">
        <label>
          模型名
          <Input value={m.name} onChange={(e) => patch({ name: e.target.value })} />
        </label>
        <label>
          版本
          <Input value={m.version} onChange={(e) => patch({ version: e.target.value })} />
        </label>
        <Choice label="Root" items={types} value={m.rootType} set={(rootType) => patch({ rootType })} />
        <label>
          Naming Template
          <Input value={m.namingTemplate} onChange={(e) => patch({ namingTemplate: e.target.value })} />
        </label>
      </div>
      <Tree
        treeData={tree(m.rootType)}
        onSelect={(keys) => {
          const t = String(keys[0]).split("/").pop();
          if (t && types.includes(t)) select(t);
        }}
      />
      <div className="form">
        <Choice label="编辑 STRUCT" items={types} value={type} set={select} />
        <Space>
          <Button onClick={() => add(true)}>新增结构体</Button>
          <Button onClick={() => add(false)}>新增字段</Button>
        </Space>
      </div>
      {Object.entries(fields).map(([field, child]) => (
        <div className="form" key={field}>
          <Space>
            {field}
            <Button
              danger
              onClick={() => {
                if (confirm(`移除字段 ${field}？`)) {
                  const next = { ...fields };
                  delete next[field];
                  patch({ types: { ...m.types, [type]: next } });
                }
              }}
            >
              移除
            </Button>
          </Space>
          <Choice
            label=""
            value={child}
            items={[...primitives, ...types.filter((t) => t !== type)]}
            set={(v) => patch({ types: { ...m.types, [type]: { ...fields, [field]: v } } })}
          />
        </div>
      ))}
      <Space>
        <Choice label="Profile" value={profile} items={Object.keys(m.profiles ?? {})} set={choose} />
        <Button
          onClick={() => {
            const n = prompt("Profile 名称");
            if (n) choose(n);
          }}
        >
          新增 Profile
        </Button>
        {profile && (
          <Button
            onClick={() => {
              if (confirm("删除 Profile？")) {
                const profiles = { ...m.profiles };
                delete profiles[profile];
                patch({ profiles });
                choose("");
              }
            }}
          >
            删除 Profile
          </Button>
        )}
      </Space>
      {profile && (
        <Select
          style={{ width: "100%" }}
          mode="multiple"
          options={paths.map((value) => ({ value }))}
          value={m.profiles?.[profile] ?? []}
          onChange={(v) => patch({ profiles: { ...m.profiles, [profile]: v } })}
        />
      )}
      <Attributes
        paths={["默认"]}
        value={m.defaults ? { 默认: m.defaults } : {}}
        set={(v) => patch({ defaults: v.默认 })}
      />
      {paths.length > 0 && (
        <Attributes
          key={paths.join()}
          paths={paths}
          value={m.memberDefaults}
          set={(memberDefaults) => patch({ memberDefaults })}
        />
      )}
      <Advanced
        value={m}
        set={(v) => {
          const next = model.parse(v);
          members(next);
          set(next);
          select(next.rootType);
        }}
      />
      <Button type="primary" onClick={() => save(m)}>
        发布版本
      </Button>
    </>
  );
}
export function InstanceEditor({
  initial,
  models,
  p,
  save,
}: {
  initial: Instance;
  models: Model[];
  p: Project;
  save: (i: Instance) => void;
}) {
  const [i, set] = useState(initial);
  const patch = (v: Partial<Instance>) => set({ ...i, ...v });
  const m = models.find((v) => key(v) === i.model);
  const components = m && componentsFor(m);
  const a = i.array;
  const dims =
    a.mode === "range"
      ? a.dimensions
      : a.mode === "element"
        ? a.indices.map((start) => ({ start, end: start, step: 1 }))
        : [];
  const apply = (next: typeof dims) =>
    patch({
      array:
        a.mode === "element"
          ? { mode: "element", indices: next.map((d) => d.start) }
          : { mode: "range", dimensions: next },
    });
  const dim = { start: 1, end: 1, step: 1 };
  return (
    <>
      <div className="form">
        <Choice
          label="PLC Device"
          items={p.devices.filter((d) => d.type === "ADSclient").map((d) => d.id)}
          value={i.deviceId}
          set={(deviceId) => patch({ deviceId })}
        />
        <Choice
          label="Model / Version"
          items={[...models.map(key), ...primitives]}
          value={i.valueKind === "primitive" ? i.plcType : i.model}
          set={(v) =>
            patch({
              valueKind: v.includes("@") ? "structure" : "primitive",
              model: v.includes("@") ? v : undefined,
              plcType: v.includes("@") ? undefined : v,
            })
          }
        />
        {components && (
          <details>
            <summary>
              {components.defaultSymbol} · {components.defaultFaceplate}
            </summary>
            <p>
              V{components.schemaVersion} · Symbol 必需成员 {components.symbolMembers.join(", ")}
            </p>
            <p>Faceplate 必需成员 {components.faceplateMembers.join(", ")}</p>
          </details>
        )}
        <label>
          Prefix
          <Input value={i.tagPrefix} onChange={(e) => patch({ tagPrefix: e.target.value })} />
        </label>
        <label>
          Label
          <Input
            value={i.label}
            placeholder={i.tagPrefix}
            onChange={(e) => patch({ label: e.target.value || undefined })}
          />
        </label>
        <label>
          Description
          <Input
            value={i.description}
            onChange={(e) => patch({ description: e.target.value || undefined })}
          />
        </label>
        <label>
          PLC Symbol
          <Input value={i.adsSymbol} onChange={(e) => patch({ adsSymbol: e.target.value })} />
        </label>
        <Choice
          label="Profile"
          items={["Full", ...Object.keys(m?.profiles ?? {})]}
          value={i.profile}
          set={(profile) => patch({ profile })}
        />
        <label>
          Naming Template
          <Input
            placeholder="{prefix}_{index}_{member}"
            value={i.namingTemplate ?? ""}
            onChange={(e) => patch({ namingTemplate: e.target.value })}
          />
        </label>
        <Choice
          label="数组模式"
          items={["scalar", "element", "range"]}
          value={a.mode}
          set={(v) =>
            patch({
              array:
                v === "scalar"
                  ? { mode: v }
                  : v === "element"
                    ? { mode: v, indices: [1] }
                    : { mode: "range", dimensions: [dim] },
            })
          }
        />
        {a.mode !== "scalar" && (
          <Checkbox
            checked={dims.length === 2}
            onChange={(e) => apply(e.target.checked ? [dims[0], dim] : [dims[0]])}
          >
            二维
          </Checkbox>
        )}
      </div>
      {dims.map((d, n) => (
        <Space key={n === 0 ? "first" : "second"}>
          维度 {n + 1}
          {(["start", "end", "step"] as const)
            .filter((k) => a.mode === "range" || k === "start")
            .map((k) => (
              <label key={k}>
                {k}
                <InputNumber
                  value={d[k] ?? 1}
                  onChange={(v) => apply(dims.map((x, j) => (j === n ? { ...d, [k]: v ?? 0 } : x)))}
                />
              </label>
            ))}
        </Space>
      ))}
      <details>
        <summary>成员子集 · {i.memberPaths?.length ?? "按 Profile"}</summary>
        <Select
          mode="multiple"
          style={{ width: "100%" }}
          options={(m ? leaves(m) : ["$value"]).map((value) => ({ value }))}
          value={i.memberPaths ?? []}
          onChange={(memberPaths) => patch({ memberPaths })}
        />
        <Button
          onClick={() => {
            if (confirm("取消成员子集限制并使用整个 Profile？")) patch({ memberPaths: undefined });
          }}
        >
          取消子集限制
        </Button>
      </details>
      <Attributes
        key={i.model ?? "primitive"}
        paths={m ? leaves(m) : ["$value"]}
        value={i.memberOverrides}
        set={(memberOverrides) => patch({ memberOverrides })}
      />
      <Advanced value={i} set={(v) => set(instance.parse(v))} />
      <Button type="primary" onClick={() => save(i)}>
        保存实例
      </Button>
    </>
  );
}
