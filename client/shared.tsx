import { Button, Input, Select, Space, Table } from "antd";
import { useState, type ReactNode } from "react";
import type { Project, Model } from "../packages/contracts/index.ts";
export type Saved = Project & { id: string; rev: number };
export type Library = {
  projects: Pick<Saved, "name" | "rev" | "id">[];
  models: { model: Model; archived: boolean }[];
  refs: { project: string; model: string; prefix: string }[];
};
export type Execute = (work: () => Promise<void>) => Promise<void>;
export async function api<T>(url: string, method = "GET", data?: unknown): Promise<T> {
  const r = await fetch(`/api/${url}`, {
    method,
    ...(data ? { body: JSON.stringify(data), headers: { "Content-Type": "application/json" } } : {}),
  });
  const value = await r.json();
  if (!r.ok) throw Object.assign(Error(value.message), { conflict: value.conflict });
  return value;
}
export function download(name: string, value: unknown) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([JSON.stringify(value, null, 2)]));
  a.download = `${name}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
export function Load({
  children,
  read,
  execute,
  accept = ".json",
}: {
  children: ReactNode;
  read: (f: File) => Promise<void>;
  execute: Execute;
  accept?: string;
}) {
  return (
    <label className="file">
      {children}
      <input
        hidden
        type="file"
        accept={accept}
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = "";
          if (f) void execute(() => read(f));
        }}
      />
    </label>
  );
}
export function Choice({
  items,
  value,
  set,
  label,
}: {
  items: string[];
  value?: string;
  set: (v: string) => void;
  label: string;
}) {
  return (
    <label>
      {label}
      <Select
        aria-label={label}
        showSearch
        style={{ width: "100%" }}
        value={value}
        options={items.map((value) => ({ value }))}
        onChange={set}
      />
    </label>
  );
}
export function Grid<T extends object>({
  rows,
  fields,
  actions,
  select,
}: {
  rows: T[];
  fields: Record<string, string>;
  actions?: (row: T, i: number) => ReactNode;
  select?: (indices: number[]) => void;
}) {
  const [q, set] = useState("");
  const [keys, setKeys] = useState<number[]>([]);
  const data = rows
    .map((row, i) => ({ row, i }))
    .filter(({ row }) => !q || JSON.stringify(row).toLowerCase().includes(q.toLowerCase()));
  const cell = (r: T, k: string) => {
    const x = r[k as keyof T];
    if (k === "array" && x) {
      const a = x as unknown as import("../packages/contracts/index.ts").Instance["array"];
      return a.mode === "scalar"
        ? "Scalar"
        : a.mode === "element"
          ? `[${a.indices.join(", ")}]`
          : a.dimensions.map((d) => `${d.start}…${d.end} / ${d.step ?? 1}`).join(" × ");
    }
    return typeof x === "object" ? JSON.stringify(x) : String(x ?? "");
  };
  return (
    <>
      <Space className="tools">
        <Input allowClear placeholder="搜索 / 筛选" value={q} onChange={(e) => set(e.target.value)} />
        {data.length} / {rows.length}
      </Space>
      <Table
        size="small"
        rowKey="i"
        dataSource={data}
        scroll={{ x: "max-content" }}
        pagination={{ defaultPageSize: 20, showSizeChanger: true }}
        rowSelection={
          select
            ? {
                selectedRowKeys: keys,
                onChange: (v) => {
                  setKeys(v.map(Number));
                  select(v.map(Number));
                },
              }
            : undefined
        }
        columns={[
          ...Object.entries(fields).map(([k, title]) => ({
            title,
            key: k,
            ...(["model", "profile", "deviceId", "action", "warning", "type", "state"].includes(k)
              ? {
                  filters: [...new Set(rows.map((r) => cell(r, k)))].map((value) => ({
                    text: value || "—",
                    value,
                  })),
                  onFilter: (value: unknown, { row }: { row: T }) => cell(row, k) === value,
                }
              : {}),
            sorter: (a: { row: T }, b: { row: T }) =>
              cell(a.row, k).localeCompare(cell(b.row, k), undefined, { numeric: true }),
            render: (_: unknown, { row }: { row: T }) => (
              <span
                className="cell"
                style={{
                  color:
                    k === "warning" || k === "error"
                      ? "#cc6811"
                      : k === "action" && cell(row, k) === "新增"
                        ? "#079984"
                        : undefined,
                }}
                title={cell(row, k)}
              >
                {cell(row, k)}
              </span>
            ),
          })),
          ...(actions
            ? [
                {
                  title: "操作",
                  key: "ops",
                  fixed: "right" as const,
                  render: (_: unknown, { row, i }: { row: T; i: number }) => <Space>{actions(row, i)}</Space>,
                },
              ]
            : []),
        ]}
      />
    </>
  );
}
export function Advanced<T>({ value, set }: { value: T; set: (v: T) => void }) {
  const [raw, edit] = useState("");
  return (
    <details
      onToggle={(e) => {
        if (e.currentTarget.open) edit(JSON.stringify(value, null, 2));
      }}
    >
      <summary>高级 JSON</summary>
      <Input.TextArea rows={10} value={raw} onChange={(e) => edit(e.target.value)} />
      <Button
        onClick={() => {
          try {
            set(JSON.parse(raw));
          } catch {
            alert("JSON 格式错误");
          }
        }}
      >
        应用 JSON
      </Button>
    </details>
  );
}
