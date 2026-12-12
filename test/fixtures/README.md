# 测试夹具来源与许可

这些文件仅用于离线隔离集成测试，不进入生产 npm tarball；不是本插件运行依赖。

## DSH 0.2.2-rc.1

以下源码从本次运行安装的官方 DSH app.asar 中逐字节复制，未修改：

| 本地夹具 | 发行包中的路径 |
| --- | --- |
| [tools.js](tools.js) | @deepseek-ai/dsh-tools/lib/index.js |
| [pipeline.js](pipeline.js) | @deepseek-ai/dsh-tools/lib/pipeline.js |
| [shared-DTdn5dXO.js](shared-DTdn5dXO.js) | @deepseek-ai/dsh-tools/lib/shared-DTdn5dXO.js |
| [subagent.js](subagent.js) | @deepseek-ai/dsh-tool-subagent/lib/index.js |
| [native.js](native.js) | @deepseek-ai/dsh-tool-executor-native/lib/index.js |
| [ptc.js](ptc.js) | @deepseek-ai/dsh-tool-executor-ptc/lib/index.js |

Copyright (c) 2026 DeepSeek。MIT 许可原文见 [LICENSE.DSH](LICENSE.DSH)，从同一 ASAR 的 dsh-tool-subagent/LICENSE 提取。

## dsh-subagent-default-model 2.2.0

[default-model.js](default-model.js) 从已安装插件的 lib/index.js 逐字节复制，未修改。项目：https://github.com/dingminhua/dsh-subagent-default-model 。

Copyright (c) 2026 LaoDing。MIT 许可原文见 [LICENSE.default-model](LICENSE.default-model)。

## DSH 0.2.2-rc.2

[rc2/provenance.json](rc2/provenance.json) 记录官方 npm 包版本、下载地址与 registry integrity。本次下载先验证 tarball SHA-512，再逐字节复制六个发行文件至 [rc2/](rc2/)；未运行安装脚本、未升级宿主。包含 tools、pipeline、shared validator、subagent、Native 与 PTC 的编译发行代码。

原始 SHA-256 见 [rc2/sha256.json](rc2/sha256.json)。版权仍为 Copyright (c) 2026 DeepSeek，原包 MIT 许可与 [LICENSE.DSH](LICENSE.DSH) 一致。rc.2 没有复制默认模型插件夹具，不能据此认定默认模型插件 2.2.0 兼容 rc.2。

## DSH 0.2.2-rc.3

[rc3/provenance.json](rc3/provenance.json) records the official npm package versions, URLs and registry integrity. Tarball SHA-512 was verified against registry metadata before six compiled distribution files were copied byte-for-byte into [rc3/](rc3/); no install scripts were run and the host was not upgraded. The six selected files are byte-identical to the corresponding rc.2 files, but the separate rc.3 copies ensure the tests load the official rc.3 package artifacts directly.

Original SHA-256 values are recorded in [rc3/sha256.json](rc3/sha256.json). Copyright remains Copyright (c) 2026 DeepSeek; the MIT notice is identical to [LICENSE.DSH](LICENSE.DSH). No default-model plugin fixture was copied, so this does not assert that plugin's compatibility with rc.3.

## DSH 0.2.3-alpha.1 / alpha.2

[alpha2/provenance.json](alpha2/provenance.json) records the official npm tarball URLs and SHA-512 integrity for nine DSH packages from each alpha build, plus the two Schemastery runtime versions used by the Host and plugin. [audit-official-v023.mjs](../audit-official-v023.mjs) verifies both builds, confirms the guard-facing JavaScript artifacts are byte-identical across alpha.1 and alpha.2 (app-boot is checked for the public version API), and checks the shared tool-pipeline/executor contracts. The seven selected alpha.2 runtime files in [alpha2/](alpha2/) are copied byte-for-byte after registry integrity validation; [alpha2/sha256.json](alpha2/sha256.json) pins their local hashes.

Offline tests run the selected official tool/pipeline/PTC JavaScript in a VM with mocked Host services. They validate the plugin adapter and error-code branches, but do **not** launch a DSH 0.2.3 alpha installation, full Desktop host, or real model API. No alpha device test is planned. DSH 0.2.3-alpha.1 and later require Node.js 24.22.3+ or 26.13.1+ at the host level.

## DSH 0.2.3-alpha.3 / alpha.4

[alpha3/provenance.json](alpha3/provenance.json) and [alpha4/provenance.json](alpha4/provenance.json) record the official npm tarball URLs and SHA-512 integrity for all ten `@deepseek-ai` packages of each alpha build plus the Host Schemastery runtime versions referenced by their dependency ranges (`~3.20.0-alpha.2` / `~3.20.0-alpha.3`). [audit-official-alpha34.mjs](../audit-official-alpha34.mjs) fetches the official tarballs, verifies each against the registry integrity, cross-checks the `dist/audit-alpha34` extraction byte-for-byte when present, pins the alpha.3 vs alpha.4 artifact identity matrix, and audits the tool registry/pipeline/Native/PTC/subagent, app-boot and client UI contracts statically. Run it without arguments to re-verify; `--write-fixtures` regenerates the two fixture directories.

The six selected runtime files per version are copied byte-for-byte after registry integrity validation: [alpha3/](alpha3/) and [alpha4/](alpha4/) each hold `tools.js` (dsh-tools `lib/index.js`), `pipeline.js` (dsh-tools `lib/pipeline.js`, a re-export stub), the version's `shared-*.js` chunk (`shared-B6s8-yfD.js` / `shared-DzeEFgIh.js`), `subagent.js` (dsh-tool-subagent), `native.js` (dsh-tool-registry-native shim) and `ptc.js` (dsh-tool-registry-ptc; its former `_chunks/ptc-calls-*.js` is inlined since alpha.3). Local SHA-256 values: [alpha3/sha256.json](alpha3/sha256.json), [alpha4/sha256.json](alpha4/sha256.json). Verified with `node test/verify-fixtures.mjs`.

The builds are not byte-identical to each other: 115 of 154 captured `lib` artifacts match across alpha.3/.4 while 39 differ and the shared chunk is renamed with content changes. Notable contract differences: alpha.4 adds `ToolsService.selectBaseRoot` plus an environments overlay (alpha.3 only has `selectRoot`), alpha.4 PTC mounts with `environment: "bound"` and adds `derivesFrom`/`offersBinding` origin derivation, and alpha.4's pipeline stub drops the `toolErrorMessage` export. The subagent route-discovery hint in both builds reads `Call \`list_subagent_models\`, if available, to see the routes you may select.` — the alpha.1/.2 wording without `, if available` remains pinned in [alpha2/subagent.js](alpha2/subagent.js). Copyright remains Copyright (c) 2026 DeepSeek; the MIT notice is identical to [LICENSE.DSH](LICENSE.DSH). No default-model plugin fixture was copied for these builds.

## DSH 0.3.0-rc.1

[rc30/provenance.json](rc30/provenance.json) records the official npm tarball URLs and SHA-512 integrity for all ten `@deepseek-ai` packages of the rc.1 `next` build plus the Host Schemastery runtime versions referenced by their dependency ranges: rc.1 widens the alpha.4 range `~3.20.0-alpha.3` to `~3.20.0`, which resolves to stable `3.20.0` — whose ESM `lib/index.mjs` is byte-identical to the previously observed 3.20.0-alpha.2 and 3.20.0-alpha.3 entries (all three are pinned in provenance). [audit-official-v030.mjs](../audit-official-v030.mjs) fetches the official tarballs, verifies each against the registry integrity EVERY run (cache under the git-ignored `dist/audit-v030/tarballs/`), cross-checks the `dist/audit-v030` extraction byte-for-byte when present (auto-skipped on fresh checkouts), pins the rc.1 vs alpha.4 artifact identity matrix, and audits the tool registry/pipeline/Native/PTC/subagent, app-boot and client UI contracts statically — including the shipping-JS `ToolExecutionInput` exec fields (`exec.rootCallId`, `exec.callId`, `exec.schema`, `exec.toolStep`, `exec.parent`, `exec.token`) that the repair adapter matches on. Run it without arguments to re-verify; `--write-fixtures` regenerates the fixture directory. Verified with `node test/verify-fixtures.mjs`.

The six selected runtime files in [rc30/](rc30/) are copied byte-for-byte after registry integrity validation: `tools.js` (dsh-tools `lib/index.js`), `pipeline.js` (dsh-tools `lib/pipeline.js`, a re-export stub exporting exactly AgentToolRegistry, DEFAULT_MAX_PARALLEL_TOOL_CALLS, NativeToolRegistry, ToolEntries, ToolExecutionPipeline, ToolStep and executeToolBatch — `toolErrorMessage` remains absent), the renamed shared chunk `shared-DQyaYz78.js` (dsh-tools `lib/shared-DQyaYz78.js`, was `shared-DzeEFgIh.js` in alpha.4), `subagent.js` (dsh-tool-subagent), `native.js` (dsh-tool-registry-native shim) and `ptc.js` (dsh-tool-registry-ptc). Local SHA-256 values: [rc30/sha256.json](rc30/sha256.json).

The tool **environment concept is renamed to host** throughout the shipping JavaScript and `lib/types/contracts.d.ts`: `ToolExecutionInput.host?: ToolHostTarget` (undefined = local host) replaces `environment`, `ToolCallParent { token, host }` replaces `{ token, environment }`, nested parent construction is `parent: { token: exec.token, host: exec.host }` with `toolStep: exec.toolStep` preserved, `ToolDefinition.host?: ToolHostMode` (`'bound' | 'explicit' | 'independent'`) replaces `ToolDefinition.environment`, `resolveHost?` replaces `resolveEnvironment?`, and the typed errors/codes become `HostUnsupportedError`/`HostUnavailableError` with `HOST_UNSUPPORTED`/`HOST_UNAVAILABLE`. No `environment` term remains in the rc.1 tools service or shared chunk.

The builds are not byte-identical to alpha.4: 112 of 154 captured artifacts match while 42 differ (all 10 `package.json` version bumps; dsh-tools `lib/index.js` + `pipeline.js` + renamed chunk + 5 d.ts; dsh-tool-subagent `lib/index.js`; dsh-tool-registry-ptc `lib/index.js` + 4 types files; dsh-subagent-fork-in-process `lib/index.js` + its d.ts; and 12 dsh-subagent files). Byte-identical across alpha.4/rc.1 despite the rename: the dsh-error runtime, the whole dsh-app-boot runtime (`lib/index.js` incl. `getDshRuntimeVersion`, `lib/worker/profile-resolution-bootstrap.js`, all `lib/types/*.d.ts`), the dsh-tool-registry-native shim and its d.ts, the entire dsh-client-ui-settings and dsh-client-ui-slots runtimes, and dsh-tool-subagent `lib/model-selection-settings.js`. Beyond the rename, rc.1 makes three behavioral deltas the audit pins: dsh-tool-subagent replaces the `subagentProvider.prepareContinuable !== void 0` capability check with `subagentProvider.continuable === true` (the fork-in-process provider now declares `continuable = true` instead of `prepareContinuable`), dsh-tool-registry-ptc reworks its binding dispatch with a signal-abort `runBinding` wrapper, and dsh-subagent reworks local forking/continuation (`startLocal`/`startLocalNamed` with `forkAsOf`, child session meta and seeded events, catalog projection with session-persistence state fields). The alpha.3/.4-era subagent route-discovery hint wording and the pairing ToolArgsError texts are unchanged in rc.1.

Copyright remains Copyright (c) 2026 DeepSeek; the MIT notice is identical to [LICENSE.DSH](LICENSE.DSH). No default-model plugin fixture was copied, so this does not assert that plugin's compatibility with rc.1. Boundaries: the audit reads release artifacts as data only and never imports or executes them; offline tests run selected artifacts in a VM with mocked host services, never on a real DSH 0.3.0-rc.1 installation; and the audit script must run clean on a fresh CI checkout.

## 完整性

[sha256.json](sha256.json) 记录所有源码夹具的原始 SHA-256。从项目根目录运行 `node test/verify-fixtures.mjs` 验证。

测试加载器在 VM 模块的外部依赖连接处提供隔离服务替身；不会改写夹具源码。夹具来源、版本及许可证不构成对完整真实进程或其他版本兼容性的保证。
