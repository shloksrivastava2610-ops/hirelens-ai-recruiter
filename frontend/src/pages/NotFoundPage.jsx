import { Link } from 'react-router-dom';

export default function NotFoundPage() {
  return (
    <main className="flex min-h-screen flex-col items-center justify-center bg-[#F7FAFF] px-6 text-center">
      <p className="text-sm font-semibold text-[#2563EB]">404</p>
      <h1 className="mt-2 text-2xl font-bold text-[#172B4D]">Page not found</h1>
      <p className="mt-2 text-sm text-[#64748B]">The requested view does not exist.</p>
      <Link
        to="/"
        className="hl-btn-primary mt-6 rounded-lg px-4 py-2 text-sm font-medium transition"
      >
        Back to Verify Resumes
      </Link>
    </main>
  );
}
