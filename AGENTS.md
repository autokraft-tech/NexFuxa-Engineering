# Engineering 仓库协作规范

- 先核对需求和现有断言，说明假设、实施顺序与可验证结果。仅修改相关文件，保留用户未提交的改动。
- 使用独立分支和小提交。未经授权禁止发布、推送、改写历史或修改相邻 Runtime 仓库。
- Node 24，npm workspaces，严格 TypeScript。保留 lockfile，使用 Biome。新增依赖放入实际使用的工作区。
- contracts 定义交换结构和校验。engineering-core 仅依赖契约类型，保持可离线测试。Runtime 格式转换放入 fuxa-adapter。生成和导出只在服务端执行。
- 新 REST 写接口必须验证输入、作用域和工程版本，更新 OpenAPI 与集成测试。事务内执行相关写入，不允许异步跨事务。
- SQLite 变更新增顺序编号 SQL，禁止重写已发布迁移。测试已有数据升级、重复启动和回滚。保留外键和引用保护。
- 前端复用 Ant Design 主题、shared 表格和表单。正常操作提供图形控件，破坏性操作明确确认。服务端持久化，浏览器仅保存偏好。
- 变更前后运行 npm test、npm run typecheck、npm run lint、npm run build。交互变更运行生产镜像 E2E。Binding 和导出变更执行 npm run runtime，缺少相邻仓库须明确记录。
- 不削弱既有断言。禁止连接生产 PLC、写 PLC、启用 Restore、隐式删除或重命名 Tag。Runtime 仅允许只读源码和隔离执行。
- 文档仅保留长期接口、运行、验收与架构说明。日志、数据库、截图、临时导出和构建产物禁止提交。
