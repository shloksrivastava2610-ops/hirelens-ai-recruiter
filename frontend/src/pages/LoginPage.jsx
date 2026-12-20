import { useState } from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router-dom';
import { ShieldCheck, Sparkles } from 'lucide-react';
import { useAuth } from '../context/AuthContext.jsx';

export default function LoginPage() {
  const { isAuthenticated, loading: authLoading, login } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [fieldErrors, setFieldErrors] = useState({});
  const [authError, setAuthError] = useState(null);
  const [submitting, setSubmitting] = useState(false);

  const destination = location.state?.from?.pathname || '/';

  if (authLoading) {
    return (
      <main className="hl-canvas-bg flex min-h-screen items-center justify-center px-6">
        <p className="text-sm font-medium text-[#64748B]">Checking recruiter session...</p>
      </main>
    );
  }

  if (isAuthenticated) {
    return <Navigate to={destination} replace />;
  }

  const validate = () => {
    const errors = {};
    const trimmedEmail = email.trim();
    if (!trimmedEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      errors.email = 'Please enter a valid email address.';
    }
    if (!password) {
      errors.password = 'Password is required.';
    }
    setFieldErrors(errors);
    return Object.keys(errors).length === 0;
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    setAuthError(null);
    if (!validate()) return;

    setSubmitting(true);
    try {
      const result = await login({ email: email.trim(), password });
      if (result.ok) {
        navigate(destination, { replace: true });
      } else {
        setAuthError(result.error?.message || 'Invalid email or password.');
      }
    } catch {
      setAuthError('Unable to reach the server. Please confirm the backend is running.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <main className="hl-canvas-bg relative flex min-h-screen items-center justify-center overflow-hidden px-4 py-12">
      <div className="pointer-events-none absolute top-10 left-10 h-72 w-72 rounded-full bg-[#2563EB]/10 blur-3xl" />
      <div className="pointer-events-none absolute right-10 bottom-10 h-80 w-80 rounded-full bg-[#60A5FA]/15 blur-3xl" />

      <div className="hl-card-floating hl-fade-in relative w-full max-w-md rounded-[24px] p-8 sm:p-9">
        <header className="mb-7">
          <div className="flex items-center gap-2.5">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-[#2563EB] to-[#173B72] text-base font-bold text-white shadow-sm">
              H
            </div>
            <h1 className="text-2xl font-bold tracking-tight text-[#173B72]">
              Hire<span className="text-[#2563EB]">Lens</span>
            </h1>
          </div>
          <p className="mt-4 inline-flex items-center gap-1.5 rounded-full bg-[#EAF2FF] px-3 py-1 text-[11px] font-semibold text-[#2563EB]">
            <Sparkles className="h-3 w-3" />
            Evidence-backed AI recruitment intelligence
          </p>
          <p className="mt-2.5 text-sm text-[#64748B]">
            Sign in to verify resumes against public evidence and query the AI Recruitment Analyst.
          </p>
        </header>

        {authError ? (
          <div
            role="alert"
            className="mb-5 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-[#DC4C4C]"
          >
            {authError}
          </div>
        ) : null}

        <form onSubmit={handleSubmit} noValidate className="space-y-4">
          <div>
            <label htmlFor="login-email" className="block text-sm font-semibold text-[#10243E]">
              Email
            </label>
            <input
              id="login-email"
              name="email"
              type="email"
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="recruiter@hirelens.local"
              className="mt-1.5 w-full rounded-xl border border-[#DCE6F5] bg-[#F7FAFF]/60 px-3.5 py-2.5 text-sm text-[#10243E] placeholder-[#94A3B8] transition focus:border-[#2563EB] focus:bg-white focus:ring-4 focus:ring-[#2563EB]/10 focus:outline-none"
            />
            {fieldErrors.email ? (
              <p className="mt-1 text-xs text-[#DC4C4C]">{fieldErrors.email}</p>
            ) : null}
          </div>

          <div>
            <label htmlFor="login-password" className="block text-sm font-semibold text-[#10243E]">
              Password
            </label>
            <input
              id="login-password"
              name="password"
              type="password"
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Enter password"
              className="mt-1.5 w-full rounded-xl border border-[#DCE6F5] bg-[#F7FAFF]/60 px-3.5 py-2.5 text-sm text-[#10243E] placeholder-[#94A3B8] transition focus:border-[#2563EB] focus:bg-white focus:ring-4 focus:ring-[#2563EB]/10 focus:outline-none"
            />
            {fieldErrors.password ? (
              <p className="mt-1 text-xs text-[#DC4C4C]">{fieldErrors.password}</p>
            ) : null}
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="hl-btn-primary mt-2 w-full rounded-xl px-4 py-3 text-sm font-semibold disabled:opacity-60"
          >
            {submitting ? 'Signing in...' : 'Sign in'}
          </button>
        </form>

        <div className="mt-6 flex items-center gap-2 rounded-xl bg-[#EAF2FF]/70 px-3.5 py-2.5 text-xs text-[#173B72]">
          <ShieldCheck className="h-4 w-4 shrink-0 text-[#2563EB]" />
          <span>Protected by HttpOnly JWT sessions and CSRF verification.</span>
        </div>
      </div>
    </main>
  );
}
