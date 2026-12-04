export type PanelRole = 'admin' | 'manager' | 'employee' | 'hr' | 'client' | 'strategist';

/** Normalize any role spelling (DB names, UI codes, aliases) to a panel code. */
const ROLE_CODE: Record<string, PanelRole> = {
  ADMIN: 'admin',
  OWNER: 'admin',
  'SUPER ADMIN': 'admin',
  'SUPER_ADMIN': 'admin',
  MANAGER: 'manager',
  'PROJECT MANAGER': 'manager',
  'PROJECT_MANAGER': 'manager',
  PM: 'manager',
  HR: 'hr',
  'HR MANAGER': 'hr',
  'HR_MANAGER': 'hr',
  STRATEGIST: 'strategist',
  EMPLOYEE: 'employee',
  DEVELOPER: 'employee',
  CLIENT: 'client',
};

function codeOf(name: string | undefined | null): PanelRole | null {
  if (!name) return null;
  const key = String(name).trim().toUpperCase().replace(/_/g, ' ');
  return ROLE_CODE[key] ?? ROLE_CODE[key.replace(/ /g, '_')] ?? null;
}

const PRIORITY: PanelRole[] = ['client', 'admin', 'manager', 'hr', 'strategist', 'employee'];

export function panelRoleOf(roleNames: string[] | undefined, primaryRole?: string): PanelRole {
  const names = roleNames ?? [];
  const codes = new Set<PanelRole>();
  for (const n of names) {
    const c = codeOf(n);
    if (c) codes.add(c);
  }
  const primary = codeOf(primaryRole);
  if (primary) codes.add(primary);
  for (const p of PRIORITY) if (codes.has(p)) return p;
  return 'employee';
}

export function homeFor(role: PanelRole): string {
  return { admin: '/admin', manager: '/manager', employee: '/employee', hr: '/hr', client: '/client', strategist: '/creative' }[role];
}

export function isManager(role: PanelRole) {
  return role === 'admin' || role === 'manager';
}

export function isPrivileged(role: PanelRole) {
  return role === 'admin' || role === 'hr';
}
