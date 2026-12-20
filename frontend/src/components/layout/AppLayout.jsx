import { useState } from 'react';
import { Link, NavLink, Outlet, useNavigate } from 'react-router-dom';
import {
  Bot,
  ChevronsLeft,
  ChevronsRight,
  Clock,
  FileCheck2,
  LogOut,
  Menu,
  X,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext.jsx';

export default function AppLayout() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const [signingOut, setSigningOut] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);

  const handleLogout = async () => {
    setSigningOut(true);
    try {
      await logout();
      navigate('/login', { replace: true });
    } finally {
      setSigningOut(false);
    }
  };

  const initials = (user?.name || 'R')
    .split(/\s+/)
    .map((p) => p[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();

  const navLinkClass = ({ isActive }) =>
    `group flex items-center gap-3 rounded-xl px-3.5 py-2.5 text-sm font-medium transition ${
      isActive
        ? 'bg-[#EAF2FF] text-[#2563EB] shadow-[inset_0_0_0_1px_rgba(37,99,235,0.14)]'
        : 'text-[#64748B] hover:bg-[#F7FAFF] hover:text-[#173B72]'
    }`;

  return (
    <div className="hl-canvas-bg flex min-h-screen text-[#10243E]">
      {/* Desktop Floating Sidebar (inspired by reference design) */}
      <aside
        className={`sticky top-0 hidden h-screen shrink-0 flex-col border-r border-[#E5ECF6] bg-white/95 px-3.5 py-5 backdrop-blur transition-all duration-200 lg:flex ${
          collapsed ? 'w-[78px]' : 'w-[248px]'
        }`}
      >
        {/* Brand + Collapse Toggle */}
        <div className="flex items-center justify-between px-1.5">
          <Link to="/" className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-[#2563EB] to-[#173B72] text-sm font-bold text-white shadow-sm">
              H
            </div>
            {!collapsed ? (
              <span className="text-lg font-bold tracking-tight text-[#173B72]">
                Hire<span className="text-[#2563EB]">Lens</span>
              </span>
            ) : null}
          </Link>
          <button
            type="button"
            onClick={() => setCollapsed((c) => !c)}
            aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            className="rounded-lg p-1.5 text-[#94A3B8] transition hover:bg-[#F4F8FF] hover:text-[#173B72]"
          >
            {collapsed ? (
              <ChevronsRight className="h-4 w-4" />
            ) : (
              <ChevronsLeft className="h-4 w-4" />
            )}
          </button>
        </div>

        {/* Workspace Profile Card */}
        <div
          className={`mt-6 rounded-2xl border border-[#E5ECF6] bg-[#F7FAFF] ${
            collapsed ? 'p-2 text-center' : 'flex items-center gap-3 p-3'
          }`}
        >
          <div className="mx-auto flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-white text-xs font-bold text-[#2563EB] shadow-xs ring-1 ring-[#DCE8FF] lg:mx-0">
            {initials}
          </div>
          {!collapsed ? (
            <div className="min-w-0 leading-tight">
              <p className="truncate text-sm font-semibold text-[#10243E]">
                {user?.name || 'Recruiter'}
              </p>
              <p className="truncate text-[11px] text-[#64748B]">
                {user?.role || 'recruiter'} workspace
              </p>
            </div>
          ) : null}
        </div>

        {/* Primary Navigation (Verify Resumes & AI Analyst) */}
        <div className="mt-7 flex-1">
          {!collapsed ? (
            <p className="mb-2 px-3.5 text-[10px] font-bold tracking-widest text-[#94A3B8] uppercase">
              General
            </p>
          ) : null}
          <nav aria-label="Primary navigation" className="space-y-1">
            <NavLink to="/" end className={navLinkClass} title="Verify Resumes">
              <FileCheck2 className="h-4 w-4 shrink-0" />
              {!collapsed ? <span>Verify Resumes</span> : null}
            </NavLink>
            <NavLink to="/analyst" className={navLinkClass} title="AI Analyst">
              <Bot className="h-4 w-4 shrink-0" />
              {!collapsed ? <span>AI Analyst</span> : null}
            </NavLink>
          </nav>

          <div className="my-4 border-t border-[#F1F5F9]" />
          <NavLink to="/analyses" className={navLinkClass} title="Analysis History">
            <Clock className="h-4 w-4 shrink-0" />
            {!collapsed ? <span>History</span> : null}
          </NavLink>
        </div>

        {/* Logout */}
        <div className="border-t border-[#F1F5F9] pt-4">
          <button
            type="button"
            onClick={handleLogout}
            disabled={signingOut}
            className={`flex w-full items-center gap-3 rounded-xl px-3.5 py-2.5 text-sm font-medium text-[#64748B] transition hover:bg-red-50 hover:text-[#DC4C4C] disabled:opacity-60 ${
              collapsed ? 'justify-center px-0' : ''
            }`}
          >
            <LogOut className="h-4 w-4 shrink-0" />
            {!collapsed ? <span>{signingOut ? 'Signing out...' : 'Logout'}</span> : null}
          </button>
        </div>
      </aside>

      {/* Main Column */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Mobile Top Bar */}
        <header className="sticky top-0 z-30 flex items-center justify-between border-b border-[#E5ECF6] bg-white/90 px-4 py-3 backdrop-blur lg:hidden">
          <Link to="/" className="flex items-center gap-2">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-gradient-to-br from-[#2563EB] to-[#173B72] text-sm font-bold text-white">
              H
            </div>
            <span className="text-base font-bold tracking-tight text-[#173B72]">
              Hire<span className="text-[#2563EB]">Lens</span>
            </span>
          </Link>
          <button
            type="button"
            aria-label="Toggle menu"
            onClick={() => setMobileOpen((v) => !v)}
            className="rounded-lg border border-[#E5ECF6] bg-white p-2 text-[#173B72]"
          >
            {mobileOpen ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
          </button>
        </header>

        {mobileOpen ? (
          <div className="border-b border-[#E5ECF6] bg-white px-4 py-3 shadow-sm lg:hidden">
            <nav className="flex flex-col gap-1">
              <NavLink to="/" end onClick={() => setMobileOpen(false)} className={navLinkClass}>
                <FileCheck2 className="h-4 w-4" />
                Verify Resumes
              </NavLink>
              <NavLink to="/analyst" onClick={() => setMobileOpen(false)} className={navLinkClass}>
                <Bot className="h-4 w-4" />
                AI Analyst
              </NavLink>
              <NavLink to="/analyses" onClick={() => setMobileOpen(false)} className={navLinkClass}>
                <Clock className="h-4 w-4" />
                History
              </NavLink>
            </nav>
            <div className="mt-3 flex items-center justify-between border-t border-[#E5ECF6] pt-3">
              <div className="text-xs">
                <p className="font-semibold text-[#10243E]">{user?.name || 'Recruiter'}</p>
                <p className="text-[#64748B]">{user?.email}</p>
              </div>
              <button
                type="button"
                onClick={handleLogout}
                disabled={signingOut}
                className="rounded-lg border border-[#E5ECF6] px-3 py-1.5 text-xs font-medium text-[#10243E]"
              >
                Logout
              </button>
            </div>
          </div>
        ) : null}

        <main className="mx-auto w-full max-w-[1380px] flex-1 px-4 py-6 sm:px-7 sm:py-7">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
