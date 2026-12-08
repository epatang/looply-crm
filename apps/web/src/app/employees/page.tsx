'use client';

import { useState } from 'react';
import { keepPreviousData, useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import api from '@/lib/api-client';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { fmtDate, fullName } from '@/lib/format';
import { useAuth } from '@/lib/auth-context';
import { Search, Plus, X, Pencil, UserX, UserCheck, Trash2, CheckCircle2, XCircle, FolderKanban, Camera } from 'lucide-react';
import { UserAvatar } from '@/components/ui/user-avatar';
import { ProfileAvatarModal } from '@/components/profile-avatar-modal';
import { useDebouncedValue } from '@/lib/hooks/use-debounced-value';
import { TeamProgressOverview, buildEmployeeStats } from '@/components/team-progress-overview';
import { DateTimePicker } from '@/components/ui/date-time-picker';

const ROLE_OPTIONS = [
  { code: 'ADMIN', label: 'Admin' },
  { code: 'MANAGER', label: 'Manager' },
  { code: 'HR', label: 'HR' },
  { code: 'STRATEGIST', label: 'Strategist' },
  { code: 'EMPLOYEE', label: 'Employee' },
  { code: 'CLIENT', label: 'Client' },
] as const;

const DB_TO_ROLE_CODE: Record<string, string> = {
  'Super Admin': 'ADMIN', 'Admin': 'ADMIN',
  'Project Manager': 'MANAGER', 'HR Manager': 'HR',
  'Strategist': 'STRATEGIST', 'Employee': 'EMPLOYEE',
  'Developer': 'EMPLOYEE', 'Client': 'CLIENT',
};

const roleCodeOf = (u: any) => DB_TO_ROLE_CODE[(u.roleNames ?? [])[0]] ?? 'EMPLOYEE';

export default function EmployeesPage() {
  const { role } = useAuth();
  const canManage = role === 'admin' || role === 'hr';
  const queryClient = useQueryClient();
  const [search, setSearch] = useState('');
  const debouncedSearch = useDebouncedValue(search);
  const [deptFilter, setDeptFilter] = useState('all');
  const [stageFilter, setStageFilter] = useState('all');
  const [showForm, setShowForm] = useState(false);
  const [editing, setEditing] = useState<any>(null);
  const [roleDrafts, setRoleDrafts] = useState<Record<string, string>>({});
  const [avatarTarget, setAvatarTarget] = useState<any>(null);
  const [error, setError] = useState('');
  const [form, setForm] = useState({
    email: '', firstName: '', lastName: '', password: '', departmentId: '', teamId: '',
    designation: '', reportingManager: '', phone: '', roleNames: ['Employee'] as string[],
    dateOfJoining: '', employmentStatus: 'active', leaveBalance: '20', emergencyContact: '', address: '',
  });

  const { data: users, isLoading } = useQuery({
    queryKey: ['users', { search: debouncedSearch, deptFilter, stageFilter }],
    queryFn: () => api.get('/users', { params: { ...(debouncedSearch ? { search: debouncedSearch } : {}), ...(deptFilter !== 'all' ? { departmentId: deptFilter } : {}), ...(stageFilter !== 'all' ? { stage: stageFilter } : {}) } }).then((r) => r.data),
    placeholderData: keepPreviousData,
  });
  const { data: departments } = useQuery({ queryKey: ['departments'], queryFn: () => api.get('/departments').then((r) => r.data) });
  const { data: roles } = useQuery({ queryKey: ['roles'], queryFn: () => api.get('/users/roles').then((r) => r.data) });
  const { data: regStats } = useQuery({
    queryKey: ['registration-stats'],
    queryFn: () => api.get('/users/registration-stats').then((r) => r.data),
    enabled: canManage,
  });
  const { data: tasksData } = useQuery({
    queryKey: ['tasks', 'progress-overview'],
    queryFn: () => api.get('/tasks', { params: { limit: 500 } }).then((r) => r.data),
  });
  const tasks: any[] = tasksData?.tasks ?? [];
  const employeeStats = new Map(buildEmployeeStats(tasks).map((s) => [s.userId, s]));

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ['users'] });
    queryClient.invalidateQueries({ queryKey: ['registration-stats'] });
  };

  const save = useMutation({
    mutationFn: () => {
      const payload: any = {
        ...form,
        profile: {
          designation: form.designation, reportingManager: form.reportingManager, phone: form.phone,
          dateOfJoining: form.dateOfJoining || undefined, employmentStatus: form.employmentStatus,
          leaveBalance: form.leaveBalance ? Number(form.leaveBalance) : undefined,
          emergencyContact: form.emergencyContact, address: form.address,
        },
      };
      delete payload.designation; delete payload.reportingManager; delete payload.phone;
      delete payload.dateOfJoining; delete payload.employmentStatus; delete payload.leaveBalance;
      delete payload.emergencyContact; delete payload.address;
      if (!payload.password) delete payload.password;
      return editing ? api.put(`/users/${editing.id}`, payload) : api.post('/users', payload);
    },
    onSuccess: () => { invalidate(); setShowForm(false); setEditing(null); },
    onError: (e: any) => setError(e.response?.data?.message || 'Failed to save'),
  });

  const toggleActive = useMutation({
    mutationFn: (id: string) => api.post(`/users/${id}/deactivate`),
    onSuccess: invalidate,
  });

  const removeUser = useMutation({
    mutationFn: (id: string) => api.delete(`/users/${id}`),
    onSuccess: invalidate,
    onError: (e: any) => setError(e.response?.data?.message || 'Could not delete user'),
  });

  const reviewError = (e: any) => setError(e?.response?.data?.message || 'Approval action failed');
  const hrApprove = useMutation({ mutationFn: (id: string) => api.post(`/users/${id}/hr-approve`), onSuccess: invalidate, onError: reviewError });
  const adminApprove = useMutation({ mutationFn: (id: string) => api.post(`/users/${id}/admin-approve`), onSuccess: invalidate, onError: reviewError });
  const hrReject = useMutation({ mutationFn: ({ id, reason }: any) => api.post(`/users/${id}/hr-reject`, { reason }), onSuccess: invalidate, onError: reviewError });
  const adminReject = useMutation({ mutationFn: ({ id, reason }: any) => api.post(`/users/${id}/admin-reject`, { reason }), onSuccess: invalidate, onError: reviewError });
  const approveWithRole = useMutation({
    mutationFn: ({ id, role: rc }: { id: string; role: string }) => api.post(`/users/${id}/approve`, { role: rc }),
    onSuccess: invalidate,
    onError: reviewError,
  });
  const changeRole = useMutation({
    mutationFn: ({ id, role: rc }: { id: string; role: string }) => api.patch(`/users/${id}/role`, { role: rc }),
    onSuccess: invalidate,
    onError: reviewError,
  });
  const projectAccess = useMutation({
    mutationFn: ({ id, approve }: { id: string; approve: boolean }) => api.post(`/users/${id}/project-access`, { approve }).then((r) => r.data),
    onSuccess: invalidate,
    onError: reviewError,
  });

  const stageOf = (u: any) =>
    u.rejectedAt ? 'rejected'
    : u.approvedAt ? 'approved'
    : !u.hrApprovedAt ? 'hr_pending'
    : 'admin_pending';

  const approveAs = (u: any) => {
    const rc = roleDrafts[u.id] ?? roleCodeOf(u);
    const label = ROLE_OPTIONS.find((o) => o.code === rc)?.label ?? rc;
    if (!window.confirm(`Approve ${fullName(u)} as ${label}?`)) return;
    approveWithRole.mutate({ id: u.id, role: rc });
  };

  const review = (kind: 'hr' | 'admin', u: any, approve: boolean) => {
    const name = fullName(u);
    if (approve) {
      if (!window.confirm(`${kind === 'hr' ? 'HR' : 'Admin'} approve ${name}?`)) return;
      (kind === 'hr' ? hrApprove : adminApprove).mutate(u.id);
      return;
    }
    const reason = window.prompt(`Reason for rejecting ${name}'s registration (visible to the employee):`);
    if (reason === null) return;
    (kind === 'hr' ? hrReject : adminReject).mutate({ id: u.id, reason: reason || undefined });
  };

  const confirmDelete = (u: any) => {
    if (window.confirm(`Permanently delete ${fullName(u)} (${u.email})? This cannot be undone. For safety, prefer deactivating the account.`)) {
      removeUser.mutate(u.id);
    }
  };

  const openEdit = (u: any) => {
    setEditing(u);
    setForm({
      email: u.email, firstName: u.firstName, lastName: u.lastName, password: '',
      departmentId: u.departmentId ?? '', teamId: u.teamId ?? '', designation: u.employeeProfile?.designation ?? '',
      reportingManager: u.employeeProfile?.reportingManager ?? '', phone: u.employeeProfile?.phone ?? '',
      roleNames: u.roleNames ?? ['Employee'], dateOfJoining: u.employeeProfile?.dateOfJoining?.slice(0, 10) ?? '',
      employmentStatus: u.employeeProfile?.employmentStatus ?? 'active',
      leaveBalance: String(u.employeeProfile?.leaveBalance ?? 20),
      emergencyContact: u.employeeProfile?.emergencyContact ?? '', address: u.employeeProfile?.address ?? '',
    });
    setShowForm(true);
  };

  return (
    <div className="space-y-5 animate-fade-in">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-[26px] font-semibold text-gray-900 dark:text-zinc-100 tracking-tight">Employees</h1>
          <p className="text-sm text-gray-500 dark:text-zinc-400 mt-1">{users?.length ?? 0} people</p>
        </div>
        {canManage && (
          <Button onClick={() => { setEditing(null); setForm({ email: '', firstName: '', lastName: '', password: '', departmentId: '', teamId: '', designation: '', reportingManager: '', phone: '', roleNames: ['Employee'], dateOfJoining: '', employmentStatus: 'active', leaveBalance: '20', emergencyContact: '', address: '' }); setShowForm(true); }} className="gradient-brand-btn text-white border-0 rounded-xl">
            <Plus className="h-4 w-4 mr-1" /> Add Employee
          </Button>
        )}
      </div>

      <Card className="card-premium">
        <CardContent className="p-3.5 flex flex-wrap gap-3">
          <div className="relative flex-1 min-w-[200px] max-w-sm">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400 dark:text-zinc-500" />
            <input type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search people..." className="w-full rounded-lg border border-gray-200 dark:border-zinc-800 bg-gray-50/60 dark:bg-[#1B1B1D]/60 py-2 pl-9 pr-3 text-sm focus:outline-none focus:ring-2 focus:ring-brand-500/40" />
          </div>
          <select value={deptFilter} onChange={(e) => setDeptFilter(e.target.value)} className="rounded-lg border border-gray-200 dark:border-zinc-800 bg-white dark:bg-[#111113] px-3 py-2 text-sm">
            <option value="all">All departments</option>
            {(departments ?? []).map((d: any) => <option key={d.id} value={d.id}>{d.name}</option>)}
          </select>
          <select value={stageFilter} onChange={(e) => setStageFilter(e.target.value)} className="rounded-lg border border-gray-200 dark:border-zinc-800 bg-white dark:bg-[#111113] px-3 py-2 text-sm">
            <option value="all">All statuses</option>
            <option value="hr_pending">Pending HR review</option>
            <option value="admin_pending">Pending admin approval</option>
            <option value="approved">Approved</option>
            <option value="rejected">Rejected</option>
          </select>
        </CardContent>
      </Card>

      {canManage && regStats && (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-5 stagger">
          {[
            { label: 'Total', value: regStats.total, cls: 'text-gray-900 dark:text-zinc-100' },
            { label: 'Pending HR', value: regStats.pendingHR, cls: 'text-amber-600 dark:text-amber-400' },
            { label: 'Pending Admin', value: regStats.pendingAdmin, cls: 'text-sky-600 dark:text-sky-400' },
            { label: 'Approved', value: regStats.approved, cls: 'text-brand-600 dark:text-brand-400' },
            { label: 'Rejected', value: regStats.rejected, cls: 'text-rose-600 dark:text-rose-400' },
          ].map((s) => (
            <Card key={s.label} className="card-premium">
              <CardContent className="p-3.5 text-center">
                <p className={`text-xl font-semibold ${s.cls}`}>{s.value}</p>
                <p className="text-[11px] font-medium text-gray-500 dark:text-zinc-400">{s.label}</p>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      <TeamProgressOverview tasks={tasks} users={users ?? []} />

      {isLoading ? (
        <div className="flex h-48 items-center justify-center"><div className="h-5 w-5 rounded-full border-2 border-gray-300 border-t-brand-500 animate-spin" /></div>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3 stagger">
          {(users ?? []).map((u: any) => (
            <Card key={u.id} className={`card-premium group ${!u.isActive ? 'opacity-60' : ''}`}>
              <CardContent className="p-5">
                <div className="flex items-start justify-between">
                  <div className="flex items-center gap-3">
                    <UserAvatar user={u} className="h-11 w-11 text-sm shadow-md ring-2 ring-brand-100" />
                    <div>
                      <p className="text-sm font-semibold text-gray-900 dark:text-zinc-100">{fullName(u)}</p>
                      <p className="text-xs text-gray-500 dark:text-zinc-400">{u.employeeProfile?.designation ?? '—'}</p>
                      <p className="text-[11px] font-mono text-gray-400 dark:text-zinc-500">{u.employeeProfile?.employeeId}</p>
                    </div>
                  </div>
                  {canManage && (
                    <div className="flex gap-1">
                      <button onClick={() => setAvatarTarget(u)} title="Update profile photo" className="rounded-lg p-1.5 text-gray-400 dark:text-zinc-500 hover:bg-emerald-50 dark:bg-emerald-500/10 hover:text-emerald-600 dark:text-emerald-400 transition-all duration-150 hover:scale-110"><Camera className="h-4 w-4" /></button>
                      <button onClick={() => openEdit(u)} className="rounded-lg p-1.5 text-gray-400 dark:text-zinc-500 hover:bg-gray-100 dark:bg-zinc-800 hover:text-gray-600 dark:text-zinc-400 transition-all duration-150 hover:scale-110"><Pencil className="h-4 w-4" /></button>
                      <button onClick={() => toggleActive.mutate(u.id)} title={u.isActive ? 'Deactivate' : 'Reactivate'} className="rounded-lg p-1.5 text-gray-400 dark:text-zinc-500 hover:bg-gray-100 dark:bg-zinc-800 hover:text-gray-600 dark:text-zinc-400 transition-all duration-150 hover:scale-110">
                        {u.isActive ? <UserX className="h-4 w-4" /> : <UserCheck className="h-4 w-4" />}
                      </button>
                      {role === 'admin' && u.id !== undefined && (
                        <button onClick={() => confirmDelete(u)} title="Delete permanently" className="rounded-lg p-1.5 text-gray-400 dark:text-zinc-500 hover:bg-rose-50 dark:bg-rose-500/10 hover:text-rose-600 dark:text-rose-400 transition-all duration-150 hover:scale-110"><Trash2 className="h-4 w-4" /></button>
                      )}
                    </div>
                  )}
                </div>
                <div className="mt-3 flex flex-wrap gap-1.5">
                  {(u.roleNames ?? []).map((r: string) => (
                    <span key={r} className="rounded-full bg-gray-100 dark:bg-zinc-800 px-2 py-0.5 text-[10px] font-medium text-gray-600 dark:text-zinc-400">{r}</span>
                  ))}
                  {stageOf(u) !== 'approved' && (
                    <span className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                      stageOf(u) === 'hr_pending' ? 'bg-amber-100 dark:bg-amber-500/15 text-amber-700 dark:text-amber-400'
                      : stageOf(u) === 'admin_pending' ? 'bg-sky-100 dark:bg-sky-500/15 text-sky-700 dark:text-sky-400'
                      : 'bg-rose-100 dark:bg-rose-500/15 text-rose-700 dark:text-rose-400'
                    }`}>
                      {stageOf(u) === 'hr_pending' ? 'Pending HR review' : stageOf(u) === 'admin_pending' ? 'Pending admin' : 'Rejected'}
                    </span>
                  )}
                </div>
                {role === 'admin' && stageOf(u) !== 'rejected' && (
                  <div className="mt-2.5 flex items-center gap-2">
                    <span className="text-[10px] font-bold uppercase tracking-wide text-gray-400 dark:text-zinc-500">Role</span>
                    <select
                      value={roleDrafts[u.id] ?? roleCodeOf(u)}
                      onChange={(e) => {
                        const rc = e.target.value;
                        setRoleDrafts((d) => ({ ...d, [u.id]: rc }));
                        if (stageOf(u) === 'approved') changeRole.mutate({ id: u.id, role: rc });
                      }}
                      disabled={changeRole.isPending}
                      className="rounded-lg border border-gray-200 dark:border-zinc-800 bg-white dark:bg-[#111113] px-2 py-1 text-[11px] font-semibold text-gray-700 dark:text-zinc-300 outline-none focus:border-brand-400"
                    >
                      {ROLE_OPTIONS.map((o) => <option key={o.code} value={o.code}>{o.label}</option>)}
                    </select>
                    {stageOf(u) !== 'approved' && <span className="text-[10px] text-gray-400 dark:text-zinc-500">applies on approve</span>}
                  </div>
                )}
                {(u.roleNames ?? []).includes('HR Manager') && role === 'admin' && (
                  <button
                    onClick={() => projectAccess.mutate({ id: u.id, approve: u.projectAccessStatus !== 'approved' })}
                    disabled={projectAccess.isPending}
                    className={`mt-2.5 flex w-full items-center justify-center gap-1.5 rounded-lg px-2 py-1.5 text-[11px] font-semibold transition-all ${
                      u.projectAccessStatus === 'approved'
                        ? 'bg-emerald-50 dark:bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 ring-1 ring-emerald-200 hover:bg-rose-50 dark:bg-rose-500/10 hover:text-rose-600 dark:text-rose-400 hover:ring-rose-200'
                        : 'bg-gray-100 dark:bg-zinc-800 text-gray-600 dark:text-zinc-400 ring-1 ring-gray-200 hover:bg-emerald-50 dark:bg-emerald-500/10 hover:text-emerald-700 dark:text-emerald-400 hover:ring-emerald-200'
                    }`}
                  >
                    <FolderKanban className="h-3.5 w-3.5" />
                    HR Project Access: {u.projectAccessStatus === 'approved' ? 'Enabled (click to revoke)' : u.projectAccessStatus === 'pending' ? 'Pending approval' : 'Disabled (click to enable)'}
                  </button>
                )}
                {stageOf(u) === 'hr_pending' && canManage && (
                  <div className="mt-3 flex gap-2">
                    <button onClick={() => (role === 'admin' ? approveAs(u) : review('hr', u, true))} className="flex flex-1 items-center justify-center gap-1 rounded-lg bg-brand-50 dark:bg-brand-500/10 px-2 py-1.5 text-[11px] font-semibold text-brand-700 dark:text-brand-300 hover:bg-brand-100 dark:bg-brand-500/15">
                      <CheckCircle2 className="h-3.5 w-3.5" /> {role === 'admin' ? 'Admin Approve' : 'HR Approve'}
                    </button>
                    <button onClick={() => review(role === 'admin' ? 'admin' : 'hr', u, false)} className="flex flex-1 items-center justify-center gap-1 rounded-lg bg-rose-50 dark:bg-rose-500/10 px-2 py-1.5 text-[11px] font-semibold text-rose-600 dark:text-rose-400 hover:bg-rose-100 dark:bg-rose-500/15">
                      <XCircle className="h-3.5 w-3.5" /> Reject
                    </button>
                  </div>
                )}
                {stageOf(u) === 'admin_pending' && (
                  role === 'admin' ? (
                    <div className="mt-3 flex gap-2">
                      <button onClick={() => approveAs(u)} className="flex flex-1 items-center justify-center gap-1 rounded-lg bg-brand-50 dark:bg-brand-500/10 px-2 py-1.5 text-[11px] font-semibold text-brand-700 dark:text-brand-300 hover:bg-brand-100 dark:bg-brand-500/15">
                        <CheckCircle2 className="h-3.5 w-3.5" /> Admin Approve
                      </button>
                      <button onClick={() => review('admin', u, false)} className="flex flex-1 items-center justify-center gap-1 rounded-lg bg-rose-50 dark:bg-rose-500/10 px-2 py-1.5 text-[11px] font-semibold text-rose-600 dark:text-rose-400 hover:bg-rose-100 dark:bg-rose-500/15">
                        <XCircle className="h-3.5 w-3.5" /> Reject
                      </button>
                    </div>
                  ) : (
                    <p className="mt-2 text-[11px] font-medium text-sky-600 dark:text-sky-400">Awaiting admin approval</p>
                  )
                )}
                {stageOf(u) === 'rejected' && u.rejectionReason && (
                  <p className="mt-2 text-[11px] text-rose-600 dark:text-rose-400">Reason: {u.rejectionReason}</p>
                )}
                <div className="mt-3 space-y-1 text-xs text-gray-500 dark:text-zinc-400">
                  <p>{u.email}</p>
                  <p>{u.department?.name ?? 'No department'} · Joined {fmtDate(u.employeeProfile?.dateOfJoining)}</p>
                  <p>Manager: {u.employeeProfile?.reportingManager ?? '—'} · Leave balance: {u.employeeProfile?.leaveBalance ?? '—'}</p>
                  {!u.isActive && <p className="font-medium text-rose-600 dark:text-rose-400">Account deactivated</p>}
                </div>
                {(() => {
                  const stat = employeeStats.get(u.id);
                  const pct = stat?.pct ?? 0;
                  return (
                    <div className="mt-3 pt-2 flex items-center gap-3">
                      <div className="flex-1 h-1.5 rounded-full bg-slate-100 overflow-hidden">
                        <div className="h-full rounded-full bg-emerald-600 progress-fill transition-all duration-500" style={{ width: `${pct}%` }} />
                      </div>
                      <span className="shrink-0 text-xs font-medium text-slate-600">Performance: {pct}%</span>
                    </div>
                  );
                })()}
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      {showForm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-[2px] p-4 animate-fade-in" onClick={() => setShowForm(false)}>
          <Card className="w-full max-w-lg max-h-[90vh] overflow-y-auto animate-scale-in shadow-2xl" onClick={(e: any) => e.stopPropagation()}>
            <div className="flex items-center justify-between px-6 pt-5 pb-3">
              <h2 className="text-lg font-semibold">{editing ? 'Edit employee' : 'Add employee'}</h2>
              <button onClick={() => setShowForm(false)} className="rounded-lg p-1.5 text-gray-400 dark:text-zinc-500 hover:bg-gray-100 dark:bg-zinc-800"><X className="h-5 w-5" /></button>
            </div>
            <CardContent>
              <form onSubmit={(e) => { e.preventDefault(); setError(''); save.mutate(); }} className="space-y-3.5">
                <div className="grid grid-cols-2 gap-3">
                  <input required value={form.firstName} onChange={(e) => setForm({ ...form, firstName: e.target.value })} placeholder="First name" className="rounded-lg border border-gray-200 dark:border-zinc-800 px-3 py-2.5 text-sm" />
                  <input required value={form.lastName} onChange={(e) => setForm({ ...form, lastName: e.target.value })} placeholder="Last name" className="rounded-lg border border-gray-200 dark:border-zinc-800 px-3 py-2.5 text-sm" />
                </div>
                <input required type="email" disabled={!!editing} value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} placeholder="Email" className="w-full rounded-lg border border-gray-200 dark:border-zinc-800 px-3 py-2.5 text-sm disabled:bg-gray-50 dark:bg-[#1B1B1D]" />
                {!editing && <input required type="password" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} placeholder="Temporary password" className="w-full rounded-lg border border-gray-200 dark:border-zinc-800 px-3 py-2.5 text-sm" />}
                <div className="grid grid-cols-2 gap-3">
                  <input value={form.designation} onChange={(e) => setForm({ ...form, designation: e.target.value })} placeholder="Designation" className="rounded-lg border border-gray-200 dark:border-zinc-800 px-3 py-2.5 text-sm" />
                  <input value={form.reportingManager} onChange={(e) => setForm({ ...form, reportingManager: e.target.value })} placeholder="Reporting manager" className="rounded-lg border border-gray-200 dark:border-zinc-800 px-3 py-2.5 text-sm" />
                  <select value={form.departmentId} onChange={(e) => setForm({ ...form, departmentId: e.target.value, teamId: '' })} className="rounded-lg border border-gray-200 dark:border-zinc-800 px-3 py-2.5 text-sm">
                    <option value="">No department</option>
                    {(departments ?? []).map((d: any) => <option key={d.id} value={d.id}>{d.name}</option>)}
                  </select>
                  <select value={form.teamId} onChange={(e) => setForm({ ...form, teamId: e.target.value })} className="rounded-lg border border-gray-200 dark:border-zinc-800 px-3 py-2.5 text-sm">
                    <option value="">No team</option>
                    {((departments ?? []).find((d: any) => d.id === form.departmentId)?.teams ?? []).map((t: any) => (
                      <option key={t.id} value={t.id}>{t.name}</option>
                    ))}
                  </select>
                  <DateTimePicker mode="date" value={form.dateOfJoining} onChange={(v) => setForm({ ...form, dateOfJoining: v })} />
                  <input value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} placeholder="Phone" className="rounded-lg border border-gray-200 dark:border-zinc-800 px-3 py-2.5 text-sm" />
                  <input value={form.emergencyContact} onChange={(e) => setForm({ ...form, emergencyContact: e.target.value })} placeholder="Emergency contact" className="rounded-lg border border-gray-200 dark:border-zinc-800 px-3 py-2.5 text-sm" />
                </div>
                <div>
                  <label className="mb-1.5 block text-xs font-medium text-gray-600 dark:text-zinc-400">Roles</label>
                  <div className="flex flex-wrap gap-1.5">
                    {(roles ?? []).map((r: any) => {
                      const selected = form.roleNames.includes(r.name);
                      return (
                        <button key={r.id} type="button" onClick={() => setForm({ ...form, roleNames: selected ? form.roleNames.filter((n) => n !== r.name) : [...form.roleNames, r.name] })}
                          className={`rounded-full border px-3 py-1.5 text-xs font-medium ${selected ? 'border-brand-500 bg-brand-50 dark:bg-brand-500/10 text-brand-700 dark:text-brand-300' : 'border-gray-200 dark:border-zinc-800 text-gray-600 dark:text-zinc-400'}`}>
                          {r.name}
                        </button>
                      );
                    })}
                  </div>
                </div>
                {error && <p className="text-xs text-rose-600 dark:text-rose-400">{error}</p>}
                <div className="flex gap-3 pt-1">
                  <Button type="button" variant="outline" className="flex-1 rounded-xl" onClick={() => setShowForm(false)}>Cancel</Button>
                  <Button type="submit" disabled={save.isPending} className="flex-1 gradient-brand-btn text-white border-0 rounded-xl">{save.isPending ? 'Saving...' : 'Save'}</Button>
                </div>
              </form>
            </CardContent>
          </Card>
        </div>
      )}

      <ProfileAvatarModal
        open={!!avatarTarget}
        onClose={() => setAvatarTarget(null)}
        targetUser={avatarTarget}
        onUpdated={(avatar) => {
          queryClient.invalidateQueries({ queryKey: ['users'] });
          setAvatarTarget((t: any) => (t ? { ...t, avatar } : t));
        }}
      />
    </div>
  );
}
