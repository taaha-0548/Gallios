import type { StaffSession } from './session';

const PLATFORM_CORE_BASE_URL = process.env.NEXT_PUBLIC_PLATFORM_CORE_URL || 'http://localhost:3000';

export async function staffLogin(email: string, password: string): Promise<StaffSession> {
  const response = await fetch(`${PLATFORM_CORE_BASE_URL}/v1/staff-auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password }),
  });

  if (!response.ok) {
    throw new Error('Invalid email or password');
  }

  const data = await response.json();
  return { accessToken: data.accessToken, staff: data.staff };
}
