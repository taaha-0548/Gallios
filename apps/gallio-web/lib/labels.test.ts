import { describe, it, expect, vi } from 'vitest';
import { getFlagMeta, getReasonLabel, getRiskSegmentLabel, FLAG_LABELS } from './labels';

describe('getFlagMeta', () => {
  it('gives every real hard-stop flag "hard_stop" severity', () => {
    // Regression test for the bug this dictionary replaces: severity used to
    // be detected by checking for an uppercase "HARD_STOP" substring, which
    // never matched because every real flag is lowercase snake_case.
    expect(getFlagMeta('high_dti_hard_stop').severity).toBe('hard_stop');
    expect(getFlagMeta('active_default').severity).toBe('hard_stop');
  });

  it('gives a known warning flag "warning" severity, not the default "info"', () => {
    expect(getFlagMeta('elevated_dti').severity).toBe('warning');
  });

  it('falls back to a humanised label at "info" severity for an unrecognised code', () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const meta = getFlagMeta('some_new_flag_not_in_the_dictionary');
    expect(meta.severity).toBe('info');
    expect(meta.label).toBe('Some new flag not in the dictionary');
    warnSpy.mockRestore();
  });

  it('has an explanation for every entry (used by ReasonList evidence blocks)', () => {
    for (const [code, meta] of Object.entries(FLAG_LABELS)) {
      expect(meta.explanation, `${code} is missing an explanation`).not.toBe('');
    }
  });
});

describe('getReasonLabel / getRiskSegmentLabel', () => {
  it('labels the normal-recommendation reason code', () => {
    expect(getReasonLabel('model_assessment')).toBe('Assessed by credit model');
  });

  it('falls back to a humanised label for an unrecognised reason code', () => {
    expect(getReasonLabel('some_new_reason')).toBe('Some new reason');
  });

  it('maps every real risk segment to its recommendation label', () => {
    expect(getRiskSegmentLabel('low_risk')).toBe('Approve');
    expect(getRiskSegmentLabel('medium_risk')).toBe('Refer to analyst');
    expect(getRiskSegmentLabel('high_risk')).toBe('Decline');
    expect(getRiskSegmentLabel('declined')).toBe('Decline');
  });
});
