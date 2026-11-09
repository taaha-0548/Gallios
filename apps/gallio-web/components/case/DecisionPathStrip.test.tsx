import { fireEvent, render, screen } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';
import { DecisionPathStrip } from './DecisionPathStrip';
import { getDecisionPath } from '@/lib/decisionView';
import { getMockCaseById } from '@/lib/mock/cases';

describe('DecisionPathStrip', () => {
  it('shows every step of a run that completed, none greyed, with the outcome', () => {
    const ahmed = getMockCaseById('APP-2026-00481')!;
    const path = getDecisionPath(ahmed);
    expect(path.stoppedAtIndex).toBeUndefined();

    render(<DecisionPathStrip nodes={path.nodes} outcome="refer" />);
    for (const node of path.nodes) expect(screen.getByText(node.title)).toBeInTheDocument();
    expect(screen.queryByText('Not run')).not.toBeInTheDocument();
    expect(screen.getByRole('img', { name: 'Outcome: Refer' })).toBeInTheDocument();
  });

  it('greys every step after an early stop and attaches the outcome at the step that ran last', () => {
    const tariq = getMockCaseById('APP-2026-00455')!; // declined on a failed policy rule
    const path = getDecisionPath(tariq);
    expect(path.stoppedAtIndex).toBe(2);

    const { container } = render(
      <DecisionPathStrip nodes={path.nodes} stoppedAtIndex={path.stoppedAtIndex} outcome="decline" />,
    );
    expect(screen.getAllByText('Not run')).toHaveLength(2);
    expect(container.querySelectorAll('button.opacity-50')).toHaveLength(2);

    // The fork sits between the last step that ran and the first skipped one.
    const children = Array.from(container.querySelector('div.flex.flex-col')!.lastElementChild!.children);
    const forkIndex = children.findIndex((el) => el.getAttribute('role') === 'img');
    const firstSkipped = children.findIndex((el) => el.tagName === 'BUTTON' && el.className.includes('opacity-50'));
    expect(forkIndex).toBeGreaterThan(-1);
    expect(forkIndex).toBeLessThan(firstSkipped);
  });

  it('reports which step was clicked', () => {
    const ahmed = getMockCaseById('APP-2026-00481')!;
    const path = getDecisionPath(ahmed);
    const onSelectNode = vi.fn();
    render(<DecisionPathStrip nodes={path.nodes} outcome="refer" onSelectNode={onSelectNode} />);

    fireEvent.click(screen.getByText('Affordability'));
    expect(onSelectNode).toHaveBeenCalledWith(path.nodes[3], 3);
  });

  it('takes the top lane for an approve and the bottom lane for everything else', () => {
    const nodes = getDecisionPath(getMockCaseById('APP-2026-00470')!).nodes;
    // The outcome's dot is the fork's circle; the steps' status marks draw circles too.
    const approve = render(<DecisionPathStrip nodes={nodes} outcome="approve" />);
    const approveDot = approve.getByRole('img', { name: /^Outcome:/ }).querySelector('circle')!;
    approve.unmount();
    const refer = render(<DecisionPathStrip nodes={nodes} outcome="refer" />);
    const referDot = refer.getByRole('img', { name: /^Outcome:/ }).querySelector('circle')!;

    expect(Number(approveDot.getAttribute('cy'))).toBeLessThan(Number(referDot.getAttribute('cy')));
  });
});
