import { describe, expect, it } from 'vitest';
import { secondaryLabels } from '../src/web/driver-labels.js';

describe('secondaryLabels', () => {
  it('keeps kind and tab when the driver name does not mention them', () => {
    expect(secondaryLabels('fix flaky test', 'claude', '3')).toEqual({ kind: 'claude', tab: '3' });
  });

  it('matches whole words only', () => {
    expect(secondaryLabels('fix issue 37', 'claude', '3').tab).toBe('3');
    expect(secondaryLabels('fix issue 3', 'claude', '3').tab).toBeNull();
  });

  it('drops a tab named after its agent', () => {
    expect(secondaryLabels('Nono sandbox AWS credential lifetime', 'claude', 'nono sandbox'))
      .toEqual({ kind: 'claude', tab: null });
  });

  it('drops the kind when the driver fell back to it', () => {
    expect(secondaryLabels('claude', 'Claude', 'core')).toEqual({ kind: null, tab: 'core' });
  });

  it('drops blank labels', () => {
    expect(secondaryLabels('reviewer', ' ', '')).toEqual({ kind: null, tab: null });
  });
});
