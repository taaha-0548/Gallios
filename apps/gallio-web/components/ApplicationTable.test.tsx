// apps/gallio-web/components/ApplicationTable.test.tsx
import { render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { describe, it, expect } from 'vitest';
import ApplicationTable from './ApplicationTable';

function wrapper({ children }: { children: React.ReactNode }) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

describe('ApplicationTable', () => {
  it('renders a row per sample application with a consent-status indicator', () => {
    render(
      <ApplicationTable partnerToken="" onNewApplication={() => {}} onSelectApplication={() => {}} />,
      { wrapper },
    );
    expect(screen.getAllByText(/consent required|pending|granted/i).length).toBeGreaterThan(0);
  });

  it('calls onSelectApplication with the clicked row when a row is clicked', () => {
    let selected: unknown = null;
    render(
      <ApplicationTable
        partnerToken=""
        onNewApplication={() => {}}
        onSelectApplication={(app) => {
          selected = app;
        }}
      />,
      { wrapper },
    );
    screen.getAllByRole('row')[1].click(); // row 0 is the header
    expect(selected).not.toBeNull();
  });
});
