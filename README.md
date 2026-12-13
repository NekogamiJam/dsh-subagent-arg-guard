# dsh-subagent-arg-guard

> **[English documentation](README.en-US.md)**

独立的 DSH 子代理参数补救插件。

当原生 `subagent` / `subagent_fork` 因特定的选模参数错误而失败时，删除 `provider`、`model`、`reasoning_effort` 后重试一次，让调用恢复原本的默认行为。无需安装默认模型插件，也不会接管模型池、修改合法显式选择或放宽权限。

> [!IMPORTANT]
> **维护状态：暂时停止维护**（自 2026-12-13 起）
>
> 本插件暂停维护：不再适配新的 DSH 版本，缺陷修复与版本审计没有排期。已发布的 [v0.3.8](https://github.com/NekogamiJam/dsh-subagent-arg-guard/releases/tag/v0.3.8) 继续可用，已安装实例不受影响。
>
> - 运行时白名单为精确版本（DSH 0.2.2-rc.1–rc.5、0.2.3-alpha.1–alpha.4、0.3.0-rc.1）；宿主升级到未审计版本时插件自动停用（fail-closed），不影响 DSH 其余功能。
> - 暂停原因：DSH 0.3.0-rc.1 原版选模行为与 Arg Guard 的差异已缩小到下表范围，继续维护的收益有限。

### 子代理选模：DSH 0.3.0-rc.1 原版 vs. Arg Guard 0.3.8

| 情况 | DSH 原版 | 装了 Arg Guard |
| --- | --- | --- |
| 没传选模参数，或传空字符串 | 空字符串视为没填，直接走原生默认路由。 | 基本一样，不需要补救。 |
| 显式传入合法的 provider + model | 使用指定路由，并校验是否允许。 | 不改参数，也不改选模规则。 |
| 只填 provider 或 model，或只填 reasoning_effort | 报参数错误，让调用方修正。 | 命中补救条件时，删除三个选模字段，再按原生默认路由重试一次。 |
| 指定了不允许的路由 | 拒绝该路由。 | 启用对应补救时，可改走原生默认路由；不会放行被拒绝的路由。 |
| 模型 API 超时、限流，或任务参数填错 | 按各自的原生错误处理。 | 不负责模型故障转移，也不修提示词、工作目录或代理名。 |
| 分别禁用两种子代理工具 | 选模开关控制的是能选什么模型，不是能否调用工具。 | 可分别阻止 `subagent` 和 `subagent_fork` 的新调用，不取消已创建的子代理。 |

### 验证范围

**0.3.2** 版本新增对 DSH **0.2.2-rc.4 和 rc.5** 的精确运行时支持。DSH 的 `latest` 从 rc.3 直接升到 rc.5，**rc.4 仅做静态兼容核验，不计划在 rc.4 宿主实机测试**。两个目标版本的相关官方 npm 构建文件与 rc.3 逐字节一致；离线测试复用这些夹具验证插件新增的版本分支。在 Windows Desktop rc.5 启用插件 0.3.2 后，原生 `subagent` 的空选模字段调用与未获准显式路由调用均回退到默认路径并完成；非法代理名仍返回原生错误。这是有限的实机冒烟，不代表完整的 Native/PTC、fork 补救、设置或重启验证。

早期 rc.3 实机验证只完成一次最小真实 `subagent` 调用并返回 `RC3_LIVE_SMOKE_OK`；这不代表完整 Native/PTC、fork、重启持久化或真实模型 API 矩阵。运行时按精确 DSH 版本选择适配器，未知版本 fail-closed。

**0.3.8**保留 DSH **0.2.2-rc.1 至 rc.5** 的执行器适配与 **0.2.3-alpha.1 至 alpha.4** 的根注册表适配，并为 **0.3.0-rc.1** 增加按 `host` 术语分支的根注册表适配。以上版本的验证范围为官方 npm 产物审计与替身环境中的回归。运行时对未核验的 DSH 版本停用。详见 [测试报告](TESTING.zh-CN.md)。

运行时使用宿主公开版本 API 精确分支，未知版本/检测失败时插件停用。在「更多 → 设置 → 子代理工具与参数补救」提供六项开关：允许调用 `subagent`、允许调用 `subagent_fork`，以及原有四项补救设置。两种工具可以独立禁用，**关闭参数补救不影响工具禁用规则**。配置沿用原 entry ID，不迁移或丢弃旧配置；原插件配置行的自定义页面已移除。勾选后自动保存，后续调用读取新设置，无需刷新或重启。设置 schema 使用 Schemastery 轻量依赖，宿主 app-boot、客户端 slots/settings 仅声明 optional peers。

工具开关在原生 prepare 和 dispatch 入口拒绝新调用，**不取消已开始的调用或已创建的子代理**；工具可能仍出现在模型已收到的列表中。只控制这两个名称，不拦截其他插件直接调用子代理服务的入口。禁用整个插件后，这些工具限制也随之解除；它不是全局子代理安全沙箱。

## 文档与下载

- [英文说明 / English documentation](README.en-US.md)：英文版使用说明。
- [测试与验证报告](TESTING.zh-CN.md)：离线回归和官方产物核验、rc.3 宿主最小真实冒烟、rc.1 原生 Config/版本只读探针与明确的未验证项；另保留旧版真实冒烟历史。
- [GitHub Releases](https://github.com/NekogamiJam/dsh-subagent-arg-guard/releases)：安装包与 SHA-256 校验文件。
- [npm](https://www.npmjs.com/package/dsh-subagent-arg-guard)：与同版本 GitHub Release 使用同一安装包。

## 版本与依赖

适用于 DSH 0.2.2-rc.1 至 rc.5、0.2.3-alpha.1 至 alpha.4 和 0.3.0-rc.1。

## 快速安装

下列链接和命令安装固定版本 **v0.3.8**。

**支持 npm 和 GitHub Release 两种来源。** npm 包的 `repository.url` 指向本仓库，供 DSH 插件市场自动关联。可通过插件市场安装，或执行 `dsh plugin --profile desktop add dsh-subagent-arg-guard@0.3.8`；下方也保留 GitHub `.tgz` 安装方法。

- 运行时支持 **DSH 0.2.2-rc.1 至 rc.5**、**0.2.3-alpha.1 至 alpha.4** 和 **0.3.0-rc.1**。Alpha 与 0.3.0-rc.1 适配经过官方产物审计和隔离回归。
- [v0.3.8 安装包直链](https://github.com/NekogamiJam/dsh-subagent-arg-guard/releases/download/v0.3.8/dsh-subagent-arg-guard-0.3.8.tgz)
- [同版本 SHA-256 校验文件](https://github.com/NekogamiJam/dsh-subagent-arg-guard/releases/download/v0.3.8/SHA256SUMS.txt)

### 方法一：在 DSH 对话中让模型安装（推荐）

把下面这段话复制到**你要使用插件的 DSH profile 中的会话**：

```text
请使用 DSH 的 plugin_manager 工具安装并启用 dsh-subagent-arg-guard。
先 list_bundles 检查当前安装状态，再通过 install_bundle 安装：
target: https://github.com/NekogamiJam/dsh-subagent-arg-guard/releases/download/v0.3.8/dsh-subagent-arg-guard-0.3.8.tgz
enabled: true

请先确认宿主为 DSH 0.2.2-rc.1 至 rc.5、0.2.3-alpha.1 至 alpha.4，或 0.3.0-rc.1。0.2.3 alpha 与 0.3.0-rc.1 的验证范围为官方产物审计与隔离回归。

若选择 GitHub Release 来源，请直接使用以上地址；
不额外安装默认模型插件，不修改 ASAR，不批准额外的安装脚本。
沿用当前 registry 配置；可选参数不用时请省略，不要填写空字符串。
完成后再次 list_bundles，确认版本为 0.3.8、installed 和 enabled 都为 true，
并报告 application 状态；如果需要重启，请明确告诉我，不要把未生效说成成功。
```

这是对**当前 profile** 的持久改动，会影响该 profile 的其他会话。按 DSH 提示批准安装；不要为了安装而无条件关闭所有安全保护。`application: applied` 表示已应用；若是 `restart-required`，按返回的 `nextStep` 重启后再核对。没有 `plugin_manager` 工具时，使用下面的命令行方法，不要让模型虚构安装成功。

### 方法二：直接用 DSH 命令行安装 GitHub URL

以下以桌面版常用的 `desktop` profile 为例。若你使用别的 profile，把命令中的 `desktop` 改成当前使用的名称；不要随意填一个新名字，否则 CLI 可能初始化另一个 profile。

先完全退出使用该 profile 的 DSH（桌面版包括托盘），在终端执行：

```sh
dsh plugin --profile desktop add "https://github.com/NekogamiJam/dsh-subagent-arg-guard/releases/download/v0.3.8/dsh-subagent-arg-guard-0.3.8.tgz"
```

安装命令成功后重新打开 DSH，并用 `plugin_manager` 的 `list_bundles` 或插件管理页核对安装与启用状态。DSH 会通过自己的 profile 包管理流程识别 bundle；不要在普通工作区中用 `npm install dsh-subagent-arg-guard` 代替。

如果 Windows 标准安装的 `dsh` 没有加入 PATH，可在 PowerShell 使用启动器路径：

```powershell
& "$env:LOCALAPPDATA\Programs\DeepSeek Harness\resources\runtime\cli\bin\dsh.cmd" plugin --profile desktop add "https://github.com/NekogamiJam/dsh-subagent-arg-guard/releases/download/v0.3.8/dsh-subagent-arg-guard-0.3.8.tgz"
```

该路径只适用于 Windows 标准安装位置；自定义安装或其他系统请使用各自实际的 `dsh` 启动器。

### 方法三：浏览器下载后，作为本地包安装

如果模型或安装入口不能处理远程 URL，先从上述 Release 下载 `.tgz` 和 `SHA256SUMS.txt`。在下载目录中核对包的 SHA-256，例如 PowerShell：

```powershell
Get-FileHash .\dsh-subagent-arg-guard-0.3.8.tgz -Algorithm SHA256
```

输出应与 `SHA256SUMS.txt` 中的值一致。然后完全退出 DSH，在同一 PowerShell 中安装下载包：

```powershell
$package = (Resolve-Path ".\dsh-subagent-arg-guard-0.3.8.tgz").Path
dsh plugin --profile desktop add "$package"
```

本地路径需要绝对路径，上面的 `Resolve-Path` 会完成转换；`dsh` 不在 PATH 时换用前述 Windows 启动器。完成后重新打开 DSH 并核对启用状态。

### 关闭或卸载

可在当前 profile 让模型先 `list_bundles`，再用 `set_bundle` 把目标 `dsh-subagent-arg-guard` 的 `enabled` 设为 `false`，或用 `remove_bundle` 卸载；若返回需要停止/重启，请按 `nextStep` 操作。

命令行卸载同样应先完全退出使用该 profile 的 DSH，再执行并重新打开：

```sh
dsh plugin --profile desktop remove dsh-subagent-arg-guard
```

**安装范围说明：**从 GitHub 下载插件包时，安装器仍可能按现有 registry 配置获取依赖。npm 与 GitHub 使用相同版本的安装包，不需要安装两份。

## 从源码验证

不需要安装依赖，也不需要联网或真实模型凭据：

```sh
node test/verify-fixtures.mjs
node --experimental-vm-modules test/all.test.mjs
npm run check
```

## 许可

本插件采用 [MIT 许可证](LICENSE)。测试夹具不进入生产安装包，其公开来源与第三方许可证见 [夹具说明](test/fixtures/README.md)。
