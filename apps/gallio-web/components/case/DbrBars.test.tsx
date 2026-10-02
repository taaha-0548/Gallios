import { render, screen, within } from '@testing-library/react';
import { describe, it, expect } from 'vitest';
import { DbrBars } from './DbrBars';
import { SBP_DBR_GUIDANCE_LIMIT, computeDbrRatio } from '@/lib/policy';
import type { DbrBreakdown } from '@/lib/types/case';

function breakdown(newInstalmentPKR: number): DbrBreakdown {
  const base = { netIncomePKR: 148250, existingInstalmentsPKR: 20000, cardObligationPKR: 15000, rentPKR: 0, newInstalmentPKR };
  return { ...base, dbrRatio: computeDbrRatio(base) };
}

const widthOf = (el: HTMLElement) => parseFloat(el.style.width);

describe('DbrBars', () => {
  const requested = breakdown(38190);
  const offer = breakdown(23869);

  it('sizes every segment as its share of a bar that spans 1.5x the SBP limit', () => {
    render(<DbrBars requested={requested} offer={offer} />);
    const segments = screen.getAllByTestId('dbr-segment');
    // Two rows of existing, cards and the new instalment (rent is zero so it is left out).
    expect(segments).toHaveLength(6);

    const barRange = 148250 * SBP_DBR_GUIDANCE_LIMIT * 1.5; // Rs 88,950
    expect(widthOf(segments[0])).toBeCloseTo((20000 / barRange) * 100, 1); // existing loan
    expect(widthOf(segments[1])).toBeCloseTo((15000 / barRange) * 100, 1); // cards
    expect(widthOf(segments[2])).toBeCloseTo((38190 / barRange) * 100, 1); // requested instalment
    expect(widthOf(segments[5])).toBeCloseTo((23869 / barRange) * 100, 1); // offer instalment
  });

  it('draws the limit line at the same place on every row, two thirds of the way along', () => {
    render(<DbrBars requested={requested} offer={offer} />);
    const lines = screen.getAllByTestId('dbr-limit-line');
    expect(lines).toHaveLength(2);
    for (const line of lines) expect(parseFloat(line.style.left)).toBeCloseTo(66.67, 1);
  });

  it('puts a segment that crosses the limit line past it, and one that does not short of it', () => {
    render(<DbrBars requested={requested} offer={offer} />);
    const rows = screen.getAllByTestId('dbr-limit-line').map((line) => line.parentElement!);
    const total = (row: HTMLElement) =>
      within(row)
        .getAllByTestId('dbr-segment')
        .reduce((sum, s) => sum + widthOf(s), 0);

    expect(total(rows[0])).toBeGreaterThan(66.67); // 49.4% at the requested amount
    expect(total(rows[1])).toBeLessThan(66.67); // 39.7% at the offer
  });

  it('prints the debt burden beside each bar, over the limit in the danger colour', () => {
    render(<DbrBars requested={requested} offer={offer} />);
    expect(screen.getByText('49.4%').className).toContain('text-danger');
    expect(screen.getByText('39.7%').className).toContain('text-success');
  });

  it('shows one row when there is no offer to compare', () => {
    render(<DbrBars requested={requested} offer={null} />);
    expect(screen.getAllByTestId('dbr-limit-line')).toHaveLength(1);
    expect(screen.queryByText('At recommended offer')).not.toBeInTheDocument();
  });
});
