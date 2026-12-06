// Static-only audit of published DSH 0.2.3-alpha.3/.4 tarballs; never imports or runs their code.
// Fetches the official npm tarballs, verifies SHA-512 against registry metadata, cross-checks the
// dist/audit-alpha34 extraction byte-for-byte against those release bytes, pins the alpha.3/alpha.4
// artifact identity matrix, audits the guard-facing tool registry/pipeline/Native/PTC/subagent and
// app-boot/UI contracts, and writes (or verifies) the offline test fixtures.
// Usage: node test/audit-official-alpha34.mjs [--write-fixtures]
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import { mkdir, readdir } from 'node:fs/promises';
import { gunzipSync } from 'node:zlib';
import { fileURLToPath } from 'node:url';

const versions = ['0.2.3-alpha.3', '0.2.3-alpha.4'];
const packages = [
  'dsh-app-boot', 'dsh-error', 'dsh-tools', 'dsh-tool-subagent', 'dsh-subagent',
  'dsh-tool-registry-native', 'dsh-tool-registry-ptc', 'dsh-subagent-fork-in-process',
  'dsh-client-ui-settings', 'dsh-client-ui-slots'
];
const CHUNK = { '0.2.3-alpha.3': 'shared-B6s8-yfD.js', '0.2.3-alpha.4': 'shared-DzeEFgIh.js' };
const selected = {
  'dsh-tools': [
    ['package/lib/index.js', 'tools.js'],
    ['package/lib/pipeline.js', 'pipeline.js'],
    [`package/lib/${CHUNK[versions[0]]}`, CHUNK[versions[0]]],
    [`package/lib/${CHUNK[versions[1]]}`, CHUNK[versions[1]]]
  ],
  'dsh-tool-subagent': [['package/lib/index.js', 'subagent.js']],
  'dsh-tool-registry-native': [['package/lib/index.js', 'native.js']],
  'dsh-tool-registry-ptc': [['package/lib/index.js', 'ptc.js']]
};
const fixtureUrl = new URL('./fixtures/', import.meta.url);
const extractionRoot = fileURLToPath(new URL('../dist/audit-alpha34/', import.meta.url));
const writeFixtures = process.argv.includes('--write-fixtures');
for (const directory of ['alpha3', 'alpha4']) if (writeFixtures) await mkdir(new URL(`${directory}/`, fixtureUrl), { recursive: true });

async function fetchOk(url) {
  const response = await fetch(url, { signal: AbortSignal.timeout(30_000) });
  assert(response.ok, `${url}: HTTP ${response.status}`);
  return response;
}

// Release bytes are cached under the ignored dist tree; integrity is still verified every run.
async function fetchTarball(name, version) {
  const metadata = await (await fetchOk(`https://registry.npmjs.org/@deepseek-ai%2f${name}/${version}`)).json();
  const cache = fileURLToPath(new URL(`../dist/audit-alpha34/tarballs/${name}-${version}.tgz`, import.meta.url));
  let bytes;
  try {
    bytes = await fs.readFile(cache);
  } catch {
    bytes = Buffer.from(await (await fetchOk(metadata.dist.tarball)).arrayBuffer());
    await mkdir(fileURLToPath(new URL('../dist/audit-alpha34/tarballs/', import.meta.url)), { recursive: true });
    await fs.writeFile(cache, bytes);
  }
  assert.equal(`sha512-${createHash('sha512').update(bytes).digest('base64')}`, metadata.dist.integrity,
    `${name}@${version}: npm integrity`);
  return { metadata, bytes };
}

function readTarball(bytes) {
  const tar = gunzipSync(bytes);
  const entries = new Map();
  for (let offset = 0; offset + 512 <= tar.length && tar[offset];) {
    const name = tar.toString('utf8', offset, offset + 100).split('\0')[0];
    const size = Number.parseInt(tar.toString('ascii', offset + 124, offset + 136).split('\0')[0].trim(), 8);
    assert(Number.isSafeInteger(size) && size >= 0 && offset + 512 + size <= tar.length, `invalid TAR entry ${name}`);
    if (name === 'package/package.json' || /^package\/lib\/.*\.(?:[cm]?js|d\.ts)$/.test(name)) {
      entries.set(name, tar.subarray(offset + 512, offset + 512 + size));
    }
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

// Fetch, integrity-verify, and load every official build.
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
    provenance.push({ name: `@deepseek-ai/${name}`, version, tarball: metadata.dist.tarball, integrity: metadata.dist.integrity });
  }
}
// The Host Schemastery runtime versions referenced by the alpha builds' dependency ranges.
const schemastery = { '0.2.3-alpha.3': '3.20.0-alpha.2', '0.2.3-alpha.4': '3.20.0-alpha.3' };
const schemasteryBytes = new Map();
for (const [version, schemasteryVersion] of Object.entries(schemastery)) {
  const { metadata, bytes } = await fetchTarball('schemastery', schemasteryVersion);
  const files = readTarball(bytes);
  assert(files.has('package/lib/index.mjs'), `Schemastery@${schemasteryVersion}: ESM runtime`);
  schemasteryBytes.set(version, files.get('package/lib/index.mjs'));
  provenance.push({ name: '@deepseek-ai/schemastery', version: schemasteryVersion, role: `${version} Host Schemastery`, tarball: metadata.dist.tarball, integrity: metadata.dist.integrity });
}
console.log(`Schemastery host runtimes ${schemastery[versions[0]]}/${schemastery[versions[1]]}: ESM entry ${schemasteryBytes.get(versions[0]).equals(schemasteryBytes.get(versions[1])) ? 'byte-identical' : 'differs'} between the alpha builds`);
for (const version of versions) for (const name of ['dsh-tools', 'dsh-tool-subagent', 'dsh-tool-registry-ptc']) {
  const manifest = JSON.parse(builds.get(`${version}/${name}`).get('package/package.json').toString('utf8'));
  assert.equal(manifest.dependencies['@deepseek-ai/schemastery'], version === versions[0] ? '~3.20.0-alpha.2' : '~3.20.0-alpha.3',
    `${name}@${version}: Host Schemastery range`);
  if (name !== 'dsh-tools') assert.equal(manifest.dependencies['@deepseek-ai/dsh-brand'], version, `${name}@${version}: pinned dsh-brand`);
}

// Optional cross-check: the prior local extraction must byte-match the exact release artifacts.
// Fresh CI checkouts have no dist/audit-alpha34 tree; the check is skipped there.
let extractionFiles;
const haveExtraction = await fs.access(`${extractionRoot}provenance.json`).then(() => true, () => false);
if (haveExtraction) {
  extractionFiles = 0;
  for (const [version, name] of versions.flatMap(version => packages.map(name => [version, name]))) {
    const files = builds.get(`${version}/${name}`);
    const directory = `${extractionRoot}${version}/${name}/package`;
    const extracted = (await walk(directory)).map(relative => `package/${relative}`);
    const scope = [...files.keys()].filter(path => path !== 'package/package.json').sort();
    assert.deepEqual(extracted.filter(path => path.startsWith('package/lib/')).sort(), scope,
      `${name}@${version}: extraction lib file set`);
    for (const [path, bytes] of files) {
      assert((await fs.readFile(`${directory}/${path.slice('package/'.length)}`)).equals(bytes),
        `${name}@${version}: extraction ${path} differs from official tarball`);
      extractionFiles++;
    }
  }
  console.log(`dist/audit-alpha34 extraction: ${extractionFiles} artifacts byte-match the verified release tarballs`);
}

// Exact artifact identity matrix between alpha.3 and alpha.4 (path parity modulo the renamed chunk).
let identical = 0;
const differing = new Set();
for (const name of packages) {
  const first = builds.get(`${versions[0]}/${name}`);
  const second = builds.get(`${versions[1]}/${name}`);
  const map = path => path.replace(CHUNK[versions[0]], CHUNK[versions[1]]);
  assert.deepEqual([...second.keys()].sort(), [...first.keys()].map(map).sort(), `${name}: alpha artifact paths`);
  for (const [path, bytes] of first) {
    if (bytes.equals(second.get(map(path)))) identical++;
    else differing.add(`${name}:${path}`);
  }
}
for (const path of ['dsh-client-ui-settings/package/lib/client.js', 'dsh-client-ui-settings/package/lib/index.js',
  'dsh-client-ui-slots/package/lib/client.js', 'dsh-client-ui-slots/package/lib/index.js',
  'dsh-tool-registry-native/package/lib/index.js', 'dsh-tool-subagent/package/lib/model-selection-settings.js',
  'dsh-app-boot/package/lib/worker/profile-resolution-bootstrap.js']) {
  const name = path.split('/')[0];
  const artifact = path.slice(name.length + 1);
  const first = builds.get(`${versions[0]}/${name}`).get(artifact);
  const second = builds.get(`${versions[1]}/${name}`).get(artifact);
  assert(first && second, `${path}: missing from captured builds (${Boolean(first)}/${Boolean(second)})`);
  assert(first.equals(second), `${path}: expected byte-identical across alpha.3/.4`);
}
for (const path of ['dsh-tools/package/lib/index.js', 'dsh-tools/package/lib/pipeline.js',
  `dsh-tools/package/lib/${CHUNK[versions[0]]}`, 'dsh-tool-subagent/package/lib/index.js',
  'dsh-tool-registry-ptc/package/lib/index.js', 'dsh-subagent/package/lib/index.js',
  'dsh-error/package/lib/index.js', 'dsh-app-boot/package/lib/index.js',
  'dsh-subagent-fork-in-process/package/lib/index.js']) {
  const name = path.split('/')[0];
  const artifact = path.slice(name.length + 1);
  const mirrored = artifact.replace(CHUNK[versions[0]], CHUNK[versions[1]]);
  assert(!builds.get(`${versions[0]}/${name}`).get(artifact).equals(builds.get(`${versions[1]}/${name}`).get(mirrored)),
    `${path}: expected byte-different between alpha.3/.4`);
}
console.log(`alpha.3 vs alpha.4: ${identical} lib artifacts byte-identical, ${differing.size} differ ([${[...differing].map(path => path.split(':')[0]).join(', ')}]; tools shared chunk renamed ${CHUNK[versions[0]]} -> ${CHUNK[versions[1]]})`);

// Guard-facing contracts, checked on the verified release bytes of both builds.
const code = (version, name, path) => builds.get(`${version}/${name}`).get(path).toString('utf8');
for (const version of versions) {
  const toolsIndex = code(version, 'dsh-tools', 'package/lib/index.js');
  const toolsShared = code(version, 'dsh-tools', `package/lib/${CHUNK[version]}`);
  const pipelineStub = code(version, 'dsh-tools', 'package/lib/pipeline.js');
  for (const marker of ['var ToolsService = class extends Service {', 'static Config = z.object({', 'mode: z.never()',
    'get(name, scope) {', 'getAll(scope) {', 'setRoot(registry) {', 'async execute(input) {',
    'new ToolExecutionPipeline(this.ctx, {', 'var ToolArgsError = class extends HarnessError {',
    'invalid arguments: ${violations.join("; ")}', '"INVALID_ARGS"', 'this.name = "ToolArgsError"']) {
    assert(toolsIndex.includes(marker), `dsh-tools@${version}: contract missing ${JSON.stringify(marker)}`);
  }
  assert(toolsIndex.includes('selectRoot(scope) {'), `dsh-tools@${version}: selectRoot API`);
  assert(toolsShared.includes('var ToolExecutionPipeline = class {') &&
    toolsShared.includes('resolveExecution(exec) {') &&
    toolsShared.includes('return this.source.get(exec.name, exec.agent, exec.toolStep);') &&
    toolsShared.includes('async prepare(') && toolsShared.includes('async dispatch('),
    `dsh-tools@${version}: ToolExecutionPipeline contract`);
  assert(toolsShared.includes('var NativeToolRegistry = class {') &&
    toolsShared.includes('var AgentToolRegistry = class extends NativeToolRegistry {'),
    `dsh-tools@${version}: registry classes`);
  // The pipeline subpath export set itself differs: alpha.4 drops toolErrorMessage.
  const pipelineExports = { '0.2.3-alpha.3': ['ToolStep', 'ToolEntries', 'NativeToolRegistry', 'toolErrorMessage',
    'DEFAULT_MAX_PARALLEL_TOOL_CALLS', 'AgentToolRegistry', 'executeToolBatch', 'ToolExecutionPipeline'],
    '0.2.3-alpha.4': ['ToolStep', 'ToolEntries', 'NativeToolRegistry', 'DEFAULT_MAX_PARALLEL_TOOL_CALLS',
      'AgentToolRegistry', 'executeToolBatch', 'ToolExecutionPipeline'] };
  for (const exported of pipelineExports[version]) {
    assert(pipelineStub.includes(exported), `dsh-tools@${version}: pipeline export ${exported}`);
  }
  for (const exported of Object.values(pipelineExports).flat()) {
    assert(pipelineStub.includes(exported) === pipelineExports[version].includes(exported),
      `dsh-tools@${version}: unexpected pipeline export ${exported}`);
  }
  assert(pipelineStub.includes(`./${CHUNK[version]}`), `dsh-tools@${version}: pipeline stub chunk import`);

  const native = code(version, 'dsh-tool-registry-native', 'package/lib/index.js');
  for (const marker of ['from "@deepseek-ai/dsh-tools/pipeline"', 'const name = "native-tool-registry"',
    'const inject = ["tools"]', 'ctx.tools.setRoot(new NativeToolRegistry())']) {
    assert(native.includes(marker), `dsh-tool-registry-native@${version}: contract missing ${JSON.stringify(marker)}`);
  }

  const ptc = code(version, 'dsh-tool-registry-ptc', 'package/lib/index.js');
  for (const marker of ['var PtcToolRegistry = class {',
    'this.pipeline = new ToolExecutionPipeline(ctx, { get: (called, scope, toolStep) => this.binding(called, scope, toolStep) });',
    'this.entry = createRunCodeTransport(', 'name === this.entry.name ? this.entry : void 0',
    'mountRoot() {', 'yield ctx.tools.setRoot(registry);', 'PtcToolRegistry, apply']) {
    assert(ptc.includes(marker), `dsh-tool-registry-ptc@${version}: contract missing ${JSON.stringify(marker)}`);
  }

  const subagent = code(version, 'dsh-tool-subagent', 'package/lib/index.js');
  for (const marker of ['const name = "tool-subagent"', 'toolName: z.string().default("subagent")',
    'config.toolName ?? "subagent"', 'ctx.tools.register(definition)', 'new SubagentError(',
    '"MODEL_SELECTION_DISABLED"', '"MODEL_ROUTE_NOT_ALLOWED"', 'child model selection is disabled for this tool instance',
    'child LLM `provider` and `model` must be supplied together.',
    'child LLM `reasoning_effort` requires both `provider` and `model`; supply both or omit all three fields.',
    'new ToolArgsError(', 'const: "activation"', 'presentationMeta',
    'child LLM route "${provider}/${model}" is not allowed by the current subagent model selection setting`',
    '"; while subagent model selection is disabled, explicit selection is limited to the parent route"',
    'Call `list_subagent_models`, if available, to see the routes you may select.']) {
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
}
// alpha.4-only ToolsService base-root/environments layer; alpha.3 must not have it.
const alpha3Tools = code(versions[0], 'dsh-tools', 'package/lib/index.js');
const alpha4Tools = code(versions[1], 'dsh-tools', 'package/lib/index.js');
assert(alpha4Tools.includes('selectBaseRoot(scope) {') && alpha4Tools.includes('const root = this.selectBaseRoot(scope);') &&
  alpha4Tools.includes('this.environments.get('),
  'dsh-tools@alpha.4: selectBaseRoot + environments overlay');
assert(!alpha3Tools.includes('selectBaseRoot') && !alpha3Tools.includes('this.environments.get('),
  'dsh-tools@alpha.3: no selectBaseRoot/environments layer');
// Old (alpha.3) parent shape: no environment concept anywhere in the tools service; the exec fields
// the registry adapter's parent proof reads (toolStep/token/parent/schema/definition/rootCallId) are
// stable in the shared pipeline chunk of both builds; selectRoot is the base root on alpha.3.
const alpha3Shared = code(versions[0], 'dsh-tools', `package/lib/${CHUNK[versions[0]]}`);
const alpha4Shared = code(versions[1], 'dsh-tools', `package/lib/${CHUNK[versions[1]]}`);
assert(!alpha3Tools.includes('environment') && alpha4Tools.includes('environment'),
  'dsh-tools: environment concept is alpha.4-only in the tools service');
for (const marker of ['exec.token', 'exec.toolStep', 'exec.parent', 'exec.schema', 'exec.definition', 'rootCallId']) {
  assert(alpha3Shared.includes(marker) && alpha4Shared.includes(marker),
    `dsh-tools shared chunk: parent-proof exec field ${marker} must exist in both builds`);
}
assert(!alpha3Shared.includes('exec.environment') && !alpha4Shared.includes('exec.environment'),
  'dsh-tools shared chunk: no exec.environment in either build');
// PTC environment binding is an alpha.4 addition; the error/async_hooks imports likewise.
const alpha3Ptc = code(versions[0], 'dsh-tool-registry-ptc', 'package/lib/index.js');
const alpha4Ptc = code(versions[1], 'dsh-tool-registry-ptc', 'package/lib/index.js');
assert(!alpha3Ptc.includes('environment: "bound"') && !alpha3Ptc.includes('from "@deepseek-ai/dsh-error"') &&
  !alpha3Ptc.includes('node:async_hooks'), 'dsh-tool-registry-ptc@alpha.3: no bound environment/dsh-error/async_hooks');
assert(alpha4Ptc.includes('environment: "bound"') && alpha4Ptc.includes('from "@deepseek-ai/dsh-error"') &&
  alpha4Ptc.includes('node:async_hooks'), 'dsh-tool-registry-ptc@alpha.4: bound environment + dsh-error + async_hooks');
// alpha.3 old parent shape: PTC entry carries no environment passthrough and binding identity is
// plain entry equality; alpha.4 adds options.environment passthrough plus derivesFrom/offersBinding.
assert(!alpha3Ptc.includes('options.environment') && !alpha3Ptc.includes('derivesFrom') &&
  !alpha3Ptc.includes('offersBinding'), 'dsh-tool-registry-ptc@alpha.3: old parent shape without environment/origin');
assert(alpha4Ptc.includes('options.environment') && alpha4Ptc.includes('derivesFrom') &&
  alpha4Ptc.includes('offersBinding'), 'dsh-tool-registry-ptc@alpha.4: environment passthrough + origin derivation');
// The per-version route-discovery hint split against the audited alpha.2 fixture.
const alpha2Subagent = (await fs.readFile(new URL('alpha2/subagent.js', fixtureUrl))).toString();
assert(alpha2Subagent.includes('Call `list_subagent_models` to see the routes you may select.') &&
  !alpha2Subagent.includes(', if available, to see the routes'), 'alpha.2 fixture: pre-if-available hint wording');

// Fixtures: write the selected unmodified artifacts, or verify the committed copies.
const copied = { [versions[0]]: [], [versions[1]]: [] };
for (const [name, files] of Object.entries(selected)) {
  for (const [index, version] of versions.entries()) {
    for (const [source, destination] of files.filter(([, destination]) =>
      destination === CHUNK[version] || !destination.startsWith('shared-'))) {
      const bytes = builds.get(`${version}/${name}`).get(source);
      assert(bytes, `${name}@${version}: missing ${source}`);
      copied[version].push({ file: destination, Hash: createHash('sha256').update(bytes).digest('hex').toUpperCase() });
      const directory = index === 0 ? 'alpha3' : 'alpha4';
      if (writeFixtures) await fs.writeFile(new URL(`${directory}/${destination}`, fixtureUrl), bytes);
      else assert((await fs.readFile(new URL(`${directory}/${destination}`, fixtureUrl))).equals(bytes),
        `${directory}/${destination}: fixture differs from verified npm artifact`);
    }
  }
}
if (writeFixtures) {
  for (const [index, version] of versions.entries()) {
    const directory = index === 0 ? 'alpha3' : 'alpha4';
    const hostSchemastery = provenance.find(entry => entry.name === '@deepseek-ai/schemastery' && entry.role === `${version} Host Schemastery`);
    await fs.writeFile(new URL(`${directory}/sha256.json`, fixtureUrl),
      `${JSON.stringify(copied[version], null, 2)}\n`);
    await fs.writeFile(new URL(`${directory}/provenance.json`, fixtureUrl),
      `${JSON.stringify({
        versions: [version],
        packages: [...provenance.filter(entry => entry.version === version), hostSchemastery],
        note: 'Official npm tarballs were SHA-512 verified against registry metadata before selected unmodified JavaScript files were copied. The audit script reads files as data; offline tests separately run selected artifacts in a VM with mocked host services, never on a DSH 0.2.3 alpha installation.'
      }, null, 2)}\n`);
  }
}
console.log(`Verified ${provenance.length} official npm tarballs; extraction byte-checked (${extractionFiles} files); ${copied[versions[0]].length}+${copied[versions[1]].length} selected alpha.3/.4 fixtures ${writeFixtures ? 'written' : 'match'}; registry/pipeline/Native/PTC/subagent, app-boot and UI contracts audited statically.`);
