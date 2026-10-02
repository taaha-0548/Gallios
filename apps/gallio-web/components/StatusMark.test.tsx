import { render } from '@testing-library/react';
import { describe, it, expect } from 'vitest';
import { StatusMark, type StatusMarkShape } from './StatusMark';

// The point of StatusMark is that shape carries meaning without colour, so
// the test is that each shape is a structurally different drawing, not that
// it has a particular colour.
function markup(shape: StatusMarkShape) {
  const { container } = render(<StatusMark tone="success" shape={shape} />);
  return container.querySelector('svg')!;
}

describe('StatusMark', () => {
  it('draws solid as one filled circle', () => {
    const svg = markup('solid');
    const circle = svg.querySelector('circle')!;
    expect(svg.getAttribute('data-shape')).toBe('solid');
    expect(circle.getAttribute('fill')).not.toBe('none');
    expect(circle.getAttribute('stroke')).toBeNull();
  });

  it('draws ring as an outline with no fill and no dashes', () => {
    const circle = markup('ring').querySelector('circle')!;
    expect(circle.getAttribute('fill')).toBe('none');
    expect(circle.getAttribute('stroke')).not.toBeNull();
    expect(circle.getAttribute('stroke-dasharray')).toBeNull();
  });

  it('draws dashed-ring as a dashed outline', () => {
    const circle = markup('dashed-ring').querySelector('circle')!;
    expect(circle.getAttribute('fill')).toBe('none');
    expect(circle.getAttribute('stroke-dasharray')).toBeTruthy();
  });

  it('draws half as an outline plus a filled half', () => {
    const svg = markup('half');
    expect(svg.querySelector('circle')!.getAttribute('fill')).toBe('none');
    expect(svg.querySelector('path')!.getAttribute('fill')).not.toBe('none');
  });

  it('gives every shape a different drawing, so none can be mistaken for another in greyscale', () => {
    const signatures = (['solid', 'half', 'ring', 'dashed-ring'] as const).map((s) => {
      const svg = markup(s);
      return [
        svg.querySelectorAll('path').length,
        svg.querySelector('circle')?.getAttribute('fill') === 'none',
        Boolean(svg.querySelector('circle')?.getAttribute('stroke-dasharray')),
      ].join('|');
    });
    expect(new Set(signatures).size).toBe(4);
  });

  it('is decorative: hidden from assistive technology', () => {
    expect(markup('solid').getAttribute('aria-hidden')).toBe('true');
  });
});
