import { createRoot } from "react-dom/client";
import { useState, useEffect, type ReactNode } from "react";
import { Modal, Button, ConfigProvider, Drawer, Empty, Input, Space, Spin, Switch, Tag, theme } from "antd";
import { HashRouter, NavLink, useLocation, useNavigate } from "react-router";
import { QueryClient, QueryClientProvider, useQuery } from "@tanstack/react-query";
import { key } from "../packages/engineering-core/index.ts";
import { model, type Model } from "../packages/contracts/index.ts";
import { api, Grid, Load, download, type Library, type Saved, type Execute } from "./shared.tsx";
import { ModelEditor } from "./editors.tsx";
import { Workspace } from "./workspace.tsx";
import "./style.css";
const client = new QueryClient({
  defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false } },
});
const pages = [
  "Projects",
  "Model Library",
  "Device Manager",
  "Instance Manager",
  "Tag Generator",
  "Export History",
  "Settings",
];
function App() {
  const nav = useNavigate();
  const [page = "0", id = ""] = useLocation().pathname.slice(1).split("/");
  const index = Number(page);
  const activeDevice = new URLSearchParams(useLocation().search).get("device");
  const [dark, toggle] = useState(localStorage.theme === "dark");
  const [status, report] = useState("就绪");
  const [busy, wait] = useState(false);
  const [editing, edit] = useState<Model>();
  const [name, rename] = useState("");
  const state = useQuery({ queryKey: ["library"], queryFn: () => api<Library>("state") });
  const project = useQuery({
    queryKey: ["project", id],
    enabled: !!id,
    queryFn: () => api<Saved>(`projects/${id}`),
  });
  const p = project.data;
  const lib = state.data;
  const execute: Execute = async (work) => {
    wait(true);
    report("处理中…");
    try {
      await work();
      await client.invalidateQueries();
      report("操作完成 · 已同步");
    } catch (e) {
      report(`错误 · ${(e as Error).message}`);
      if (e instanceof Error && "conflict" in e && e.conflict && typeof e.conflict === "object")
        Modal.error({
          title: e.message,
          width: 900,
          content: (
            <Grid
              rows={[e.conflict]}
              fields={{
                device: "Device",
                address: "Address",
                name: "Tag Name",
                type: "Type",
                existing: "Existing",
                proposed: "Proposed",
              }}
            />
          ),
        });
    } finally {
      wait(false);
    }
  };
  function link(n: number, target = id) {
    return `/${n}/${target}`;
  }
  useEffect(() => {
    const shortcut = (e: KeyboardEvent) => {
      if (e.altKey && /^[1-7]$/.test(e.key)) nav(`/${Number(e.key) - 1}/${id}`);
    };
    window.addEventListener("keydown", shortcut);
    return () => window.removeEventListener("keydown", shortcut);
  }, [nav, id]);
  async function create(data: object) {
    const result = await api<Saved>("projects", "POST", data);
    rename("");
    nav(link(2, result.id));
  }
  let content: ReactNode = (
    <Empty description="请先打开工程">
      <Button onClick={() => nav("/0/")}>Projects</Button>
    </Empty>
  );
  if (lib) {
    if (index === 0)
      content = (
        <>
          <Space wrap>
            <Input placeholder="工程名称" value={name} onChange={(e) => rename(e.target.value)} />
            <Button type="primary" disabled={!name.trim()} onClick={() => execute(() => create({ name }))}>
              新建工程
            </Button>
            <Load
              execute={execute}
              read={async (f) => {
                const data = JSON.parse(await f.text());
                if (!data.name && !data.instances) throw Error("工程格式错误");
                await create({ ...data, name: name || data.name || f.name });
              }}
            >
              导入工程
            </Load>
            <Button
              onClick={() =>
                execute(async () => {
                  const raw = localStorage.getItem("engineering");
                  if (!raw) throw Error("当前来源没有旧工程");
                  await create({ ...JSON.parse(raw), name: name || "迁移工程" });
                })
              }
            >
              迁移本机旧工程
            </Button>
          </Space>
          <Grid
            rows={[...lib.projects].reverse()}
            fields={{ name: "工程", rev: "版本", id: "ID" }}
            actions={(r) => (
              <>
                <Button type="primary" onClick={() => nav(link(2, r.id))}>
                  打开
                </Button>
                <Button
                  onClick={() =>
                    execute(async () => {
                      const data = await api<Saved>(`projects/${r.id}`);
                      const next = prompt("工程名称", r.name);
                      if (next) await api(`projects/${r.id}/${r.rev}`, "PUT", { ...data, name: next });
                    })
                  }
                >
                  编辑
                </Button>
                <Button
                  onClick={() =>
                    execute(async () =>
                      create({ ...(await api<Saved>(`projects/${r.id}`)), name: name || `${r.name} 副本` }),
                    )
                  }
                >
                  复制 / 模板
                </Button>
                <Button
                  onClick={() => execute(async () => download(r.name, await api(`projects/${r.id}/backup`)))}
                >
                  备份
                </Button>
                <Button
                  danger
                  onClick={() => {
                    if (confirm(`永久删除 ${r.name} 和全部历史？`))
                      void execute(async () => {
                        await api(`projects/${r.id}/${r.rev}`, "DELETE");
                        if (id === r.id) nav("/0/");
                      });
                  }}
                >
                  删除
                </Button>
              </>
            )}
          />
        </>
      );
    else if (index === 1) {
      const models = lib.models.map(({ model: m, archived }) => ({
        ...m,
        state: archived ? "归档" : "发布",
        refs: lib.refs
          .filter((r) => r.model === key(m))
          .map((r) => `${lib.projects.find((p) => p.id === r.project)?.name} / ${r.prefix}`)
          .join(", "),
      }));
      content = (
        <>
          <Space>
            <Button
              type="primary"
              onClick={() => edit({ name: "", version: "1.0.0", rootType: "Root", types: { Root: {} } })}
            >
              新建模型
            </Button>
            <Load
              execute={execute}
              read={async (f) => {
                const data = JSON.parse(await f.text());
                if (data.library) {
                  if (confirm("合并模型库并同步归档状态？")) await api("library", "POST", data.library);
                } else await api("models", "POST", Array.isArray(data) ? data : [data]);
              }}
            >
              导入模型
            </Load>
            <Button onClick={() => download("models", { library: lib.models })}>备份模型库</Button>
          </Space>
          <Grid
            rows={models}
            fields={{
              name: "模型",
              version: "版本",
              rootType: "Root",
              state: "状态",
              refs: "引用工程 / 实例",
            }}
            actions={(_r, i) => {
              const m = lib.models[i].model;
              return (
                <>
                  <Button
                    onClick={() =>
                      edit({ ...m, version: m.version.replace(/\d+$/, (v) => String(Number(v) + 1)) })
                    }
                  >
                    编辑新版本
                  </Button>
                  <Button onClick={() => edit({ ...m, name: `${m.name}Copy` })}>复制</Button>
                  <Button onClick={() => download(key(m), m)}>导出</Button>
                  <Button
                    onClick={() =>
                      execute(async () => {
                        await api(`models/${key(m)}`, "PATCH");
                      })
                    }
                  >
                    {lib.models[i].archived ? "恢复" : "归档"}
                  </Button>
                  <Button
                    danger
                    onClick={() => {
                      if (confirm(`删除 ${key(m)}？`))
                        void execute(async () => {
                          await api(`models/${key(m)}`, "DELETE");
                        });
                    }}
                  >
                    删除
                  </Button>
                </>
              );
            }}
          />
          <Drawer
            size={660}
            open={!!editing}
            destroyOnHidden
            title="PLC Model"
            onClose={() => edit(undefined)}
          >
            {editing && (
              <ModelEditor
                initial={editing}
                save={(m) =>
                  execute(async () => {
                    await api("models", "POST", [model.parse(m)]);
                    edit(undefined);
                  })
                }
              />
            )}
            <p>{status}</p>
          </Drawer>
        </>
      );
    } else if (index === 6)
      content = (
        <>
          <Switch
            checked={dark}
            onChange={(v) => {
              toggle(v);
              localStorage.theme = v ? "dark" : "light";
            }}
          />{" "}
          深色主题<p>Alt + 1 … 7 切换工作区</p>
          <a href="/openapi.json">OpenAPI</a>
        </>
      );
    else if (p)
      content = (
        <Workspace
          key={`${p.id}-${p.rev}-${index}${activeDevice}`}
          activeDevice={activeDevice}
          page={index}
          p={p}
          lib={lib}
          execute={execute}
          status={status}
        />
      );
  }
  return (
    <ConfigProvider
      button={{ autoInsertSpace: false }}
      componentSize="small"
      theme={{
        algorithm: [dark ? theme.darkAlgorithm : theme.defaultAlgorithm, theme.compactAlgorithm],
        token: { colorPrimary: "#07897e", borderRadius: 4, fontSize: 14 },
      }}
    >
      <div
        className="shell"
        style={{ background: dark ? "#171e28" : "#f4f7fa", color: dark ? "#eee" : "#20344a" }}
      >
        <header>
          <b>
            Nex<em>Fuxa</em>　Engineering
          </b>
          <span>{p?.name}</span>
          <small>●　OFFLINE　 /　V1.0</small>
        </header>
        <div className="desk">
          <nav>
            {pages.map((title, n) => (
              <NavLink className={() => (index === n ? "active" : "")} key={title} to={link(n)}>
                {`0${n + 1}`}　{title}
              </NavLink>
            ))}
            <h4>PROJECT EXPLORER</h4>
            {lib?.projects.map((r) => (
              <details key={r.id} open={id === r.id}>
                <summary>{r.name}</summary>
                <NavLink to={link(2, r.id)}>└ Devices</NavLink>
                {r.id === id &&
                  p?.devices.map((d) => (
                    <NavLink
                      className={() => (index === 3 && activeDevice === d.id ? "active" : "")}
                      key={d.id}
                      to={`${link(3, r.id)}?device=${encodeURIComponent(d.id)}`}
                    >
                      　└ {d.name} ({p.instances.filter((i) => i.deviceId === d.id).length})
                    </NavLink>
                  ))}
              </details>
            ))}
          </nav>
          <main>
            <h2>
              {pages[index]}{" "}
              {activeDevice && <Button onClick={() => nav(link(3))}>取消设备筛选 · {activeDevice}</Button>}
            </h2>
            <Spin spinning={busy || state.isLoading || project.isLoading}>{content}</Spin>
          </main>
          <aside>
            <h4>PROPERTIES</h4>
            {p && (
              <>
                <b>{p.name}</b> <Tag>R{p.rev}</Tag>
                <p>
                  设备 {p.devices.length}　实例 {p.instances.length}
                </p>
                {p.devices.map((d) => (
                  <section key={d.id}>
                    <hr />
                    <b>{d.name}</b>
                    <p>
                      {d.type} · {d.enabled ? "启用" : "禁用"}
                    </p>
                    {d.id}
                    <p>
                      {d.property.address}　{d.property.router}　{d.property.port}
                    </p>
                    Tags　{Object.keys(d.tags).length}
                  </section>
                ))}
              </>
            )}
            <h4>MODEL LIBRARY</h4>
            {lib?.models
              .filter((r) => !r.archived)
              .map((r) => (
                <p key={key(r.model)}>{key(r.model)}</p>
              ))}
          </aside>
        </div>
        <footer role="status" style={{ color: status.startsWith("错误") ? "#e05b45" : undefined }}>
          校验结果　 /　{state.error?.message || project.error?.message || status}
        </footer>
      </div>
    </ConfigProvider>
  );
}
createRoot(document.querySelector<HTMLDivElement>("#root") as HTMLDivElement).render(
  <QueryClientProvider client={client}>
    <HashRouter>
      <App />
    </HashRouter>
  </QueryClientProvider>,
);
