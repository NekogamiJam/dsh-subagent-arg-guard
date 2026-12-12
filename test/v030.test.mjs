import test from 'node:test';
import assert from 'node:assert/strict';
import { createHarness, probePipeline } from './alpha34-harness.mjs';
import { recoveryReason, supportedTool, validateKnownArguments } from '../lib/guard.js';
import { createRegistryAdapter, usesRegistryRoots } from '../lib/registry.js';

// Offline regression for the registry-roots adapter (lib/registry.js) against the
// audited official 0.3.0-rc.1 artifacts (test/fixtures/rc30, byte-pinned by the
// audit). The harness in alpha34-harness.mjs runs real ToolsService batches, real
// ToolStep declarations, real subagent definitions over mocked Subagents/LLM
// services, and a real PtcToolRegistry run_code transport with its nested-call
// scheduler on a mocked TypeScript runtime; every repair flows through the
// unchanged production entry loaded by test/entry-loader.mjs.
//
// rc.1 renames the 0.2.3 environment concept to host: delegation definitions
// carry `host: "independent"`, executions carry `exec.host` (undefined selects
// the local target), nested parent proofs are `{ token, host }`, and the
// projection overlay API is `tools.setHosts()`. No DSH installation is required.
const version = '0.3.0-rc.1';
const { core, base, routeArgs, environment, assertRepair, assertProgramRepair, ptcInvoke } = await createHarness(version);

// --- fixture shape and adapter selection ---

test(`${version}: registry-root API surface matches the audited release`, () => {
  assert.equal(typeof core.tools.ToolsService.prototype.selectBaseRoot, 'function');
  assert.equal(typeof core.tools.ToolsService.prototype.selectRoot, 'function');
  // rc.1 projects the base root through a host registry instead of alpha.4's environments overlay.
  assert.equal(typeof core.tools.ToolsService.prototype.setHosts, 'function');
  assert.equal(typeof core.tools.ToolsService.prototype.setEnvironments, 'undefined');
  assert.equal(core.tools.RUN_CODE_NAME, 'run_code');
  assert.equal(core.ptc.PtcToolRegistry.name, 'PtcToolRegistry');
  assert.equal(core.pipeline.NativeToolRegistry.name, 'NativeToolRegistry');
});

test(`${version}: registered delegation tools pass supportedTool and carry rc.1 host metadata`, async () => {
  const e = await environment({ fork: true });
  for (const name of ['subagent', 'subagent_fork']) {
    const def = e.ctx.tools.get(name, e.parent);
    assert.equal(supportedTool(def, version), true, name);
    assert.equal(Object.hasOwn(def.parameters.properties, 'cwd'), false);
    assert.equal(typeof def.output.presentationMeta, 'function');
    // rc.1 delegation targets declare themselves independent of any execution host.
    assert.equal(def.host, 'independent', name);
  }
});

test(`${version}: the route-discovery tool also declares host independence`, async () => {
  const e = await environment({ modelDiscovery: true });
  const def = e.ctx.tools.get('list_subagent_models', e.parent);
  assert.equal(def?.name, 'list_subagent_models');
  assert.equal(def.host, 'independent');
});

test(`${version}: executions of local calls carry no host target`, async () => {
  const e = await environment();
  const step = core.pipeline.ToolStep.capture(e.ctx.tools, e.parent);
  const exec = (await probePipeline(core, e).prepare({
    callId: 'rc-host', rootCallId: 'rc-host', name: 'subagent',
    arguments: { ...base }, agent: e.parent, signal: e.controller.signal, toolStep: step
  })).exec;
  // An `independent` definition resolves no host: `exec.host` is absent, which the
  // adapter reads as the local target, and there is no parent proof either.
  assert.equal(Object.hasOwn(exec, 'host'), false);
  assert.equal(exec.host, undefined);
  assert.equal(exec.parent, undefined);
  assert.equal(exec.definition.host, 'independent');
});

test(`${version}: usesRegistryRoots selects only the registry-root releases`, () => {
  assert.equal(usesRegistryRoots(version), true);
  assert.equal(usesRegistryRoots('0.2.3-alpha.3'), true);
  assert.equal(usesRegistryRoots('0.2.3-alpha.4'), true);
  assert.equal(usesRegistryRoots('0.2.2-rc.5'), false);
  assert.equal(usesRegistryRoots('0.2.3-alpha.2'), false);
  assert.equal(usesRegistryRoots('0.2.3-alpha.5'), false);
  assert.equal(usesRegistryRoots('0.3.0-beta.1'), false);
  assert.equal(usesRegistryRoots('0.3.0-rc.2'), false);
  assert.equal(usesRegistryRoots(undefined), false);
});

// --- ordinary native repair through the real ToolsService batch ---

test(`${version}: guard adapter recovers typed provider/model pairing errors once`, async () => {
  const e = await environment();
  const batch = await e.invoke({ ...base, provider: 'allowed' });
  assertRepair(e, batch);
  assert.equal(e.stats.repairs[0].reason, 'incomplete-provider-model-pair');
  assert.deepEqual(e.stats.logs.map(x => x.type), ['tool/call', 'tool/result']);
  assert.equal(e.stats.changes >= 1, true); // root selection was notified
});

test(`${version}: guard adapter recovers typed reasoning_effort pairing errors once`, async () => {
  const e = await environment();
  assertRepair(e, await e.invoke({ ...base, reasoning_effort: 'high' }));
  assert.equal(e.stats.repairs[0].reason, 'effort-requires-provider-model');
});

test(`${version}: rc.1 ToolArgsError with an invalid model-field type is repaired once`, async () => {
  const e = await environment();
  assertRepair(e, await e.invoke({ ...base, provider: 7 }));
  assert.equal(e.stats.repairs[0].reason, 'invalid-model-field-type');
});

for (const fork of [false, true]) test(`${version}: typed route rejection recovers through ${fork ? 'subagent_fork' : 'subagent'}`, async () => {
  const e = await environment({ fork });
  const batch = await e.invoke(routeArgs, { name: fork ? 'subagent_fork' : 'subagent' });
  assertRepair(e, batch);
  assert.equal(e.stats.repairs[0].reason, 'route-not-allowed');
});

test(`${version}: valid explicit parent route, effort, and child name are untouched`, async () => {
  const e = await environment();
  const batch = await e.invoke({ ...base, provider: 'allowed', model: 'valid', reasoning_effort: 'low' });
  const result = batch.results[0].result;
  assert.equal(result.isError, false, result.error?.message);
  assert.equal(e.stats.repairs.length, 0);
  assert.equal(e.stats.pre.length, 1);
  assert.equal(e.stats.starts.length, 1);
  assert.equal(e.stats.starts[0].name, 'alpha34-child');
  assert.deepEqual({ ...e.stats.starts[0].agentOptions }, { provider: 'allowed', model: 'valid', reasoningEffort: 'low' });
  assert.deepEqual(e.stats.preflight.map(route => ({ ...route })), [{ provider: 'allowed', model: 'valid', reasoningEffort: 'low' }]);
});

test(`${version}: blank model fields are omitted by the host and do not cause a repair`, async () => {
  const e = await environment();
  const batch = await e.invoke({ ...base, provider: '', model: '', reasoning_effort: '' });
  assert.equal(batch.results[0].result.isError, false);
  assert.equal(e.stats.starts.length, 1);
  assert.equal(e.stats.pre.length, 1);
  assert.equal(e.stats.repairs.length, 0);
});

test(`${version}: configured tool agentOptions fill the repaired child once`, async () => {
  const defaults = { provider: 'pool-provider', model: 'pool-model', reasoningEffort: 'medium' };
  const e = await environment({ nativeDefaults: defaults });
  assertRepair(e, await e.invoke({ ...base, reasoning_effort: 'high' }));
  assert.deepEqual({ ...e.stats.starts[0].agentOptions }, defaults);
});

test(`${version}: unrelated validation failures and mismatched typed errors remain failures`, async () => {
  const e = await environment();
  const batch = await e.invoke({ ...base, prompt: 7, provider: 'allowed' });
  assert.equal(batch.results[0].result.isError, true);
  assert.equal(e.stats.repairs.length, 0);
  assert.equal(e.stats.starts.length, 0);
});

test(`${version}: disabled model-selection schema rejects injected route fields narrowly`, async () => {
  const e = await environment({ modelSelection: false });
  assert.equal(Object.hasOwn(e.ctx.tools.get('subagent', e.parent).parameters.properties, 'provider'), false);
  assertRepair(e, await e.invoke({ ...base, provider: 'allowed', model: 'valid' }));
  assert.equal(e.stats.repairs[0].reason, 'model-selection-disabled');
});

test(`${version}: optional route-discovery hints stay narrowly matched`, async () => {
  const e = await environment();
  const def = e.ctx.tools.get('subagent', e.parent);
  const hint = ' Call `list_subagent_models`, if available, to see the routes you may select.';
  const stale = ' Call `list_subagent_models` to see the routes you may select.'; // alpha.1/alpha.2 wording
  for (const [suffix, note] of [
    [hint, ''],
    [hint, '; while subagent model selection is disabled, explicit selection is limited to the parent route'],
    [stale, ''] // must NOT match: rc.1 strips only its own exact hint suffix
  ]) {
    const result = {
      isError: true,
      error: {
        message: `child LLM route "unlisted/not-real" is not allowed by the current subagent model selection setting${note}.${suffix}`,
        info: { name: 'SubagentError', code: 'MODEL_ROUTE_NOT_ALLOWED' }
      }
    };
    assert.equal(recoveryReason(result, routeArgs, def, validateKnownArguments, version), suffix === hint ? 'route-not-allowed' : undefined, suffix === hint ? note : 'stale wording');
  }
  const mismatched = {
    isError: true,
    error: {
      message: `child LLM route "other/model" is not allowed by the current subagent model selection setting.${hint}`,
      info: { name: 'SubagentError', code: 'MODEL_ROUTE_NOT_ALLOWED' }
    }
  };
  assert.equal(recoveryReason(mismatched, routeArgs, def, validateKnownArguments, version), undefined);
});

test(`${version}: repair works without a model step (standalone call admission)`, async () => {
  const e = await environment();
  const batch = await e.invoke({ ...base, provider: 'allowed' }, { captureStep: false });
  assertRepair(e, batch);
  assert.equal(e.stats.pre[0].toolStep, undefined);
  assert.equal(e.stats.pre[1].toolStep, undefined);
});

test(`${version}: batches without logging still repair and stay silent`, async () => {
  const e = await environment();
  const batch = await e.invoke({ ...base, provider: 'allowed' }, { log: null });
  assertRepair(e, batch);
  assert.equal(e.stats.logs.length, 0);
});

test(`${version}: a failing repaired start returns the real failure without a second retry`, async () => {
  const e = await environment({ startError: new Error('depth limit exceeded') });
  const batch = await e.invoke({ ...base, provider: 'allowed' });
  assert.equal(batch.results[0].result.error.message, 'depth limit exceeded');
  assert.equal(e.stats.starts.length, 1);
  assert.equal(e.stats.pre.length, 2);
  assert.equal(e.stats.repairs.filter(x => x.phase === 'attempt').length, 1);
});

// --- entry wiring, deny switches, pipeline availability ---

test(`${version}: pipeline load failure keeps ordinary errors intact and deny switches armed`, async () => {
  const e = await environment({ pipelineFailure: true });
  assert.equal(e.stats.warns.some(m => m.includes('registry pipeline unavailable')), true, e.stats.warns.join('|'));
  const batch = await e.invoke(routeArgs);
  const result = batch.results[0].result;
  assert.equal(result.isError, true);
  assert.equal(result.error.info.code, 'MODEL_ROUTE_NOT_ALLOWED');
  assert.equal(e.stats.repairs.length, 0);
  assert.equal(e.stats.starts.length, 0);
  e.config.allowSubagent = false;
  const denied = await e.invoke(base, { callId: 'call-2' });
  assert.equal(denied.results[0].result.error.info.code, 'SUBAGENT_TOOL_DISABLED');
  assert.equal(denied.results[0].result.content[0].text, 'Error: subagent is disabled in Subagent Arg Guard settings; no subagent was created by this call');
  assert.equal(e.stats.starts.length, 0);
});

test(`${version}: version detection failure leaves the native tool untouched`, async () => {
  const e = await environment({ versionFailure: true, entryConfig: { allowSubagent: false } });
  assert.equal(e.stats.warns.some(m => m.startsWith('[subagent-arg-guard] inactive:')), true);
  const batch = await e.invoke(base);
  assert.equal(batch.results[0].result.isError, false);
  assert.equal(e.stats.starts.length, 1);
});

test(`${version}: allowSubagent switch denies creation through the real checkGuards`, async () => {
  const e = await environment({ entryConfig: { allowSubagent: false } });
  const batch = await e.invoke(base);
  const result = batch.results[0].result;
  assert.equal(result.isError, true);
  assert.deepEqual(result.error.info, { name: 'SubagentToolDisabled', code: 'SUBAGENT_TOOL_DISABLED' });
  assert.equal(e.stats.starts.length, 0);
  assert.equal(e.stats.repairs.length, 0);
});

test(`${version}: fork creation is denied independently of subagent`, async () => {
  const e = await environment({ fork: true, entryConfig: { allowSubagentFork: false } });
  const forked = await e.invoke(base, { name: 'subagent_fork' });
  assert.equal(forked.results[0].result.error.info.code, 'SUBAGENT_TOOL_DISABLED');
  assert.equal(e.stats.starts.length, 0);
  e.resetStats();
  assertRepair(e, await e.invoke({ ...base, name: 'alpha34-second', provider: 'allowed' }, { callId: 'call-2' }), 'alpha34-second');
});

test(`${version}: dispatch admission rechecks the deny switch after prepare`, async () => {
  const e = await environment({ dispatchHookEarly: (exec, next, env) => { env.config.allowSubagent = false; return next(); } });
  const batch = await e.invoke(base);
  assert.equal(batch.results[0].result.error.info.code, 'SUBAGENT_TOOL_DISABLED');
  assert.equal(e.stats.starts.length, 0);
  assert.equal(e.stats.repairs.length, 0);
});

test(`${version}: repaired-call admission honors the deny switch`, async () => {
  const e = await environment({ pre: async (exec, next, stats) => { if (stats.pre.length === 2) e.config.allowSubagent = false; return next(); } });
  const batch = await e.invoke(routeArgs);
  assert.equal(batch.results[0].result.error.info.code, 'SUBAGENT_TOOL_DISABLED');
  assert.equal(e.stats.starts.length, 0);
  assert.equal(e.stats.repairs.filter(x => x.phase === 'attempt').length, 1);
});

test(`${version}: repair disabled by config keeps the original error`, async () => {
  const e = await environment({ entryConfig: { enabled: false } });
  const batch = await e.invoke(routeArgs);
  assert.equal(batch.results[0].result.isError, true);
  assert.equal(batch.results[0].result.error.info.code, 'MODEL_ROUTE_NOT_ALLOWED');
  assert.equal(e.stats.repairs.length, 0);
  assert.equal(e.stats.starts.length, 0);
});

// --- fail closed on changes around and during the retry ---

for (const [label, mutate] of Object.entries({
  'root replacement': e => { e.disposeRoot(); e.ctx.tools.setRoot(new core.pipeline.NativeToolRegistry()); },
  'root unload': e => { e.disposeRoot(); }
})) test(`${version}: ${label} during retry prepare fails closed`, async () => {
  const e = await environment({ manualRoot: true, pre: async (exec, next, stats) => { if (stats.pre.length === 2) mutate(e); return next(); } });
  const batch = await e.invoke(routeArgs);
  const result = batch.results[0].result;
  // The retry was admitted before the root changed, so its dispatch refuses the
  // captured tool with UNKNOWN_TOOL instead of the original model error.
  assert.equal(result.isError, true);
  assert.equal(result.error.info.code, 'UNKNOWN_TOOL', result.error.message);
  assert.equal(e.stats.starts.length, 0);
  assert.equal(e.stats.repairs.filter(x => x.phase === 'attempt').length, 1);
  assert.equal(e.stats.pre.length >= 2, true);
});

test(`${version}: a definition whose output contract breaks after capture never repairs`, async () => {
  const e = await environment({ dispatchHook: async (exec, next, env) => {
    if (Object.hasOwn(exec.arguments, 'provider')) {
      const def = env.ctx.tools.get('subagent', env.parent);
      def.output.schema.properties.kind.const = 'other';
    }
    return next();
  } });
  const batch = await e.invoke(routeArgs);
  assert.equal(batch.results[0].result.isError, true);
  assert.equal(e.stats.repairs.length, 0);
  assert.equal(e.stats.starts.length, 0);
});

test(`${version}: a replacement signal cannot mask original caller cancellation`, async () => {
  const e = await environment({ dispatchHook: async (exec, next, env) => {
    if (!Object.hasOwn(exec.arguments, 'provider')) { exec.signal = new AbortController().signal; env.controller.abort(); }
    return next();
  } });
  const batch = await e.invoke({ ...base, reasoning_effort: 'high' });
  assert.equal(batch.results[0].result.error.info.code, core.tools.TOOL_ABORTED_BEFORE_DISPATCH);
  assert.equal(e.stats.starts.length, 0);
  assert.equal(e.stats.repairs.length, 0);
});

test(`${version}: abort while the repaired pre-execute awaits is preserved`, async () => {
  const e = await environment({ pre: async (exec, next, stats) => { if (stats.pre.length === 2) e.controller.abort(); return next(); } });
  const batch = await e.invoke({ ...base, reasoning_effort: 'high' });
  assert.equal(batch.results[0].result.error.info.code, core.tools.TOOL_ABORTED_BEFORE_DISPATCH);
  assert.equal(e.stats.starts.length, 0);
  assert.equal(e.stats.repairs.filter(x => x.phase === 'attempt').length, 1);
});

test(`${version}: abort after the child starts is never retried again`, async () => {
  const e = await environment({ onStart: async (_spec, controller) => controller.abort() });
  const batch = await e.invoke({ ...base, provider: 'allowed', model: 'valid' });
  assert.equal(batch.results[0].result.error.message, 'tool call aborted');
  assert.equal(e.stats.starts.length, 1);
  assert.equal(e.stats.pre.length, 1);
  assert.equal(e.stats.repairs.length, 0);
});

test(`${version}: an already-aborted call never starts or repairs`, async () => {
  const e = await environment();
  e.controller.abort();
  const batch = await e.invoke({ ...base, provider: '', model: '' });
  assert.equal(batch.results[0].result.error.info.code, core.tools.TOOL_ABORTED_BEFORE_DISPATCH);
  assert.equal(e.stats.starts.length, 0);
  assert.equal(e.stats.repairs.length, 0);
});

test(`${version}: another listener reinjecting model fields cannot cause a second repair`, async () => {
  const e = await environment({ dispatchHook: async (exec, next) => {
    if (!Object.hasOwn(exec.arguments, 'provider')) exec.arguments = Object.freeze({ ...exec.arguments, provider: 'unlisted', model: 'not-real' });
    return next();
  } });
  const batch = await e.invoke({ ...base, reasoning_effort: 'high' });
  assert.equal(batch.results[0].result.isError, true);
  assert.equal(batch.results[0].result.error.info.code, 'MODEL_ROUTE_NOT_ALLOWED');
  assert.equal(e.stats.pre.length, 2);
  assert.equal(e.stats.repairs.filter(x => x.phase === 'attempt').length, 1);
  assert.equal(e.stats.starts.length, 0);
});

test(`${version}: repairs stay isolated across sequential calls and parallel environments`, async () => {
  const e = await environment();
  assertRepair(e, await e.invoke(routeArgs));
  e.resetStats();
  assertRepair(e, await e.invoke(routeArgs, { callId: 'call-2' }));
  assert.equal(e.stats.repairs.filter(x => x.phase === 'attempt').length, 1);
  const a = await environment(); const b = await environment();
  const batches = await Promise.all([a.invoke(routeArgs), b.invoke(routeArgs)]);
  assertRepair(a, batches[0]); assertRepair(b, batches[1]);
});

// --- PTC: real run_code transport and bindings on a mocked runtime ---

test(`${version}: a program's nested route rejection recovers exactly once and the program sees the repaired value`, async () => {
  const e = await environment({ ptc: true });
  const batch = await e.invoke(ptcInvoke(routeArgs), { name: core.tools.RUN_CODE_NAME });
  assertProgramRepair(e, batch);
  assert.equal(e.runtime.specs.length, 1);
  // The binding settles once: the guard replaces the failing outcome in-flight,
  // so the session logs exactly one dispatch result for the repaired call.
  assert.equal(e.stats.logs.filter(x => x.type === 'tool/ptc-dispatch').length, 1);
  assert.equal(e.stats.logs.some(x => x.type === 'tool/ptc-dispatch-start'), true);
  assert.equal(e.ptcRegistry.pipeline.constructor === core.pipeline.ToolExecutionPipeline, true);
});

test(`${version}: a program's nested pairing error recovers through the program binding`, async () => {
  const e = await environment({ ptc: true });
  assertProgramRepair(e, await e.invoke(ptcInvoke({ ...base, provider: 'allowed' }), { name: core.tools.RUN_CODE_NAME }));
  assert.equal(e.stats.repairs[0].reason, 'incomplete-provider-model-pair');
});

test(`${version}: a direct subagent call under a PTC root fails as unknown without repair`, async () => {
  const e = await environment({ ptc: true });
  const batch = await e.invoke(routeArgs);
  const result = batch.results[0].result;
  assert.equal(result.isError, true);
  assert.equal(e.stats.starts.length, 0);
  assert.equal(e.stats.repairs.length, 0);
  // Binding-only names refuse before pre-execute, guards, and wrappers.
  assert.equal(e.stats.pre.length, 0);
});

test(`${version}: run_code itself is never a repair target`, async () => {
  const e = await environment({ ptc: true });
  const batch = await e.invoke({ code: 'return 1;', description: '   ' }, { name: core.tools.RUN_CODE_NAME });
  const result = batch.results[0].result;
  assert.equal(result.isError, true);
  assert.equal(result.error.message.includes('invalid description'), true);
  assert.equal(e.stats.repairs.length, 0);
  assert.equal(e.stats.starts.length, 0);
  assert.equal(e.runtime.specs.length, 0);
});

test(`${version}: nested creation denied by the access switch surfaces inside the program`, async () => {
  const e = await environment({ ptc: true, entryConfig: { allowSubagent: false } });
  const batch = await e.invoke(ptcInvoke({ ...base, provider: 'allowed' }), { name: core.tools.RUN_CODE_NAME });
  const result = batch.results[0].result;
  assert.equal(result.isError, true);
  assert.equal(result.error.message.includes('disabled in Subagent Arg Guard settings'), true);
  assert.equal(e.stats.starts.length, 0);
  assert.equal(e.stats.repairs.length, 0);
});

test(`${version}: nested capture is scoped to the live program and fails closed after it settles`, async () => {
  const e = await environment({ ptc: true });
  const adapter = createRegistryAdapter(e.ctx, core.pipeline.ToolExecutionPipeline, version);
  const step = core.pipeline.ToolStep.capture(e.ctx.tools, e.parent);
  // The program exec is minted the way ToolsService.execute resolves it; the
  // nested binding exec is minted by the registry's own invocation pipeline,
  // exactly as the official binding functions do. rc.1 parent proofs are { token, host }.
  const runExec = (await probePipeline(core, e).prepare({
    callId: 'rc-9', rootCallId: 'rc-9', name: core.tools.RUN_CODE_NAME,
    arguments: { code: 'return 0;', description: 'probe' },
    agent: e.parent, signal: e.controller.signal, toolStep: step
  })).exec;
  assert.equal(runExec.host, undefined);
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  const observed = adapter.observeProgram(runExec, async () => { await gate; return 'program-ran'; });
  const nestedExec = (await e.ptcRegistry.pipeline.prepare({
    callId: 'rc-9:ptc:1', rootCallId: 'rc-9', name: 'subagent', schema: { name: 'subagent' },
    arguments: routeArgs, agent: e.parent, signal: e.controller.signal, toolStep: step,
    parent: { token: runExec.token, host: runExec.host }
  })).exec;
  const captured = adapter.capture(nestedExec);
  assert.notEqual(captured, undefined);
  assert.equal(captured.tool, e.ctx.tools.get('subagent', e.parent) ?? e.ptcRegistry.pipeline.resolveExecution(nestedExec));
  assert.equal(captured.current(), true);
  release();
  assert.equal(await observed, 'program-ran');
  assert.equal(captured.current(), false);
  assert.equal(adapter.capture(nestedExec), undefined);
});

test(`${version}: nested capture rejects foreign parent proofs`, async () => {
  const e = await environment({ ptc: true });
  const adapter = createRegistryAdapter(e.ctx, core.pipeline.ToolExecutionPipeline, version);
  const step = core.pipeline.ToolStep.capture(e.ctx.tools, e.parent);
  const runExec = (await probePipeline(core, e).prepare({
    callId: 'rc-10', rootCallId: 'rc-10', name: core.tools.RUN_CODE_NAME,
    arguments: { code: 'return 0;', description: 'probe' },
    agent: e.parent, signal: e.controller.signal, toolStep: step
  })).exec;
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  const observed = adapter.observeProgram(runExec, async () => { await gate; return 'ran'; });
  const captureWith = async input => {
    const prepared = await e.ptcRegistry.pipeline.prepare({
      callId: 'rc-10:ptc:1', name: 'subagent', schema: { name: 'subagent' },
      arguments: routeArgs, agent: e.parent, signal: e.controller.signal, ...input
    });
    return adapter.capture(prepared.exec);
  };
  const liveParent = { token: runExec.token, host: runExec.host };
  assert.equal(await captureWith({ rootCallId: 'other-root', toolStep: step, parent: liveParent }), undefined);
  const foreignStep = core.pipeline.ToolStep.capture(e.ctx.tools, e.parent);
  assert.equal(await captureWith({ rootCallId: 'rc-10', toolStep: foreignStep, parent: liveParent }), undefined);
  // Tampered host target: the program was prepared for the local target.
  assert.equal(await captureWith({ rootCallId: 'rc-10', toolStep: step, parent: { token: runExec.token, host: { id: 'elsewhere' } } }), undefined);
  // A parent that is not even a proof object cannot name the live program.
  assert.equal(await captureWith({ rootCallId: 'rc-10', toolStep: step, parent: Symbol('foreign-token') }), undefined);
  release();
  await observed;
});

test(`${version}: observeProgram ignores run_code without a PTC program entry`, async () => {
  const e = await environment();
  const adapter = createRegistryAdapter(e.ctx, core.pipeline.ToolExecutionPipeline, version);
  const step = core.pipeline.ToolStep.capture(e.ctx.tools, e.parent);
  const probe = probePipeline(core, e);
  const runExec = (await probe.prepare({
    callId: 'rc-native', rootCallId: 'rc-native', name: core.tools.RUN_CODE_NAME,
    arguments: { code: 'return 0;', description: 'probe' },
    agent: e.parent, signal: e.controller.signal, toolStep: step
  })).exec;
  assert.equal(await adapter.observeProgram(runExec, async () => 'passthrough'), 'passthrough');
  const nestedExec = (await probe.prepare({
    callId: 'rc-native:ptc:1', rootCallId: 'rc-native', name: 'subagent', schema: { name: 'subagent' },
    arguments: routeArgs, agent: e.parent, signal: e.controller.signal, toolStep: step,
    parent: { token: runExec.token, host: runExec.host }
  })).exec;
  assert.equal(adapter.capture(nestedExec), undefined);
});

// --- rc.1 host-specific: the setHosts projection overlay ---

test(`${version}: a host-registry projection of run_code repairs through its origin proof`, async () => {
  const e = await environment({ ptc: true, ptcHost: true });
  // rc.1 keeps base-root selection distinct from the answering registry: the host
  // registry answers lookups with derived entries whose origin names the root's definition.
  assert.equal(e.ctx.tools.selectBaseRoot(e.parent), e.ptcRegistry);
  let view;
  const derived = new Map(); // one derived identity per entry across getAll/get, as real registries cache
  e.ctx.tools.setHosts({
    include(source) { view = source; return () => {}; },
    get(name, viewer) {
      if (view.get(name, viewer) === undefined) return undefined;
      if (!derived.has(name)) derived.set(name, { ...view.get(name, viewer), origin: view.get(name, viewer) });
      return derived.get(name);
    },
    getAll(viewer) { return view.getAll(viewer).map(entry => { if (!derived.has(entry.name)) derived.set(entry.name, { ...entry, origin: entry }); return derived.get(entry.name); }); }
  });
  assert.notEqual(e.ctx.tools.selectRoot(e.parent), e.ptcRegistry);
  assert.equal(e.ctx.tools.selectRoot(e.parent).get('run_code', e.parent)?.origin, e.ptcRegistry.entry);
  assertProgramRepair(e, await e.invoke(ptcInvoke(routeArgs), { name: core.tools.RUN_CODE_NAME }));
});
