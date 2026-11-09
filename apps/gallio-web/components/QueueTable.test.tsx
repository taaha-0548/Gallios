import { render, screen, within } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';
import { QueueTable } from './QueueTable';
import { MOCK_CASE_SUMMARIES } from '@/lib/mock/cases';

// A jsdom render test, not just a data-layer test — this is the thing curl
// against the dev server can't verify (it never executes client JS, so it
// only ever sees the pre-hydration loading skeleton). This confirms the
// TanStack Table wiring actually turns CaseSummary[] into real rows.
// Phones get a card per case as well, and jsdom applies no CSS, so both
// layouts render: these tests look inside the table.
const table = () => within(screen.getByRole('table'));

describe('QueueTable', () => {
  it('renders a row with real applicant data for every mock case', () => {
    render(
      <QueueTable
        data={MOCK_CASE_SUMMARIES}
        onRowClick={() => {}}
        onAssignToMe={() => {}}
        rowSelection={{}}
        onRowSelectionChange={() => {}}
      />,
    );
    expect(table().getByText('Ahmed Raza')).toBeInTheDocument();
    expect(table().getByText('APP-2026-00481')).toBeInTheDocument();
    expect(table().getAllByText(/•••••••/).length).toBeGreaterThan(0);
  });

  it('never renders a full, unmasked CNIC', () => {
    render(
      <QueueTable
        data={MOCK_CASE_SUMMARIES}
        onRowClick={() => {}}
        onAssignToMe={() => {}}
        rowSelection={{}}
        onRowSelectionChange={() => {}}
      />,
    );
    for (const c of MOCK_CASE_SUMMARIES) {
      // getMockCaseById's full CNIC includes a 7-digit serial that should
      // never appear verbatim in the DOM — only the masked form should.
      const full = c.cnicMasked.replace('•••••••', '\\d{7}');
      expect(document.body.textContent).not.toMatch(new RegExp(full));
    }
  });

  it('calls onRowClick with the clicked case when a row is clicked', async () => {
    const onRowClick = vi.fn();
    render(
      <QueueTable
        data={MOCK_CASE_SUMMARIES.slice(0, 1)}
        onRowClick={onRowClick}
        onAssignToMe={() => {}}
        rowSelection={{}}
        onRowSelectionChange={() => {}}
      />,
    );
    table().getByText('Ahmed Raza').closest('tr')?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(onRowClick).toHaveBeenCalledWith(MOCK_CASE_SUMMARIES[0]);
  });

  it('shows an "Assign to me" hover action for an unassigned case', () => {
    const unassigned = MOCK_CASE_SUMMARIES.find((c) => c.assignedTo === null)!;
    render(
      <QueueTable
        data={[unassigned]}
        onRowClick={() => {}}
        onAssignToMe={() => {}}
        rowSelection={{}}
        onRowSelectionChange={() => {}}
      />,
    );
    expect(table().getByText('Unassigned')).toBeInTheDocument();
    expect(table().getByText('Assign to me')).toBeInTheDocument();
  });

  it('renders loading skeleton rows, not data, while isLoading is true', () => {
    render(
      <QueueTable
        data={MOCK_CASE_SUMMARIES}
        isLoading
        onRowClick={() => {}}
        onAssignToMe={() => {}}
        rowSelection={{}}
        onRowSelectionChange={() => {}}
      />,
    );
    expect(screen.queryByText('Ahmed Raza')).not.toBeInTheDocument();
  });
});
