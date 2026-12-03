/** The secondary labels an agent row shows under its driver name. Each is
 *  dropped when the driver name already says it, so a tab named after its
 *  agent, or a driver that fell back to its kind, does not read twice. */
export function secondaryLabels(
  driverLabel: string,
  agentKind: string,
  tabLabel: string,
): { kind: string | null; tab: string | null } {
  const repeats = (value: string) => {
    const needle = value.trim();
    if (needle === '') return true;
    // Whole words only, so tab `3` is not swallowed by a driver named `fix issue 37`.
    const escaped = needle.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return new RegExp(`(^|[^\\p{L}\\p{N}])${escaped}($|[^\\p{L}\\p{N}])`, 'iu').test(driverLabel);
  };
  return {
    kind: repeats(agentKind) ? null : agentKind,
    tab: repeats(tabLabel) ? null : tabLabel,
  };
}
