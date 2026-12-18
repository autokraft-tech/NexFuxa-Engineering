# 架构与数据契约

## 依赖与数据流

- client 使用 React、Ant Design、HashRouter 和 TanStack Query。工程 ID 放在路由，成功提交后刷新缓存。表格的原始下标在当前工程版本内有效。
- packages/contracts 使用 Zod 定义 Model、Instance、Device、Profile、Project。packages/engineering-core 执行类型展开、范围校验、优先级合并、名称及地址索引和预览。旧入口 generator.js 仅供兼容。
- packages/fuxa-adapter 读取 Widget 元数据、检查 Valve 参数、处理导出 CSV 及只读旧库迁移。内置 valve.json 摘自 FUXA e7d585dc 的 NexPlc_Valve.svg。valve.v1.json 的 source 字段保存 NexPlc 原始来源。
- server 使用 Fastify 5 与 node:sqlite。单进程同步事务适用于本机工程工作站。生产环境由同一个服务提供 client/dist，静态文件根目录之外的数据库不可直接下载。

## 持久化与 REST

GET /openapi.json 提供路由与输入结构。GET /api/state 返回工程目录、版本库及当前引用。POST /api/models 发布不可变版本，PATCH /api/models/{key} 切换归档，DELETE 检查引用。POST /api/library 合并库备份，按备份同步归档位。模型键为 Name@x.y.z。模型升级必须编辑实例并提交。

POST /api/projects 新建或导入。GET /api/projects/{id} 读取当前工程。PUT 或 DELETE /api/projects/{id}/{rev} 使用乐观并发控制，409 时重新加载再编辑。projects 指向当前版本，revisions 保存不可变设备、实例和 Profile 快照，refs 用外键持有当前模型。SQL 按文件名顺序在启动事务中执行并写 schema_migrations。

POST /api/projects/{id}/{rev}/preview 保存 runs 和生成所用模型。POST /api/projects/{id}/runs/{run}/confirm 仅接受当前版本。GET 同一路径下的 devices.json 或 tags.csv 只读已确认内容。设备导出包含全部原设备，CSV 仅含本次生成范围。确认不会改写输入。下一轮以导出为基线时显式重新导入设备。历史文件可在后续编辑后下载。

GET /api/projects/{id}/backup 返回当前工程、引用模型、历史快照和生成记录。恢复分配新工程 ID，按快照、模型及原生成 ID 重建历史输出。仅导入可信备份，升级生成算法之前另外保留完整 SQLite 副本。请求体上限 32 MiB，大型历史库使用卷备份。

## 生成和兼容边界

- scalar、element.indices、range.dimensions 支持最多两维，步长允许负数。单模型最多 500 叶、32 层，单次最多 20,000 条。模板支持 {prefix}、{index}、{member}。基础类型配置使用 valueKind=primitive、plcType 和 $value。结构体使用 model。Full 展开全部，其他 Profile 为叶路径集合，memberPaths 继续取交集。成员属性从 defaults 到 memberDefaults 到 memberOverrides，DAQ 分字段合并。
- 设备 ID 与 ADS 地址定位旧 Tag。非法 Restore、重复地址、重复名称、类型冲突阻止保存或生成。冲突在校验区显示。旧名称及配置差异仅提示，实际 proposed 保持原值。
- 旧版 Widget Binding 区分大小写。界面针对两个 Valve SVG 的六个布尔参数和 #1 前缀，不能推断任意脚本的参数类型。未知参数或未替换占位符提示未验证。专用 Profile 使用 version=1 和 bindings，把参数映射到该实例的准确名称。仅用于该实例的 Widget 副本，不能共享给其他前缀。将下载内容放入副本原 data-fuxa-binding-profile 的 CDATA 并在隔离环境重新导入。不会改写原 SVG。
- 跨仓库测试直接加载 binding.ts，提取 project.service.ts 的 importDevices、setDevice 和 server/runtime/project/index.js 的 setDevice，以内存传输替代网络。未启动 ADS 驱动。Runtime 源码变化需要复核提取范围和参数类型。

## Object Binding v2

交付单位仍为原生 devices.json 数组。含有对象的导出副本会禁用所有外部设备，保留源工程启用状态。导入前目标设备也必须禁用。设备的 nexfuxa 属性符合 [JSON Schema](../packages/contracts/object-binding.schema.json)，由 contracts 的 objectManifest 定义，核心测试验证生成结果。schemaVersion 为 2，instances 的各项含 instanceId、prefix、deviceId、modelId、modelVersion、label、description、symbolType、faceplateType 和 members。members 以 PLC 路径为键，每项包含现有 tagId、PLC dataType 和 access。命令标为 write 仅描述成员语义，绝不授权组件写入。生成、检查和导出都不接触 PLC。

- 首次保存生成实例 UUID，编辑保留，复制新建。范围使用 UUID 加坐标后缀，Prefix 仅供选择，跨设备忽略大小写查重。旧工程需保存一次实例以生成 UUID。Label 默认为 Prefix。单元素默认名称省略下标，范围默认保留下标，显式命名模板优先。按设备、地址、类型匹配上一轮预览 ID，已导入设备的原 ID 优先。
- [Valve 组件定义](../packages/fuxa-adapter/valve-components.json) 独立关联不可变 Valve@1.0.0，避免改写已发布模型。ValveSymbol 和 ValveFaceplate 共用六个必需的 Status BOOL，其余 14 个成员可选。Status、Engineering、Full 均可交付，只有 Control 时阻止确认。错误必须修复，名称差异警告保留原名。导入的范围外对象保留并重新校验。同前缀不同 ID 必须先核实原工程身份。
- 新模型可以在发布 JSON 中声明 components，使用上述结构指定支持列表、默认组件、必需成员和访问模式。先在 Runtime 注册对应组件与读写限制，再在 fuxa-adapter/objects.ts 按具体版本登记核准契约并加入 tests/runtime.ts。未登记的 Valve 版本或声明了未知组件的模型无法确认。普通模型无组件声明时仍只生成原生 Tags。
- V2 Symbol 只需存实例引用。Faceplate 按窗口解析上下文，禁止将具体设备的 Tag ID 写入共享模板。旧 Widget 仍可单独上传 Profile 检查名称。纯旧版 Runtime 不提供 V2 自动绑定。升级后请在隔离副本重新预览并导出，保留原工程备份。

### Valve 交付与操作边界

[Runtime 的两种阀门控件](https://github.com/autokraft-tech/NexFuxa/blob/nexfuxa/custom/widgets/valves/README.md) 共用 Valve@1.0.0 的对象清单。只需监视时选 Valve Symbol。需要开关操作时选 Full，确认 Extend 对应开、Retract 对应关，在 Runtime 顶层画面添加 Gate Valve、选择 Prefix 并保存。Status 缺少命令成员，不能提供完整操作。

Engineering 不发出 PLC 命令。Gate Valve 在 Runtime 由服务端核对已保存控件、设备、权限与在线反馈。开关要求 Sts.IsManualMode，复位独立判断，配置保持只读。写入回执不代表阀门到位。现场联锁和命令清零由 PLC 负责。
