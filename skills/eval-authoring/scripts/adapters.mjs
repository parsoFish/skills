// The only agent-specific code in the runner: one entry per headless agent CLI.
// To add an agent, add an entry with these members, then run one case end to end before shipping it:
//   bin      the executable
//   skills   where it discovers skills, relative to a directory the runner creates outside the workspace
//   tools    the tool list a run gets when the case names none
//   env      extra environment for the child process (optional)
//   argv(o)  the headless invocation; the prompt arrives on stdin. o = { model, tools, maxTurns,
//            maxCostUsd, skillsHome, rule, system } — skillsHome is null in the without-skill run;
//            rule is a standing instruction to add to the agent's own; a judge call has tools []
//            and a system prompt that replaces the agent's own
//   parse(stdout) -> { text: final message, costUsd, loaded: [skills the run loaded successfully], error }

const stripPack = name => String(name).split(':').pop();

export const ADAPTERS = {
  claude: {
    bin: 'claude',
    skills: '.claude/skills',
    tools: ['Read', 'Glob', 'Grep', 'Skill', 'Bash', 'Write', 'Edit'],
    env: { DISABLE_AUTOUPDATER: '1' },
    argv: o => [
      '-p', '--output-format', 'stream-json', '--verbose', '--no-session-persistence',
      // nothing from the host's own setup leaks in: no user settings, skills, plugins or MCP servers
      '--setting-sources', 'project', '--strict-mcp-config',
      // never wait on a person: listed tools are pre-approved, anything else is refused
      '--permission-mode', 'acceptEdits', '--permission-prompts', 'none',
      '--tools', o.tools.join(','),
      ...(o.tools.length ? ['--allowedTools', o.tools.join(',')] : []),
      ...(o.model ? ['--model', o.model] : []),
      ...(o.maxTurns ? ['--max-turns', String(o.maxTurns)] : []),
      ...(o.maxCostUsd ? ['--max-budget-usd', String(o.maxCostUsd)] : []),
      ...(o.skillsHome ? ['--add-dir', o.skillsHome] : []),
      ...(o.rule ? ['--append-system-prompt', o.rule] : []),
      ...(o.system ? ['--system-prompt', o.system] : []),
    ],
    parse(stdout) {
      const asked = new Map(); // tool call id -> skill name; a call that failed loaded nothing
      let result = null;
      for (const line of stdout.split('\n')) {
        if (!line.startsWith('{')) continue;
        let e;
        try { e = JSON.parse(line); } catch { continue; }
        if (e.type === 'result') result = e;
        for (const c of Array.isArray(e.message?.content) ? e.message.content : []) {
          if (c.type === 'tool_use' && c.name === 'Skill' && c.input?.skill) asked.set(c.id, stripPack(c.input.skill));
          if (c.type === 'tool_result' && c.is_error) asked.delete(c.tool_use_id);
        }
      }
      const loaded = new Set(asked.values());
      if (!result) return { text: '', costUsd: 0, loaded: [...loaded], error: 'no result from the agent' };
      const failed = result.is_error || result.subtype !== 'success';
      const error = failed ? (result.subtype !== 'success' ? result.subtype : String(result.result).slice(0, 200)) : null;
      return { text: String(result.result ?? ''), costUsd: result.total_cost_usd ?? 0, loaded: [...loaded], error };
    },
  },
};
