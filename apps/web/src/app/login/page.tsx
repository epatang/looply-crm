'use client';

import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Button } from '@/components/ui/button';
import { Mail, Lock, AlertCircle, CheckCircle2, Loader2, Copy, Check, Camera, Clock } from 'lucide-react';
import { useAuth } from '@/lib/auth-context';
import { panelRoleOf, homeFor } from '@/lib/roles';
import Link from 'next/link';
import { LooplyLogo } from '@/components/LooplyLogo';
import { ZohoIcon } from '@/components/zoho-icon';

const API_URL = (process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3001').replace(/\/+$/, '');

/** fetch() that can never hang forever — aborts after `ms` and throws a friendly timeout error. */
async function fetchWithTimeout(url: string, init: RequestInit = {}, ms = 15000) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), ms);
  try {
    const res = await fetch(url, { ...init, signal: ctrl.signal });
    const text = await res.text();
    let data: any = null;
    try { data = text ? JSON.parse(text) : null; } catch { data = { message: text.slice(0, 200) || `HTTP ${res.status}` }; }
    return { ok: res.ok, status: res.status, data };
  } catch (err: any) {
    if (err?.name === 'AbortError') {
      const e = new Error('The server is taking too long to respond — it may be waking up. Please try again in a moment.');
      (e as any).isTimeout = true;
      throw e;
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

// "Registered Workspace Accounts" helper card — HIDDEN by default on public
// deployments (no credentials visible). Opt in only for private demos by
// setting NEXT_PUBLIC_SHOW_LOGIN_HELPER=true at build time.
const SHOW_LOGIN_HELPER = process.env.NEXT_PUBLIC_SHOW_LOGIN_HELPER === 'true';

const LOGIN_ROLES = [
  { code: 'ADMIN', label: 'Admin', placeholder: 'admin@epatang.com' },
  { code: 'MANAGER', label: 'Manager', placeholder: 'pm@epatang.com' },
  { code: 'HR', label: 'HR', placeholder: 'hr@epatang.com' },
  { code: 'STRATEGIST', label: 'Strategist', placeholder: 'strategist@epatang.com' },
  { code: 'EMPLOYEE', label: 'Employee', placeholder: 'employee@epatang.com' },
  { code: 'CLIENT', label: 'Client', placeholder: 'client@epatang.com' },
] as const;

export default function LoginPage() {
  const router = useRouter();
  const { login } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [pendingNotice, setPendingNotice] = useState('');
  const [loginRole, setLoginRole] = useState('');
  const [copied, setCopied] = useState('');
  const [copyError, setCopyError] = useState('');
  const [loading, setLoading] = useState(false);

  // In-place auth views — no routing, no redirects
  const [authMode, setAuthMode] = useState<'login' | 'signup' | 'forgot'>('login');
  const [su, setSu] = useState({ fullName: '', email: '', accountType: 'employee', password: '', confirm: '' });
  const [suMsg, setSuMsg] = useState('');
  const [suErr, setSuErr] = useState('');
  const [suLoading, setSuLoading] = useState(false);
  const [suDevToken, setSuDevToken] = useState('');
  const [suDoneEmail, setSuDoneEmail] = useState('');
  const [suPhoto, setSuPhoto] = useState<File | null>(null);
  const [suPreview, setSuPreview] = useState('');
  // Accounts this browser registered or was given a password for — kept locally so "Use" can autofill.
  const [extraCreds, setExtraCreds] = useState<{ role: string; email: string; password?: string }[]>(() => {
    try { return JSON.parse(localStorage.getItem('looply_extra_creds') || '[]'); } catch { return []; }
  });
  // Real registered accounts from the API (email + role; password only for bootstrap accounts when enabled)
  const [registeredAccounts, setRegisteredAccounts] = useState<{ role: string; email: string; password?: string }[]>([]);
  useEffect(() => {
    if (!SHOW_LOGIN_HELPER) return;
    let alive = true;
    fetchWithTimeout(`${API_URL}/api/v1/auth/registered-accounts`, {}, 10000)
      .then(({ ok, data }) => {
        if (alive && ok && Array.isArray(data)) {
          setRegisteredAccounts(data.map((a: any) => ({ role: a.role ?? 'Employee', email: a.email, password: a.password })));
        }
      })
      .catch(() => {});
    return () => { alive = false; };
  }, []);
  const [fpEmail, setFpEmail] = useState('');
  const [fpStep, setFpStep] = useState<1 | 2>(1);
  const [fpToken, setFpToken] = useState('');
  const [fpPw, setFpPw] = useState('');
  const [fpConfirm, setFpConfirm] = useState('');
  const [fpMsg, setFpMsg] = useState('');
  const [fpErr, setFpErr] = useState('');
  const [fpLoading, setFpLoading] = useState(false);
  const [resendMsg, setResendMsg] = useState('');
  const [resendToken, setResendToken] = useState('');
  const [resendLoading, setResendLoading] = useState(false);

  // Signup email verification state (real inbox verification via Firebase Auth)
  const [fbSent, setFbSent] = useState(false);
  const [fbLoading, setFbLoading] = useState(false);
  const [fbMsg, setFbMsg] = useState('');
  const [emailProof, setEmailProof] = useState(''); // Firebase ID token proving a verified inbox
  const [suOtpSent, setSuOtpSent] = useState(false);
  const [suOtpCode, setSuOtpCode] = useState('');
  const [suOtpToken, setSuOtpToken] = useState('');
  const [suFallbackToken, setSuFallbackToken] = useState('');
  const [emailLocked, setEmailLocked] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);
  const [zohoLoading, setZohoLoading] = useState(false);
  const [zohoLoginLoading, setZohoLoginLoading] = useState(false);
  const fbUser = useRef<any>(null);

  const [googleVerified, setGoogleVerified] = useState(false);
  const [zohoVerified, setZohoVerified] = useState(false);

  const resetEmailVerification = () => {
    setFbSent(false); setFbLoading(false); setFbMsg('');
    setEmailProof(''); setEmailLocked(false); setGoogleVerified(false); setZohoVerified(false);
    setSuOtpSent(false); setSuOtpCode(''); setSuOtpToken(''); setSuFallbackToken('');
    fbUser.current = null;
  };

  const fbError = async (err: unknown, fallback: string) =>
    (await import('@/lib/firebase')).firebaseErrorMessage(err, fallback);

  // Backend OTP verification — works without Firebase (which is unreliable).
  const sendVerificationEmail = async () => {
    setFbMsg(''); setFbLoading(true);
    try {
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(su.email)) { setFbMsg('Enter a valid email first'); return; }
      const { ok, data } = await fetchWithTimeout(`${API_URL}/api/v1/auth/send-otp`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: su.email }),
      }, 20000);
      if (!ok) throw new Error(data?.message || 'Could not send verification code');
      if (data?.sent) {
        setSuOtpSent(true);
        setFbSent(true);
        setFbMsg('Verification code sent to your email — enter the 6-digit code below.');
      } else if (data?.fallbackToken) {
        setSuFallbackToken(data.fallbackToken);
        setFbMsg('Mail delivery unavailable — click "Verify Email Now" below to confirm your address.');
      } else {
        setFbMsg(data?.message || 'Verification required.');
      }
    } catch (err: unknown) {
      setFbMsg(await fbError(err, 'Could not send verification email.'));
    } finally {
      setFbLoading(false);
    }
  };

  const verifySignupOtp = async () => {
    setFbMsg(''); setFbLoading(true);
    try {
      const { ok, data } = await fetchWithTimeout(`${API_URL}/api/v1/auth/verify-otp`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: su.email, code: suOtpCode.trim() }),
      }, 20000);
      if (!ok || !data?.otpToken) throw new Error(data?.message || 'Incorrect verification code');
      setSuOtpToken(data.otpToken);
      setFbMsg('Email verified — you can create your account now.');
    } catch (err: unknown) {
      setFbMsg(await fbError(err, 'Verification failed. Please try again.'));
    } finally {
      setFbLoading(false);
    }
  };

  const verifySignupFallback = async () => {
    setFbMsg(''); setFbLoading(true);
    try {
      const { ok, data } = await fetchWithTimeout(`${API_URL}/api/v1/auth/verify-fallback`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: su.email, token: suFallbackToken }),
      }, 20000);
      if (!ok || !data?.otpToken) throw new Error(data?.message || 'Verification failed');
      setSuOtpToken(data.otpToken);
      setSuFallbackToken('');
      setFbMsg('Email verified — you can create your account now.');
    } catch (err: unknown) {
      setFbMsg(await fbError(err, 'Verification failed. Please request a new code.'));
    } finally {
      setFbLoading(false);
    }
  };

  // Reloads the Firebase user and unlocks signup once the inbox link was clicked
  const checkVerified = async () => {
    const user = fbUser.current;
    if (!user) return false;
    await user.reload();
    if (!user.emailVerified) return false;
    const token = await user.getIdToken(true);
    setEmailProof(token);
    setEmailLocked(true);
    setFbSent(false);
    setFbMsg('');
    return true;
  };

  const confirmVerified = async () => {
    setFbMsg(''); setFbLoading(true);
    try {
      if (!fbUser.current) { setFbMsg('Request a verification email first'); return; }
      if (!(await checkVerified())) setFbMsg('Not verified yet — open the email, click the link, then try again.');
    } catch (err: unknown) {
      setFbMsg(await fbError(err, 'Could not confirm verification.'));
    } finally {
      setFbLoading(false);
    }
  };

  // Auto-check every 4 seconds while waiting for the inbox link to be clicked
  useEffect(() => {
    if (!fbSent || emailProof) return;
    const id = setInterval(() => { void checkVerified().catch(() => {}); }, 4000);
    return () => clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fbSent, emailProof]);

  // Helper card: real registered accounts + locally-known passwords for this device's signups
  const localPw = new Map(extraCreds.filter((c) => c.password).map((c) => [c.email, c.password!]));
  const allCredentials = SHOW_LOGIN_HELPER
    ? [
        ...registeredAccounts.map((a) => ({ ...a, password: a.password ?? localPw.get(a.email) })),
        ...extraCreds.filter((c) => !registeredAccounts.some((r) => r.email === c.email)),
      ]
    : [];

  const applyGoogleCred = (cred: any) => {
    setEmailProof(''); // replaced below once token resolves
    void (async () => {
      try {
        const idToken = await cred.user.getIdToken();
        setEmailProof(idToken);
        setEmailLocked(true);
        setGoogleVerified(true);
        setFbSent(false);
        setFbMsg('');
        const email = cred.user.email ?? '';
        const name = cred.user.displayName ?? '';
        setSu((s) => ({ ...s, email, fullName: s.fullName || name }));
      } catch (err: unknown) {
        setSuErr(await fbError(err, 'Could not verify your Google account. Please try again.'));
      }
    })();
  };

  // Complete an OAuth redirect sign-in when the page loads
  useEffect(() => {
    (async () => {
      // Direct Zoho OAuth callback lands here with ?oauth_token= or ?oauth_error=
      const params = new URLSearchParams(window.location.search);
      const oauthToken = params.get('oauth_token');
      const oauthError = params.get('oauth_error');
      const oauthProvider = params.get('oauth_provider');
      const approvalPending = params.get('approval_pending');
      if (approvalPending) {
        const pendingEmail = params.get('email') ?? '';
        const pendingProvider = oauthProvider === 'google' ? 'Google' : oauthProvider === 'zoho' ? 'Zoho' : '';
        setPendingNotice(
          `Approval Request Sent${pendingEmail ? ` — ${pendingEmail}` : ''}${pendingProvider ? ` via ${pendingProvider}` : ''}. Your login request has been sent to the Admin. Please wait for approval before accessing the workspace.`,
        );
        window.history.replaceState({}, '', window.location.pathname);
        return;
      }
      if (oauthError) {
        const label = oauthProvider === 'google' ? 'Google' : oauthProvider === 'zoho' ? 'Zoho' : 'Sign-in';
        setError(`${label} sign-in failed: ${oauthError.replace(/_/g, ' ')}`);
        window.history.replaceState({}, '', window.location.pathname);
        return;
      }
      if (oauthToken) {
        window.history.replaceState({}, '', window.location.pathname);
        setLoading(true);
        try {
          const { ok, data } = await fetchWithTimeout(`${API_URL}/api/v1/auth/validate`, {
            headers: { Authorization: `Bearer ${oauthToken}` },
          });
          const u = data?.user;
          if (!ok || !data?.valid || !u) throw new Error('Session could not be verified');
          const roles = Array.isArray(u.roles)
            ? u.roles.map((r: any) => (typeof r === 'string' ? r : r?.role?.name ?? r?.name)).filter(Boolean)
            : [];
          if (typeof u.role === 'string' && u.role && !roles.includes(u.role)) roles.push(u.role);
          await login(oauthToken, { ...u, roles, primaryRole: u.primaryRole ?? roles[0] });
          router.push(homeFor(panelRoleOf(roles, u.primaryRole ?? roles[0])));
        } catch {
          setError('Zoho sign-in failed — please try again.');
        } finally {
          setLoading(false);
        }
        return;
      }
      try {
        const { getRedirectResult } = await import('firebase/auth');
        const { auth } = await import('@/lib/firebase');
        const cred = await getRedirectResult(auth);
        if (cred?.user) {
          const pid = cred.user.providerData?.[0]?.providerId ?? '';
          if (pid.includes('zoho')) {
            // Redirect fallback from "Continue with Zoho" → finish the session exchange
            setLoading(true);
            try {
              await completeFirebaseLogin(cred.user, 'zoho');
            } catch (err: unknown) {
              setError(err instanceof Error && err.message ? err.message : 'Zoho sign-in failed. Please try again.');
            } finally {
              setLoading(false);
            }
            return;
          }
          setAuthMode('signup');
          applyGoogleCred(cred);
        }
      } catch (err: unknown) {
        if ((err as { code?: string })?.code) {
          setAuthMode('signup');
          setSuErr(await fbError(err, 'Google sign-in failed.'));
        } else {
          setError(err instanceof Error ? err.message : 'Sign-in could not be completed. Please try again.');
        }
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // "Continue with Google" — direct backend OAuth 2.0 redirect.
  const oauthRoleParam = loginRole ? `?role=${encodeURIComponent(loginRole)}` : '';

  const signInWithGoogle = () => {
    setSuErr('');
    window.location.href = `${API_URL}/api/v1/auth/google${oauthRoleParam}`;
  };

  // Zoho OAuth success → verified email + locked signup fields (signup mode)
  const applyZohoCred = (cred: any) => {
    void (async () => {
      try {
        const idToken = await cred.user.getIdToken();
        setEmailProof(idToken);
        setEmailLocked(true);
        setZohoVerified(true);
        setGoogleVerified(false);
        setFbSent(false);
        setFbMsg('');
        const email = cred.user.email ?? '';
        const name = cred.user.displayName ?? '';
        setSu((s) => ({ ...s, email, fullName: s.fullName || name }));
      } catch (err: unknown) {
        setSuErr(await fbError(err, 'Could not verify your Zoho account. Please try again.'));
      }
    })();
  };

  // "Verify & Sign up with Zoho" — direct backend OAuth 2.0 redirect.
  const signInWithZoho = () => {
    setSuErr('');
    window.location.href = `${API_URL}/api/v1/auth/zoho${oauthRoleParam}`;
  };

  // Exchanges a verified Firebase user for a LOOPLY session; unknown emails
  // continue into the verified signup flow instead of erroring out.
  const completeFirebaseLogin = async (firebaseUser: any, provider: 'zoho' | 'google') => {
    const idToken = await firebaseUser.getIdToken();
    const { ok, data } = await fetchWithTimeout(`${API_URL}/api/v1/auth/firebase-login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ firebaseIdToken: idToken }),
    }, 15000);
    if (!ok) {
      if (/no account found/i.test(data?.message || '')) {
        try {
          sessionStorage.setItem('looply_oauth_prefill', JSON.stringify({
            fullName: firebaseUser.displayName ?? '',
            email: firebaseUser.email ?? '',
            idToken,
            provider,
          }));
        } catch { /* storage unavailable */ }
        router.push('/signup');
        return;
      }
      throw new Error(data?.message || 'Sign-in failed');
    }
    await login(data.token, data.user);
    router.push(homeFor(panelRoleOf(data.user.roles, data.user.primaryRole)));
  };

  // "Continue with Zoho" on the login form: direct backend OAuth 2.0 redirect.
  const continueWithZoho = () => {
    setError('');
    window.location.href = `${API_URL}/api/v1/auth/zoho`;
  };

  const submitSignup = async (e: React.FormEvent) => {
    e.preventDefault();
    setSuErr(''); setSuMsg('');
    const parts = su.fullName.trim().split(/\s+/);
    if (parts.length < 2) { setSuErr('Please enter your full name (first and last name)'); return; }
    if (su.password !== su.confirm) { setSuErr('Passwords do not match'); return; }
    if (!/^(?=.*[a-z])(?=.*[A-Z])(?=.*\d).{8,}$/.test(su.password)) { setSuErr('Password needs 8+ chars with upper, lower case and a number'); return; }
    if (!emailProof && !suOtpToken) { setSuErr('Please verify your email first — enter the code sent to your inbox'); return; }
    setSuLoading(true);
    try {
      const fd = new FormData();
      fd.append('firstName', parts[0]);
      fd.append('lastName', parts.slice(1).join(' '));
      fd.append('email', su.email);
      fd.append('password', su.password);
      fd.append('phone', '');
      fd.append('accountType', su.accountType);
      if (suOtpToken) fd.append('otpToken', suOtpToken);
      else if (emailProof) fd.append('firebaseIdToken', emailProof);
      if (suPhoto) fd.append('photo', suPhoto);
      const { ok, data } = await fetchWithTimeout(`${API_URL}/api/v1/auth/signup`, { method: 'POST', body: fd }, 45000);
      if (!ok) throw new Error(Array.isArray(data?.message) ? data.message[0] : data?.message || 'Registration failed');
      // Remember the new account locally so "Use" can autofill on this device
      const roleLabel = { employee: 'Employee', client: 'Client', hr: 'HR', manager: 'Manager', admin: 'Admin', strategist: 'Strategist' }[su.accountType as 'employee'];
      const cred = { role: roleLabel, email: su.email, password: su.password };
      const next = [...extraCreds.filter((c) => c.email !== su.email), cred];
      setExtraCreds(next);
      localStorage.setItem('looply_extra_creds', JSON.stringify(next));
      setSuDevToken(data.devVerifyToken ?? '');
      setSuDoneEmail(su.email);
      setSuMsg(data.message || 'Registration submitted.');
      setSu({ fullName: '', email: '', accountType: 'employee', password: '', confirm: '' });
      resetEmailVerification();
    } catch (err: any) {
      setSuErr(err.message || 'Registration failed. Please try again.');
    } finally {
      setSuLoading(false);
    }
  };

  const submitForgot = async (e: React.FormEvent) => {
    e.preventDefault();
    setFpErr(''); setFpMsg('');
    setFpLoading(true);
    try {
      if (fpStep === 1) {
        const { ok, data } = await fetchWithTimeout(`${API_URL}/api/v1/auth/forgot-password`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email: fpEmail }),
        });
        if (!ok) throw new Error(data?.message || 'Request failed');
        if (data.devResetToken) {
          setFpToken(data.devResetToken);
          setFpStep(2);
        } else {
          setFpMsg('If an account exists for that email, a reset link has been sent.');
        }
      } else {
        if (fpPw !== fpConfirm) { setFpErr('Passwords do not match'); return; }
        if (fpPw.length < 8) { setFpErr('Password must be at least 8 characters'); return; }
        const { ok, data } = await fetchWithTimeout(`${API_URL}/api/v1/auth/reset-password`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ token: fpToken, newPassword: fpPw }),
        });
        if (!ok) throw new Error(data?.message || 'Reset failed');
        setFpMsg('Password updated — sign in with your new password.');
        setTimeout(() => { setAuthMode('login'); setFpStep(1); setFpMsg(''); setFpPw(''); setFpConfirm(''); }, 1200);
      }
    } catch (err: any) {
      setFpErr(err.message || 'Something went wrong');
    } finally {
      setFpLoading(false);
    }
  };

  const copyCredential = async (key: string, value: string) => {
    setCopyError('');
    if (!navigator.clipboard?.writeText) {
      setCopyError('Clipboard access is unavailable in this browser.');
      return;
    }
    try {
      await navigator.clipboard.writeText(value);
      setCopied(key);
    } catch {
      setCopyError('Could not copy this credential. Please select and copy it manually.');
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);

    if (!loginRole) {
      setError('Please select your workspace role to continue.');
      setLoading(false);
      return;
    }

    try {
      const { ok, data } = await fetchWithTimeout(`${API_URL}/api/v1/auth/login`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ email, password, role: loginRole }),
      }, 15000); // strict timeout — never spin forever on a cold/unreachable API

      if (!ok) {
        throw new Error(data?.message || 'Login failed');
      }

      await login(data.token, data.user);
      router.push(homeFor(panelRoleOf(data.user.roles, data.user.primaryRole)));
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : '';
      if (/pending admin approval|awaiting admin approval|pending approval/i.test(msg)) {
        setPendingNotice(msg || 'Your account is pending Admin approval. You will be able to log in once approved.');
      } else {
        setError(
          err instanceof TypeError
            ? `Unable to reach the API at ${API_URL}. Check that the API server is running, then try again.`
            : msg || 'Login failed. Please try again.',
        );
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="relative min-h-[100dvh] w-full overflow-y-auto overflow-x-hidden px-4 py-8 pb-20 flex flex-col lg:flex-row lg:justify-start lg:p-0 bg-[#fafafa] dark:bg-[#1b1b1d]">
      {/* soft emerald radial mesh + dot grid */}
      <div className="pointer-events-none absolute inset-x-0 top-0 z-0 h-[480px] bg-[radial-gradient(60%_50%_at_50%_0%,rgba(16,185,129,0.10),transparent)]" />
      <div
        className="pointer-events-none absolute inset-0 z-0 opacity-50"
        style={{
          backgroundImage: 'radial-gradient(rgba(100,116,139,0.14) 1px, transparent 1px)',
          backgroundSize: '22px 22px',
        }}
      />
      {/* Brand panel */}
      <div className="relative z-10 hidden overflow-hidden bg-gradient-to-br from-slate-950 via-emerald-950 to-slate-900 lg:flex lg:w-[46%] xl:w-1/2 lg:flex-col lg:justify-between lg:p-12">
        {/* Ambient glows */}
        <div className="pointer-events-none absolute -top-32 -left-32 h-96 w-96 rounded-full bg-emerald-500/20 blur-[120px] animate-float-slow" />
        <div className="pointer-events-none absolute bottom-0 right-0 h-[28rem] w-[28rem] rounded-full bg-emerald-400/10 blur-[140px] animate-float-slower" />
        <div className="pointer-events-none absolute top-1/3 left-1/2 h-64 w-64 rounded-full bg-emerald-400/10 blur-[100px] animate-float-slow" style={{ animationDelay: '-4s' }} />
        <div
          className="pointer-events-none absolute inset-0 opacity-30"
          style={{
            backgroundImage:
              'linear-gradient(rgba(148,163,184,0.07) 1px, transparent 1px), linear-gradient(90deg, rgba(148,163,184,0.07) 1px, transparent 1px)',
            backgroundSize: '44px 44px',
          }}
        />

        <div className="relative flex items-center animate-rotate-in">
          <LooplyLogo animate={true} size="xl" theme="dark" />
        </div>

        <div className="relative max-w-md animate-slide-up">
          <h2 className="text-4xl font-semibold leading-[1.15] tracking-tight text-white xl:text-[2.75rem]">
            Automate your agency delivery
            <br />
            <span className="bg-gradient-to-r from-emerald-300 to-emerald-500 bg-clip-text text-transparent">from Day 1 to Day 24.</span>
          </h2>
          <p className="mt-4 text-[15px] leading-relaxed text-slate-300/80">
            Role-matched task routing, live sprint velocity, and enterprise SSO — one workspace for your whole agency.
          </p>
          <ul className="mt-8 space-y-3">
            {[
              { t: 'Role-Based Smart Task Engine', d: 'Every task auto-routed to the right specialist by role & workload' },
              { t: 'Real-Time Sprint Velocity Analytics', d: 'Live progress, burndown and delivery metrics across every project' },
              { t: 'Zoho & Google Enterprise SSO', d: 'One-click verified sign-in for your whole team' },
            ].map((f) => (
              <li key={f.t} className="flex items-start gap-3 rounded-2xl border border-white/10 bg-white/5 dark:bg-[#111113]/5 p-3.5 backdrop-blur-sm transition hover:border-emerald-400/30 hover:bg-white/[0.08]">
                <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-400" />
                <div>
                  <p className="text-sm font-semibold text-white">{f.t}</p>
                  <p className="mt-0.5 text-xs text-slate-400">{f.d}</p>
                </div>
              </li>
            ))}
          </ul>
        </div>

        <div className="relative">
          <span className="inline-flex items-center gap-2 rounded-full border border-emerald-400/25 bg-emerald-400/10 px-4 py-1.5 text-xs font-semibold text-emerald-300 backdrop-blur">
            <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-400" />
            99.9% On-Time Delivery • Instant Role Routing
          </span>
          <div className="mt-4 flex items-center gap-4 text-xs text-slate-500">
            <span>© 2026 Looply</span>
            <span className="h-1 w-1 rounded-full bg-slate-600" />
            <span>Trusted by modern agencies</span>
          </div>
        </div>
      </div>

      {/* Form panel */}
      <div className="relative z-10 flex w-full flex-1 flex-col items-center justify-start px-4 py-6 sm:px-6 lg:justify-center lg:px-8 lg:py-12">
        <div className="w-full max-w-[540px] animate-fade-in-blur rounded-2xl border border-slate-200/80 bg-white/90 dark:bg-[#111113]/90 p-6 shadow-[0_24px_60px_-12px_rgba(15,23,42,0.12)] backdrop-blur sm:p-8">
          <div className="lg:hidden flex items-center justify-center animate-rotate-in mb-6">
            <LooplyLogo animate={true} size="md" theme="auto" />
          </div>

          <div className="mb-6 animate-fade-in-up">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200 dark:border-emerald-500/30 bg-emerald-50 dark:bg-emerald-500/10 px-3 py-1 text-[10px] font-bold tracking-[0.14em] text-emerald-700 dark:text-emerald-400">
              ✨ ENTERPRISE WORKSPACE
            </span>
            <h1 className="mt-3 text-2xl font-bold tracking-tight text-slate-900 dark:text-zinc-100">
              {authMode === 'login' ? 'Welcome back' : authMode === 'signup' ? 'Create your account' : 'Reset password'}
            </h1>
            <p className="mt-1.5 text-sm text-gray-500 dark:text-zinc-400">
              {authMode === 'login'
                ? 'Sign in to your workspace to continue'
                : authMode === 'signup'
                  ? 'Your account activates after HR and admin approval'
                  : fpStep === 1 ? 'Enter your email and we\u2019ll send a reset link' : 'Choose a new password'}
            </p>
          </div>

          {authMode === 'login' && (<>
          <form onSubmit={handleSubmit} className="space-y-5">
            {pendingNotice && (
              <div className="p-3.5 rounded-xl bg-amber-50 dark:bg-amber-500/10 border border-amber-200/80 dark:border-amber-500/30/80 animate-fade-in">
                <div className="flex items-center gap-2.5">
                  <Clock className="h-4 w-4 text-amber-600 dark:text-amber-400 shrink-0 animate-icon-pop" />
                  <p className="text-[13px] font-medium text-amber-800 dark:text-amber-300">{pendingNotice}</p>
                </div>
              </div>
            )}
            {error && (
              <div className="p-3.5 rounded-xl bg-rose-50 dark:bg-rose-500/10 border border-rose-200/80 dark:border-rose-500/30/80 animate-fade-in">
                <div className="flex items-center gap-2.5">
                  <AlertCircle className="h-4 w-4 text-rose-600 dark:text-rose-400 shrink-0 animate-icon-pop" />
                  <p className="text-[13px] font-medium text-rose-700 dark:text-rose-400">{error}</p>
                </div>
                {error.toLowerCase().includes('verify your email') && (
                  <button
                    type="button"
                    disabled={resendLoading}
                    onClick={async () => {
                      setResendLoading(true);
                      setResendMsg('');
                      try {
                        const { ok, data } = await fetchWithTimeout(`${API_URL}/api/v1/auth/resend-verification`, {
                          method: 'POST',
                          headers: { 'Content-Type': 'application/json' },
                          body: JSON.stringify({ email }),
                        });
                        setResendToken(data?.devVerifyToken ?? '');
                        setResendMsg('Verification email sent — check your inbox.');
                      } catch {
                        setResendMsg('Could not send right now — try again.');
                      } finally {
                        setResendLoading(false);
                      }
                    }}
                    className="mt-2 text-[12px] font-semibold text-brand-700 dark:text-brand-300 underline hover:text-brand-800 disabled:opacity-50"
                  >
                    {resendLoading ? 'Sending...' : 'Resend verification email'}
                  </button>
                )}
                {resendMsg && <p className="mt-1 text-[12px] text-gray-600 dark:text-zinc-400">{resendMsg}</p>}
                {resendToken && (
                  <a href={`/verify-email?email=${encodeURIComponent(email)}&token=${resendToken}`} className="mt-1 block text-[12px] font-medium text-brand-700 dark:text-brand-300 underline">
                    Verify now (dev mode)
                  </a>
                )}
              </div>
            )}

            <div className="space-y-1.5">
              <label className="text-[13px] font-medium text-gray-700 dark:text-zinc-300">I am signing in as</label>
              <div className="flex flex-wrap gap-1.5">
                {LOGIN_ROLES.map((r) => (
                  <button
                    key={r.code}
                    type="button"
                    onClick={() => setLoginRole(r.code)}
                    className={`rounded-full px-3 py-1.5 text-[12px] font-semibold ring-1 transition-all ${
                      loginRole === r.code
                        ? 'bg-emerald-600 text-white ring-emerald-600 shadow-sm'
                        : 'bg-white dark:bg-[#111113] text-gray-600 dark:text-zinc-400 ring-gray-200 hover:bg-emerald-50 dark:bg-emerald-500/10 hover:text-emerald-700 dark:text-emerald-400 hover:ring-emerald-200'
                    }`}
                  >
                    {r.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-1.5">
              <label htmlFor="email" className="text-[13px] font-medium text-gray-700 dark:text-zinc-300">
                Email address
              </label>
              <div className="relative">
                <Mail className="absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400 dark:text-zinc-500 smooth-transition" />
                <input
                  id="email"
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder={LOGIN_ROLES.find((r) => r.code === loginRole)?.placeholder ?? 'name@company.com'}
                  className="h-11 w-full rounded-xl border border-slate-200/90 bg-slate-50/60 py-2.5 pl-10 pr-4 text-base sm:text-sm text-slate-900 placeholder-slate-400 shadow-sm transition-all focus:bg-white dark:bg-[#111113] focus:border-emerald-500 focus:outline-none focus:ring-4 focus:ring-emerald-500/10"
                  required
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <label htmlFor="password" className="text-[13px] font-medium text-gray-700 dark:text-zinc-300">
                  Password
                </label>
                <button
                  type="button"
                  onClick={() => { setAuthMode('forgot'); setFpErr(''); setFpMsg(''); setFpStep(1); }}
                  className="text-[13px] font-medium text-brand-600 dark:text-brand-400 hover:text-brand-700 dark:text-brand-300 smooth-transition hover:underline"
                >
                  Forgot password?
                </button>
              </div>
              <div className="relative">
                <Lock className="absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400 dark:text-zinc-500 smooth-transition" />
                <input
                  id="password"
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  className="h-11 w-full rounded-xl border border-slate-200/90 bg-slate-50/60 py-2.5 pl-10 pr-4 text-base sm:text-sm text-slate-900 placeholder-slate-400 shadow-sm transition-all focus:bg-white dark:bg-[#111113] focus:border-emerald-500 focus:outline-none focus:ring-4 focus:ring-emerald-500/10"
                  required
                />
              </div>
            </div>

            <label className="flex items-center gap-2.5 cursor-pointer smooth-transition hover:translate-x-1">
              <input
                type="checkbox"
                className="h-4 w-4 rounded border-gray-300 text-brand-600 dark:text-brand-400 focus:ring-brand-500/40 smooth-transition"
              />
              <span className="text-[13px] text-gray-600 dark:text-zinc-400">Keep me signed in</span>
            </label>

            <Button
              type="submit"
              className="h-12 w-full rounded-xl border-0 bg-gradient-to-b from-emerald-500 to-emerald-600 text-sm font-semibold text-white shadow-[0_8px_20px_-4px_rgba(5,150,105,0.45)] transition-all hover:from-emerald-600 hover:to-emerald-700 active:scale-[0.99]"
              disabled={loading || zohoLoginLoading}
            >
              {loading ? (
                <>
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  Signing in...
                </>
              ) : (
                'Sign in'
              )}
            </Button>
          </form>

          <button
            type="button"
            onClick={continueWithZoho}
            disabled={loading || zohoLoginLoading}
            className="mt-3 flex h-11 w-full items-center justify-center gap-2.5 whitespace-nowrap rounded-xl border border-slate-200/90 bg-slate-50/70 px-4 text-sm font-semibold text-slate-700 transition-all hover:bg-white dark:bg-[#111113] hover:border-emerald-400/60 hover:shadow-sm disabled:opacity-60"
          >
            {zohoLoginLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : <ZohoIcon />}
            {zohoLoginLoading ? 'Connecting…' : 'Continue with Zoho'}
          </button>

          {allCredentials.length > 0 && (
          <div className="mt-4 rounded-xl border border-gray-200 dark:border-zinc-800 bg-gray-50 dark:bg-[#1B1B1D] px-3 py-2.5">
            <p className="text-[10px] font-semibold uppercase tracking-wide text-gray-500 dark:text-zinc-400 text-center">
              Registered Workspace Accounts
            </p>
            <div className="mt-1.5 grid gap-x-4 gap-y-1.5 sm:grid-cols-2">
              {allCredentials.map((account) => {
                const compact = account.role === 'Client';
                return (
                <div key={account.role} className={`rounded-lg bg-white dark:bg-[#111113] ring-1 ring-gray-100 ${compact ? 'px-2 py-1' : 'px-2 py-1.5'}`}>
                  <div className="flex items-center justify-between gap-2">
                    <p className={`${compact ? 'text-[10px]' : 'text-[11px]'} font-semibold text-gray-800 dark:text-zinc-200`}>{account.role}</p>
                    <button
                      type="button"
                      onClick={() => {
                        setEmail(account.email);
                        if (account.password) setPassword(account.password);
                      }}
                      className={`rounded font-semibold text-brand-700 dark:text-brand-300 ${compact ? 'bg-brand-50 dark:bg-brand-500/10 px-1 py-px text-[8px] hover:bg-brand-100 dark:bg-brand-500/15' : 'bg-brand-50 dark:bg-brand-500/10 px-1.5 py-0.5 text-[9px] hover:bg-brand-100 dark:bg-brand-500/15'}`}
                    >
                      Use
                    </button>
                  </div>
                  <div className={`${compact ? 'mt-0.5 space-y-px' : 'mt-1 space-y-0.5'}`}>
                    <div className="flex items-center gap-1">
                      <p className={`min-w-0 flex-1 truncate text-gray-500 dark:text-zinc-400 ${compact ? 'text-[9px]' : 'text-[10px]'}`} title={account.email}>{account.email}</p>
                      <button
                        type="button"
                        aria-label={`Copy ${account.role} email`}
                        title="Copy email"
                        onClick={() => copyCredential(`${account.role}-email`, account.email)}
                        className={`shrink-0 rounded text-gray-400 dark:text-zinc-500 hover:bg-gray-100 dark:bg-zinc-800 hover:text-brand-700 dark:text-brand-300 ${compact ? 'p-px' : 'p-0.5'}`}
                      >
                        {copied === `${account.role}-email` ? <Check className={compact ? 'h-2.5 w-2.5 text-brand-600 dark:text-brand-400' : 'h-3 w-3 text-brand-600 dark:text-brand-400'} /> : <Copy className={compact ? 'h-2.5 w-2.5' : 'h-3 w-3'} />}
                      </button>
                    </div>
                    {account.password && (
                    <div className="flex items-center gap-1">
                      <p className={`min-w-0 flex-1 truncate font-mono text-gray-600 dark:text-zinc-400 ${compact ? 'text-[9px]' : 'text-[10px]'}`} title={account.password}>{account.password}</p>
                      <button
                        type="button"
                        aria-label={`Copy ${account.role} password`}
                        title="Copy password"
                        onClick={() => copyCredential(`${account.role}-password`, account.password!)}
                        className={`shrink-0 rounded text-gray-400 dark:text-zinc-500 hover:bg-gray-100 dark:bg-zinc-800 hover:text-brand-700 dark:text-brand-300 ${compact ? 'p-px' : 'p-0.5'}`}
                      >
                        {copied === `${account.role}-password` ? <Check className={compact ? 'h-2.5 w-2.5 text-brand-600 dark:text-brand-400' : 'h-3 w-3 text-brand-600 dark:text-brand-400'} /> : <Copy className={compact ? 'h-2.5 w-2.5' : 'h-3 w-3'} />}
                      </button>
                    </div>
                    )}
                  </div>
                </div>
                );
              })}
            </div>
            {copyError && <p role="status" className="mt-1.5 text-center text-[10px] text-rose-600 dark:text-rose-400">{copyError}</p>}
          </div>
          )}

          {allCredentials.length === 0 && (
            <p className="mt-6 text-center text-[12px] text-gray-500 dark:text-zinc-400">
              Sign in with the account your administrator created for you.
            </p>
          )}

          <button
            type="button"
            onClick={() => { setAuthMode('signup'); setSuErr(''); setSuMsg(''); resetEmailVerification(); }}
            className="mt-4 flex h-11 w-full items-center justify-center rounded-xl border border-gray-200 dark:border-zinc-800 bg-white dark:bg-[#111113] text-sm font-medium text-gray-700 dark:text-zinc-300 shadow-sm transition-all hover:border-brand-300 dark:border-brand-500/30 hover:text-brand-700 dark:text-brand-300 hover:shadow"
          >
            Create New Account
          </button>

          <p className="mt-4 text-center text-[12px] text-gray-400 dark:text-zinc-500">
            Employee, client, HR or manager — create your own account and password above.
          </p>
          </>)}

          {authMode === 'signup' && (
            <form onSubmit={submitSignup} className="space-y-4">
              <div className="grid grid-cols-1 gap-2.5 min-[420px]:grid-cols-2">
              <button
                type="button"
                onClick={signInWithGoogle}
                disabled={googleLoading}
                className="flex h-11 w-full items-center justify-center gap-2.5 whitespace-nowrap rounded-xl border border-slate-200/90 bg-slate-50/70 px-3 text-sm font-semibold text-slate-700 transition-all hover:bg-white dark:bg-[#111113] hover:border-emerald-400/60 hover:shadow-sm disabled:opacity-60"
              >
                {googleLoading ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <svg className="h-4 w-4" viewBox="0 0 24 24"><path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92a5.06 5.06 0 0 1-2.2 3.32v2.77h3.57c2.08-1.92 3.27-4.74 3.27-8.1z"/><path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84A11 11 0 0 0 12 23z"/><path fill="#FBBC05" d="M5.84 14.1a6.6 6.6 0 0 1 0-4.2V7.06H2.18a11 11 0 0 0 0 9.88l3.66-2.84z"/><path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15A11 11 0 0 0 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.52 6.16-4.52z"/></svg>
                )}
                {googleLoading ? 'Connecting…' : 'Continue with Google'}
              </button>
              <button
                type="button"
                onClick={signInWithZoho}
                disabled={zohoLoading}
                className="flex h-11 w-full items-center justify-center gap-2.5 whitespace-nowrap rounded-xl border border-slate-200/90 bg-slate-50/70 px-3 text-sm font-semibold text-slate-700 transition-all hover:bg-white dark:bg-[#111113] hover:border-emerald-400/60 hover:shadow-sm disabled:opacity-60"
              >
                {zohoLoading ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <ZohoIcon />
                )}
                {zohoLoading ? 'Connecting…' : 'Continue with Zoho'}
              </button>
              </div>
              <div className="flex items-center gap-3">
                <span className="h-px flex-1 bg-gray-200 dark:bg-zinc-700" />
                <span className="text-[11px] font-medium text-gray-400 dark:text-zinc-500">or register with work details</span>
                <span className="h-px flex-1 bg-gray-200 dark:bg-zinc-700" />
              </div>
              {suErr && (
                <div className="flex items-center gap-2.5 rounded-xl border border-rose-200/80 dark:border-rose-500/30/80 bg-rose-50 dark:bg-rose-500/10 p-3.5">
                  <AlertCircle className="h-4 w-4 shrink-0 text-rose-600 dark:text-rose-400" />
                  <p className="text-[13px] font-medium text-rose-700 dark:text-rose-400">{suErr}</p>
                </div>
              )}
              {suMsg && (
                <div className="rounded-xl border border-brand-200 dark:border-brand-500/30 bg-brand-50 dark:bg-brand-500/10 p-3.5 text-[13px] text-brand-800">
                  {suMsg}
                  {suDevToken && (
                    <a href={`/verify-email?email=${encodeURIComponent(suDoneEmail)}&token=${suDevToken}`} className="mt-1 block font-medium text-brand-700 dark:text-brand-300 underline">
                      Verify email now (dev mode)
                    </a>
                  )}
                </div>
              )}
              <div className="flex items-center gap-4 rounded-xl border border-gray-200 dark:border-zinc-800 bg-white dark:bg-[#111113] p-3">
                <div className="relative">
                  {suPreview ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={suPreview} alt="Preview" className="h-16 w-16 rounded-full object-cover ring-2 ring-brand-200" />
                  ) : (
                    <span className="flex h-16 w-16 items-center justify-center rounded-full bg-gray-100 dark:bg-zinc-800">
                      <Camera className="h-6 w-6 text-gray-400 dark:text-zinc-500" />
                    </span>
                  )}
                </div>
                <div className="min-w-0 flex-1">
                  <p className="text-[13px] font-medium text-gray-700 dark:text-zinc-300">Profile photo <span className="font-normal text-gray-400 dark:text-zinc-500">(optional)</span></p>
                  <p className="truncate text-[11px] text-gray-400 dark:text-zinc-500">{suPhoto ? suPhoto.name : 'PNG, JPG or WebP — max 5MB'}</p>
                  <div className="mt-1.5 flex items-center gap-3">
                    <label className="cursor-pointer rounded-lg bg-brand-50 dark:bg-brand-500/10 px-3 py-1.5 text-[11px] font-semibold text-brand-700 dark:text-brand-300 ring-1 ring-brand-200 transition-colors hover:bg-brand-100 dark:bg-brand-500/15">
                      {suPhoto ? 'Change photo' : 'Upload Photo'}
                      <input
                        type="file"
                        accept="image/png,image/jpeg,image/webp"
                        className="hidden"
                        onChange={(e) => {
                          const f = e.target.files?.[0];
                          if (!f) return;
                          if (!['image/png', 'image/jpeg', 'image/webp'].includes(f.type) || f.size > 5 * 1024 * 1024) { setSuErr('Choose a PNG, JPG or WebP image under 5MB'); return; }
                          setSuErr('');
                          setSuPhoto(f);
                          setSuPreview(URL.createObjectURL(f));
                        }}
                      />
                    </label>
                    {suPhoto && (
                      <button
                        type="button"
                        onClick={() => { setSuPhoto(null); setSuPreview(''); }}
                        className="text-[11px] font-medium text-rose-500 hover:text-rose-600 dark:text-rose-400 hover:underline"
                      >
                        Remove
                      </button>
                    )}
                  </div>
                </div>
              </div>
              <div className="space-y-1.5">
                <label className="text-[13px] font-medium text-gray-700 dark:text-zinc-300">Full name</label>
                <input required value={su.fullName} onChange={(e) => setSu({ ...su, fullName: e.target.value })} placeholder="First and last name" className="h-11 w-full rounded-xl border border-slate-200/90 bg-slate-50/60 px-4 py-2.5 text-base sm:text-sm shadow-sm transition-all focus:bg-white dark:bg-[#111113] focus:border-emerald-500 focus:outline-none focus:ring-4 focus:ring-emerald-500/10" />
              </div>
              <div className="space-y-1.5">
                <label className="text-[13px] font-medium text-gray-700 dark:text-zinc-300">Work email</label>
                <div className="flex gap-2">
                  <input required type="email" value={su.email} onChange={(e) => { if (emailLocked) return; setSu({ ...su, email: e.target.value }); resetEmailVerification(); }} readOnly={emailLocked} placeholder="you@company.com" className={`h-11 w-full rounded-xl border border-slate-200/90 bg-slate-50/60 px-4 py-2.5 text-base sm:text-sm shadow-sm transition-all focus:bg-white dark:bg-[#111113] focus:border-emerald-500 focus:outline-none focus:ring-4 focus:ring-emerald-500/10 ${emailLocked ? 'bg-brand-50/50 dark:bg-brand-500/10/50 text-gray-600 dark:text-zinc-400' : ''}`} />
                  {!(emailProof || suOtpToken) ? (
                    <button type="button" onClick={sendVerificationEmail} disabled={fbLoading} className="shrink-0 rounded-xl border border-brand-200 dark:border-brand-500/30 bg-brand-50 dark:bg-brand-500/10 px-3 text-[12px] font-semibold text-brand-700 dark:text-brand-300 hover:bg-brand-100 dark:bg-brand-500/15 disabled:opacity-50">
                      {fbLoading ? '...' : fbSent ? 'Resend code' : 'Verify Email'}
                    </button>
                  ) : (
                    <span className="flex shrink-0 items-center gap-1 rounded-xl bg-emerald-50 dark:bg-emerald-500/10 px-3 text-[12px] font-semibold text-emerald-700 dark:text-emerald-400 ring-1 ring-emerald-200">
                      <CheckCircle2 className="h-3.5 w-3.5" /> {googleVerified ? 'Google Email Verified ✓' : zohoVerified ? 'Zoho Mail Verified ✓' : 'Verified'}
                    </span>
                  )}
                </div>
                {suOtpSent && !suOtpToken && (
                  <div className="flex gap-2">
                    <input
                      inputMode="numeric"
                      maxLength={6}
                      value={suOtpCode}
                      onChange={(e) => setSuOtpCode(e.target.value.replace(/\D/g, ''))}
                      placeholder="6-digit code"
                      className="h-10 w-32 rounded-xl border border-slate-200/90 bg-slate-50/60 px-3 text-center font-mono text-sm tracking-[0.3em] shadow-sm transition-all focus:bg-white dark:bg-[#111113] focus:border-emerald-500 focus:outline-none focus:ring-4 focus:ring-emerald-500/10"
                    />
                    <button
                      type="button"
                      onClick={verifySignupOtp}
                      disabled={fbLoading || suOtpCode.trim().length !== 6}
                      className="flex h-10 items-center justify-center gap-1.5 rounded-xl gradient-brand-btn px-4 text-[12px] font-semibold text-white shadow-md shadow-brand-500/25 disabled:opacity-50"
                    >
                      {fbLoading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <CheckCircle2 className="h-3.5 w-3.5" />}
                      Verify
                    </button>
                  </div>
                )}
                {suFallbackToken && !suOtpToken && (
                  <button
                    type="button"
                    onClick={verifySignupFallback}
                    disabled={fbLoading}
                    className="flex w-full items-center justify-center gap-2 rounded-xl gradient-brand-btn px-4 py-2.5 text-[12px] font-semibold text-white shadow-md shadow-brand-500/25 disabled:opacity-50"
                  >
                    {fbLoading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <CheckCircle2 className="h-3.5 w-3.5" />}
                    Verify Email Now
                  </button>
                )}
                {fbMsg && <p className="text-[11px] text-brand-700 dark:text-brand-300">{fbMsg}</p>}
              </div>
              <div className="space-y-1.5">
                <label className="text-[13px] font-medium text-gray-700 dark:text-zinc-300">Role</label>
                <select value={su.accountType} onChange={(e) => setSu({ ...su, accountType: e.target.value })} className="h-11 w-full rounded-xl border border-slate-200/90 bg-slate-50/60 px-4 py-2.5 text-base sm:text-sm shadow-sm transition-all focus:bg-white dark:bg-[#111113] focus:border-emerald-500 focus:outline-none focus:ring-4 focus:ring-emerald-500/10">
                  <option value="employee">Employee</option>
                  <option value="client">Client</option>
                  <option value="hr">HR Manager</option>
                  <option value="manager">Manager</option>
                  <option value="strategist">Strategist</option>
                  <option value="admin">Admin</option>
                </select>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <label className="text-[13px] font-medium text-gray-700 dark:text-zinc-300">Password</label>
                  <input required type="password" minLength={8} value={su.password} onChange={(e) => setSu({ ...su, password: e.target.value })} placeholder="Min. 8 chars" className="h-11 w-full rounded-xl border border-slate-200/90 bg-slate-50/60 px-4 py-2.5 text-base sm:text-sm shadow-sm transition-all focus:bg-white dark:bg-[#111113] focus:border-emerald-500 focus:outline-none focus:ring-4 focus:ring-emerald-500/10" />
                </div>
                <div className="space-y-1.5">
                  <label className="text-[13px] font-medium text-gray-700 dark:text-zinc-300">Confirm</label>
                  <input required type="password" value={su.confirm} onChange={(e) => setSu({ ...su, confirm: e.target.value })} placeholder="Repeat" className="h-11 w-full rounded-xl border border-slate-200/90 bg-slate-50/60 px-4 py-2.5 text-base sm:text-sm shadow-sm transition-all focus:bg-white dark:bg-[#111113] focus:border-emerald-500 focus:outline-none focus:ring-4 focus:ring-emerald-500/10" />
                </div>
              </div>
              <Button type="submit" disabled={suLoading || !(emailProof || suOtpToken)} className="h-12 w-full rounded-xl border-0 bg-gradient-to-b from-emerald-500 to-emerald-600 text-sm font-semibold text-white shadow-[0_8px_20px_-4px_rgba(5,150,105,0.45)] transition-all hover:from-emerald-600 hover:to-emerald-700 active:scale-[0.99] disabled:opacity-60">
                {suLoading ? <><Loader2 className="mr-2 h-4 w-4 animate-spin" />Creating...</> : (emailProof || suOtpToken) ? 'Create Account' : 'Verify email to continue'}
              </Button>
              <button type="button" onClick={() => setAuthMode('login')} className="w-full text-center text-[13px] font-medium text-brand-600 dark:text-brand-400 hover:underline">
                Already have an account? Sign in
              </button>
            </form>
          )}

          {authMode === 'forgot' && (
            <form onSubmit={submitForgot} className="space-y-4">
              {fpErr && (
                <div className="flex items-center gap-2.5 rounded-xl border border-rose-200/80 dark:border-rose-500/30/80 bg-rose-50 dark:bg-rose-500/10 p-3.5">
                  <AlertCircle className="h-4 w-4 shrink-0 text-rose-600 dark:text-rose-400" />
                  <p className="text-[13px] font-medium text-rose-700 dark:text-rose-400">{fpErr}</p>
                </div>
              )}
              {fpMsg && (
                <div className="flex items-center gap-2.5 rounded-xl border border-brand-200 dark:border-brand-500/30 bg-brand-50 dark:bg-brand-500/10 p-3.5">
                  <CheckCircle2 className="h-4 w-4 shrink-0 text-brand-600 dark:text-brand-400" />
                  <p className="text-[13px] font-medium text-brand-800">{fpMsg}</p>
                </div>
              )}
              {fpStep === 1 ? (
                <div className="space-y-1.5">
                  <label className="text-[13px] font-medium text-gray-700 dark:text-zinc-300">Email address</label>
                  <input required type="email" value={fpEmail} onChange={(e) => setFpEmail(e.target.value)} placeholder="you@company.com" className="h-11 w-full rounded-xl border border-slate-200/90 bg-slate-50/60 px-4 py-2.5 text-base sm:text-sm shadow-sm transition-all focus:bg-white dark:bg-[#111113] focus:border-emerald-500 focus:outline-none focus:ring-4 focus:ring-emerald-500/10" />
                </div>
              ) : (
                <>
                  <div className="space-y-1.5">
                    <label className="text-[13px] font-medium text-gray-700 dark:text-zinc-300">New password</label>
                    <input required type="password" minLength={8} value={fpPw} onChange={(e) => setFpPw(e.target.value)} className="h-11 w-full rounded-xl border border-slate-200/90 bg-slate-50/60 px-4 py-2.5 text-base sm:text-sm shadow-sm transition-all focus:bg-white dark:bg-[#111113] focus:border-emerald-500 focus:outline-none focus:ring-4 focus:ring-emerald-500/10" />
                  </div>
                  <div className="space-y-1.5">
                    <label className="text-[13px] font-medium text-gray-700 dark:text-zinc-300">Confirm new password</label>
                    <input required type="password" value={fpConfirm} onChange={(e) => setFpConfirm(e.target.value)} className="h-11 w-full rounded-xl border border-slate-200/90 bg-slate-50/60 px-4 py-2.5 text-base sm:text-sm shadow-sm transition-all focus:bg-white dark:bg-[#111113] focus:border-emerald-500 focus:outline-none focus:ring-4 focus:ring-emerald-500/10" />
                  </div>
                </>
              )}
              <Button type="submit" disabled={fpLoading} className="h-12 w-full rounded-xl border-0 bg-gradient-to-b from-emerald-500 to-emerald-600 text-sm font-semibold text-white shadow-[0_8px_20px_-4px_rgba(5,150,105,0.45)] transition-all hover:from-emerald-600 hover:to-emerald-700 active:scale-[0.99]">
                {fpLoading ? <><Loader2 className="mr-2 h-4 w-4 animate-spin" />{fpStep === 1 ? 'Sending...' : 'Updating...'}</> : fpStep === 1 ? 'Send Reset Link' : 'Update Password'}
              </Button>
              <button type="button" onClick={() => { setAuthMode('login'); setFpStep(1); setFpErr(''); setFpMsg(''); }} className="w-full text-center text-[13px] font-medium text-brand-600 dark:text-brand-400 hover:underline">
                Back to Sign in
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
