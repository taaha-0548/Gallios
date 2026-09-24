import { render, screen } from '@testing-library/react';
import { describe, it, expect } from 'vitest';
import { Button } from './button';

describe('Button (shadcn smoke test)', () => {
  it('renders its children', () => {
    render(<Button>Request Consent</Button>);
    expect(screen.getByText('Request Consent')).toBeInTheDocument();
  });
});
