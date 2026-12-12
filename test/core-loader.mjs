import vm from 'node:vm';
import fs from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import * as nodeUtil from 'node:util';
import * as nodeAsyncHooks from 'node:async_hooks';

// alpha.1/alpha.2 selected guard-facing artifacts are byte-identical; see audit-official-v023.mjs.
// alpha.3/alpha.4 are separate official copies pinned by test/fixtures/alpha3|4/sha256.json.
// 0.3.0-rc.1 is the official rc.1 copy pinned by test/fixtures/rc30/sha256.json.
const REGISTRY_ROOT_VERSIONS = ['0.2.3-alpha.3', '0.2.3-alpha.4', '0.3.0-rc.1'];
export async function loadCore(version = '0.2.2-rc.1') {
  if (!['0.2.2-rc.1', '0.2.2-rc.2', '0.2.2-rc.3', '0.2.2-rc.4', '0.2.2-rc.5', '0.2.3-alpha.1', '0.2.3-alpha.2', ...REGISTRY_ROOT_VERSIONS].includes(version)) throw new Error('unknown fixture version');
  const context = vm.createContext({ console, AbortController, AbortSignal, setTimeout, clearTimeout, structuredClone, Symbol, Error });
  const modules = new Map();
  const chain = new Proxy(function(value) { return value; }, { get: () => chain, apply: (_fn, _this, args) => (args[0] && typeof args[0] === 'object' && !Array.isArray(args[0])) ? Object.assign(chain, {}) : chain });
  // Config schemas need fluent builders, and Config(config) in PTC returns config.
  const schemaNode = new Proxy(function(value) { return value; }, { get: () => () => schemaNode });
  const z = new Proxy({}, { get: () => () => schemaNode });
  class HarnessError extends Error {
    constructor(message, code, options) { super(message, options); this.code = code; }
  }
  class SubagentError extends HarnessError {
    constructor(message, code, options) { super(message, code, options); this.name = 'SubagentError'; this.code = code; }
  }
  const deepFreeze = value => {
    if (value && typeof value === 'object' && !Object.isFrozen(value)) {
      for (const v of Object.values(value)) deepFreeze(v);
      Object.freeze(value);
    }
    return value;
  };
  const isJsonValue = value => {
    if (value === null || typeof value === 'string' || typeof value === 'boolean') return true;
    if (typeof value === 'number') return Number.isFinite(value);
    if (Array.isArray(value)) return value.every(isJsonValue);
    if (value && typeof value === 'object') return Object.values(value).every(isJsonValue);
    return false;
  };
  const registryRoots = REGISTRY_ROOT_VERSIONS.includes(version);
  // alpha.3/alpha.4 route contributions through ScopedLayers; tests stay unscoped,
  // so all registrations, guards, and root selections live in the global layer.
  class NamedEntries {
    #entries = new Map();
    constructor(conflict) { this.conflict = conflict; }
    insert(name, value) {
      if (this.#entries.has(name)) throw this.conflict(name);
      this.#entries.set(name, value);
      return () => this.#entries.get(name) === value && this.#entries.delete(name);
    }
    get(name) { return this.#entries.get(name); }
    values() { return this.#entries.values(); }
    keys() { return this.#entries.keys(); }
    isEmpty() { return this.#entries.size === 0; }
  }
  class AnonymousEntries {
    #entries = [];
    append(value) {
      this.#entries.push(value);
      return () => {
        const at = this.#entries.indexOf(value);
        if (at >= 0) this.#entries.splice(at, 1);
      };
    }
    values() { return this.#entries.values(); }
    isEmpty() { return this.#entries.length === 0; }
  }
  class ScopedLayers {
    constructor(createLayer, onChange) { this.global = createLayer(); this.createLayer = createLayer; this.onChange = onChange; }
    peek(scope) { return scope === undefined ? this.global : undefined; }
    chainLayers() { return []; }
    effect(_ctx, task) {
      const undo = task(this.global);
      return () => { undo?.(); this.onChange?.(); };
    }
  }
  class PtcInspectableValue {
    constructor(value, inspection) { this.value = value; this.inspection = inspection; }
    toJSON() { return this.value; }
  }
  const externals = {
    '@deepseek-ai/dsh-llm': { HarnessError, ReasoningEffortId: value => value, createToolResultMessage: value => value, createUserMessage: value => value, resolveImageAttachmentAccess: () => ({}) },
    '@deepseek-ai/dsh-error': { HarnessError, errorMessage: error => { try { return error instanceof Error ? error.message : String(error); } catch { return '<unprintable thrown value>'; } } },
    '@deepseek-ai/dsh-llm/message': { extractTextContent: value => value },
    '@deepseek-ai/dsh-ptc-runtime': { PtcImage: class {}, PtcInspectableValue },
    'node:util': nodeUtil,
    'node:async_hooks': nodeAsyncHooks,
    '@deepseek-ai/dsh-util-values': { deepFreeze, snapshotJsonValue: value => isJsonValue(value) ? structuredClone(value) : undefined, isJsonValue, assertNever: value => { throw new Error(`unexpected ${value}`); } },
    '@deepseek-ai/dsh-scope': registryRoots ?
      { scopeTarget: (_tools, agent) => agent, scopeOf: () => undefined, scopeChainOf: () => [], AnonymousEntries, NamedEntries, ScopedLayers } :
      { scopeTarget: (_tools, agent) => agent, scopeOf: () => undefined, scopeChainOf: () => [], AnonymousEntries: class {}, NamedEntries: class {}, ScopedLayers: class {} },
    '@deepseek-ai/cordis': registryRoots ?
      { Service: class { constructor(ctx) { this.ctx = ctx; } }, symbols: { original: Symbol('cordis.original') } } :
      { Service: class {}, symbols: {} },
    '@deepseek-ai/schemastery': { default: z },
    'zod': { z },
    '@deepseek-ai/dsh-brand': { brandString: value => value },
    '@deepseek-ai/dsh-sandbox': { ESCALATION_TARGETS: ['workspace-write', 'danger-full-access'], approveEscalation: () => { throw Error('approval not configured in test'); }, validateEscalationArgs: () => [] },
    '@deepseek-ai/dsh-subagent': { SubagentError, assertSubagentMaxDepth: () => {}, delegationDepthOf: () => 0, parentAgentOptionsForDelegation: parent => parent.options }
  };
  const paths = {
    '@deepseek-ai/dsh-tools': 'tools.js', '@deepseek-ai/dsh-tools/pipeline': 'pipeline.js',
    './_chunks/ptc-calls-B2yhcs6M.js': 'ptc-calls.js',
    native: 'native.js', ptc: 'ptc.js', subagent: 'subagent.js', defaults: 'default-model.js'
  };
  async function getModule(specifier) {
    if (modules.has(specifier)) return modules.get(specifier);
    if (externals[specifier]) {
      const values = externals[specifier];
      const mod = new vm.SyntheticModule(Object.keys(values), function() { for (const [key, value] of Object.entries(values)) this.setExport(key, value); }, { context });
      modules.set(specifier, mod);
      return mod;
    }
    const filename = paths[specifier] ?? specifier.replace(/^\.\//, '');
    const subdir = filename === 'default-model.js' || version === '0.2.2-rc.1' ? '' :
      version === '0.2.2-rc.2' ? 'rc2/' :
      version === '0.2.3-alpha.3' ? 'alpha3/' :
      version === '0.2.3-alpha.4' ? 'alpha4/' :
      version === '0.3.0-rc.1' ? 'rc30/' :
      ['0.2.3-alpha.1', '0.2.3-alpha.2'].includes(version) ? 'alpha2/' : 'rc3/';
    const url = new URL(`./fixtures/${subdir}${filename}`, import.meta.url);
    const source = await fs.readFile(url, 'utf8');
    const mod = new vm.SourceTextModule(source, { context, identifier: fileURLToPath(url) });
    modules.set(specifier, mod);
    return mod;
  }
  async function evaluate(name) {
    const mod = await getModule(name);
    if (mod.status === 'unlinked') await mod.link(spec => getModule(spec));
    if (mod.status !== 'evaluated') await mod.evaluate();
    return mod.namespace;
  }
  return {
    tools: await evaluate('@deepseek-ai/dsh-tools'),
    pipeline: await evaluate('@deepseek-ai/dsh-tools/pipeline'),
    native: await evaluate('native'), ptc: await evaluate('ptc'), subagent: await evaluate('subagent'),
    defaults: registryRoots ? undefined : await evaluate('defaults'),
    HarnessError  };
}
