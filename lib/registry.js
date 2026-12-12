// DSH 0.2.3-alpha.3/.4 and 0.3.0-rc.1 select scoped registry roots.
// Use the captured definition and existing ToolStep, never capture a new step.
export const usesRegistryRoots = version => version === '0.2.3-alpha.3' || version === '0.2.3-alpha.4' || version === '0.3.0-rc.1';

export function createRegistryAdapter(ctx, Pipeline, version) {
  const tools = ctx.tools;
  // Alpha.3 selects the base root directly; alpha.4 and 0.3.0-rc.1 may project it through an overlay registry.
  const overlaysBase = version !== '0.2.3-alpha.3';
  // 0.3.0-rc.1 renamed the environment concept to host (definition.host, exec.host, parent.host).
  const usesHostTerm = version === '0.3.0-rc.1';
  if (typeof Pipeline !== 'function' || typeof tools?.selectRoot !== 'function' || typeof tools.get !== 'function' ||
      (overlaysBase && typeof tools.selectBaseRoot !== 'function')) throw new Error('unsupported tool registry contract');
  const activePrograms = new WeakMap();
  // The environment/host target a call was prepared with; undefined selects the local environment.
  const callTarget = exec => usesHostTerm ? exec.host : exec.environment;
  const baseRoot = (agent, root) => overlaysBase ? tools.selectBaseRoot(agent) : root;

  function observeProgram(exec, next) {
    if (exec.parent !== undefined || !exec.agent) return next();
    let program;
    try {
      const root = tools.selectRoot(exec.agent);
      const base = baseRoot(exec.agent, root);
      if (base?.constructor?.name === 'PtcToolRegistry' && base.get(exec.name, exec.agent) === base.entry &&
          base.entry && (exec.definition === base.entry || exec.definition?.origin === base.entry) &&
          tools.get(exec.name, exec.agent) === exec.definition &&
          (exec.toolStep === undefined || (exec.toolStep.agent === exec.agent && exec.toolStep.declares(exec.definition))) &&
          base.pipeline?.constructor === Pipeline && typeof base.pipeline.resolveExecution === 'function') {
        program = { exec, root, base, source: base.pipeline, definition: exec.definition, target: callTarget(exec) };
        activePrograms.set(exec.token, program);
      }
    } catch { /* unknown or unavailable registry */ }
    if (!program) return next();
    return (async () => {
      try { return await next(); }
      finally { activePrograms.delete(exec.token); }
    })();
  }

  function capture(exec) {
    try {
      const tool = exec.definition;
      // Independent delegation targets no environment and runs under any environment selection.
      if (tool?.name !== exec.name || !exec.agent ||
          (usesHostTerm ? (tool.host !== 'independent' || exec.host !== undefined) :
            overlaysBase && (tool.environment !== 'independent' || exec.environment !== undefined)) ||
          (exec.toolStep !== undefined && exec.toolStep.agent !== exec.agent)) return undefined;
      const root = tools.selectRoot(exec.agent);
      const base = baseRoot(exec.agent, root);
      const { name, agent, toolStep, parent, schema, callId, rootCallId } = exec;
      let pipelineContext;
      let stillAdmitted;
      if (parent === undefined) {
        if (base?.constructor?.name !== 'NativeToolRegistry') return undefined;
        pipelineContext = tools.ctx;
        stillAdmitted = () => (toolStep === undefined || toolStep.declares(tool)) && tools.get(name, agent) === tool;
      } else {
        const parentToken = overlaysBase ? parent.token : parent;
        const parentTarget = overlaysBase ? callTarget(parent) : undefined;
        const program = activePrograms.get(parentToken);
        if (!program || program.root !== root || program.base !== base || program.exec.agent !== agent ||
            program.exec.toolStep !== toolStep || program.exec.rootCallId !== rootCallId ||
            (overlaysBase && program.exec.target !== parentTarget)) return undefined;
        // Only a live call of this root's program entry proves which registry owns the binding.
        pipelineContext = program.source.ctx;
        stillAdmitted = () => (!overlaysBase || (parent.token === parentToken && callTarget(parent) === parentTarget)) &&
          activePrograms.get(parentToken) === program && program.base.pipeline === program.source &&
          tools.get(program.exec.name, agent) === program.definition && program.source.resolveExecution(exec) === tool;
      }
      if (!pipelineContext) return undefined;
      const current = () => {
        try {
          return exec.definition === tool && exec.name === name && exec.agent === agent && exec.toolStep === toolStep &&
            exec.parent === parent && exec.schema === schema && exec.callId === callId && exec.rootCallId === rootCallId &&
            ctx.tools.selectRoot(agent) === root && baseRoot(agent, root) === base && stillAdmitted();
        } catch { return false; }
      };
      if (!current()) return undefined;
      const pipeline = new Pipeline(pipelineContext, {
        get(called, scope, step) {
          return called === name && scope === agent && step === toolStep && current() ? tool : undefined;
        },
        reject(input) {
          if (input.name !== name || input.agent !== agent || input.toolStep !== toolStep || input.parent !== parent ||
              input.schema !== schema || input.callId !== callId || input.rootCallId !== rootCallId || !current()) {
            return new Error('subagent retry execution context changed');
          }
          return undefined;
        }
      });
      return { tool, pipeline, current };
    } catch { return undefined; }
  }

  return { capture, observeProgram };
}
