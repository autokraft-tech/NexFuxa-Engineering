# NexFuxa Engineering 1.0

独立离线工程工作站。使用本地 SQLite 管理工程、共享 PLC 模型、设备快照和实例，预览并导出 FUXA Device JSON。工具不连接 PLC，不修改运行中的 FUXA。

## 首次使用

```sh
git clone https://github.com/autokraft-tech/NexFuxa-Engineering.git
cd NexFuxa-Engineering
```

默认开发分支是 `main`。Engineering 可独立运行。需要对象级绑定时，使用 [NexFuxa 的 nexfuxa 分支](https://github.com/autokraft-tech/NexFuxa/tree/nexfuxa) 中支持 Object Binding v2 的版本。两个应用通过下载和导入 `devices.json` 交换设备数据，完整 Engineering 工程备份仅用于工作站恢复。

## Docker 工作站

在仓库根目录运行以下命令。

```sh
docker compose build
docker compose up -d
docker compose ps
docker compose logs --tail 20
```

打开 http://localhost:4190 和 http://localhost:4190/health 。默认只绑定 127.0.0.1。无登录，仅适用于可信的单用户本机，禁止改为公网或局域网监听。端口被占用时复制 .env.example 为 .env 并修改 PORT。不要同时启动占用同一端口的开发服务。

数据保存在 engineering-data 命名卷。更新时先备份，再执行相同 build 和 up 命令。停止使用 docker compose stop。不要删除数据卷。工程 JSON 从 Projects 的备份按钮下载，重新导入会创建独立副本。共享模型库另在 Model Library 备份与合并。

完整数据库冷备份使用以下命令，目标目录使用尚不存在的新目录。恢复时使用独立的 Compose 项目名、新卷和已验证的原版本镜像，确认副本可用后再切换。

```sh
docker compose stop
docker compose cp engineering:/app/data ./engineering-backup
docker compose start
docker compose -p engineering-restore build
docker compose -p engineering-restore run --rm --no-deps -v "./engineering-backup:/backup:ro" engineering sh -c 'test ! -f data/engineering.db && cp /backup/* data/'
docker compose stop
docker compose -p engineering-restore up -d --wait
```

## 开发与测试

使用 Node 24 LTS 和 npm 11。npm ci 安装锁定依赖。在两个终端分别运行 npm run dev 和 npm run client，通过 Vite 输出的 127.0.0.1 地址访问。npm run build 编译服务端和前端，npm start 在本机运行编译结果。开发数据库位于 data/engineering.db。路由与校验见 [架构及交换契约](docs/architecture.md)。

```sh
npm ci
npm run typecheck
npm run lint
npm test
npm run build
docker compose build
docker compose up -d --wait
npx playwright install chromium
npm run e2e
npm run runtime
```

上述 Docker 和 E2E 步骤仅在独立测试环境执行。请勿指向现有工程数据卷。E2E 使用已经启动的 Docker 服务，可用 BASE_URL 指定独立测试工作站，会创建带时间戳的工程与模型。Runtime 测试默认读取相邻 ../FUXA，可用 FUXA_ROOT 指定只读检出。GitHub Actions 在独立仓库执行本仓测试，跨仓库回归需在有该检出的机器上单独运行。GHCR 仅在手动触发工作流且选择 publish 时发布。

## 迁移

- 在旧版相同浏览器、相同协议、主机和端口打开 Projects，使用“迁移本机旧工程”读取 engineering 键。localhost 与 127.0.0.1 存储隔离。也可先在旧版导出工程 JSON 后导入。迁移保留旧键。
- 在已关闭的旧库副本上运行 `node migrate.js old.db project.json`，输出文件须不存在。在 Projects 导入，另行导入原生设备数组。缺失的模型需先导入模型库。同键不同内容会被拒绝，核对来源并显式改版本和引用。
- CSV 与 Excel 首张工作表使用 valves.csv 的六列和顺序。二维 Array Indices 在 Excel 填写为文本 1,1，在 CSV 需要双引号。旧配置存在重复目标时先在副本中核对。

## 人工验收

1. 启动 Docker，打开 Projects，创建工程 A。Device Manager 导入 devices.sanitized.json，查看 TC-VM 的 8 个 Tag 和启用状态。
2. 在 Instance Manager 追加 valves.csv。或手工选 TC-VM 对应 ID、Valve@1.0.0、Full、GVL.g_aValve_HMI、element 和二维，分别输入 V101 对应 1,1 与 V102 对应 1,2。命名模板填写 `{prefix}_{member}`。
3. 在 Tag Generator 生成预览。内置 Valve 无需上传 SVG。核对 40 条、保留 8，Object Binding v2 应显示两个实例、一个有效和一个警告，错误为零。V101 沿用四个旧名，新版直接按 ID 定位。旧版名称检查仍显示 2/6 与 6/6。核对连接与差异，确认导出，在 Export History 下载 devices.json。tags.csv 仅供审查。
4. 验收只用隔离环境。V2 导出副本自动禁用外部设备，导入前也要禁用目标工程中已有的 TC-VM。将下载路径通过环境变量 DEVICE_EXPORT 传给 npm run runtime，运行两个旧版 SVG 和新版对象解析测试。在支持 V2 的 NexFuxa 中导入 devices.json，核对预览后应用。拖入 Valve Symbol，选 V101，复制并改选 V102，保存运行，点击两者，检查独立窗口、关闭与重开。禁用设备时应显示离线或无数据，禁止写入。
5. 把下载文件重新导入工程副本，预览应全部保留。对比设备快照。复制 A 为 B，在模型库创建新版本，仅升级 B 的实例，确认 A 的引用未变。尝试删除被引用版本应失败。
6. 备份并恢复 A，检查恢复后的历史下载内容。执行 docker compose restart，等待 healthy 后刷新。核对工程、模型版本、设备、实例和导出历史。
