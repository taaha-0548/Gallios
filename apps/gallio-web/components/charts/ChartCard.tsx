// apps/gallio-web/components/charts/ChartCard.tsx — brief §6. Every chart on
// the site is wrapped in this: title, one-line subtitle (time range +
// source), the chart itself, a legend when there's more than one series, and
// a "View as table" toggle that swaps the chart for an accessible table of
// the same data — never a chart-only figure with no accessible fallback.
'use client';

import { useState, type ReactNode } from 'react';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Panel } from '@/components/Surface';
import { Button } from '@/components/ui/button';

export interface ChartCardLegendItem {
  label: string;
  color: string;
}

export function ChartCard({
  title,
  subtitle,
  legend,
  tableColumns,
  tableRows,
  children,
}: {
  title: string;
  subtitle: string;
  legend?: ChartCardLegendItem[];
  /** Column headers for the "View as table" fallback. */
  tableColumns: string[];
  /** One array of cell strings per row, same order as tableColumns. */
  tableRows: string[][];
  children: ReactNode;
}) {
  const [asTable, setAsTable] = useState(false);

  return (
    <Panel className="flex flex-col gap-3 p-4">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h3 className="text-title-sm font-semibold text-text">{title}</h3>
          <p className="mt-0.5 text-caption text-text-tertiary">{subtitle}</p>
        </div>
        <Button variant="ghost" size="sm" onClick={() => setAsTable((v) => !v)}>
          {asTable ? 'View as chart' : 'View as table'}
        </Button>
      </div>

      {legend && legend.length > 1 && (
        <div className="flex flex-wrap items-center gap-3">
          {legend.map((item) => (
            <span key={item.label} className="flex items-center gap-1.5 text-caption text-text-tertiary">
              <span className="h-2 w-2 rounded-full" style={{ backgroundColor: item.color }} />
              {item.label}
            </span>
          ))}
        </div>
      )}

      {asTable ? (
        <Table>
          <TableHeader>
            <TableRow>
              {tableColumns.map((col) => (
                <TableHead key={col}>{col}</TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {tableRows.map((row, i) => (
              <TableRow key={i}>
                {row.map((cell, j) => (
                  <TableCell key={j} className={j > 0 ? 'text-right font-mono tabular-nums' : ''}>
                    {cell}
                  </TableCell>
                ))}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      ) : (
        children
      )}
    </Panel>
  );
}
