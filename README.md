# NexFuxa Engineering

在 Node 22.13+ 下运行 npm start，打开 http://127.0.0.1:4190 。npm test 执行离线测试。无 FUXA 或 PLC 连接。模型和实例直接编辑 JSON，保存到当前浏览器，另存工程可移机。设备仅在本次页面内存使用。

加载原生设备数组，选 ADS 设备和模型版本，添加实例或追加 valves.csv。模型 types 引用嵌套类型，profiles 指定叶路径，memberDefaults 和 memberOverrides 按路径设置属性。版本引用采用 Valve@1.0.0。模型快照及脱敏样本来自 NexFuxa ad2d9862 的 tools/plc-device-model。

数组示例为 `{"mode":"scalar"}`、`{"mode":"element","indices":[1,2]}` 或 `{"mode":"range","dimensions":[{"start":1,"end":3,"step":1}]}`，二维范围增加第二项。namingTemplate 支持 {prefix}、{index}、{member}。基本类型使用 valueKind 为 primitive、plcType 为 BOOL 等，覆盖路径为 $value。

在关闭的旧工程数据库副本上运行 `node migrate.js old.db project.json`，打开导出的工程。保留旧实例和配置，重复目标须手工核对。设备另用原生导出。预览按设备和地址复用旧 Tag，保留名称和属性，拒绝 Restore。仅对已复核的同一设备快照导出副本，先在断网测试环境确认导入结果。
