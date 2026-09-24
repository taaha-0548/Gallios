export interface StaffIdentity {
  id: string;
  displayName: string;
  role: 'underwriter' | 'ops_admin';
}

export interface StaffSession {
  accessToken: string;
  staff: StaffIdentity;
}

const STORAGE_KEY = 'gallio.staffSession';
const SESSION_COOKIE_HINT = 'gallio.hasSession';
let cached: StaffSession | null = null;

export function getStaffSession(): StaffSession | null {
  if (cached) return cached;
  if (typeof window === 'undefined') return null;
  const raw = window.sessionStorage.getItem(STORAGE_KEY);
  if (!raw) return null;
  try {
    cached = JSON.parse(raw) as StaffSession;
    return cached;
  } catch {
    return null;
  }
}

export function setStaffSession(session: StaffSession): void {
  cached = session;
  if (typeof window !== 'undefined') {
    window.sessionStorage.setItem(STORAGE_KEY, JSON.stringify(session));
  }
  if (typeof document !== 'undefined') {
    document.cookie = `${SESSION_COOKIE_HINT}=1; path=/`;
  }
}

export function clearStaffSession(): void {
  cached = null;
  if (typeof window !== 'undefined') {
    window.sessionStorage.removeItem(STORAGE_KEY);
  }
  if (typeof document !== 'undefined') {
    document.cookie = `${SESSION_COOKIE_HINT}=; path=/; expires=Thu, 01 Jan 1970 00:00:00 GMT`;
  }
}
