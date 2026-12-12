# 测试报告：dsh-subagent-arg-guard

## 0.3.8：DSH 0.3.0-rc.1 根注册表适配

`engines.dsh` 和三个可选 peer 增加 `0.3.0-rc.1` 精确版本，运行时精确白名单同步加入。0.2.2-rc.1–rc.5 继续使用执行器适配，0.2.3-alpha.1–alpha.4 沿用原分支，0.3.0-rc.1 复用根注册表适配并按精确版本读取改名后的字段。

相对 0.2.3-alpha.4，0.3.0-rc.1 按官方 `exec-host-rename` 升级指南把执行环境改名为执行主机：`ToolDefinition.environment` → `host`（子代理工具仍为 `independent`）、`exec.environment` → `exec.host`、`ctx.tools.setEnvironments` → `setHosts`、`ENVIRONMENT_*` → `HOST_*`，嵌套调用的父执行证明从 `{ token, environment }` 改为 `{ token, host }`。适配器按精确版本读取对应字段；`selectBaseRoot` 覆盖层、`exec.definition`/`exec.toolStep`/`exec.schema`/`exec.callId`/`exec.rootCallId`、子代理工具错误码与 `, if available` 提示、PTC 根注册表的管线来源身份均保持一致。`subagent-continuable-provider` 指南对应的 dsh-subagent 分叉重构（12 个文件）不触及守卫路径。

[官方 npm 产物审计](test/audit-official-v030.mjs) 每次运行核验 13 个 tarball 的 SHA-512（10 个 DSH 包加 Schemastery 3.20.0 稳定版，其 ESM 入口与 3.20.0-alpha.2/.3 逐字节一致），提取产物 154/154 逐字节匹配；alpha.4↔rc.1 矩阵 112 相同 / 42 不同，工具共享 chunk 改名 shared-DzeEFgIh.js → shared-DQyaYz78.js 为纯对称改名，native shim、client UI 与 app-boot 运行时逐字节一致。6 个 rc.1 原样 JavaScript 夹具保留在 [rc30/](test/fixtures/rc30/)；44 个发行源码夹具通过校验。458 项离线回归全部通过，覆盖 Native 补救、PTC 嵌套补救（`{ token, host }` 父证明与篡改 host 拒绝）、`setHosts` 覆盖层来源证明端到端、拒绝开关与 fail-closed 行为。

本轮验证仍限于官方产物审计与替身环境；未安装或启动任何 0.3.0-rc.1 宿主，模块加载、浏览器界面、真实模型调用与自定义注册表组合未验证。

## 0.3.7：DSH 0.2.3-alpha.3 / alpha.4 根注册表适配

`engines.dsh` 和三个可选 peer 均增加 alpha.3、alpha.4 两个精确版本。运行时只识别 DSH 0.2.2-rc.1 至 rc.5 与 0.2.3-alpha.1 至 alpha.4。rc.5 继续使用原执行器适配。已用本机 Windows Desktop rc.5 的 Electron 和宿主包运行只读探针，确认运行时版本、Config schema、六项开关的默认值以及工具钩子注册。探针使用事件注册替身和真实宿主包。

alpha.3 和 alpha.4 的补救依赖调用已捕获的 `exec.definition` 与原有 `ToolStep`，继续走共享管线的 `prepare` / `dispatch`。宿主调度器完成原调用并记录结果。原生根的当前定义必须与捕获值一致。PTC 需要核对作用域内的原程序入口、活动父执行 token、当前绑定和原模型步骤。alpha.4 另核对环境覆盖和父执行目标。当前实现读取这两个版本发行代码中的内部根选择器和 PTC 管线。补救范围绑定于本轮审计的精确版本。新版子代理工具把路由提示改为 ``Call `list_subagent_models`, if available, to see the routes you may select.``，由精确版本分支识别。

参考官方 `tool-registry-roots` 与 `tool-call-parent` 迁移指南。`client-packages-dynamic-plugins` 和 `react-19-client-runtime` 指南涉及设置页面依赖，本插件继续通过 Host 模块表使用 React，走现有的插槽与 ConfigForms 接口。宿主 PTC 默认运行时变化和 LLM 请求级 `INVALID_TOOL_ARGUMENTS` 由宿主处理。其他迁移条目超出插件使用的接口范围。

本轮 alpha 验证通过 [官方 npm 产物审计](test/audit-official-alpha34.mjs) 检查 22 个 tarball 的 SHA-512，另为两个版本各保留 6 个原样 JavaScript 夹具。PTC 补救目前面向官方根注册表上的 `run_code`，离线测试使用官方注册表和绑定代码，程序求值与激活服务使用替身。409 项离线回归全部通过，38 个发行源码夹具通过 SHA-256 校验，6 个生产文件通过 JavaScript 语法检查。完整 alpha 宿主模块加载、浏览器界面、真实模型调用及自定义注册表组合仍未验证。

## 0.3.6：DSH 0.2.3-alpha.1 / alpha.2 静态兼容

**没有在任何 DSH 0.2.3 alpha 实机或完整 DSH 宿主上安装、启动、调用真实模型。** 用户指定的旧版本保证范围按现有 guard 精确白名单维持：DSH 0.2.2-rc.1 至 rc.5；不扩展到以前未支持的 0.2.2-alpha.2 / alpha.3。DSH 0.2.3-alpha.1/alpha.2 的适配仅由官方 npm 发行产物离线验证，不能表述为实机认证。

`node test/audit-official-v023.mjs` 从 npm 拉取 alpha.1/alpha.2 的 9 个 DSH 官方包，以及插件用的 Schemastery 3.18.4 与 Host 3.20.0-alpha.1，共 20 个 tarball；先校验 registry SHA-512，再检查 runtime version API、subagent 工具 schema、typed errors、ToolExecutionPipeline 与 Native/PTC executor 接口。Schemastery 两版 ESM runtime 逐字节相同；两个 alpha 的 guard-facing 发行源码也逐字节一致（app-boot 版本实现单独检查公开接口）。七个未修改 alpha.2 JavaScript 文件位于 [alpha2/](test/fixtures/alpha2/)；tarball URL、integrity 和本地 SHA-256 记录在 [provenance.json](test/fixtures/alpha2/provenance.json) 和 [sha256.json](test/fixtures/alpha2/sha256.json)。审计脚本读取包内容但不运行；离线 VM 回归会运行选定的官方工具、pipeline 和 PTC 发行代码，并替换外部 Host/service。此测试不等于在真实 DSH alpha 宿主上通过。

Alpha 版把路由拒绝/选模关闭改为 `SubagentError` 的 `MODEL_ROUTE_NOT_ALLOWED` / `MODEL_SELECTION_DISABLED`，路由错误消息也变化；缺少 provider/model 或 reasoning effort 配对则是带 `INVALID_ARGS` 的 `ToolArgsError`，可能附加 `list_subagent_models` 提示。guard 仅针对这些已知 code、精确消息、字段/路由对应关系恢复一次；未知 code 和不相关错误不恢复。alpha 的空字符串选模字段会被上游视为省略，本身不触发补救测试。

DSH 0.2.3-alpha.1 起，**宿主**要求 Node.js 24.22.3+ 或 26.13.1+。插件保留 `node >=22` 以兼容现有 0.2.2 RC 环境。0.3.6 的 manifest 和 peer 范围显式放行 alpha.1、alpha.2。

**0.3.6 通过 323 项离线回归、26 个发行源码夹具的 SHA-256 校验及 5 个生产文件的语法检查。** 回归保留 0.2.2-rc.1–rc.5 覆盖，并补充 alpha.1/alpha.2 的类型化错误、路由发现提示、Native 与 PTC 管线测试。

## 0.3.3：扩大 manifest 版本围栏

`engines.dsh` 及 `@deepseek-ai/dsh-app-boot`、`@deepseek-ai/dsh-client-ui-settings`、`@deepseek-ai/dsh-client-ui-slots` 三个 peer dependency 均声明为 `>=0.2.2-rc.1 <0.3.0-0`。这是安装/依赖解析围栏；运行时 `SUPPORTED_VERSIONS` 仍精确列出 rc.1–rc.5，rc.6 等未核验版本仍会 fail-closed。新增回归测试锁定四个 manifest 范围。此次没有改变运行时适配逻辑。

## 0.3.2：DSH rc.4 / rc.5 兼容性

DSH `latest` 从 0.2.2-rc.3 直接升到 rc.5。**rc.4 仅静态核验，不计划进行实机测试**。

运行 `node test/audit-official-rcs.mjs` 可重现静态核验：从官方 npm 获取 rc.3/rc.4/rc.5 的 8 个相关包，按 registry SHA-512 校验 tarball，不安装、不执行目标代码。每个目标版本的 142 个 `lib` JavaScript / TypeScript 声明文件与 rc.3 路径相同且逐字节一致。包包括 App Boot、Tools、Tool Subagent、Subagent、Native/PTC executor、Client Settings 和 Client Slots。

**253 项离线回归通过，0 失败、0 跳过；19 个既有夹具的 SHA-256 校验和 5 个生产文件的语法检查通过。** 离线回归对 rc.4/rc.5 使用同一组已验证一致的 rc.3 夹具，替身报告目标版本来检验插件入口、精确版本门禁、参数补救、工具禁用和 PTC 计数。这不是在 rc.4 或 rc.5 启动真实宿主；不能据此宣称安装、GUI、设置持久化或模型 API 已实机通过。

### rc.5 实机冒烟（2026-11-19）

在 Windows Desktop rc.5 启用插件 0.3.2 后，原生 `subagent` 的空选模字段调用与未获准显式路由调用均回退到默认路径并完成；非法代理名仍返回原生错误。这是有限的实机冒烟，不代表完整的 Native/PTC、fork 补救、设置或重启验证。 有效的普通 fork 也成功完成，未测试 fork 的异常参数补救；未改动工具开关或 profile 配置。

- 空选模字段：`provider`、`model` 和 `reasoning_effort` 均为空，调用返回 `RC5_GUARD_EMPTY_OK`。
- 未获准显式路由：传入不存在的 provider/model 和非空 effort，调用返回 `RC5_GUARD_POLICY_OK`。
- 非法代理名：混合空选模字段时仍返回原生名称校验错误，未创建子代理。

## 0.3.1 历史验证记录

日期：2026-11-14。本地工作树从公开 0.3.0 增加 rc.3 精确版本分支和 rc.3 官方发行代码夹具；已安装到当前 DSH 0.2.2-rc.3，并完成一次最小真实子代理冒烟；本次变更已同步 GitHub。本轮不改变 rc.1/rc.2 既有处理逻辑。

## 结果与层级

**193 项离线隔离测试通过，0 失败、0 跳过；19 个第三方源码夹具 SHA-256 校验通过；5 个生产文件语法检查通过。** 总入口 [all.test.mjs](test/all.test.mjs)。

- rc.1：保留原有 65 项覆盖，使用真实官方工具、schema validator、流水线、Native/PTC，以及默认模型插件 2.2.0 的原始实现。
- rc.2：使用官方 npm 0.2.2-rc.2 的真实编译发行代码；先验证 registry SHA-512，再复制六个未经修改的夹具。覆盖新增 name/presentationMeta、effort 成对约束、版本专用错误后缀与执行器变化。
- rc.3：使用官方 npm 0.2.2-rc.3 的另一组独立编译代码夹具，并核验其 tarball SHA-512；六个关键运行模块的 bytes 与 rc.2 一致。覆盖 rc.3 版本检测、工具合同、Native/PTC、settings-access、effort 成对错误及旧版输出隔离。
- 宿主版本/设置：覆盖精确版本判定、未知/空/伪造格式/检测异常停用、三个版本的真实插件入口（host API 使用替身）、六个 default-on volatile 开关及运行中启停。旧四字段配置不丢失，新字段缺省允许调用。
- 工具禁用：三个版本 × 两工具覆盖合法/坏参数均禁用、两个开关独立、参数补救关闭仍禁用、prepare 后关闭、retry 前关闭、坏 getter、真实 PTC bindings 调用拒绝。先挂起已进入 startActivation 的调用，再禁用并拒绝新调用，释放旧调用后仍成功；不取消 caller signal。
- 客户端：在轻量 React/slots/ConfigForms 替身中执行原始 client.js，验证只注册 `settings.section`、只获取精确 entry ID、订阅与取消订阅函数转发、不 dispose 共享 form、六项设置、缺失 namespace/禁写状态、带 revision 的单字段写入、拒绝/异常不假报成功和异步保存提示。手动快照更新与订阅转发单测不是完整 React 生命周期或真实 GUI 验收。

另有一次**真实 rc.1 宿主包只读探针**：使用当前安装宿主的 Electron-as-Node，加载真实 `getDshRuntimeVersion` 与 Schemastery，确认版本返回 rc.1、Config 被宿主 `isNativeConfigSchema` 接受、六项默认值均为 true（真实 volatile `.get()` 包装器），并注册工具 hook/guard。探针未创建 profile、写配置、安装插件、启动子代理或调用模型。

Config 继续使用插件的 Schemastery `3.18.4` 依赖；真实 rc.1 宿主探针验证了此组合。rc.3 的 `dsh-tool-subagent` 包清单声明 `@deepseek-ai/schemastery ~3.19.0`，但尚未在 rc.3 宿主中完整运行插件 manager/Config 表单解析；本轮未改依赖版本。另已在 rc.3 宿主完成一次最小真实 `subagent` 调用并返回 `RC3_LIVE_SMOKE_OK`，该冒烟确认入口和参数补救链路可启动，但不外推为完整 Config/GUI/模型 API 兼容性。

## 隔离边界

服务替身包括 Cordis 事件/注入环境、外部 SDK、session/registry/guards、LLM resolveCallConfig、startActivation 后端与 PTC 求值运行时。后台只记录请求、返回模拟身份；真实 rc.2/rc.3 工具负责构造扁平请求，rc.1 工具负责构造嵌套 request。

真实 rc.2/rc.3 PTC 测试执行对应官方 `run_code` 工具及实际 bindings 调度/prepare/dispatch/complete；仅求值运行时用替身触发 bindings。限制为 1 次子调用：第一次坏字段调用补救成功，第二次 binding 因超限拒绝，只有一个子代理启动与一组嵌套持久化事件。它不是完整沙箱 JavaScript 引擎或真实模型 API 验收。

默认模型插件 2.2.0 联动只验证 **rc.1** 的默认选路、round-robin、fork 默认/opt-in 和显式优先；关闭了它的 API failover 与上下文注入。不宣称该第三方插件兼容 rc.2/rc.3。

## 主要安全覆盖

| 主题 | 已验证内容 |
| --- | --- |
| 省略语义 | 删除模型三字段，原版继承、原生默认值及已有默认插件继续按各自原规则处理 |
| rc.2/rc.3 身份 | 保留 name，校验 name 输出与 presentationMeta；不手动创建后端请求 |
| 合法显式 | 不改有效 provider/model/effort，不补救本来省略的调用 |
| 精确触发 | 空/null/错误类型/半 pair/rc.2 与 rc.3 effort-only/原生路由拒绝；混合 prompt/cwd/name 错误不补救 |
| 拒绝误匹配 | content 同文、typed API 同文、未知错误、超时/鉴权/适配器/输出错误不重试 |
| 策略与取消 | 修正参数重过 pre/guard/schema，保留 parent/signal/toolSet；结构化 guard denial 不吞掉 |
| PTC | 直接调用仍拒绝；保留嵌套准入；一次补救不变成第二个 binding，也不绕开后续配额 |
| 热替换 | retry pre/dispatch await 后替换工具/执行器/pipeline 时保守停止 |
| 一次性/审计 | reinjection 不递归补救；唯一一次 outer complete/post/result/持久化；保留 deferred contexts |
| 版本门禁 | manifest 精确列 rc.1/rc.2/rc.3，运行时精确检测，不靠 schema 猜版本；未知/检测失败不注册补救 |
| 工具访问 | prepare 的原生 guard 与 dispatch 入口复检；补救关闭不放开工具；已开始调用不被取消；不隐藏 schema 或拦截其他服务入口 |
| 设置健壮性 | 原生 volatile getter、动态启停；补救 getter 抛错停用补救，工具许可 getter 抛错拒绝创建；设置拒绝不报成功 |

## 复现

不安装依赖、不联网、不需要模型凭据：

```sh
node test/verify-fixtures.mjs
node --experimental-vm-modules test/all.test.mjs
npm run check
```

`npm test` 同样运行完整 all 入口。VM ExperimentalWarning 仅属于测试。测试不需要 `node --test` 派生工作进程。

可选只读宿主探针 [check-host-readonly.mjs](test/check-host-readonly.mjs) 需要宿主 Electron-as-Node、`--experimental-vm-modules` 和该宿主的 `dsh/package.json` 绝对路径参数；不把个人安装目录写进项目。

夹具哈希：[rc.1](test/fixtures/sha256.json)、[rc.2](test/fixtures/rc2/sha256.json)、[rc.3](test/fixtures/rc3/sha256.json)；许可与来源：[夹具说明](test/fixtures/README.md)。

## 实机证据与边界

2026-11-08，**旧版 0.1.0** 在 Windows DSH 0.2.2-rc.1 中，经授权安装/启用，空字符串三字段调用成功创建真实子代理并返回 `ARG_GUARD_SMOKE_OK`；环境启用了 dsh-subagent-default-model 2.2.0。

2026-11-12，经授权安装 **0.2.0-local.1** 后，空三字段真实子代理调用返回 `ARG_GUARD_LOCAL_020_SMOKE_OK`。用户确认设置页显示且点击后返回保存成功。local.2 仅修正保存提示，不改补救逻辑；安装后已确认新版提示正确显示。0.2.0 不再修改运行逻辑。旧版和 rc.1 的证据均不能作为 rc.2/rc.3 宿主实机验收。

2026-11-13，经授权在同一 Windows rc.1 环境安装 **0.3.0-local.1**，安装管理器返回 applied/installed/enabled，5 个生产文件与源码相同，原有配置保留。故意传入空字符串模型三字段，真实 subagent 成功返回 `ARG_GUARD_030_SMOKE_OK`。用户确认「更多 → 设置」中的新设置页可见。

随后用户在页面关闭 `allowSubagentFork`，配置保留为 false。使用正常任务、工作目录和描述（无模型字段）发起真实 `subagent_fork`，返回：

```text
Error: subagent_fork is disabled in Subagent Arg Guard settings; no subagent was created by this call
```

拒绝发生在已审计的原生 tools.guard/dispatch 创建前路径，工具未返回子代理 ID。独立的普通 subagent 对照调用仍成功并返回 `SUBAGENT_STILL_ENABLED_OK`（该对照同时传入空模型三字段，沿用原参数补救）。测试没有重新打开 fork 开关。此证据只覆盖用户从页面关闭 fork 的保存与即时生效，不代替完整开关/重启持久化矩阵。正式版 0.3.0 只调整版本和文档，未重新替换本机开发包。

## 尚未验证

2026-11-14，经用户升级到 DSH 0.2.2-rc.3 并安装 **0.3.1-local.1** 后，执行一次不使用工具、不读写文件的最小真实 `subagent` 调用，调用返回 `RC3_LIVE_SMOKE_OK`。这确认当前 rc.3 宿主能够加载本地插件入口、完成版本选择并走过一次参数补救链路；没有据此宣称完整模型 API、fork、Native/PTC、设置持久化或重启矩阵已经通过。
- rc.3 的完整宿主启动链、Config/GUI 表单解析、真实模型 API/完整真实子代理行为与第三方路由插件组合尚未验证；本次只完成最小真实冒烟。
- rc.2 的完整宿主启动、真实模型 API/真实子代理与第三方路由插件组合仍未验证。
- 新版本全部错误路径、fork、取消竞争的真实 API 全矩阵；上述已有离线隔离覆盖。
- Windows 以外宿主、rc.1/rc.2/rc.3 之外的 DSH 版本/执行器/未知同类修复插件组合。
- 第三方在子代理已创建后抛出与原生前置参数错误完全相同的 plain Error；结果缺阶段来源，仍保留原有信任边界。

本轮已在 rc.3 宿主完成一次最小真实调用，但不把该结果外推为完整实机兼容性承诺；Schemastery 3.18.4 与 rc.3 `dsh-tool-subagent` 声明的 `~3.19.0` 组合也尚未通过完整宿主 Config 解析验证。
