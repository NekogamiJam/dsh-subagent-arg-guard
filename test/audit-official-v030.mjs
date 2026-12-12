// Static-only audit of the published DSH 0.3.0-rc.1 npm `next` tarballs; never imports or runs their code.
// Fetches the official npm tarballs, verifies SHA-512 against live registry metadata EVERY run (cache
// under the git-ignored dist/audit-v030/tarballs/), cross-checks the existing dist/audit-v030/<pkg>/package
// extraction byte-for-byte when present (auto-skipped on fresh checkouts), pins the rc.1 artifact identity
// matrix against 0.2.3-alpha.4 (chunk renamed shared-DzeEFgIh.js -> shared-DQyaYz78.js; the tool
// environment concept renamed to host), statically audits the guard-facing tool registry/pipeline/
// Native/PTC/subagent, app-boot and client UI contracts (including the shipping-JS exec fields the
// repair adapter matches on), and writes (or verifies) the offline test fixtures.
// Usage: node test/audit-official-v030.mjs [--write-fixtures]
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import { mkdir, readdir } from 'node:fs/promises';
import { gunzipSync } from 'node:zlib';
import { fileURLToPath } from 'node:url';

const versions = ['0.2.3-alpha.4', '0.3.0-rc.1'];
const RC = versions[1];
const packages = [
  'dsh-app-boot', 'dsh-error', 'dsh-tools', 'dsh-tool-subagent', 'dsh-subagent',
  'dsh-tool-registry-native', 'dsh-tool-registry-ptc', 'dsh-subagent-fork-in-process',
  'dsh-client-ui-settings', 'dsh-client-ui-slots'
];
const CHUNK = { '0.2.3-alpha.4': 'shared-DzeEFgIh.js', '0.3.0-rc.1': 'shared-DQyaYz78.js' };
// Fixtures are written for rc.1 only; the alpha.4 build is the identity-matrix baseline.
const selected = {
  'dsh-tools': [
    ['package/lib/index.js', 'tools.js'],
    ['package/lib/pipeline.js', 'pipeline.js'],
    [`package/lib/${CHUNK[RC]}`, CHUNK[RC]]
  ],
  'dsh-tool-subagent': [['package/lib/index.js', 'subagent.js']],
  'dsh-tool-registry-native': [['package/lib/index.js', 'native.js']],
  'dsh-tool-registry-ptc': [['package/lib/index.js', 'ptc.js']]
};
const fixtureUrl = new URL('./fixtures/', import.meta.url);
const extractionRoot = fileURLToPath(new URL('../dist/audit-v030/', import.meta.url));
const writeFixtures = process.argv.includes('--write-fixtures');
if (writeFixtures) await mkdir(new URL('rc30/', fixtureUrl), { recursive: true });

async function fetchOk(url) {
  const response = await fetch(url, { signal: AbortSignal.timeout(30_000) });
  assert(response.ok, `${url}: HTTP ${response.status}`);
  return response;
}

// Release bytes are cached under the ignored dist tree; integrity is still verified every run.
async function fetchTarball(name, version) {
  const metadata = await (await fetchOk(`https://registry.npmjs.org/@deepseek-ai%2f${name}/${version}`)).json();
  const cache = fileURLToPath(new URL(`../dist/audit-v030/tarballs/${name}-${version}.tgz`, import.meta.url));
  let bytes;
  try {
    bytes = await fs.readFile(cache);
  } catch {
    bytes = Buffer.from(await (await fetchOk(metadata.dist.tarball)).arrayBuffer());
    await mkdir(fileURLToPath(new URL('../dist/audit-v030/tarballs/', import.meta.url)), { recursive: true });
    await fs.writeFile(cache, bytes);
  }
  assert.equal(`sha512-${createHash('sha512').update(bytes).digest('base64')}`, metadata.dist.integrity,
    `${name}@${version}: npm integrity`);
  return { metadata, bytes };
}

const capturedPath = path => path === 'package/package.json' || /^package\/lib\/.*\.(?:[cm]?js|d\.ts)$/.test(path);

function readTarball(bytes) {
  const tar = gunzipSync(bytes);
  const entries = new Map();
  for (let offset = 0; offset + 512 <= tar.length && tar[offset];) {
    const name = tar.toString('utf8', offset, offset + 100).split('\0')[0];
    const size = Number.parseInt(tar.toString('ascii', offset + 124, offset + 136).split('\0')[0].trim(), 8);
    assert(Number.isSafeInteger(size) && size >= 0 && offset + 512 + size <= tar.length, `invalid TAR entry ${name}`);
    if (capturedPath(name)) entries.set(name, tar.subarray(offset + 512, offset + 512 + size));
    offset += 512 + Math.ceil(size / 512) * 512;
  }
  return entries;
}

async function walk(root, prefix = '', files = []) {
  for (const entry of await readdir(root, { withFileTypes: true })) {
    const relative = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (entry.isDirectory()) await walk(`${root}/${entry.name}`, relative, files);
    else files.push(relative);
  }
  return files.sort();
}

// Fetch, integrity-verify, and load every official build (alpha.4 baseline + rc.1).
const builds = new Map();
const provenance = [];
for (const name of packages) {
  const downloads = await Promise.all(versions.map(version => fetchTarball(name, version)));
  for (const [index, version] of versions.entries()) {
    const { metadata, bytes } = downloads[index];
    const files = readTarball(bytes);
    assert(files.has('package/package.json'), `${name}@${version}: package.json`);
    const manifest = JSON.parse(files.get('package/package.json').toString('utf8'));
    assert.equal(manifest.name, `@deepseek-ai/${name}`);
    assert.equal(manifest.version, version);
    builds.set(`${version}/${name}`, files);
    if (version === RC) provenance.push({ name: `@deepseek-ai/${name}`, version, tarball: metadata.dist.tarball, integrity: metadata.dist.integrity });
  }
}

// Host Schemastery runtimes: alpha.4 pins ~3.20.0-alpha.3; rc.1 widens to ~3.20.0, which resolves to
// the latest stable 3.20.x at audit time. Resolve it from the live registry and pin its provenance.
const schemasteryRanges = { '0.2.3-alpha.4': '~3.20.0-alpha.3', '0.3.0-rc.1': '~3.20.0' };
for (const name of ['dsh-tools', 'dsh-tool-subagent', 'dsh-tool-registry-ptc']) {
  for (const version of versions) {
    const manifest = JSON.parse(builds.get(`${version}/${name}`).get('package/package.json').toString('utf8'));
    assert.equal(manifest.dependencies['@deepseek-ai/schemastery'], schemasteryRanges[version], `${name}@${version}: Host Schemastery range`);
    if (name !== 'dsh-tool-subagent') assert.equal(manifest.dependencies['@deepseek-ai/dsh-util-values'], version, `${name}@${version}: pinned dsh-util-values`);
    else assert.equal(manifest.dependencies['@deepseek-ai/dsh-util-values'], undefined, `${name}@${version}: no dsh-util-values dependency`);
    if (name !== 'dsh-tools') assert.equal(manifest.dependencies['@deepseek-ai/dsh-brand'], version, `${name}@${version}: pinned dsh-brand`);
  }
}
const schemasteryPackument = await (await fetchOk('https://registry.npmjs.org/@deepseek-ai%2fschemastery')).json();
const schemasteryStable = Object.keys(schemasteryPackument.versions).filter(candidate => /^3\.20\.\d+$/.test(candidate))
  .sort((first, second) => Number(first.split('.')[2]) - Number(second.split('.')[2]));
const resolvedSchemastery = schemasteryStable.at(-1);
assert(resolvedSchemastery !== undefined, 'Schemastery: no stable 3.20.x release resolves the ~3.20.0 range');
const schemasteryReference = { '0.2.3-alpha.3': '3.20.0-alpha.2', '0.2.3-alpha.4': '3.20.0-alpha.3' };
const schemasteryBytes = new Map();
const schemasteryRoles = {
  [resolvedSchemastery]: `${RC} Host Schemastery`,
  '3.20.0-alpha.2': '0.2.3-alpha.3 Host Schemastery, identity reference',
  '3.20.0-alpha.3': '0.2.3-alpha.4 Host Schemastery'
};
for (const version of [...Object.values(schemasteryReference), resolvedSchemastery]) {
  const { metadata, bytes } = await fetchTarball('schemastery', version);
  const files = readTarball(bytes);
  assert(files.has('package/lib/index.mjs'), `Schemastery@${version}: ESM runtime`);
  schemasteryBytes.set(version, files.get('package/lib/index.mjs'));
  provenance.push({ name: '@deepseek-ai/schemastery', version, role: schemasteryRoles[version], tarball: metadata.dist.tarball, integrity: metadata.dist.integrity });
}
console.log(`Schemastery ~3.20.0 resolves to ${resolvedSchemastery}: ESM entry ${
  schemasteryBytes.get(resolvedSchemastery).equals(schemasteryBytes.get('3.20.0-alpha.2')) ? 'byte-identical' : 'differs'
} vs 3.20.0-alpha.2, ${
  schemasteryBytes.get(resolvedSchemastery).equals(schemasteryBytes.get('3.20.0-alpha.3')) ? 'byte-identical' : 'differs'
} vs 3.20.0-alpha.3`);

// Cross-check: the prior local extraction must byte-match the exact rc.1 release artifacts.
// The extraction is rc.1-only and per-package (dist/audit-v030/<pkg>/package); fresh CI checkouts
// have no dist tree and the check is skipped there. rc.1 tarballs add files alpha.4 did not ship
// (sourcemaps, locale/, src/, LICENSE); the comparison covers the captured scope above.
let extractionFiles;
const extractionPresent = (await Promise.all(packages.map(name =>
  fs.access(`${extractionRoot}${name}/package/package.json`).then(() => true, () => false)))).every(Boolean);
if (extractionPresent) {
  extractionFiles = 0;
  for (const name of packages) {
    const files = builds.get(`${RC}/${name}`);
    const directory = `${extractionRoot}${name}/package`;
    const extracted = (await walk(directory)).map(relative => `package/${relative}`).filter(capturedPath);
    assert.deepEqual(extracted.sort(), [...files.keys()].sort(), `${name}: extraction captured file set`);
    for (const [path, bytes] of files) {
      assert((await fs.readFile(`${directory}/${path.slice('package/'.length)}`)).equals(bytes),
        `${name}: extraction ${path} differs from official tarball`);
      extractionFiles++;
    }
  }
  console.log(`dist/audit-v030 extraction: ${extractionFiles} rc.1 artifacts byte-match the verified release tarballs`);
} else {
  console.log('dist/audit-v030 extraction: absent (fresh checkout); skipped');
}

// Exact artifact identity matrix between alpha.4 and rc.1 (path parity modulo the renamed chunk).
let identical = 0;
const differing = new Set();
for (const name of packages) {
  const first = builds.get(`${versions[0]}/${name}`);
  const second = builds.get(`${RC}/${name}`);
  const map = path => path.replace(CHUNK[versions[0]], CHUNK[RC]);
  assert.deepEqual([...second.keys()].sort(), [...first.keys()].map(map).sort(), `${name}: rc.1 vs alpha.4 artifact paths`);
  for (const [path, bytes] of first) {
    if (bytes.equals(second.get(map(path)))) identical++;
    else differing.add(`${name}:${path}`);
  }
}
for (const path of ['dsh-error/package/lib/index.js', 'dsh-app-boot/package/lib/index.js',
  'dsh-app-boot/package/lib/worker/profile-resolution-bootstrap.js',
  'dsh-tool-registry-native/package/lib/index.js', 'dsh-tool-subagent/package/lib/model-selection-settings.js',
  'dsh-client-ui-settings/package/lib/client.js', 'dsh-client-ui-settings/package/lib/index.js',
  'dsh-client-ui-slots/package/lib/client.js', 'dsh-client-ui-slots/package/lib/index.js']) {
  const name = path.split('/')[0];
  const artifact = path.slice(name.length + 1);
  const first = builds.get(`${versions[0]}/${name}`).get(artifact);
  const second = builds.get(`${RC}/${name}`).get(artifact);
  assert(first && second, `${path}: missing from captured builds (${Boolean(first)}/${Boolean(second)})`);
  assert(first.equals(second), `${path}: expected byte-identical across alpha.4/rc.1`);
}
for (const path of ['dsh-tools/package/lib/index.js', 'dsh-tools/package/lib/pipeline.js',
  `dsh-tools/package/lib/${CHUNK[versions[0]]}`, 'dsh-tool-subagent/package/lib/index.js',
  'dsh-tool-registry-ptc/package/lib/index.js', 'dsh-subagent/package/lib/index.js',
  'dsh-subagent-fork-in-process/package/lib/index.js']) {
  const name = path.split('/')[0];
  const artifact = path.slice(name.length + 1);
  const mirrored = artifact.replace(CHUNK[versions[0]], CHUNK[RC]);
  assert(!builds.get(`${versions[0]}/${name}`).get(artifact).equals(builds.get(`${RC}/${name}`).get(mirrored)),
    `${path}: expected byte-different between alpha.4/rc.1`);
}
for (const path of [...differing].sort()) console.log(`alpha.4/rc.1 artifact differs: ${path}`);
console.log(`alpha.4 vs rc.1: ${identical} captured lib artifacts byte-identical, ${differing.size} differ (tools shared chunk renamed ${CHUNK[versions[0]]} -> ${CHUNK[RC]})`);

// Guard-facing contracts, checked on the verified release bytes.
const code = (version, name, path) => builds.get(`${version}/${name}`).get(path).toString('utf8');
for (const version of versions) {
  const toolsIndex = code(version, 'dsh-tools', 'package/lib/index.js');
  const toolsShared = code(version, 'dsh-tools', `package/lib/${CHUNK[version]}`);
  const pipelineStub = code(version, 'dsh-tools', 'package/lib/pipeline.js');
  const hostTerm = version === RC;
  for (const marker of ['var ToolsService = class extends Service {', 'static Config = z.object({', 'mode: z.never()',
    'get(name, scope) {', 'getAll(scope) {', 'selectBaseRoot(scope) {', 'selectRoot(scope) {', 'setRoot(registry) {',
    'async execute(input) {', 'executeToolBatch(input, new ToolExecutionPipeline(this.ctx, {',
    'var ToolArgsError = class extends HarnessError {', 'invalid arguments: ${violations.join("; ")}',
    '"INVALID_ARGS"', 'this.name = "ToolArgsError"']) {
    assert(toolsIndex.includes(marker), `dsh-tools@${version}: contract missing ${JSON.stringify(marker)}`);
  }
  assert(toolsShared.includes('var ToolExecutionPipeline = class {') &&
    toolsShared.includes('resolveExecution(exec) {') &&
    toolsShared.includes('return this.source.get(exec.name, exec.agent, exec.toolStep);') &&
    toolsShared.includes('async prepare(') && toolsShared.includes('async dispatch('),
    `dsh-tools@${version}: ToolExecutionPipeline contract`);
  assert(toolsShared.includes('var NativeToolRegistry = class {') &&
    toolsShared.includes('var AgentToolRegistry = class extends NativeToolRegistry {'),
    `dsh-tools@${version}: registry classes`);
  // The exec fields the repair adapter's parent proof and batching rely on keep their names in the
  // shipping shared chunk of both builds (not only in the .d.ts).
  for (const marker of ['exec.callId', 'exec.rootCallId', 'exec.schema', 'exec.toolStep', 'exec.parent',
    'exec.token', 'exec.definition', 'rootCallId']) {
    assert(toolsShared.includes(marker), `dsh-tools@${version} shared chunk: adapter exec field ${marker} missing`);
  }
  assert(toolsShared.includes('const rootCallId = exec.rootCallId ?? callId;'),
    `dsh-tools@${version} shared chunk: rootCallId fallback`);
  assert(pipelineStub.includes(`./${CHUNK[version]}`), `dsh-tools@${version}: pipeline stub chunk import`);
  // Both builds already ship the reduced pipeline export set (toolErrorMessage dropped in alpha.4).
  for (const exported of ['ToolStep', 'ToolEntries', 'NativeToolRegistry', 'DEFAULT_MAX_PARALLEL_TOOL_CALLS',
    'AgentToolRegistry', 'executeToolBatch', 'ToolExecutionPipeline']) {
    assert(pipelineStub.includes(exported), `dsh-tools@${version}: pipeline export ${exported}`);
  }
  assert(!pipelineStub.includes('toolErrorMessage'), `dsh-tools@${version}: unexpected pipeline export toolErrorMessage`);

  const native = code(version, 'dsh-tool-registry-native', 'package/lib/index.js');
  for (const marker of ['from "@deepseek-ai/dsh-tools/pipeline"', 'const name = "native-tool-registry"',
    'const inject = ["tools"]', 'ctx.tools.setRoot(new NativeToolRegistry())']) {
    assert(native.includes(marker), `dsh-tool-registry-native@${version}: contract missing ${JSON.stringify(marker)}`);
  }

  const ptc = code(version, 'dsh-tool-registry-ptc', 'package/lib/index.js');
  for (const marker of ['var PtcToolRegistry = class {',
    'this.pipeline = new ToolExecutionPipeline(ctx, { get: (called, scope, toolStep) => this.binding(called, scope, toolStep) });',
    'this.entry = createRunCodeTransport(', 'mountRoot() {', 'yield ctx.tools.setRoot(registry);', 'PtcToolRegistry, apply']) {
    assert(ptc.includes(marker), `dsh-tool-registry-ptc@${version}: contract missing ${JSON.stringify(marker)}`);
  }

  const subagent = code(version, 'dsh-tool-subagent', 'package/lib/index.js');
  for (const marker of ['const name = "tool-subagent"', 'toolName: z.string().default("subagent")',
    'config.toolName ?? "subagent"', 'ctx.tools.register(definition)', 'new SubagentError(',
    '"MODEL_SELECTION_DISABLED"', '"MODEL_ROUTE_NOT_ALLOWED"', 'child model selection is disabled for this tool instance',
    'child LLM `provider` and `model` must be supplied together.',
    'child LLM `reasoning_effort` requires both `provider` and `model`; supply both or omit all three fields.',
    'new ToolArgsError(', 'const: "activation"', 'presentationMeta', 'additionalProperties: false',
    'child LLM route "${provider}/${model}" is not allowed by the current subagent model selection setting`',
    '"; while subagent model selection is disabled, explicit selection is limited to the parent route"',
    '. Call `list_subagent_models`, if available, to see the routes you may select.']) {
    assert(subagent.includes(marker), `dsh-tool-subagent@${version}: contract missing ${JSON.stringify(marker)}`);
  }
  assert(!subagent.includes('Call `list_subagent_models` to see the routes you may select.'),
    `dsh-tool-subagent@${version}: stale alpha.1/.2 route-discovery hint`);

  const service = code(version, 'dsh-subagent', 'package/lib/index.js');
  assert(/SubagentError = class /.test(service), `dsh-subagent@${version}: SubagentError class`);
  assert(service.includes('registerProvider'), `dsh-subagent@${version}: provider registry`);

  const fork = code(version, 'dsh-subagent-fork-in-process', 'package/lib/index.js');
  for (const marker of ['const name = "subagent-fork-in-process"', 'registerProvider(new ForkInProcessProvider(config.providerName))']) {
    assert(fork.includes(marker), `dsh-subagent-fork-in-process@${version}: contract missing ${JSON.stringify(marker)}`);
  }

  const harnessError = code(version, 'dsh-error', 'package/lib/index.js');
  assert(harnessError.includes('var HarnessError = class extends Error'), `dsh-error@${version}: HarnessError`);

  const appBoot = code(version, 'dsh-app-boot', 'package/lib/index.js');
  assert(appBoot.includes('function getDshRuntimeVersion() {') &&
    appBoot.includes('app-boot package.json'), `dsh-app-boot@${version}: public runtime version API`);
  assert(code(version, 'dsh-app-boot', 'package/lib/types/plugin-compatibility.d.ts').includes('getDshRuntimeVersion(): string'),
    `dsh-app-boot@${version}: runtime version API type`);

  for (const ui of ['dsh-client-ui-settings', 'dsh-client-ui-slots']) {
    const client = code(version, ui, 'package/lib/client.js');
    assert(client.includes(`window.__ModuleLoader__.load({id:\`@deepseek-ai/${ui}\``),
      `${ui}@${version}: web client module registration`);
  }
  assert(code(version, 'dsh-client-ui-settings', 'package/lib/index.js').includes('export { Config, apply }'),
    `dsh-client-ui-settings@${version}: Config entry contract`);

  // The typed target errors and the definition mounting mode, in either terminology.
  assert(toolsShared.includes(`const ${hostTerm ? 'HOST_UNSUPPORTED' : 'ENVIRONMENT_UNSUPPORTED'} = "${hostTerm ? 'HOST_UNSUPPORTED' : 'ENVIRONMENT_UNSUPPORTED'}"`) &&
    toolsShared.includes(`const ${hostTerm ? 'HOST_UNAVAILABLE' : 'ENVIRONMENT_UNAVAILABLE'} = "${hostTerm ? 'HOST_UNAVAILABLE' : 'ENVIRONMENT_UNAVAILABLE'}"`) &&
    toolsShared.includes(`var ${hostTerm ? 'HostUnsupportedError' : 'EnvironmentUnsupportedError'} = class extends HarnessError {`) &&
    toolsShared.includes(`var ${hostTerm ? 'HostUnavailableError' : 'EnvironmentUnavailableError'} = class extends HarnessError {`),
    `dsh-tools@${version}: typed target errors`);
  assert(ptc.includes(hostTerm ? 'host: "bound"' : 'environment: "bound"'),
    `dsh-tool-registry-ptc@${version}: ${hostTerm ? 'host' : 'environment'}-bound mounting`);
  assert(subagent.includes(hostTerm ? 'host: "independent"' : 'environment: "independent"'),
    `dsh-tool-subagent@${version}: ${hostTerm ? 'host' : 'environment'}-independent tool definitions`);
}

// The environment -> host rename vs alpha.4, pinned exactly: ToolExecutionInput.host,
// ToolCallParent { token, host }, the nested parent construction in the PTC dispatcher,
// ToolDefinition.host / ToolHostMode / resolveHost, and the HOST_UNSUPPORTED typed error.
const alphaTools = code(versions[0], 'dsh-tools', 'package/lib/index.js');
const rcTools = code(RC, 'dsh-tools', 'package/lib/index.js');
const alphaShared = code(versions[0], 'dsh-tools', `package/lib/${CHUNK[versions[0]]}`);
const rcShared = code(RC, 'dsh-tools', `package/lib/${CHUNK[RC]}`);
assert(alphaTools.includes('setEnvironments(registry) {') && alphaTools.includes('this.environments.get(') &&
  alphaTools.includes('options.environment'), 'dsh-tools@alpha.4: environment registry layer');
assert(rcTools.includes('setHosts(registry) {') && rcTools.includes('this.hosts.get(') &&
  rcTools.includes('options.host'), 'dsh-tools@rc.1: host registry layer');
assert(!rcTools.includes('environment'), 'dsh-tools@rc.1: no environment term left in the tools service');
assert(alphaShared.includes('resolveCallEnvironment(exec, definition) {') &&
  alphaShared.includes('definition.resolveEnvironment?.(') && alphaShared.includes('exec.parent.environment') &&
  alphaShared.includes('definition.environment === "explicit"'),
  'dsh-tools@alpha.4: environment host-resolution');
assert(rcShared.includes('resolveCallHost(exec, definition) {') &&
  rcShared.includes('definition.resolveHost?.(') && rcShared.includes('exec.parent.host') &&
  rcShared.includes('definition.host === "explicit"') && rcShared.includes('definition.host !== "bound"'),
  'dsh-tools@rc.1: host resolution');
assert(!rcShared.includes('resolveCallEnvironment') && !rcShared.includes('exec.parent.environment') &&
  !rcShared.includes('ENVIRONMENT_UNSUPPORTED'), 'dsh-tools@rc.1: no environment term left in the shared chunk');
const alphaSubagent = code(versions[0], 'dsh-tool-subagent', 'package/lib/index.js');
const rcSubagent = code(RC, 'dsh-tool-subagent', 'package/lib/index.js');
assert(alphaSubagent.includes('environment: "independent"') && !rcSubagent.includes('environment: "independent"') &&
  rcSubagent.includes('host: "independent"'), 'dsh-tool-subagent: definition mounting renamed environment -> host');
const alphaPtc = code(versions[0], 'dsh-tool-registry-ptc', 'package/lib/index.js');
const rcPtc = code(RC, 'dsh-tool-registry-ptc', 'package/lib/index.js');
assert(alphaPtc.includes('environment: "bound"') && !rcPtc.includes('environment: "bound"') &&
  rcPtc.includes('host: "bound"'), 'dsh-tool-registry-ptc: bound mounting renamed environment -> host');
// rc.1 nested parent construction (in the PTC dispatcher): token preserved, host replaces environment,
// toolStep and rootCallId preserved alongside.
assert(/parent: \{\s*token: exec\.token,\s*host: exec\.host\s*\}/.test(rcPtc),
  'dsh-tool-registry-ptc@rc.1: nested parent { token, host } construction');
assert(rcPtc.includes('rootCallId: exec.rootCallId,') &&
  rcPtc.includes('...exec.toolStep !== void 0 ? { toolStep: exec.toolStep } : {}'),
  'dsh-tool-registry-ptc@rc.1: nested call carries rootCallId and toolStep');
assert(alphaPtc.includes('environment: exec.environment') && rcPtc.includes('host: exec.host') &&
  !rcPtc.includes('exec.environment'), 'dsh-tool-registry-ptc: nested parent target renamed environment -> host');
// The rename in the published d.ts: ToolExecutionInput.host, ToolCallParent.host with the token kept,
// ToolDefinition.host as ToolHostMode, resolveHost, HOST_UNSUPPORTED, and the origin field.
const contracts = code(RC, 'dsh-tools', 'package/lib/types/contracts.d.ts');
const alphaContracts = code(versions[0], 'dsh-tools', 'package/lib/types/contracts.d.ts');
for (const marker of ['export interface ToolExecutionInput {', 'readonly callId: ToolCallId;',
  'readonly rootCallId?: ToolCallId;', 'readonly schema?: ToolSchema;', 'readonly parent?: ToolCallParent;',
  'export interface ToolCallParent {', 'readonly token: ToolExecutionToken;',
  'readonly host: ToolHostTarget | undefined;', 'readonly host?: ToolHostTarget;',
  'export interface ToolExecution extends ToolExecutionInput {', 'readonly rootCallId: ToolCallId;',
  'readonly host?: ToolHostMode;', "export type ToolHostMode = 'bound' | 'explicit' | 'independent';",
  'export interface ToolHostTarget {', 'readonly origin?: ToolDefinition;',
  'resolveHost?(args: unknown, exec: Readonly<ToolExecutionInput>): ToolHostTarget | undefined;',
  'HOST_UNSUPPORTED']) {
  assert(contracts.includes(marker), `dsh-tools@rc.1 contracts.d.ts: missing ${JSON.stringify(marker)}`);
}
assert(!contracts.includes('ToolEnvironmentMode') && !contracts.includes('ToolEnvironmentTarget') &&
  !contracts.includes('resolveEnvironment'), 'dsh-tools@rc.1 contracts.d.ts: environment types removed');
assert(alphaContracts.includes('readonly environment?: ToolEnvironmentTarget;') &&
  alphaContracts.includes('readonly environment: ToolEnvironmentTarget | undefined;') &&
  alphaContracts.includes('readonly environment?: ToolEnvironmentMode;') &&
  alphaContracts.includes('ENVIRONMENT_UNSUPPORTED'),
  'dsh-tools@alpha.4 contracts.d.ts: environment-typed counterparts present');
// The rc.1-only behavioral deltas beyond the rename, pinned so future drift is loud.
assert(alphaSubagent.includes('subagentProvider.prepareContinuable !== void 0') &&
  rcSubagent.includes('subagentProvider.continuable === true') &&
  !rcSubagent.includes('prepareContinuable'),
  'dsh-tool-subagent: continuable-provider capability check replaced prepareContinuable');
assert(!code(RC, 'dsh-subagent-fork-in-process', 'package/lib/index.js').includes('prepareContinuable') &&
  code(RC, 'dsh-subagent-fork-in-process', 'package/lib/index.js').includes('continuable = true'),
  'dsh-subagent-fork-in-process@rc.1: provider declares continuable = true');
// rc.1 pairing ToolArgsError texts carry the route-discovery hint, as in alpha.4.
assert(rcSubagent.includes('") + ROUTE_DISCOVERY_HINT]') &&
  alphaSubagent.includes('") + ROUTE_DISCOVERY_HINT]'),
  'dsh-tool-subagent: pairing ToolArgsError appends the route-discovery hint in both builds');

// Fixtures: write the selected unmodified rc.1 artifacts, or verify the committed copies.
const copied = [];
for (const [name, files] of Object.entries(selected)) {
  for (const [source, destination] of files) {
    const bytes = builds.get(`${RC}/${name}`).get(source);
    assert(bytes, `${name}@${RC}: missing ${source}`);
    copied.push({ file: destination, Hash: createHash('sha256').update(bytes).digest('hex').toUpperCase() });
    if (writeFixtures) await fs.writeFile(new URL(`rc30/${destination}`, fixtureUrl), bytes);
    else assert((await fs.readFile(new URL(`rc30/${destination}`, fixtureUrl))).equals(bytes),
      `rc30/${destination}: fixture differs from verified npm artifact`);
  }
}
if (writeFixtures) {
  await fs.writeFile(new URL('rc30/sha256.json', fixtureUrl), `${JSON.stringify(copied, null, 2)}\n`);
  await fs.writeFile(new URL('rc30/provenance.json', fixtureUrl), `${JSON.stringify({
    versions: [RC],
    packages: [...provenance.filter(entry => entry.version === RC),
      ...provenance.filter(entry => entry.name === '@deepseek-ai/schemastery')],
    note: 'Official npm tarballs were SHA-512 verified against registry metadata before selected unmodified JavaScript files were copied. The audit script reads files as data; offline tests separately run selected artifacts in a VM with mocked host services, never on a DSH 0.3.0-rc.1 installation.'
  }, null, 2)}\n`);
}
console.log(`Verified ${provenance.length} official npm tarballs; extraction byte-checked (${extractionFiles ?? 'skipped'} files); ${copied.length} selected rc.1 fixtures ${writeFixtures ? 'written' : 'match'}; registry/pipeline/Native/PTC/subagent, app-boot and UI contracts audited statically.`);
