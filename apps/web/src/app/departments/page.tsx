'use client';

import { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import api from '@/lib/api-client';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { fullName, initials } from '@/lib/format';
import { useAuth } from '@/lib/auth-context';
import { Network, Plus, Users, FolderKanban, CheckSquare, X, Archive, Pencil, Trash2, UsersRound } from 'lucide-react';

export default function DepartmentsPage() {
  const { role } = useAuth();
  const canEdit = role === 'admin';
  const queryClient = useQueryClient();
  const [showForm, setShowForm] = useState(false);
  const [editing, setEditing] = useState<any>(null);
  const [form, setForm] = useState({ name: '', code: '', description: '', color: '#00A878', headId: '' });
  const [error, setError] = useState('');
  const [teamsDept, setTeamsDept] = useState<any>(null);
  const [teamForm, setTeamForm] = useState({ name: '', leadId: '' });
  const [editingTeam, setEditingTeam] = useState<any>(null);
  const [teamMembers, setTeamMembers] = useState<string[]>([]);

  const { data: departments, isLoading } = useQuery({
    queryKey: ['departments'],
    queryFn: () => api.get('/departments').then((r) => r.data),
  });
  const { data: users } = useQuery({
    queryKey: ['users'],
    queryFn: () => api.get('/users').then((r) => r.data),
  });

  const invalidate = () => queryClient.invalidateQueries({ queryKey: ['departments'] });

  const save = useMutation({
    mutationFn: async (): Promise<any> => (editing ? api.put(`/departments/${editing.id}`, form) : api.post('/departments', { ...form, headId: form.headId || null })),
    onSuccess: () => { invalidate(); setShowForm(false); setEditing(null); setForm({ name: '', code: '', description: '', color: '#00A878', headId: '' }); },
    onError: (e: any) => setError(e.response?.data?.message || 'Failed'),
  });

  const archive = useMutation({
    mutationFn: (id: string) => api.post(`/departments/${id}/archive`),
    onSuccess: invalidate,
  });

  const saveTeam = useMutation({
    mutationFn: (): Promise<any> => editingTeam
      ? api.put(`/departments/teams/${editingTeam.id}`, { name: teamForm.name, leadId: teamForm.leadId || null, memberIds: teamMembers })
      : api.post(`/departments/${teamsDept.id}/teams`, { name: teamForm.name, leadId: teamForm.leadId || null }),
    onSuccess: () => { invalidate(); setTeamForm({ name: '', leadId: '' }); setEditingTeam(null); setTeamMembers([]); },
    onError: (e: any) => setError(e.response?.data?.message || 'Failed to save team'),
  });

  const deleteTeam = useMutation({
    mutationFn: (teamId: string) => api.delete(`/departments/teams/${teamId}`),
    onSuccess: invalidate,
  });

  const openTeamEdit = (t: any) => {
    setEditingTeam(t);
    setTeamForm({ name: t.name, leadId: t.leadId ?? '' });
    setTeamMembers((users ?? []).filter((u: any) => u.teamId === t.id).map((u: any) => u.id));
  };

  const deptUsers = (users ?? []).filter((u: any) => !teamsDept || u.departmentId === teamsDept.id);

  const openEdit = (d: any) => {
    setEditing(d);
    setForm({ name: d.name, code: d.code ?? '', description: d.description ?? '', color: d.color, headId: d.headId ?? '' });
    setShowForm(true);
  };

  return (
    <div className="space-y-5 animate-fade-in">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-[26px] font-semibold text-gray-900 dark:text-zinc-100 tracking-tight">Departments</h1>
          <p className="text-sm text-gray-500 dark:text-zinc-400 mt-1">{departments?.length ?? 0} departments</p>
        </div>
        {canEdit && (
          <Button onClick={() => { setEditing(null); setForm({ name: '', code: '', description: '', color: '#00A878', headId: '' }); setShowForm(true); }} className="gradient-brand-btn text-white border-0 rounded-xl">
            <Plus className="h-4 w-4 mr-1" /> New Department
          </Button>
        )}
      </div>

      {isLoading ? (
        <div className="flex h-48 items-center justify-center"><div className="h-5 w-5 rounded-full border-2 border-gray-300 border-t-brand-500 animate-spin" /></div>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4 stagger">
          {(departments ?? []).map((d: any) => (
            <Card key={d.id} className="card-premium group">
              <CardContent className="p-5">
                <div className="flex items-start justify-between">
                  <div className="flex h-11 w-11 items-center justify-center rounded-xl gradient-brand text-white font-bold text-sm shadow-[0_8px_18px_-8px_rgba(0,168,120,0.7)] transition-transform duration-300 group-hover:scale-110 group-hover:-rotate-6">
                    {d.code ?? d.name.slice(0, 2).toUpperCase()}
                  </div>
                  {canEdit && (
                    <div className="flex gap-1">
                      <button onClick={() => openEdit(d)} className="rounded-lg p-1.5 text-gray-400 dark:text-zinc-500 hover:bg-gray-100 dark:bg-zinc-800 hover:text-gray-600 dark:text-zinc-400 transition-all duration-150 hover:scale-110"><Pencil className="h-4 w-4" /></button>
                      <button onClick={() => archive.mutate(d.id)} title="Archive" className="rounded-lg p-1.5 text-gray-400 dark:text-zinc-500 hover:bg-gray-100 dark:bg-zinc-800 hover:text-gray-600 dark:text-zinc-400 transition-all duration-150 hover:scale-110"><Archive className="h-4 w-4" /></button>
                    </div>
                  )}
                </div>
                <h3 className="mt-3 text-[15px] font-semibold text-gray-900 dark:text-zinc-100">{d.name}</h3>
                <p className="mt-1 text-xs text-gray-500 dark:text-zinc-400 line-clamp-2 min-h-[32px]">{d.description}</p>
                <div className="mt-3 flex items-center gap-2">
                  <span className="flex h-6 w-6 items-center justify-center rounded-full bg-gray-100 dark:bg-zinc-800 text-[9px] font-semibold text-gray-600 dark:text-zinc-400">{initials(d.head?.firstName, d.head?.lastName)}</span>
                  <p className="text-xs text-gray-500 dark:text-zinc-400">Head: {d.head ? fullName(d.head) : '—'}</p>
                </div>
                <div className="mt-3 flex items-center gap-4 border-t border-gray-100 pt-3 text-[11px] text-gray-500 dark:text-zinc-400">
                  <span className="flex items-center gap-1"><Users className="h-3.5 w-3.5" /> {d._count.members}</span>
                  <span className="flex items-center gap-1"><FolderKanban className="h-3.5 w-3.5" /> {d._count.projects}</span>
                  <span className="flex items-center gap-1"><CheckSquare className="h-3.5 w-3.5" /> {d._count.tasks}</span>
                </div>
                <button onClick={() => { setTeamsDept(d); setEditingTeam(null); setTeamForm({ name: '', leadId: '' }); setTeamMembers([]); setError(''); }} className="mt-3 flex w-full items-center justify-center gap-1.5 rounded-lg border border-gray-200 dark:border-zinc-800 py-1.5 text-[11px] font-medium text-gray-600 dark:text-zinc-400 transition-colors hover:border-brand-300 dark:border-brand-500/30 hover:bg-brand-50/50 dark:bg-brand-500/10/50 hover:text-brand-700 dark:text-brand-300">
                  <UsersRound className="h-3.5 w-3.5" /> Teams ({d.teams?.length ?? 0})
                </button>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      {teamsDept && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-[2px] p-4 animate-fade-in" onClick={() => setTeamsDept(null)}>
          <Card className="w-full max-w-lg max-h-[88vh] overflow-y-auto animate-scale-in shadow-2xl" onClick={(e: any) => e.stopPropagation()}>
            <div className="flex items-center justify-between px-6 pt-5 pb-3">
              <div>
                <h2 className="text-lg font-semibold">Teams — {teamsDept.name}</h2>
                <p className="text-xs text-gray-500 dark:text-zinc-400 mt-0.5">{teamsDept.teams?.length ?? 0} teams</p>
              </div>
              <button onClick={() => setTeamsDept(null)} className="rounded-lg p-1.5 text-gray-400 dark:text-zinc-500 hover:bg-gray-100 dark:bg-zinc-800"><X className="h-5 w-5" /></button>
            </div>
            <CardContent className="space-y-3">
              {(teamsDept.teams ?? []).map((t: any) => (
                <div key={t.id} className="rounded-xl border border-gray-200 dark:border-zinc-800 p-3">
                  <div className="flex items-center justify-between">
                    <div>
                      <p className="text-sm font-semibold text-gray-900 dark:text-zinc-100">{t.name}</p>
                      <p className="text-[11px] text-gray-500 dark:text-zinc-400">Lead: {t.lead ? fullName(t.lead) : '—'} · {t._count.members} members</p>
                    </div>
                    {canEdit && (
                      <div className="flex gap-1">
                        <button onClick={() => openTeamEdit(t)} className="rounded-lg p-1.5 text-gray-400 dark:text-zinc-500 hover:bg-gray-100 dark:bg-zinc-800 hover:text-gray-600 dark:text-zinc-400"><Pencil className="h-4 w-4" /></button>
                        <button onClick={() => { if (window.confirm(`Delete team "${t.name}"? Members will be unassigned.`)) deleteTeam.mutate(t.id); }} className="rounded-lg p-1.5 text-gray-400 dark:text-zinc-500 hover:bg-rose-50 dark:bg-rose-500/10 hover:text-rose-600 dark:text-rose-400"><Trash2 className="h-4 w-4" /></button>
                      </div>
                    )}
                  </div>
                </div>
              ))}

              {canEdit && (
                <form onSubmit={(e) => { e.preventDefault(); setError(''); saveTeam.mutate(); }} className="rounded-xl border border-dashed border-gray-300 p-3 space-y-3">
                  <p className="text-xs font-semibold text-gray-700 dark:text-zinc-300">{editingTeam ? `Edit team: ${editingTeam.name}` : 'New team'}</p>
                  <div className="grid grid-cols-2 gap-2">
                    <input required value={teamForm.name} onChange={(e) => setTeamForm({ ...teamForm, name: e.target.value })} placeholder="Team name" className="rounded-lg border border-gray-200 dark:border-zinc-800 px-3 py-2 text-sm" />
                    <select value={teamForm.leadId} onChange={(e) => setTeamForm({ ...teamForm, leadId: e.target.value })} className="rounded-lg border border-gray-200 dark:border-zinc-800 px-3 py-2 text-sm">
                      <option value="">No lead</option>
                      {deptUsers.map((u: any) => <option key={u.id} value={u.id}>{fullName(u)}</option>)}
                    </select>
                  </div>
                  {editingTeam && (
                    <div>
                      <p className="mb-1.5 text-[11px] font-medium text-gray-600 dark:text-zinc-400">Members</p>
                      <div className="max-h-36 space-y-1 overflow-y-auto rounded-lg border border-gray-100 p-2">
                        {deptUsers.map((u: any) => (
                          <label key={u.id} className="flex cursor-pointer items-center gap-2 rounded px-1.5 py-1 text-xs hover:bg-gray-50 dark:bg-[#1B1B1D]">
                            <input type="checkbox" checked={teamMembers.includes(u.id)} onChange={(e) => setTeamMembers(e.target.checked ? [...teamMembers, u.id] : teamMembers.filter((id) => id !== u.id))} className="accent-brand-500" />
                            {fullName(u)}
                          </label>
                        ))}
                        {deptUsers.length === 0 && <p className="text-[11px] text-gray-400 dark:text-zinc-500">No users in this department</p>}
                      </div>
                    </div>
                  )}
                  {error && <p className="text-xs text-rose-600 dark:text-rose-400">{error}</p>}
                  <div className="flex gap-2">
                    {editingTeam && <Button type="button" variant="outline" size="sm" className="rounded-lg" onClick={() => { setEditingTeam(null); setTeamForm({ name: '', leadId: '' }); setTeamMembers([]); }}>Cancel</Button>}
                    <Button type="submit" disabled={saveTeam.isPending} size="sm" className="gradient-brand-btn flex-1 text-white border-0 rounded-lg">{saveTeam.isPending ? 'Saving...' : editingTeam ? 'Update team' : 'Create team'}</Button>
                  </div>
                </form>
              )}
            </CardContent>
          </Card>
        </div>
      )}

      {showForm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-[2px] p-4 animate-fade-in" onClick={() => setShowForm(false)}>
          <Card className="max-h-[90vh] w-full max-w-md overflow-y-auto animate-scale-in shadow-2xl" onClick={(e: any) => e.stopPropagation()}>
            <div className="flex items-center justify-between px-6 pt-5 pb-3">
              <h2 className="text-lg font-semibold">{editing ? 'Edit' : 'New'} department</h2>
              <button onClick={() => setShowForm(false)} className="rounded-lg p-1.5 text-gray-400 dark:text-zinc-500 hover:bg-gray-100 dark:bg-zinc-800"><X className="h-5 w-5" /></button>
            </div>
            <CardContent>
              <form onSubmit={(e) => { e.preventDefault(); setError(''); save.mutate(); }} className="space-y-4">
                <input required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Department name" className="w-full rounded-lg border border-gray-200 dark:border-zinc-800 px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-brand-500/40" />
                <div className="grid grid-cols-2 gap-3">
                  <input value={form.code} onChange={(e) => setForm({ ...form, code: e.target.value })} placeholder="Code (e.g. IT)" className="w-full rounded-lg border border-gray-200 dark:border-zinc-800 px-3 py-2.5 text-sm" />
                  <div className="flex items-center gap-2">
                    <input type="color" value={form.color} onChange={(e) => setForm({ ...form, color: e.target.value })} className="h-9 w-12 cursor-pointer rounded-lg border border-gray-200 dark:border-zinc-800" />
                    <span className="text-xs text-gray-500 dark:text-zinc-400">Color</span>
                  </div>
                </div>
                <textarea value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} placeholder="Description" rows={2} className="w-full rounded-lg border border-gray-200 dark:border-zinc-800 px-3 py-2.5 text-sm" />
                <div>
                  <label className="mb-1 block text-xs font-medium text-gray-600 dark:text-zinc-400">Department head</label>
                  <select value={form.headId} onChange={(e) => setForm({ ...form, headId: e.target.value })} className="w-full rounded-lg border border-gray-200 dark:border-zinc-800 px-3 py-2 text-sm">
                    <option value="">None</option>
                    {(users ?? []).map((u: any) => <option key={u.id} value={u.id}>{fullName(u)}</option>)}
                  </select>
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
    </div>
  );
}
