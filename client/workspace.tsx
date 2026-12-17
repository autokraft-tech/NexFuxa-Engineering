import { useState } from "react";
import { Button, Drawer, Input, Space, Switch, Tag, Pagination } from "antd";
import { useQuery } from "@tanstack/react-query";
import { csv, key, type preview } from "../packages/engineering-core/index.ts";
import { readProfile, type bindingCheck } from "../packages/fuxa-adapter/index.ts";
import { instance, type Device, type Instance, type Project } from "../packages/contracts/index.ts";
import { api, download, Grid, Load, Choice, type Saved, type Library, type Execute } from "./shared.tsx";
import { InstanceEditor } from "./editors.tsx";
import type { assemble } from "../packages/fuxa-adapter/objects.ts";
type Run = {
  objects: ReturnType<typeof assemble>;
  id: string;
  rows: ReturnType<typeof preview>["rows"];
  checks: ReturnType<typeof bindingCheck>;
};
type History = { id: string; rev: number; created: string; confirmed?: string };
export function Workspace({
  activeDevice,
  p,
  lib,
  page,
  execute,
  status,
}: {
  activeDevice: string | null;
  p: Saved;
  lib: Library;
  page: number;
  execute: Execute;
  status: string;
}) {
  const base = `projects/${p.id}`;
  const [device, setDevice] = useState<Device>();
  const [editing, edit] = useState<{ i: Instance; index: number }>();
  const [selected, select] = useState<number[]>([]);
  const [run, show] = useState<Run>();
  const [bindingPage, changePage] = useState(1);
  const [snapshot, compare] = useState<Project>();
  const [target, setTarget] = useState<Project>();
  const [batch, setBatch] = useState<Partial<Instance>>({});
  const models = lib.models
    .filter((r) => !r.archived || p.instances.some((i) => i.model === key(r.model)))
    .map((r) => r.model);
  const history = useQuery({
    queryKey: [base, "runs"],
    enabled: page === 5,
    queryFn: () => api<History[]>(`${base}/runs`),
  });
  const snapshots = useQuery({
    queryKey: [base, "snapshots"],
    enabled: page === 2,
    queryFn: () => api<{ rev: number }[]>(`${base}/snapshots`),
  });
  const save = async (patch: Partial<Project>) => {
    await api(`${base}/${p.rev}`, "PUT", { ...p, ...patch });
  };
  const ads = p.devices.filter((d) => d.type === "ADSclient");
  if (page === 2) {
    const diff = (before: Device[], after: Device[]) => {
      const flatten = (list: Device[]) =>
        new Map(
          list.flatMap(({ tags, ...d }) => [
            [d.id, JSON.stringify(d)] as const,
            ...Object.values(tags).map((t) => [`${d.id}/${t.id}`, JSON.stringify(t)] as const),
          ]),
        );
      const a = flatten(before),
        b = flatten(after);
      return [...new Set([...a.keys(), ...b.keys()])]
        .filter((id) => a.get(id) !== b.get(id))
        .map((id) => ({ id, before: a.get(id), after: b.get(id) }));
    };
    return (
      <>
        <Space>
          <Load
            execute={execute}
            read={async (f) => {
              const devices = JSON.parse(await f.text());
              if (!Array.isArray(devices) || !devices.length) throw Error("需要设备数组");
              if (!p.devices.length || confirm("替换当前设备快照？")) await save({ devices });
            }}
          >
            导入 Device JSON
          </Load>
          <Choice
            label="比较快照 A"
            items={(snapshots.data ?? []).map((r) => String(r.rev))}
            set={(rev) => execute(async () => compare(await api<Project>(`${base}/snapshots/${rev}`)))}
          />
          {snapshot && (
            <Choice
              label="快照 B"
              items={(snapshots.data ?? []).map((r) => String(r.rev))}
              set={(rev) => execute(async () => setTarget(await api<Project>(`${base}/snapshots/${rev}`)))}
            />
          )}
        </Space>
        <Grid
          rows={p.devices}
          fields={{ name: "设备", id: "ID", type: "驱动", enabled: "启用", property: "连接参数" }}
          actions={(d) => <Button onClick={() => setDevice(d)}>配置 / Tags</Button>}
        />
        {snapshot && (
          <Grid
            rows={diff(snapshot.devices, target?.devices ?? p.devices)}
            fields={{ id: "ID", before: "快照 A", after: target ? "快照 B" : "当前" }}
          />
        )}
        <Drawer open={!!device} size={740} title="设备快照" onClose={() => setDevice(undefined)}>
          {device && (
            <>
              <div className="form">
                <label>
                  名称
                  <Input
                    value={device.name}
                    onChange={(e) => setDevice({ ...device, name: e.target.value })}
                  />
                </label>
                <label>
                  启用
                  <Switch
                    checked={device.enabled}
                    onChange={(enabled) => setDevice({ ...device, enabled })}
                  />
                </label>
                {device.type === "ADSclient" &&
                  (["address", "router", "port"] as const).map((k) => (
                    <label key={k}>
                      {k}
                      <Input
                        value={device.property[k] ?? ""}
                        onChange={(e) =>
                          setDevice({
                            ...device,
                            property: {
                              ...device.property,
                              [k]: k === "port" && !e.target.value ? null : e.target.value,
                            },
                          })
                        }
                      />
                    </label>
                  ))}
              </div>
              <Button
                onClick={() => {
                  if (confirm("保存设备配置？"))
                    void execute(() =>
                      save({ devices: p.devices.map((d) => (d.id === device.id ? device : d)) }),
                    );
                }}
              >
                保存配置
              </Button>
              <Grid
                rows={Object.values(device.tags)}
                fields={{ name: "Tag", address: "Address", type: "Type", id: "ID", daq: "DAQ" }}
              />
              {status}
            </>
          )}
        </Drawer>
      </>
    );
  }
  if (page === 3) {
    const visible = p.instances
      .map((v, index) => ({ ...v, index }))
      .filter((v) => !activeDevice || v.deviceId === activeDevice);
    const fresh: Instance = {
      tagPrefix: "",
      adsSymbol: "",
      deviceId: ads.find((d) => d.id === activeDevice)?.id ?? ads[0]?.id ?? "",
      model: models.map(key)[0],
      profile: "Full",
      array: { mode: "scalar" },
    };
    return (
      <>
        <Space wrap>
          <Button type="primary" disabled={!ads.length} onClick={() => edit({ i: fresh, index: -1 })}>
            新增实例
          </Button>
          <Load
            accept=".csv,.xlsx"
            execute={execute}
            read={async (f) => {
              let text = "";
              if (/\.xlsx$/i.test(f.name)) {
                const { readSheet } = await import("read-excel-file/browser");
                text = (await readSheet(f))
                  .map((row) => row.map((x) => (String(x ?? "").includes(",") ? `"${x}"` : x)).join(","))
                  .join("\n");
              } else text = await f.text();
              await save({ instances: [...p.instances, ...csv(text)] });
            }}
          >
            追加 CSV / Excel
          </Load>
          {!ads.length && "请先导入 ADS 设备"}
        </Space>
        {selected.length > 0 && (
          <div className="form">
            <Choice
              label="批量设备"
              items={ads.map((d) => d.id)}
              set={(deviceId) => setBatch({ ...batch, deviceId })}
            />
            <Choice
              label="批量模型版本"
              items={models.map(key)}
              set={(model) => setBatch({ ...batch, model, valueKind: "structure" })}
            />
            <label>
              批量 Profile
              <Input onChange={(e) => setBatch({ ...batch, profile: e.target.value })} />
            </label>
            <Space>
              <Button
                onClick={() => {
                  if (confirm("应用到所选实例？"))
                    void execute(() =>
                      save({
                        instances: p.instances.map((v, j) => (selected.includes(j) ? { ...v, ...batch } : v)),
                      }),
                    );
                }}
              >
                批量应用
              </Button>
              <Button
                danger
                onClick={() => {
                  if (confirm("删除所选实例？"))
                    void execute(() =>
                      save({ instances: p.instances.filter((_, j) => !selected.includes(j)) }),
                    );
                }}
              >
                删除所选
              </Button>
            </Space>
          </div>
        )}
        <Grid
          rows={visible}
          select={(indices) => select(indices.map((j) => visible[j].index))}
          fields={{
            tagPrefix: "Prefix",
            adsSymbol: "PLC Symbol",
            model: "Model",
            plcType: "PLC Type",
            profile: "Profile",
            array: "Array",
            deviceId: "Device",
          }}
          actions={({ index, ...i }) => (
            <>
              <Button onClick={() => edit({ i, index })}>编辑</Button>
              <Button
                onClick={() =>
                  edit({ i: { ...i, instanceId: undefined, tagPrefix: `${i.tagPrefix}Copy` }, index: -1 })
                }
              >
                复制
              </Button>
            </>
          )}
        />
        <Drawer size={640} open={!!editing} destroyOnHidden onClose={() => edit(undefined)} title="实例属性">
          {editing && (
            <InstanceEditor
              p={p}
              models={models}
              initial={editing.i}
              save={(v) =>
                execute(async () => {
                  const i = instance.parse(v);
                  await save({
                    instances:
                      editing.index < 0
                        ? [...p.instances, i]
                        : p.instances.map((old, n) => (n === editing.index ? i : old)),
                  });
                })
              }
            />
          )}
          <p>{status}</p>
        </Drawer>
      </>
    );
  }
  if (page === 4)
    return (
      <>
        <Space wrap>
          <Button
            type="primary"
            onClick={() =>
              execute(async () => {
                show(undefined);
                show(await api<Run>(`${base}/${p.rev}/preview`, "POST"));
              })
            }
          >
            生成预览
          </Button>
          <Load
            execute={execute}
            accept=".svg,.json"
            read={async (f) => {
              const binding = readProfile(await f.text());
              if (confirm("使用此 Widget Profile？")) await save({ binding });
            }}
          >
            导入 Widget Profile
          </Load>
          {p.binding ? (
            <Button onClick={() => execute(() => save({ binding: undefined }))}>恢复 Valve Profile</Button>
          ) : (
            "Valve · 默认 Profile"
          )}
          {run && (
            <Button
              disabled={run.objects.some((s) => s.errors.length)}
              onClick={() => {
                if (
                  confirm(
                    "已核对连接、启用状态、Binding 及差异？保留原有名称和 ID，确认后请到 Export History 下载。",
                  )
                )
                  void execute(async () => {
                    await api(`${base}/runs/${run.id}/confirm`, "POST");
                    show(undefined);
                  });
              }}
            >
              确认导出
            </Button>
          )}
        </Space>
        {run && (
          <>
            <h3>Object Binding v2</h3>
            <p>含对象的交付副本会禁用全部外部设备。工程内启用状态保持不变。已有 Tag 更新 0 · 删除 0。</p>
            <p>
              实例 {run.objects.length} · Valid{" "}
              {run.objects.filter((s) => !s.errors.length && !s.warning).length} · Warning{" "}
              {run.objects.filter((s) => !s.errors.length && s.warning).length} · Error{" "}
              {run.objects.filter((s) => s.errors.length).length}
            </p>
            <Grid
              rows={run.objects.map((s) => ({
                prefix: s.prefix,
                device: s.device,
                status: s.errors.length ? "Error" : s.warning ? "Warning" : "Valid",
                details: s.errors.length
                  ? `${s.errors.join(" · ")}。请核对版本、唯一前缀和 Status 成员`
                  : s.warning
                    ? "保留设备名称与属性，按 ID 绑定"
                    : "已匹配",
              }))}
              fields={{ prefix: "Prefix", device: "设备", status: "Symbol / Faceplate", details: "检查结果" }}
            />
            <h3>旧版 Prefix Binding</h3>
            <p>旧版按名称检查。新版使用 Tag ID，无需单独应用映射。</p>
            {!run.checks.length && "无适用 Profile"}
            {run.checks.length > 20 && (
              <Pagination
                current={bindingPage}
                pageSize={20}
                showSizeChanger={false}
                total={run.checks.length}
                onChange={changePage}
              />
            )}
            {run.checks.slice((bindingPage - 1) * 20, bindingPage * 20).map((check) => (
              <details key={JSON.stringify([check.device, check.prefix, check.rows])}>
                <summary>
                  {check.prefix}　
                  <Tag color={check.rows.some((r) => r.error) ? "orange" : "green"}>
                    {check.rows.filter((r) => !r.error).length}/{check.rows.length}
                  </Tag>
                </summary>
                <Grid
                  rows={check.rows}
                  fields={{
                    parameter: "参数",
                    tagName: "期望",
                    actual: "设备名称",
                    id: "Tag ID",
                    error: "问题",
                  }}
                />
                {check.mapping ? (
                  <Button onClick={() => download(`${check.prefix}-profile`, check.mapping)}>
                    下载该实例专用 Profile（需在 Runtime 应用）
                  </Button>
                ) : (
                  "无法自动映射，请核对 Widget 参数、设备及类型"
                )}
              </details>
            ))}
            <h3>
              {run.rows.length} Tags · 保留 {run.rows.filter((r) => r.action === "保留").length}
            </h3>
            <Grid
              rows={run.rows}
              fields={{
                device: "Device",
                name: "Tag Name",
                address: "Address",
                type: "Type",
                action: "Action",
                warning: "Warning",
                changes: "属性变更（未应用）",
                existing: "Existing",
                proposed: "Proposed",
              }}
              actions={(r) => (
                <Button
                  onClick={() =>
                    alert(
                      JSON.stringify(
                        { existing: r.existing, proposed: r.proposed, changes: r.changes },
                        null,
                        2,
                      ),
                    )
                  }
                >
                  详情
                </Button>
              )}
            />
          </>
        )}
      </>
    );
  return (
    <Grid
      rows={history.data ?? []}
      fields={{ created: "生成时间 UTC", rev: "版本", confirmed: "确认时间 UTC", id: "Run" }}
      actions={(r) =>
        r.confirmed
          ? ["devices.json", "tags.csv"].map((f) => (
              <a key={f} href={`/api/${base}/runs/${r.id}/${f}`} download={f}>
                {f}
              </a>
            ))
          : "未确认"
      }
    />
  );
}
