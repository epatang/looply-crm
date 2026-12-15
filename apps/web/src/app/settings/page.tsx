'use client';

import { useEffect, useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import api from '@/lib/api-client';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { useCompletionCelebration, useUpdatePrefs } from '@/lib/use-sound-prefs';
import { useAuth } from '@/lib/auth-context';
import { Volume2, VolumeX, PartyPopper, Save, Send, Camera, User as UserIcon } from 'lucide-react';
import { volumeOf, type CelebrationKind } from '@/lib/sound';
import { previewHindiVoice } from '@/lib/hindi-voice';
import { useToast } from '@/components/ui/toast';
import { MyVoiceRecorder } from '@/components/my-voice-recorder';
import { ProfileAvatarModal } from '@/components/profile-avatar-modal';
import { UserAvatar } from '@/components/ui/user-avatar';
import { fullName } from '@/lib/format';

export default function SettingsPage() {
  const { role, user, updateUser, refreshUser } = useAuth();
  const toast = useToast();
  const [avatarOpen, setAvatarOpen] = useState(false);
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [gender, setGender] = useState<'MALE' | 'FEMALE'>('MALE');

  useEffect(() => {
    if (user) {
      setFirstName(user.firstName ?? '');
      setLastName(user.lastName ?? '');
      setGender((user.gender ?? 'MALE').toUpperCase() === 'FEMALE' ? 'FEMALE' : 'MALE');
    }
  }, [user?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const saveProfile = useMutation({
    mutationFn: () =>
      api.patch('/users/me', { firstName: firstName.trim(), lastName: lastName.trim(), gender }).then((r) => r.data),
    onSuccess: async (data) => {
      updateUser({ firstName: data?.firstName ?? firstName.trim(), lastName: data?.lastName ?? lastName.trim(), gender: data?.gender ?? gender });
      await refreshUser();
      queryClient.invalidateQueries({ queryKey: ['users'] });
      queryClient.invalidateQueries({ queryKey: ['tasks-assignee-options'] });
      queryClient.invalidateQueries({ queryKey: ['tasks', 'peer-assignments'] });
      toast.success('Profile updated successfully');
    },
    onError: (e: any) => toast.error('Could not save profile', e?.response?.data?.message || 'Please try again.'),
  });
  const queryClient = useQueryClient();
  const { prefs, preview, customVoice } = useCompletionCelebration();
  const updatePrefs = useUpdatePrefs();
  const [org, setOrg] = useState({ brandName: '', soundEnabled: true, primaryColor: '#00A878', timezone: 'UTC' });
  const [saved, setSaved] = useState(false);
  const [previewMsg, setPreviewMsg] = useState('');
  const [playing, setPlaying] = useState<CelebrationKind | null>(null);

  const { data: orgSettings } = useQuery({
    queryKey: ['org-settings'],
    queryFn: () => api.get('/settings/org').then((r) => r.data),
  });

  useEffect(() => {
    if (orgSettings) setOrg({ brandName: orgSettings.brandName ?? '', soundEnabled: orgSettings.soundEnabled ?? true, primaryColor: orgSettings.primaryColor ?? '#00A878', timezone: orgSettings.timezone ?? 'UTC' });
  }, [orgSettings]);

  const updateOrg = useMutation({
    mutationFn: () => api.put('/settings/org', org),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['org-settings'] });
      queryClient.invalidateQueries({ queryKey: ['preferences'] });
      setSaved(true);
      setTimeout(() => setSaved(false), 2500);
    },
  });

  const previewSound = async (kind: CelebrationKind = 'completed') => {
    setPlaying(kind);
    const ok = await preview(kind);
    setPlaying(null);
    setPreviewMsg(ok ? '' : 'Audio was blocked — interact with the page and try again.');
    if (ok && kind === 'completed' && !customVoice) setPreviewMsg('No recording yet — record or upload your voice above.');
    setTimeout(() => setPreviewMsg(''), 3000);
  };

  return (
    <div className="space-y-5 animate-fade-in max-w-3xl">
      <div>
        <h1 className="text-[26px] font-semibold text-gray-900 dark:text-zinc-100 tracking-tight">Settings</h1>
        <p className="text-sm text-gray-500 dark:text-zinc-400 mt-1">Your preferences {role === 'admin' && '& organization settings'}</p>
      </div>

      {/* Profile — name & gender editing for every role */}
      <Card className="card-premium">
        <CardHeader className="pb-3">
          <CardTitle className="text-base font-semibold flex items-center gap-2">
            <UserIcon className="h-4 w-4 text-brand-600 dark:text-brand-400" /> Profile
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex items-center gap-4">
            <UserAvatar user={user} size="lg" className="ring-2 ring-slate-100 dark:ring-zinc-800" />
            <div className="min-w-0 flex-1">
              <p className="text-sm font-bold text-gray-900 dark:text-zinc-100">{fullName(user)}</p>
              <p className="text-xs text-gray-500 dark:text-zinc-400">{user?.email} · Profile photo is visible across the workspace</p>
            </div>
            <Button variant="outline" onClick={() => setAvatarOpen(true)} className="rounded-xl shrink-0">
              <Camera className="h-4 w-4 mr-1.5" /> Avatar
            </Button>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium text-gray-600 dark:text-zinc-400">First name</label>
              <input
                value={firstName}
                onChange={(e) => setFirstName(e.target.value)}
                className="w-full rounded-lg border border-gray-200 dark:border-zinc-800 bg-white dark:bg-[#111113] px-3 py-2.5 text-sm"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-gray-600 dark:text-zinc-400">Last name</label>
              <input
                value={lastName}
                onChange={(e) => setLastName(e.target.value)}
                className="w-full rounded-lg border border-gray-200 dark:border-zinc-800 bg-white dark:bg-[#111113] px-3 py-2.5 text-sm"
              />
            </div>
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-medium text-gray-600 dark:text-zinc-400">Gender — drives the Hindi voice salutation (Bhai / Behen)</label>
            <div className="inline-flex rounded-xl bg-gray-100 p-1 dark:bg-zinc-800" role="group" aria-label="Gender">
              {(['MALE', 'FEMALE'] as const).map((g) => (
                <button
                  key={g}
                  type="button"
                  onClick={() => setGender(g)}
                  className={`rounded-lg px-5 py-1.5 text-[13px] font-semibold transition active:scale-[0.98] ${
                    gender === g
                      ? 'bg-white text-gray-900 shadow-sm dark:bg-[#111113] dark:text-zinc-100'
                      : 'text-gray-500 hover:text-gray-700 dark:text-zinc-400 dark:hover:text-zinc-300'
                  }`}
                >
                  {g === 'MALE' ? 'Male' : 'Female'}
                </button>
              ))}
            </div>
            <p className="mt-1.5 text-[11px] text-gray-400 dark:text-zinc-500">
              {gender === 'FEMALE' ? 'Voice alerts will address you as "Behen".' : 'Voice alerts will address you as "Bhai".'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button
              onClick={() => saveProfile.mutate()}
              disabled={saveProfile.isPending || !firstName.trim()}
              className="gradient-brand-btn text-white border-0 rounded-xl"
            >
              <Save className="h-4 w-4 mr-1.5" /> {saveProfile.isPending ? 'Saving…' : 'Save profile'}
            </Button>
            <Button variant="outline" onClick={() => previewHindiVoice(gender)} className="rounded-xl">
              <Volume2 className="h-4 w-4 mr-1.5 text-brand-600 dark:text-brand-400" /> Test voice
            </Button>
          </div>
        </CardContent>
      </Card>
      <ProfileAvatarModal open={avatarOpen} onClose={() => setAvatarOpen(false)} />

      {/* Sound settings */}
      <Card className="card-premium">
        <CardHeader className="pb-3">
          <CardTitle className="text-base font-semibold flex items-center gap-2">
            {prefs?.soundEnabled ? <Volume2 className="h-4 w-4 text-brand-600 dark:text-brand-400" /> : <VolumeX className="h-4 w-4 text-gray-400 dark:text-zinc-500" />}
            Task completion voice
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-5">
          {prefs?.globalSoundEnabled === false && (
            <div className="rounded-xl border border-gray-200 dark:border-zinc-800 bg-gray-50 dark:bg-[#1B1B1D] px-4 py-3 text-xs text-gray-800 dark:text-zinc-200">
              The admin has disabled the completion sound for the whole organization.
            </div>
          )}
          <label className="flex items-center justify-between cursor-pointer">
            <div>
              <p className="text-sm font-medium text-gray-800 dark:text-zinc-200">Enable celebration sound</p>
              <p className="text-xs text-gray-500 dark:text-zinc-400">Play your recorded voice when a task you own reaches Completed</p>
            </div>
            <button
              onClick={() => updatePrefs.mutate({ soundEnabled: !(prefs?.soundEnabled ?? true) })}
              className={`relative h-6 w-11 rounded-full transition-all duration-300 ${(prefs?.soundEnabled ?? true) ? 'bg-brand-500 shadow-inner shadow-brand-600/30' : 'bg-gray-200 dark:bg-zinc-700'}`}
            >
              <span className={`absolute top-0.5 h-5 w-5 rounded-full bg-white dark:bg-[#111113] shadow-md transition-transform duration-300 ease-[cubic-bezier(0.34,1.56,0.64,1)] ${(prefs?.soundEnabled ?? true) ? 'translate-x-[22px]' : 'translate-x-0.5'}`} />
            </button>
          </label>

          <div>
            <div className="flex items-center justify-between mb-1.5">
              <p className="text-sm font-medium text-gray-800 dark:text-zinc-200">Volume</p>
              <span className="text-xs text-gray-500 dark:text-zinc-400">{prefs?.soundVolume ?? 70}%</span>
            </div>
            <input
              type="range" min={0} max={100}
              value={prefs?.soundVolume ?? 70}
              onChange={(e) => updatePrefs.mutate({ soundVolume: Number(e.target.value) })}
              className="w-full accent-brand-600"
            />
          </div>

          <label className="flex items-center justify-between cursor-pointer">
            <div>
              <p className="text-sm font-medium text-gray-800 dark:text-zinc-200">Submission sound</p>
              <p className="text-xs text-gray-500 dark:text-zinc-400">Also play when submitting for review (optional)</p>
            </div>
            <button
              onClick={() => updatePrefs.mutate({ submissionSound: !prefs?.submissionSound })}
              className={`relative h-6 w-11 rounded-full transition-all duration-300 ${prefs?.submissionSound ? 'bg-brand-500 shadow-inner shadow-brand-600/30' : 'bg-gray-200 dark:bg-zinc-700'}`}
            >
              <span className={`absolute top-0.5 h-5 w-5 rounded-full bg-white dark:bg-[#111113] shadow-md transition-transform duration-300 ease-[cubic-bezier(0.34,1.56,0.64,1)] ${prefs?.submissionSound ? 'translate-x-[22px]' : 'translate-x-0.5'}`} />
            </button>
          </label>

          <MyVoiceRecorder voice={customVoice} volume={volumeOf(prefs)} />

          <div className="flex flex-wrap items-center gap-2">
            <Button variant="outline" onClick={() => previewSound('completed')} disabled={!!playing} className="rounded-xl">
              <PartyPopper className="h-4 w-4 text-brand-600 dark:text-brand-400" />{playing === 'completed' ? 'Playing…' : 'Preview completion'}
            </Button>
            <Button variant="outline" onClick={() => previewSound('submitted')} disabled={!!playing} className="rounded-xl">
              <Send className="h-4 w-4 text-brand-600 dark:text-brand-400" />{playing === 'submitted' ? 'Playing…' : 'Preview submission'}
            </Button>
            {previewMsg && <p className="text-xs text-gray-700 dark:text-zinc-300">{previewMsg}</p>}
          </div>
          <p className="text-[11px] text-gray-400 dark:text-zinc-500">Completion plays your own recording (no AI or computer voice) with the emoji &amp; confetti party. Submission plays a short chime.</p>
        </CardContent>
      </Card>

      {/* Org settings — admin only */}
      {role === 'admin' && (
        <Card className="card-premium">
          <CardHeader className="pb-3"><CardTitle className="text-base font-semibold">Organization & branding</CardTitle></CardHeader>
          <CardContent className="space-y-4">
            <div>
              <label className="mb-1 block text-xs font-medium text-gray-600 dark:text-zinc-400">Brand name</label>
              <input value={org.brandName} onChange={(e) => setOrg({ ...org, brandName: e.target.value })} className="w-full rounded-lg border border-gray-200 dark:border-zinc-800 px-3 py-2.5 text-sm" />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block text-xs font-medium text-gray-600 dark:text-zinc-400">Primary color</label>
                <div className="flex items-center gap-2">
                  <input type="color" value={org.primaryColor} onChange={(e) => setOrg({ ...org, primaryColor: e.target.value })} className="h-9 w-14 cursor-pointer rounded-lg border border-gray-200 dark:border-zinc-800" />
                  <span className="text-xs font-mono text-gray-500 dark:text-zinc-400">{org.primaryColor}</span>
                </div>
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-gray-600 dark:text-zinc-400">Timezone</label>
                <input value={org.timezone} onChange={(e) => setOrg({ ...org, timezone: e.target.value })} className="w-full rounded-lg border border-gray-200 dark:border-zinc-800 px-3 py-2.5 text-sm" />
              </div>
            </div>
            <label className="flex items-center justify-between cursor-pointer">
              <div>
                <p className="text-sm font-medium text-gray-800 dark:text-zinc-200">Global completion sound</p>
                <p className="text-xs text-gray-500 dark:text-zinc-400">Allow the completion voice across the whole organization</p>
              </div>
              <button
                onClick={() => setOrg({ ...org, soundEnabled: !org.soundEnabled })}
                className={`relative h-6 w-11 rounded-full transition-all duration-300 ${org.soundEnabled ? 'bg-brand-500 shadow-inner shadow-brand-600/30' : 'bg-gray-200 dark:bg-zinc-700'}`}
              >
                <span className={`absolute top-0.5 h-5 w-5 rounded-full bg-white dark:bg-[#111113] shadow-md transition-transform duration-300 ease-[cubic-bezier(0.34,1.56,0.64,1)] ${org.soundEnabled ? 'translate-x-[22px]' : 'translate-x-0.5'}`} />
              </button>
            </label>
            <Button onClick={() => updateOrg.mutate()} disabled={updateOrg.isPending} className="gradient-brand-btn text-white border-0 rounded-xl">
              <Save className="h-4 w-4 mr-1.5" /> {updateOrg.isPending ? 'Saving...' : saved ? 'Saved ✓' : 'Save settings'}
            </Button>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
