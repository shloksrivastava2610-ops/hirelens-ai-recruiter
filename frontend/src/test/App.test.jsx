import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import App from '../App.jsx';

function jsonResponse(body, status = 200) {
  return Promise.resolve({
    ok: status >= 200 && status < 300,
    status,
    json: () => Promise.resolve(body),
  });
}

describe('HireLens white-and-blue Verify Resumes & AI Analyst UI', () => {
  beforeEach(() => {
    window.history.pushState({}, '', '/');
    vi.restoreAllMocks();
  });

  it('redirects unauthenticated visitors to login and displays validation errors', async () => {
    global.fetch = vi.fn(() =>
      jsonResponse({ success: false, error: { code: 'UNAUTHORIZED', message: 'Auth required' } }, 401)
    );

    render(<App />);

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: /HireLens/i })).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole('button', { name: /Sign in/i }));
    expect(await screen.findByText(/valid email address/i)).toBeInTheDocument();
    expect(screen.getByText(/Password is required/i)).toBeInTheDocument();
  });

  it('shows only Verify Resumes and AI Analyst in primary navigation and validates streamlined form', async () => {
    global.fetch = vi.fn((url) => {
      if (url.endsWith('/auth/me')) {
        return jsonResponse({
          success: true,
          message: 'Active',
          data: { user: { id: 'u1', name: 'Recruiter A', email: 'a@example.com', role: 'recruiter' } },
        });
      }
      return jsonResponse({ success: true, data: [], message: 'ok' });
    });

    render(<App />);

    expect(await screen.findByRole('heading', { name: /Verify Resumes/i })).toBeInTheDocument();
    const nav = screen.getByRole('navigation', { name: /Primary navigation/i });
    expect(nav).toHaveTextContent('Verify Resumes');
    expect(nav).toHaveTextContent('AI Analyst');
    expect(nav).not.toHaveTextContent('New Job');
    expect(nav).not.toHaveTextContent('Jobs');

    // Counter shows 0 of 100 resumes uploaded
    expect(screen.getByTestId('upload-counter')).toHaveTextContent('0 of 100 resumes uploaded');

    // Requires job title
    fireEvent.click(screen.getByRole('button', { name: /Analyse & Verify Candidates/i }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/Enter a job title/i);

    // Fill title, require skill
    fireEvent.change(screen.getByLabelText(/Job title/i), { target: { value: 'Backend Developer' } });
    fireEvent.click(screen.getByRole('button', { name: /Analyse & Verify Candidates/i }));
    expect(await screen.findByText(/at least one required skill/i)).toBeInTheDocument();

    // Add required skill via chip input (Enter)
    const skillInput = screen.getByLabelText(/Required skills/i);
    fireEvent.change(skillInput, { target: { value: 'Node.js' } });
    fireEvent.keyDown(skillInput, { key: 'Enter' });
    expect(screen.getByRole('button', { name: /Remove Node\.js/i })).toBeInTheDocument();

    // Upload PDF & verify counter updates, then remove it
    const fileInput = screen.getByLabelText(/Browse PDF resumes/i);
    const pdf = new File(['%PDF-1.4 content'], 'candidate.pdf', { type: 'application/pdf' });
    fireEvent.change(fileInput, { target: { files: [pdf] } });
    expect(await screen.findByTestId('upload-counter')).toHaveTextContent('1 of 100 resumes uploaded');
    expect(screen.getByText('candidate.pdf')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Remove candidate\.pdf/i }));
    expect(screen.getByTestId('upload-counter')).toHaveTextContent('0 of 100 resumes uploaded');
  });

  it('renders AI Analyst page empty state when no analyses exist', async () => {
    window.history.pushState({}, '', '/analyst');
    global.fetch = vi.fn((url) => {
      if (url.endsWith('/auth/me')) {
        return jsonResponse({
          success: true,
          message: 'Active',
          data: { user: { id: 'u1', name: 'Recruiter A', email: 'a@example.com', role: 'recruiter' } },
        });
      }
      return jsonResponse({ success: true, data: [], message: 'ok' });
    });

    render(<App />);
    expect(await screen.findByRole('heading', { name: /AI Recruitment Analyst/i })).toBeInTheDocument();
    expect(await screen.findByText(/No analysis available yet/i)).toBeInTheDocument();
  });

  it('renders visual analyst candidate card response when chatting inside an analysis', async () => {
    window.history.pushState({}, '', '/analyst');
    global.fetch = vi.fn((url, opts) => {
      if (url.endsWith('/auth/me')) {
        return jsonResponse({
          success: true,
          message: 'Active',
          data: { user: { id: 'u1', name: 'Recruiter A', email: 'a@example.com', role: 'recruiter' } },
        });
      }
      if (url.includes('/analyses?')) {
        return jsonResponse({
          success: true,
          message: 'ok',
          data: [{ _id: 'a1', title: 'AI Engineer', status: 'completed', candidateCount: 2 }],
        });
      }
      if (url.endsWith('/analyses/a1/chat') && (!opts?.method || opts.method === 'GET')) {
        return jsonResponse({ success: true, message: 'ok', data: [] });
      }
      if (url.endsWith('/analyses/a1/chat') && opts?.method === 'POST') {
        return jsonResponse({
          success: true,
          message: 'ok',
          data: {
            userMessage: { _id: 'm1', role: 'user', content: 'Who is strongest?' },
            assistantMessage: {
              _id: 'm2',
              role: 'assistant',
              content: 'Maya Patel is the strongest candidate.',
              citations: [{ candidateName: 'Maya Patel', label: 'Score 91/100' }],
              structuredResponse: {
                blocks: [
                  {
                    type: 'candidate_cards',
                    title: 'Top 1 Ranked Candidates',
                    cards: [
                      {
                        rank: 1,
                        candidateId: 'c1',
                        name: 'Maya Patel',
                        score: 91,
                        assessment: 'Strong match',
                        matchedSkills: ['Python', 'RAG'],
                        verifiedCount: 3,
                      },
                    ],
                  },
                ],
              },
            },
          },
        });
      }
      return jsonResponse({ success: false, error: { code: 'NOT_FOUND', message: 'Not found' } }, 404);
    });

    render(<App />);
    const input = await screen.findByLabelText(/Ask AI Analyst/i);
    fireEvent.change(input, { target: { value: 'Who is strongest?' } });
    fireEvent.click(screen.getByRole('button', { name: /Send message/i }));

    expect(await screen.findByText(/Maya Patel is the strongest candidate/i)).toBeInTheDocument();
    expect(await screen.findByText(/#1 Maya Patel/i)).toBeInTheDocument();
    expect(screen.getByText('91/100')).toBeInTheDocument();
  });
});
