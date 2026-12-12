import assert from 'node:assert/strict';
import { loadCore } from './core-loader.mjs';
import { loadEntry } from './entry-loader.mjs';
import { MODEL_FIELDS } from '../lib/guard.js';

// Offline host for the audited official 0.2.3-alpha.3/alpha.4 tool artifacts
// (test/fixtures/alpha3|4, byte-pinned by the audit). Real ToolsService batches
// through ToolsService.prototype.execute, real ToolStep declarations, real
// subagent tool definitions over mocked Subagents/LLM services, and a real
// PtcToolRegistry run_code transport with its nested-call scheduler on a mocked
// TypeScript runtime. The unchanged production entry is loaded through
// test/entry-loader.mjs. This is a fixture harness, not a real DSH alpha host;
// no installation is touched and no DSH is installed.

export async function createHarness(version) {
  const core = await loadCore(version);
  const alpha4 = version === '0.2.3-alpha.4';
  const rc1 = version === '0.3.0-rc.1';
  const base = { description: 'Check delegated task', prompt: 'Keep exact task\nwith unicode 中文.', name: 'alpha34-child' };
  const routeArgs = { ...base, provider: 'unlisted', model: 'not-real' };

  function runEffect(callback, args) {
    const result = callback(...args);
    const disposers = [];
    if (result && typeof result.next === 'function' && typeof result[Symbol.iterator] === 'function') {
      for (let step = result.next(); !step.done; step = result.next()) if (typeof step.value === 'function') disposers.unshift(step.value);
    } else if (typeof result === 'function') disposers.push(result);
    return () => { for (const dispose of disposers) dispose(); };
  }

  // Program-callable stand-in for the PTC runtime: `resolve` fixes an open call
  // budget, `run` evaluates the declared function body with the real registry
  // bindings, so nested calls go through the official scheduler and pipeline.
  function mockRuntime() {
    const AsyncFunction = Object.getPrototypeOf(async () => {}).constructor;
    const runtime = {
      language: 'typescript',
      programFormat: 'function-body',
      retainsState: false,
      specs: [],
      resolve(spec) { runtime.specs.push(spec); return { ...spec, timeoutMs: null }; },
      async run(spec) {
        const failure = error => ({ output: [], error: { kind: 'error', message: error?.message ?? String(error) } });
        try {
          const value = await new AsyncFunction('tools', spec.program)(spec.bindings[0].functions);
          return { output: [{ type: 'text', text: typeof value === 'string' ? value : JSON.stringify(value) }] };
        } catch (thrown) { return failure(thrown); }
      },
      async release() {}
    };
    return runtime;
  }

  const ptcInvoke = toolArgs => ({ code: `return await tools.subagent(${JSON.stringify(toolArgs)});`, description: 'run a program' });

  async function environment(options = {}) {
    const handlers = new Map();
    const stats = { pre: [], post: [], results: [], repairs: [], starts: [], logs: [], warns: [], infos: [], preflight: [], changes: 0 };
    const controller = new AbortController();
    const parent = {
      id: 'parent-1',
      options: { provider: 'parent-provider', model: 'parent-model', reasoningEffort: 'high' },
      ctx: undefined,
      session: { append(type, data) { stats.logs.push({ type, data }); return { seq: stats.logs.length }; } }
    };
    const providers = {
      spawn: { name: 'spawn', inheritsParentContext: false, capabilities: { agentOptions: true, depthLimit: true } }
    };
    const policy = options.policy === null ? undefined : (options.policy ?? [{ provider: 'allowed', model: 'valid' }]);
    if (options.fork) providers['spawn-fork'] = { name: 'spawn-fork', inheritsParentContext: true, capabilities: { agentOptions: true, depthLimit: true } };
    const config = { allowSubagent: true, allowSubagentFork: true, enabled: true, repairDisallowedRoutes: true, repairForks: true, logRepairs: true, ...(options.entryConfig ?? {}) };
    const services = {
      subagentModelSelection: policy === undefined ? undefined : { allowedRoutes: () => policy, defaultRoute: () => ({ provider: 'allowed', model: 'valid' }) },
      llm: { async resolveCallConfig(route, signal) { stats.preflight.push(route); signal.throwIfAborted(); if (options.preflightError) throw options.preflightError; } },
      workingDirectory: { async ensure() { return '/w'; } },
      ...(options.services ?? {})
    };
    const ctx = {
      logger: {
        info(message) {
          stats.infos.push(message);
          // The production entry reports repair attempts only through the logger;
          // decode its documented line format back into events for assertions.
          const decoded = /^\[subagent-arg-guard\] (attempt|settled): (\S+) \((.+)\); (.+?)(?:; removed=(\S+))?$/.exec(message);
          if (decoded) stats.repairs.push(decoded[1] === 'attempt'
            ? { phase: 'attempt', tool: decoded[2], callId: decoded[3], reason: decoded[4], fields: decoded[5] === undefined ? [] : decoded[5].split(',') }
            : { phase: 'settled', tool: decoded[2], callId: decoded[3], reason: decoded[4], isError: decoded[5] === 'true' });
        },
        warn(message) { stats.warns.push(message); }
      },
      emit(name) { if (name === 'tools/change') stats.changes++; },
      on(name, fn) { const array = handlers.get(name) ?? []; array.push(fn); handlers.set(name, array); return () => { const at = array.indexOf(fn); if (at >= 0) array.splice(at, 1); }; },
      effect(callback, ...args) { return runEffect(callback, args); },
      get(name) { if (options.services && Object.hasOwn(options.services, name)) return options.services[name]; return services[name]; },
      waterfall(_target, name, ...args) {
        const terminal = args.pop();
        let index = 0;
        const next = () => index < (handlers.get(name)?.length ?? 0) ? handlers.get(name)[index++](...args, next) : terminal();
        return next();
      },
      events: { dispatch(_kind, parts) { return handlers.get(parts[1]) ?? []; } },
      systemPrompt: { tools() {}, section() { return () => {}; }, context() {}, getSectionOrder() { return 0; }, getContextOrder() { return 0; } },
      tools: undefined,
      subagents: {
        getProvider(name) { return providers[name]; },
        resolveMaxDepth() { return undefined; },
        maxActiveSubagents: 8,
        async startActivation(spec) {
          stats.starts.push(spec);
          if (options.startError) throw options.startError;
          if (options.onStart) await options.onStart(spec, controller, e);
          return { name: spec.name ?? 'agent-1' };
        }
      }
    };
    parent.ctx = ctx;
    const tools = new core.tools.ToolsService(ctx);
    ctx.tools = tools;
    const disposers = [];
    const e = {
      ctx, stats, parent, controller, version, core, config,
      runtime: undefined, ptcRegistry: undefined,
      disposeRoot() { for (const dispose of disposers.splice(0)) dispose(); },
      // Separate one invoke's outcome counters from a previous invoke in the same host.
      resetStats() { for (const key of Object.keys(stats)) if (Array.isArray(stats[key])) stats[key] = []; },
      async invoke(args, extra = {}) {
        const agent = extra.agent === undefined ? parent : extra.agent;
        const toolStep = extra.captureStep === false ? undefined : core.pipeline.ToolStep.capture(tools, agent);
        return await tools.execute({
          calls: [{ id: extra.callId ?? 'call-1', name: extra.name ?? 'subagent', arguments: JSON.stringify(args) }],
          agent,
          signal: extra.signal ?? controller.signal,
          ...(toolStep !== undefined ? { toolStep } : {}),
          ...(extra.log === null ? {} : { log: extra.log ?? { turn: 1, step: 1 } })
        });
      }
    };
    ctx.on('tools/pre-execute', async (exec, next) => { stats.pre.push(exec); return options.pre ? options.pre(exec, next, stats) : next(); });
    ctx.on('tools/post-execute', async (exec, result, next) => { stats.post.push({ exec, result }); return options.post ? options.post(exec, result, next) : next(); });
    ctx.on('tools/result', (exec, result) => stats.results.push({ exec, result }));
    if (options.ptc) {
      const runtime = mockRuntime();
      const registry = new core.ptc.PtcToolRegistry(ctx, {
        name: core.tools.RUN_CODE_NAME,
        config: { maxSubCallsPerMinute: 60, maxParallelSubCalls: 3 },
        runtime,
        ...(alpha4 && options.ptcEnvironment ? { environment: 'bound' } : {}),
        ...(rc1 && options.ptcHost ? { host: 'bound' } : {})
      });
      disposers.push(registry.mountRoot());
      e.runtime = runtime; e.ptcRegistry = registry;
    } else if (options.manualRoot) {
      disposers.push(tools.setRoot(new core.pipeline.NativeToolRegistry()));
    } else {
      core.native.apply(ctx);
    }
    await core.subagent.apply(ctx, {
      provider: 'spawn', toolName: 'subagent', modelSelection: options.modelSelection !== false,
      maxDepth: 'provider-managed', ...(options.nativeDefaults ? { agentOptions: options.nativeDefaults } : {}),
      ...(options.modelDiscovery ? { modelDiscovery: true } : {})
    });
    if (options.fork) await core.subagent.apply(ctx, { provider: 'spawn-fork', toolName: 'subagent_fork', modelSelection: options.modelSelection !== false, maxDepth: 'provider-managed' });
    if (options.dispatchHookEarly) ctx.on('tools/execute', (exec, next) => options.dispatchHookEarly(exec, next, e));
    const entry = await loadEntry({
      version: options.detectedVersion ?? version,
      fail: !!options.versionFailure,
      pipeline: core.pipeline.ToolExecutionPipeline,
      pipelineFailure: !!options.pipelineFailure
    });
    await entry.apply(ctx, config);
    if (options.dispatchHook) ctx.on('tools/execute', (exec, next) => options.dispatchHook(exec, next, e));
    return e;
  }

  function assertRetriedPair(original, repaired) {
    for (const field of MODEL_FIELDS) assert.equal(Object.hasOwn(repaired.arguments, field), false);
    assert.notEqual(original.token, repaired.token);
    assert.equal(repaired.agent, original.agent);
    assert.equal(repaired.parent, original.parent);
    assert.equal(repaired.toolStep, original.toolStep);
    assert.equal(repaired.schema, original.schema);
    assert.equal(repaired.callId, original.callId);
    assert.equal(repaired.rootCallId, original.rootCallId);
    assert.equal(repaired.signal, original.signal);
  }

  function assertRepairOutcome(e) {
    assert.equal(e.stats.starts.length, 1);
    assert.equal(e.stats.pre.length, 2);
    assert.equal(e.stats.post.length, 1);
    assert.equal(e.stats.results.length, 1);
    assert.equal(e.stats.repairs.filter(x => x.phase === 'attempt').length, 1);
    assertRetriedPair(e.stats.pre[0], e.stats.pre[1]);
    assert.equal(e.stats.post[0].exec, e.stats.pre[0]); // original request, corrected outcome
  }

  function assertRepair(e, batch, expected = 'alpha34-child') {
    const result = batch.results[0].result;
    assert.equal(result.isError, false, result.error?.message);
    assert.equal(result.value.name, expected);
    assertRepairOutcome(e);
    return result;
  }

  // A run_code result carries the child activation inside the program's returned
  // value, which the transport reports as program output logs. Counters include
  // the program call itself: prepare (program, nested original, nested retry),
  // then the nested call commits before the program completes.
  function assertProgramRepair(e, batch, expected = 'alpha34-child') {
    const result = batch.results[0].result;
    assert.equal(result.isError, false, result.error?.message);
    assert.deepEqual(result.value, { logs: [JSON.stringify({ kind: 'activation', name: expected })] });
    assert.equal(e.stats.starts.length, 1);
    assert.equal(e.stats.pre.length, 3);
    assert.equal(e.stats.post.length, 2);
    assert.equal(e.stats.results.length, 2);
    assert.equal(e.stats.repairs.filter(x => x.phase === 'attempt').length, 1);
    assertRetriedPair(e.stats.pre[1], e.stats.pre[2]);
    assert.equal(e.stats.post[1].exec, e.stats.pre[0]);
    return result;
  }

  return { core, alpha4, rc1, base, routeArgs, environment, assertRepair, assertProgramRepair, ptcInvoke, runEffect, mockRuntime };
}

// A probe pipeline that resolves like ToolsService.execute does, for tests that
// mint real executions without running a full batch.
export function probePipeline(core, e) {
  return new core.pipeline.ToolExecutionPipeline(e.ctx, {
    get(name, scope, declared) {
      const def = e.ctx.tools.get(name, scope);
      return def !== undefined && (declared?.declares(def) ?? true) ? def : undefined;
    },
    reject() { return undefined; }
  });
}
