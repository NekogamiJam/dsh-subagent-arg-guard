import z from '@deepseek-ai/schemastery';
import { SUPPORTED_VERSIONS, captureCurrentPipeline, createGuard, validateKnownArguments } from './guard.js';
import { detectRuntimeVersion, loadRegistryPipeline, readFlag } from './runtime.js';
import { createToolAccessPolicy } from './access.js';
import { createRegistryAdapter, usesRegistryRoots } from './registry.js';

export const name = 'subagent-arg-guard';
export const inject = ['tools'];
export const Config = z.object({
  allowSubagent: z.boolean().default(true).extra('volatile', true).description('允许 subagent 工具创建子代理（独立于参数补救）'),
  allowSubagentFork: z.boolean().default(true).extra('volatile', true).description('允许 subagent_fork 工具创建子代理（独立于参数补救）'),
  enabled: z.boolean().default(true).extra('volatile', true).description('启用选模参数补救'),
  repairDisallowedRoutes: z.boolean().default(true).extra('volatile', true).description('Session 不允许的显式路由改走原默认路径'),
  repairForks: z.boolean().default(true).extra('volatile', true).description('也补救 subagent_fork（不改变 fork 默认模型规则）'),
  logRepairs: z.boolean().default(true).extra('volatile', true).description('记录补救原因及字段名（不记录任务或模型值）')
}).default({});

export async function apply(ctx, config = {}) {
  const runtime = await detectRuntimeVersion();
  if (!runtime.supported) {
    ctx.logger.warn(`[subagent-arg-guard] inactive: ${runtime.reason}${runtime.version ? ` (${runtime.version})` : ''}; only ${SUPPORTED_VERSIONS.join(" / ")} are supported`);
    return;
  }
  const registryRoots = usesRegistryRoots(runtime.version);
  let adapter;
  if (registryRoots) {
    try { adapter = createRegistryAdapter(ctx, await loadRegistryPipeline(), runtime.version); }
    catch { ctx.logger.warn('[subagent-arg-guard] registry pipeline unavailable; model-argument repair inactive'); }
  }
  ctx.logger.info(`[subagent-arg-guard] runtime=${runtime.version}; access policy enabled`);
  const guard = createGuard({
    version: runtime.version,
    enabled: () => readFlag(config.enabled),
    repairForks: () => readFlag(config.repairForks),
    repairDisallowedRoutes: () => readFlag(config.repairDisallowedRoutes),
    validate: validateKnownArguments,
    pipelineFor: exec => registryRoots ? adapter?.capture(exec) : captureCurrentPipeline(ctx, exec, runtime.version),
    report: event => {
      if (!readFlag(config.logRepairs)) return;
      // Never log prompts, cwd, API keys, model values or complete arguments.
      const suffix = event.phase === 'attempt' ? `; removed=${event.fields.join(',')}` : `; isError=${event.isError}`;
      ctx.logger.info(`[subagent-arg-guard] ${event.phase}: ${event.tool} (${event.callId}); ${event.reason}${suffix}`);
    }
  });
  const access = createToolAccessPolicy({
    version: runtime.version,
    allowSubagent: () => readFlag(config.allowSubagent),
    allowSubagentFork: () => readFlag(config.allowSubagentFork)
  });
  ctx.tools.guard(access.guard);
  ctx.on('tools/execute', (exec, next) => access.execute(exec, () => {
    const run = () => guard(exec, next);
    return adapter && exec.name === 'run_code' ? adapter.observeProgram(exec, run) : run();
  }));
}
