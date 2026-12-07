'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import {
  Plus, Search, X, Pencil, Trash2, Copy, Loader2, GitBranch,
  CalendarClock, Layers, Workflow,
} from 'lucide-react';
import api from '@/lib/api-client';
import { PROJECT_SERVICES } from '@/lib/smm-template';
import {
  WORKFLOW_MILESTONES, buildDefaultDeliverables, deliverableCounts,
  encodeTemplateInstructions, decodeTemplateInstructions,
  DEFAULT_SMM_TEMPLATE,
  type WorkflowMilestone, type Deliverable, type ProjectTemplateData,
} from '@/lib/project-templates';
import { cn } from '@/lib/utils';
import { useDebouncedValue } from '@/lib/hooks/use-debounced-value';

interface Template {
  id: string;
  name: string;
  description?: string;
  category?: string;
  instructions?: string;
  isActive: boolean;
  createdAt: string;
}

interface ParsedTemplate {
  tpl: Template;
  data: ProjectTemplateData | null;
}

const SERVICE_LABEL: Record<string, string> = Object.fromEntries(PROJECT_SERVICES.map((s) => [s.value, s.label]));

function serviceBadge(service?: string) {
  const v = service ?? '';
  return SERVICE_LABEL[v] ?? (v ? v.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase()) : 'General');
}

export default function TemplatesPage() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const [search, setSearch] = useState('');
  const debouncedSearch = useDebouncedValue(search);
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<ParsedTemplate | null>(null);
  const seededRef = useRef(false);

  const { data: templatesData, isLoading } = useQuery({
    queryKey: ['templates'],
    queryFn: () => api.get('/templates').then((r) => r.data),
  });

  const rawTemplates: Template[] = useMemo(
    () => templatesData?.templates ?? templatesData ?? [],
    [templatesData],
  );

  const parsed: ParsedTemplate[] = useMemo(
    () => rawTemplates.map((tpl) => ({ tpl, data: decodeTemplateInstructions(tpl.instructions) })),
    [rawTemplates],
  );

  // Seed the default SMM & Ads workflow template once so the page is never empty
  useEffect(() => {
    if (seededRef.current || isLoading) return;
    const hasDefault = rawTemplates.some(
      (t) => decodeTemplateInstructions(t.instructions)?.service === 'smm' || t.name === DEFAULT_SMM_TEMPLATE.name,
    );
    if (hasDefault) { seededRef.current = true; return; }
    seededRef.current = true;
    api.post('/templates', {
      name: DEFAULT_SMM_TEMPLATE.name,
      description: DEFAULT_SMM_TEMPLATE.description,
      category: DEFAULT_SMM_TEMPLATE.category,
      defaultPriority: 'medium',
      defaultStatus: 'open',
      isActive: true,
      instructions: encodeTemplateInstructions(DEFAULT_SMM_TEMPLATE.data),
    }).then(() => queryClient.invalidateQueries({ queryKey: ['templates'] })).catch(() => {});
  }, [isLoading, rawTemplates, queryClient]);

  const filtered = useMemo(() => {
    const q = debouncedSearch.trim().toLowerCase();
    return parsed.filter(({ tpl, data }) => {
      if (categoryFilter !== 'all' && (data?.service ?? tpl.category ?? '') !== categoryFilter) return false;
      if (!q) return true;
      return tpl.name.toLowerCase().includes(q) || (tpl.description ?? '').toLowerCase().includes(q);
    });
  }, [parsed, debouncedSearch, categoryFilter]);

  const saveMutation = useMutation({
    mutationFn: ({ id, payload }: { id?: string; payload: any }) =>
      id ? api.put(`/templates/${id}`, payload).then((r) => r.data) : api.post('/templates', payload).then((r) => r.data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['templates'] });
      setModalOpen(false);
      setEditing(null);
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => api.delete(`/templates/${id}`).then((r) => r.data),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['templates'] }),
  });

  const duplicateMutation = useMutation({
    mutationFn: (tpl: Template) =>
      api.post('/templates', {
        name: `${tpl.name} (copy)`,
        description: tpl.description,
        category: tpl.category,
        defaultPriority: 'medium',
        defaultStatus: 'open',
        isActive: true,
        instructions: tpl.instructions,
      }).then((r) => r.data),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['templates'] }),
  });

  const updateDay1Owner = (tpl: Template, data: ProjectTemplateData, owner: string) => {
    const next: ProjectTemplateData = { ...data, day1Owner: owner };
    api.put(`/templates/${tpl.id}`, { instructions: encodeTemplateInstructions(next) })
      .then(() => queryClient.invalidateQueries({ queryKey: ['templates'] }))
      .catch(() => {});
  };

  return (
    <div className="flex h-full min-h-0 flex-col gap-4 p-4 sm:p-6">
      {/* Header */}
      <div className="flex flex-wrap items-center gap-3">
        <div className="mr-auto min-w-0">
          <h1 className="text-lg font-bold text-slate-900 dark:text-white">Project Templates</h1>
          <p className="text-xs text-slate-500 dark:text-zinc-400">Manage reusable project workflow templates &amp; deliverable schedules</p>
        </div>
        <div className="relative w-full sm:w-64">
          <Search className="absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search templates..."
            className="h-9 w-full rounded-xl border border-slate-200 bg-white pl-8 pr-3 text-xs outline-none focus:border-emerald-400 focus:ring-2 focus:ring-emerald-100 dark:border-zinc-800 dark:bg-[#111113]"
          />
        </div>
        <select
          value={categoryFilter}
          onChange={(e) => setCategoryFilter(e.target.value)}
          className="h-9 rounded-xl border border-slate-200 bg-white px-2.5 text-xs dark:border-zinc-800 dark:bg-[#111113]"
        >
          <option value="all">All Categories</option>
          {PROJECT_SERVICES.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
        </select>
        <button
          type="button"
          onClick={() => { setEditing(null); setModalOpen(true); }}
          className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-[#059669] px-4 text-xs font-bold text-white shadow-sm transition hover:bg-emerald-700"
        >
          <Plus className="h-4 w-4" /> New Template
        </button>
      </div>

      {/* Cards */}
      {isLoading ? (
        <div className="flex flex-1 items-center justify-center text-sm text-slate-400">Loading templates…</div>
      ) : filtered.length === 0 ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-2 rounded-2xl border border-dashed border-slate-200 text-center dark:border-zinc-800">
          <Layers className="h-8 w-8 text-slate-300 dark:text-zinc-600" />
          <p className="text-sm font-semibold text-slate-500 dark:text-zinc-400">No templates found</p>
          <p className="text-xs text-slate-400 dark:text-zinc-500">Try a different search or category — or create a new template.</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {filtered.map(({ tpl, data }) => {
            const counts = data ? deliverableCounts(data.deliverables) : null;
            return (
              <div key={tpl.id} className="overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-sm dark:border-zinc-800 dark:bg-[#111113]">
                {/* Card header */}
                <div className="flex items-start justify-between gap-3 border-b border-slate-100 px-4 py-3 dark:border-zinc-800/80">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="truncate text-sm font-bold text-slate-900 dark:text-white">{tpl.name}</h3>
                      <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-extrabold uppercase tracking-wide text-emerald-700 ring-1 ring-emerald-200 dark:bg-emerald-500/10 dark:text-emerald-300 dark:ring-emerald-500/30">
                        {serviceBadge(data?.service ?? tpl.category)}
                      </span>
                      <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-slate-500 dark:bg-zinc-800 dark:text-zinc-400">
                        {tpl.isActive ? 'Active' : 'Inactive'}
                      </span>
                    </div>
                    {tpl.description && <p className="mt-1 line-clamp-2 text-[11px] text-slate-500 dark:text-zinc-400">{tpl.description}</p>}
                  </div>
                  <div className="flex shrink-0 items-center gap-1">
                    <button type="button" onClick={() => { setEditing({ tpl, data }); setModalOpen(true); }} className="rounded-lg p-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-zinc-800 dark:hover:text-zinc-200" title="Edit Template"><Pencil className="h-3.5 w-3.5" /></button>
                    <button type="button" onClick={() => duplicateMutation.mutate(tpl)} className="rounded-lg p-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-zinc-800 dark:hover:text-zinc-200" title="Duplicate"><Copy className="h-3.5 w-3.5" /></button>
                    <button type="button" onClick={() => deleteMutation.mutate(tpl.id)} className="rounded-lg p-1.5 text-slate-400 transition hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-500/10" title="Delete"><Trash2 className="h-3.5 w-3.5" /></button>
                  </div>
                </div>

                {data ? (
                  <>
                    {/* Milestones summary */}
                    <div className="flex items-center justify-between px-4 py-2">
                      <span className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wide text-slate-500 dark:text-zinc-400">
                        <GitBranch className="h-3.5 w-3.5 text-emerald-600" /> {data.milestones.length} Day-Offset Milestones
                      </span>
                      <span className="rounded-full bg-violet-50 px-2 py-0.5 text-[10px] font-bold text-violet-700 ring-1 ring-violet-200 dark:bg-violet-500/10 dark:text-violet-300 dark:ring-violet-500/30">
                        {counts!.total} Deliverables ({counts!.creatives} Creatives + {counts!.reels} Reels)
                      </span>
                    </div>

                    <div className="max-h-56 space-y-1 overflow-y-auto border-t border-slate-100 px-3 py-2 dark:border-zinc-800/60">
                        {data.milestones.map((m, i) => (
                          <div key={i} className="flex items-center justify-between gap-2 rounded-lg px-2 py-1.5 hover:bg-slate-50 dark:hover:bg-zinc-900/60">
                            <div className="flex min-w-0 items-center gap-2">
                              <span className="shrink-0 rounded-md bg-slate-100 px-1.5 py-0.5 text-[9px] font-extrabold text-slate-500 dark:bg-zinc-800 dark:text-zinc-400">Day {m.day}</span>
                              <span className="truncate text-[11px] font-semibold text-slate-700 dark:text-zinc-200">{m.title}</span>
                            </div>
                            {m.owner === 'editable' ? (
                              <input
                                value={data.day1Owner ?? 'Prachi'}
                                onChange={(e) => updateDay1Owner(tpl, data, e.target.value)}
                                className="w-20 shrink-0 rounded-md border border-transparent bg-transparent px-1.5 py-0.5 text-right text-[10px] font-bold text-amber-600 outline-none hover:border-slate-200 focus:border-emerald-400 dark:text-amber-400"
                              />
                            ) : (
                              <span className="max-w-[45%] shrink-0 truncate rounded-full bg-emerald-50 px-2 py-0.5 text-[9px] font-bold text-emerald-700 ring-1 ring-emerald-200 dark:bg-emerald-500/10 dark:text-emerald-300 dark:ring-emerald-500/30">{m.owner}</span>
                            )}
                          </div>
                        ))}
                    </div>
                  </>
                ) : (
                  <div className="px-4 py-3 text-[11px] text-slate-400 dark:text-zinc-500">
                    {tpl.instructions ? 'Legacy issue template — edit to convert into a project workflow template.' : 'No workflow data.'}
                  </div>
                )}

                {/* Actions */}
                <div className="flex items-center gap-2 border-t border-slate-100 px-4 py-2.5 dark:border-zinc-800/80">
                  <button
                    type="button"
                    onClick={() => router.push(`/projects?template=${tpl.id}`)}
                    className="inline-flex items-center gap-1.5 rounded-full bg-[#059669] px-3.5 py-1.5 text-[11px] font-bold text-white transition hover:bg-emerald-700"
                  >
                    <Workflow className="h-3 w-3" /> Use in New Project
                  </button>
                  <button
                    type="button"
                    onClick={() => { setEditing({ tpl, data }); setModalOpen(true); }}
                    className="rounded-full border border-slate-200 px-3.5 py-1.5 text-[11px] font-bold text-slate-600 transition hover:border-emerald-300 hover:text-emerald-600 dark:border-zinc-700 dark:text-zinc-300"
                  >
                    Edit Template
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {modalOpen && (
        <TemplateBuilderModal
          initial={editing}
          saving={saveMutation.isPending}
          onClose={() => { setModalOpen(false); setEditing(null); }}
          onSave={(payload, id) => saveMutation.mutate({ id, payload })}
        />
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Template builder modal                                                */
/* ------------------------------------------------------------------ */

function TemplateBuilderModal({ initial, saving, onClose, onSave }: {
  initial: ParsedTemplate | null;
  saving: boolean;
  onClose: () => void;
  onSave: (payload: any, id?: string) => void;
}) {
  const data: ProjectTemplateData = initial?.data ?? {
    service: 'smm',
    tenure: '1 Month',
    day1Owner: 'Prachi',
    milestones: WORKFLOW_MILESTONES.map((m) => ({ ...m })),
    deliverables: buildDefaultDeliverables(),
  };

  const [name, setName] = useState(initial?.tpl.name ?? '');
  const [description, setDescription] = useState(initial?.tpl.description ?? '');
  const [service, setService] = useState(data.service || 'smm');
  const [tenure, setTenure] = useState(data.tenure ?? '1 Month');
  const [day1Owner, setDay1Owner] = useState(data.day1Owner ?? 'Prachi');
  const [milestones, setMilestones] = useState<WorkflowMilestone[]>(data.milestones.map((m) => ({ ...m })));
  const [deliverables, setDeliverables] = useState<Deliverable[]>(data.deliverables.map((d) => ({ ...d })));
  const [cadence, setCadence] = useState<'custom' | '3day' | 'alt'>('custom');
  const [error, setError] = useState('');

  const counts = deliverableCounts(deliverables);

  const applyCadence = (kind: 'custom' | '3day' | 'alt') => {
    setCadence(kind);
    if (kind === '3day') setDeliverables((prev) => prev.map((d) => ({ ...d, type: (d.day - 5) % 3 === 0 ? 'reel' : 'creative' })));
    else if (kind === 'alt') setDeliverables((prev) => prev.map((d, i) => ({ ...d, type: i % 2 === 0 ? 'reel' : 'creative' })));
  };

  const setDeliverableType = (id: number, type: 'creative' | 'reel') =>
    setDeliverables((prev) => prev.map((d) => (d.id === id ? { ...d, type } : d)));

  const submit = () => {
    setError('');
    if (!name.trim()) return setError('Template title is required.');
    if (!milestones.length) return setError('Add at least one day-offset stage.');
    const payload = {
      name: name.trim(),
      description: description.trim() || undefined,
      category: service,
      defaultPriority: 'medium',
      defaultStatus: 'open',
      isActive: true,
      instructions: encodeTemplateInstructions({ service, tenure, day1Owner, milestones, deliverables }),
    };
    onSave(payload, initial?.tpl.id);
  };

  const inputCls = 'h-9 w-full min-w-0 rounded-xl border border-slate-200 bg-slate-50/80 px-3 text-xs outline-none transition focus:border-emerald-400 focus:ring-2 focus:ring-emerald-100 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-100';

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/40 p-4 backdrop-blur-sm" onClick={onClose}>
      <div
        className="max-h-[90vh] w-[94vw] max-w-2xl overflow-y-auto overflow-x-hidden rounded-3xl border border-slate-200 bg-white p-6 shadow-2xl dark:border-zinc-800 dark:bg-[#111113] sm:p-7"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold text-slate-900 dark:text-white">{initial ? 'Edit Template' : 'New Template'}</h2>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-zinc-400">Project workflow template — synced with Create New Project.</p>
          </div>
          <button type="button" onClick={onClose} className="rounded-full p-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-slate-600 dark:hover:bg-zinc-800">
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-5 space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600 dark:text-zinc-300">Template Title *</label>
              <input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. SMM & Ads 15-Day Workflow" className={inputCls} />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600 dark:text-zinc-300">Service Category</label>
              <select value={service} onChange={(e) => setService(e.target.value)} className={inputCls}>
                {PROJECT_SERVICES.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600 dark:text-zinc-300">Tenure</label>
              <input value={tenure} onChange={(e) => setTenure(e.target.value)} placeholder="e.g. 1 Month" className={inputCls} />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600 dark:text-zinc-300">Day-1 Assignee (inline editable)</label>
              <input value={day1Owner} onChange={(e) => setDay1Owner(e.target.value)} placeholder="e.g. Prachi" className={inputCls} />
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-600 dark:text-zinc-300">Description</label>
            <input value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Optional notes about this workflow" className={inputCls} />
          </div>

          {/* Day-offset stages */}
          <div>
            <div className="mb-1.5 flex items-center justify-between">
              <label className="text-xs font-semibold text-slate-600 dark:text-zinc-300">Day-Offset Stages</label>
              <button
                type="button"
                onClick={() => setMilestones((prev) => [...prev, { day: (prev[prev.length - 1]?.day ?? 0) + 1, title: '', owner: '' }])}
                className="text-[11px] font-bold text-emerald-600 hover:underline dark:text-emerald-400"
              >+ Add stage</button>
            </div>
            <div className="max-h-56 space-y-1.5 overflow-y-auto rounded-xl border border-slate-200/80 p-2 dark:border-zinc-800">
              {milestones.map((m, i) => (
                <div key={i} className="flex items-center gap-1.5">
                  <input
                    type="number" min={1} value={m.day}
                    onChange={(e) => setMilestones((prev) => prev.map((x, j) => (j === i ? { ...x, day: Number(e.target.value) || x.day } : x)))}
                    className="h-8 w-14 shrink-0 rounded-lg border border-slate-200 bg-white px-1.5 text-center text-[11px] font-bold dark:border-zinc-700 dark:bg-zinc-800"
                  />
                  <input
                    value={m.title}
                    onChange={(e) => setMilestones((prev) => prev.map((x, j) => (j === i ? { ...x, title: e.target.value } : x)))}
                    placeholder="Stage title"
                    className="h-8 min-w-0 flex-1 rounded-lg border border-slate-200 bg-white px-2 text-[11px] dark:border-zinc-700 dark:bg-zinc-800"
                  />
                  <input
                    value={m.owner === 'editable' ? (day1Owner || 'editable') : m.owner}
                    onChange={(e) => {
                      const v = e.target.value;
                      if (m.owner === 'editable') setDay1Owner(v);
                      else setMilestones((prev) => prev.map((x, j) => (j === i ? { ...x, owner: v } : x)));
                    }}
                    placeholder="Owner"
                    className="h-8 w-28 shrink-0 rounded-lg border border-slate-200 bg-white px-2 text-[10px] font-semibold dark:border-zinc-700 dark:bg-zinc-800"
                  />
                  <button type="button" onClick={() => setMilestones((prev) => prev.filter((_, j) => j !== i))} className="shrink-0 rounded-md p-1 text-slate-400 hover:text-rose-500"><X className="h-3.5 w-3.5" /></button>
                </div>
              ))}
            </div>
          </div>

          {/* Deliverables schedule */}
          <div>
            <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
              <label className="text-xs font-semibold text-slate-600 dark:text-zinc-300">
                <CalendarClock className="mr-1 inline h-3.5 w-3.5" />
                24 Deliverables — {counts.creatives} Creatives + {counts.reels} Reels (Day 5–24)
              </label>
              <div className="flex items-center gap-1">
                {([['3day', 'Every 3rd Day Reel'], ['alt', 'Alternate Days'], ['custom', 'Custom']] as const).map(([k, label]) => (
                  <button
                    key={k} type="button" onClick={() => applyCadence(k)}
                    className={cn('rounded-full px-2.5 py-1 text-[10px] font-bold transition', cadence === k ? 'bg-amber-100 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300' : 'bg-slate-100 text-slate-500 dark:bg-zinc-900 dark:text-zinc-400')}
                  >{label}</button>
                ))}
              </div>
            </div>
            <div className="max-h-52 space-y-1 overflow-y-auto rounded-xl border border-slate-200/80 p-2 dark:border-zinc-800">
              {deliverables.map((d) => (
                <div key={d.id} className="flex items-center gap-1.5">
                  <span className="w-11 shrink-0 text-center text-[10px] font-extrabold tabular-nums text-slate-400">D{d.day}</span>
                  <input
                    value={d.title}
                    onChange={(e) => setDeliverables((prev) => prev.map((x) => (x.id === d.id ? { ...x, title: e.target.value } : x)))}
                    className="h-8 min-w-0 flex-1 rounded-lg border border-slate-200 bg-white px-2 text-[11px] dark:border-zinc-700 dark:bg-zinc-800"
                  />
                  <button
                    type="button"
                    onClick={() => setDeliverableType(d.id, d.type === 'reel' ? 'creative' : 'reel')}
                    className={cn('h-8 shrink-0 rounded-lg px-2 text-[10px] font-bold transition', d.type === 'reel' ? 'bg-violet-100 text-violet-700 dark:bg-violet-500/15 dark:text-violet-300' : 'bg-sky-100 text-sky-700 dark:bg-sky-500/15 dark:text-sky-300')}
                  >{d.type === 'reel' ? 'Reel' : 'Creative'}</button>
                </div>
              ))}
            </div>
          </div>

          {error && <p className="text-xs font-medium text-rose-600 dark:text-rose-400">{error}</p>}

          <div className="flex justify-end gap-2.5 pt-1">
            <button type="button" onClick={onClose} className="rounded-full border border-slate-200 px-5 py-2 text-xs font-bold text-slate-600 transition hover:bg-slate-50 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-900">
              Cancel
            </button>
            <button
              type="button"
              onClick={submit}
              disabled={saving}
              className="inline-flex items-center gap-1.5 rounded-full bg-[#059669] px-6 py-2 text-xs font-bold text-white shadow-sm transition hover:bg-emerald-700 disabled:opacity-60"
            >
              {saving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              {initial ? 'Save Changes' : 'Create Template'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
