import { describe, expect, it, vi } from 'vitest';
import { decodeSnapshotResponse, projectSnapshot } from '../src/server/herdr/projector.js';

/** Raw herdr wire shapes (snake_case) as session.snapshot returns them. */
function rawSnapshot(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    protocol: 16,
    workspaces: [
      { workspace_id: 'ws-a', number: 1, label: 'herdr' },
      { workspace_id: 'ws-b', number: 2, label: 'herdr-f1' },
      { workspace_id: 'ws-empty', number: 3, label: 'no-agents' },
    ],
    tabs: [
      { tab_id: 'tab-1', workspace_id: 'ws-a', label: 'core' },
      { tab_id: 'tab-2', workspace_id: 'ws-a', label: '', title: 'socket', name: 'ignored' },
      { tab_id: 'tab-3', workspace_id: 'ws-b', label: null, title: null, name: 'dashboard' },
    ],
    agents: [
      {
        terminal_id: 't1', pane_id: 'p1', workspace_id: 'ws-a', tab_id: 'tab-1',
        agent_status: 'working', display_agent: 'claude', focused: false,
        agent_session: { source: 'herdr:claude', kind: 'id', value: 'uuid-1' },
      },
      {
        terminal_id: 't2', pane_id: 'p2', workspace_id: 'ws-a', tab_id: 'tab-2',
        agent_status: 'idle', agent: 'codex', focused: true,
        agent_session_id: 'legacy-session',
      },
      {
        terminal_id: 't3', pane_id: 'p3', workspace_id: 'ws-b', tab_id: 'tab-3',
        agent_status: 'blocked', name: 'aider',
      },
      // unknown status → filtered out entirely
      { terminal_id: 't4', pane_id: 'p4', workspace_id: 'ws-b', tab_id: 'tab-3', agent_status: 'unknown' },
      // missing tab → falls back to pane id; missing kind → 'Agent'
      { terminal_id: 't5', pane_id: 'p5', workspace_id: 'ws-b', agent_status: 'done' },
    ],
    focused_pane_id: 'p3',
    ...overrides,
  };
}

describe('projectSnapshot', () => {
  it('projects workspaces with agents into ordered teams', () => {
    const snapshot = projectSnapshot(rawSnapshot());
    expect(snapshot.teams.map(team => team.id)).toEqual(['ws-a', 'ws-b']);
    expect(snapshot.teams.map(team => team.label)).toEqual(['herdr', 'herdr-f1']);
    expect(snapshot.teams[0].agents.map(agent => agent.terminalID)).toEqual(['t1', 't2']);
    expect(snapshot.teams[1].agents.map(agent => agent.terminalID)).toEqual(['t3', 't5']);
  });

  it('maps labels, kinds, focus, and session references', () => {
    const [teamA, teamB] = projectSnapshot(rawSnapshot()).teams;
    const [t1, t2] = teamA.agents;
    expect(t1.tabLabel).toBe('core');
    expect(t1.agentKind).toBe('claude');
    expect(t1.agentSessionReference).toBe('herdr:claude|id|uuid-1');
    expect(t1.isFocused).toBe(false);
    expect(t2.tabLabel).toBe('socket'); // empty label falls through to title
    expect(t2.agentKind).toBe('codex');
    expect(t2.agentSessionReference).toBe('legacy-session');
    expect(t2.isFocused).toBe(true); // focused flag
    const [t3, t5] = teamB.agents;
    expect(t3.tabLabel).toBe('dashboard'); // label/title null falls through to name
    expect(t3.driverLabel).toBe('aider');
    expect(t3.agentKind).toBe('Agent'); // a name is not a kind
    expect(t3.isFocused).toBe(true); // focused_pane_id === p3
    expect(t5.tabLabel).toBe('p5'); // no tab id → pane id
    expect(t5.agentKind).toBe('Agent');
    expect(t5.agentSessionReference).toBeNull();
  });

  describe('agent label precedence', () => {
    function labelOf(agent: Record<string, unknown>): string {
      const snapshot = projectSnapshot(rawSnapshot({
        agents: [{ terminal_id: 'x', pane_id: 'px', workspace_id: 'ws-a', agent_status: 'idle', ...agent }],
      }));
      return snapshot.teams[0].agents[0].driverLabel;
    }

    it('keeps the detected kind apart from the label', () => {
      const snapshot = projectSnapshot(rawSnapshot({
        agents: [{
          terminal_id: 'x', pane_id: 'px', workspace_id: 'ws-a', agent_status: 'idle',
          agent: 'claude', terminal_title: 'fix flaky test',
        }],
      }));
      const [agent] = snapshot.teams[0].agents;
      expect(agent.driverLabel).toBe('fix flaky test');
      expect(agent.agentKind).toBe('claude');
    });

    it('prefers the pane name over the detected kind', () => {
      expect(labelOf({ agent: 'claude', name: 'reviewer' })).toBe('reviewer');
    });

    it('prefers display_agent over the pane name', () => {
      expect(labelOf({ display_agent: 'Planner', name: 'reviewer', agent: 'claude' })).toBe('Planner');
    });

    it('prefers the pane name over the pane title', () => {
      expect(labelOf({ name: 'reviewer', title: 'scratch', agent: 'claude' })).toBe('reviewer');
    });

    it('uses the pane title when there is no name', () => {
      expect(labelOf({ title: 'scratch', terminal_title: 'fix flaky test', agent: 'claude' })).toBe('scratch');
    });

    it('uses the raw terminal title without its status glyph when none is stripped', () => {
      expect(labelOf({ terminal_title: '✳ Nono sandbox AWS credential lifetime', agent: 'claude' }))
        .toBe('Nono sandbox AWS credential lifetime');
    });

    it('uses the stripped terminal title when there is no name', () => {
      expect(labelOf({ name: '  ', terminal_title_stripped: 'fix flaky test', agent: 'claude' }))
        .toBe('fix flaky test');
    });

    it('falls back to the kind when nothing else is set', () => {
      expect(labelOf({ name: null, terminal_title_stripped: '', agent: 'claude' })).toBe('claude');
    });
  });

  it('filters unknown statuses and empty workspaces', () => {
    const snapshot = projectSnapshot(rawSnapshot());
    const ids = snapshot.teams.flatMap(team => team.agents.map(agent => agent.terminalID));
    expect(ids).not.toContain('t4');
    expect(snapshot.teams.find(team => team.id === 'ws-empty')).toBeUndefined();
  });

  it('lists every reported pane as a subscription target, raced or not', () => {
    const snapshot = projectSnapshot(rawSnapshot({
      panes: [{ pane_id: 'p1' }, { pane_id: 'p-shell' }],
    }));
    // p4 holds the unknown-status agent the teams above drop, and p-shell holds
    // no agent at all. Both still have to be watched: herdr reports a status
    // change only to subscribers of that exact pane, so a pane left out here
    // can never announce the agent that later appears on it.
    expect(snapshot.paneIDs).toEqual(expect.arrayContaining(['p1', 'p4', 'p5', 'p-shell']));
    expect(snapshot.teams.flatMap(team => team.agents.map(agent => agent.terminalID)))
      .not.toContain('t4');
  });

  it('falls back to agent panes when the snapshot carries no pane list', () => {
    const snapshot = projectSnapshot(rawSnapshot());
    expect(snapshot.paneIDs).toEqual(['p1', 'p2', 'p3', 'p4', 'p5']);
  });

  it('warns once on the terminal and continues on newer protocols', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      const snapshot = projectSnapshot(rawSnapshot({ protocol: 999 }));
      expect(snapshot.teams).toHaveLength(2);
      expect(warn).toHaveBeenCalledOnce();
      expect(warn.mock.calls[0][0]).toContain('protocol 999');
      // The warning is per protocol version, not per snapshot refresh.
      projectSnapshot(rawSnapshot({ protocol: 999 }));
      expect(warn).toHaveBeenCalledOnce();
    } finally {
      warn.mockRestore();
    }
  });

  it('rejects a missing protocol number', () => {
    expect(() => projectSnapshot(rawSnapshot({ protocol: undefined })))
      .toThrowError(/Unsupported Herdr protocol undefined/);
  });

  it('rejects malformed snapshots', () => {
    expect(() => projectSnapshot(null)).toThrowError(/malformed snapshot/);
    expect(() => projectSnapshot({ protocol: 16 })).toThrowError(/malformed snapshot/);
  });
});

describe('decodeSnapshotResponse', () => {
  it('unwraps a session_snapshot result', () => {
    const envelope = { id: 'snapshot-1', result: { type: 'session_snapshot', snapshot: rawSnapshot() } };
    expect(decodeSnapshotResponse(envelope).teams).toHaveLength(2);
  });

  it('rejects unexpected result types', () => {
    const envelope = { id: 'x', result: { type: 'something_else', snapshot: rawSnapshot() } };
    expect(() => decodeSnapshotResponse(envelope)).toThrowError(/Unsupported Herdr response: something_else/);
  });

  it('rejects a missing result', () => {
    expect(() => decodeSnapshotResponse({ id: 'x' })).toThrowError(/missing result/);
  });
});
