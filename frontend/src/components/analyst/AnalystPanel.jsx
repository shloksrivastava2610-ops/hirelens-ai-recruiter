import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Bot, PanelRightClose, RotateCcw, Send, Trash2 } from 'lucide-react';
import { ASSESSMENT_STYLES, CHART_COLORS } from '../../constants/verification.js';
import {
  clearAnalysisChatApi,
  fetchAnalysisChatApi,
  postAnalysisChatApi,
} from '../../services/api-client.js';

const STARTER_QUESTIONS = [
  'Who is the strongest candidate for this role?',
  'Compare the top 5 candidates.',
  'Which skills are missing across candidates?',
  'Explain the verification results.',
  'Summarize this entire analysis.',
];

const PIE_PALETTE = [
  CHART_COLORS.success,
  CHART_COLORS.primary,
  CHART_COLORS.muted,
  CHART_COLORS.warning,
  CHART_COLORS.error,
  CHART_COLORS.slate,
];

function formatUserFacingError(rawMessage) {
  const msg = String(rawMessage || '').trim();
  if (!msg) return 'Unable to answer right now. Please try again.';
  if (msg.startsWith('{') && msg.includes('"error"')) {
    return 'The AI assistant is temporarily unavailable. Please try again.';
  }
  return msg.length > 180 ? `${msg.slice(0, 177)}...` : msg;
}

function renderBoldText(text) {
  const parts = String(text || '').split(/(\*\*[^*]+\*\*)/g);
  return parts.map((part, idx) => {
    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
      return (
        <strong key={idx} className="font-semibold text-[#10243E]">
          {part.slice(2, -2)}
        </strong>
      );
    }
    return part;
  });
}

function VisualBlock({ block, analysisId }) {
  if (!block) return null;

  if (block.type === 'candidate_cards' && Array.isArray(block.cards)) {
    return (
      <div className="mt-2.5 space-y-2">
        <p className="text-[11px] font-semibold tracking-wider text-[#173B72] uppercase">
          {block.title}
        </p>
        {block.cards.map((card) => (
          <div
            key={card.candidateId}
            className="rounded-xl border border-[#E2E8F0] bg-[#F7FAFF] p-3"
          >
            <div className="flex items-start justify-between gap-2">
              <div>
                <Link
                  to={`/analyses/${analysisId}/candidates/${card.candidateId}`}
                  className="text-xs font-semibold text-[#173B72] hover:text-[#2563EB] hover:underline"
                >
                  #{card.rank} {card.name}
                </Link>
                <div className="mt-1 flex flex-wrap gap-1">
                  <span
                    className={`rounded-full px-2 py-0.5 text-[10px] font-medium ring-1 ${
                      ASSESSMENT_STYLES[card.assessment] || 'bg-slate-100 text-slate-700 ring-slate-200'
                    }`}
                  >
                    {card.assessment}
                  </span>
                  <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-medium text-emerald-700 ring-1 ring-emerald-200">
                    ✓ {card.verifiedCount} verified
                  </span>
                </div>
              </div>
              <span className="text-sm font-bold text-[#2563EB]">{card.score}/100</span>
            </div>
            {card.matchedSkills?.length > 0 ? (
              <p className="mt-1.5 text-[11px] text-[#64748B]">
                Matched: {card.matchedSkills.join(', ')}
              </p>
            ) : null}
          </div>
        ))}
      </div>
    );
  }

  if (block.type === 'bar_chart' && Array.isArray(block.data) && block.data.length > 0) {
    return (
      <div className="mt-2.5 rounded-xl border border-[#E2E8F0] bg-white p-3">
        <p className="mb-2 text-[11px] font-semibold text-[#173B72]">{block.title}</p>
        <div className="h-44 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={block.data} margin={{ top: 4, right: 8, left: -18, bottom: 20 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
              <XAxis
                dataKey={block.nameKey || 'name'}
                tick={{ fontSize: 10, fill: '#64748B' }}
                angle={-20}
                textAnchor="end"
                interval={0}
              />
              <YAxis tick={{ fontSize: 10, fill: '#64748B' }} />
              <Tooltip
                contentStyle={{
                  backgroundColor: '#FFFFFF',
                  borderColor: '#E2E8F0',
                  borderRadius: '8px',
                  fontSize: '11px',
                }}
              />
              <Bar dataKey={block.dataKey} fill={CHART_COLORS.primary} radius={[4, 4, 0, 0]} />
              {block.secondaryKey ? (
                <Bar dataKey={block.secondaryKey} fill={CHART_COLORS.success} radius={[4, 4, 0, 0]} />
              ) : null}
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>
    );
  }

  if (block.type === 'donut_chart' && Array.isArray(block.data) && block.data.length > 0) {
    return (
      <div className="mt-2.5 rounded-xl border border-[#E2E8F0] bg-white p-3">
        <p className="mb-2 text-[11px] font-semibold text-[#173B72]">{block.title}</p>
        <div className="flex items-center gap-3">
          <div className="h-36 w-36 shrink-0">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie
                  data={block.data}
                  dataKey="value"
                  nameKey="name"
                  innerRadius={32}
                  outerRadius={54}
                  paddingAngle={2}
                >
                  {block.data.map((entry, idx) => (
                    <Cell key={entry.key || entry.name} fill={PIE_PALETTE[idx % PIE_PALETTE.length]} />
                  ))}
                </Pie>
                <Tooltip contentStyle={{ fontSize: '11px', borderRadius: '8px' }} />
              </PieChart>
            </ResponsiveContainer>
          </div>
          <ul className="space-y-1 text-[11px] text-[#172B4D]">
            {block.data.map((entry, idx) => (
              <li key={entry.key || entry.name} className="flex items-center gap-1.5">
                <span
                  className="inline-block h-2.5 w-2.5 rounded-full"
                  style={{ backgroundColor: PIE_PALETTE[idx % PIE_PALETTE.length] }}
                />
                <span>
                  {entry.name}: <strong>{entry.value}</strong>
                </span>
              </li>
            ))}
          </ul>
        </div>
      </div>
    );
  }

  if (
    (block.type === 'comparison_table' || block.type === 'verification_table') &&
    Array.isArray(block.rows)
  ) {
    return (
      <div className="mt-2.5 overflow-x-auto rounded-xl border border-[#E2E8F0] bg-white p-2.5">
        <p className="mb-2 text-[11px] font-semibold text-[#173B72]">{block.title}</p>
        <table className="w-full text-left text-[11px]">
          <thead className="border-b border-[#E2E8F0] text-[#64748B]">
            <tr>
              {block.columns.map((col) => (
                <th key={col} className="py-1.5 pr-2 font-medium whitespace-nowrap">
                  {col}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-[#F1F5F9] text-[#172B4D]">
            {block.rows.map((row, ri) => (
              <tr key={row.candidateId || ri}>
                {row.cells.map((cell, ci) => (
                  <td key={ci} className="py-1.5 pr-2 align-top">
                    {ci === 0 && row.candidateId ? (
                      <Link
                        to={`/analyses/${analysisId}/candidates/${row.candidateId}`}
                        className="font-medium text-[#2563EB] hover:underline"
                      >
                        {cell}
                      </Link>
                    ) : (
                      cell
                    )}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );
  }

  if (block.type === 'skill_matrix' && Array.isArray(block.rows)) {
    return (
      <div className="mt-2.5 overflow-x-auto rounded-xl border border-[#E2E8F0] bg-white p-2.5">
        <p className="mb-2 text-[11px] font-semibold text-[#173B72]">{block.title}</p>
        <table className="w-full text-left text-[11px]">
          <thead className="border-b border-[#E2E8F0] text-[#64748B]">
            <tr>
              <th className="py-1.5 pr-2">Candidate</th>
              <th className="py-1.5 pr-2">Score</th>
              {block.skills.map((s) => (
                <th key={s} className="py-1.5 pr-2 text-center">
                  {s}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-[#F1F5F9]">
            {block.rows.map((row) => (
              <tr key={row.candidateId}>
                <td className="py-1.5 pr-2">
                  <Link
                    to={`/analyses/${analysisId}/candidates/${row.candidateId}`}
                    className="font-medium text-[#2563EB] hover:underline"
                  >
                    {row.name}
                  </Link>
                </td>
                <td className="py-1.5 pr-2 font-semibold text-[#172B4D]">{row.score}</td>
                {row.statuses.map((st, si) => (
                  <td key={si} className="py-1.5 pr-2 text-center">
                    <span
                      className={`inline-block rounded px-1.5 py-0.5 text-[10px] font-medium ${
                        st === 'verified'
                          ? 'bg-emerald-50 text-emerald-700'
                          : st === 'self_reported'
                            ? 'bg-[#EAF2FF] text-[#2563EB]'
                            : 'bg-slate-100 text-[#64748B]'
                      }`}
                    >
                      {st === 'verified' ? '✓' : st === 'self_reported' ? 'SR' : '—'}
                    </span>
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );
  }

  return null;
}

export default function AnalystPanel({ analysisId, analysisTitle, fullHeight = false, onCollapse }) {
  const [messages, setMessages] = useState([]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState(null);
  const [lastFailedQuestion, setLastFailedQuestion] = useState('');
  const scrollContainerRef = useRef(null);
  const shouldScrollRef = useRef(false);

  useEffect(() => {
    if (!analysisId) {
      setMessages([]);
      return;
    }
    let active = true;
    setLoading(true);
    fetchAnalysisChatApi(analysisId)
      .then((res) => {
        if (!active) return;
        if (res.ok && res.payload?.success) {
          shouldScrollRef.current = false;
          setMessages(res.payload.data || []);
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [analysisId]);

  // Scroll ONLY inside the chat container when the user sends a message or gets a reply.
  // Never call scrollIntoView(), which pulls the entire browser page downward.
  useEffect(() => {
    if (!shouldScrollRef.current) return;
    const el = scrollContainerRef.current;
    if (el) {
      el.scrollTop = el.scrollHeight;
    }
    shouldScrollRef.current = false;
  }, [messages, sending]);

  const sendQuestion = async (override) => {
    const q = (override ?? input).trim();
    if (!q || !analysisId) return;
    shouldScrollRef.current = true;
    setSending(true);
    setError(null);
    setLastFailedQuestion('');
    try {
      const res = await postAnalysisChatApi(analysisId, q);
      if (res.ok && res.payload?.success) {
        shouldScrollRef.current = true;
        setInput('');
        setMessages((prev) => [
          ...prev,
          res.payload.data.userMessage,
          res.payload.data.assistantMessage,
        ]);
      } else {
        setError(formatUserFacingError(res.payload?.error?.message));
        setLastFailedQuestion(q);
      }
    } catch {
      setError('Unable to reach backend server.');
      setLastFailedQuestion(q);
    } finally {
      setSending(false);
    }
  };

  const handleClear = async () => {
    if (!analysisId) return;
    const res = await clearAnalysisChatApi(analysisId);
    if (res.ok) setMessages([]);
  };

  return (
    <aside
      aria-label="AI Recruitment Analyst"
      className={`hl-card flex flex-col rounded-2xl ${
        fullHeight ? 'h-[calc(100vh-180px)] min-h-[540px]' : 'h-[680px]'
      }`}
    >
      <header className="flex items-center justify-between gap-2 border-b border-[#E2E8F0] px-4 py-3.5">
        <div className="flex min-w-0 items-center gap-2.5">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#EAF2FF] text-[#2563EB]">
            <Bot className="h-4 w-4" />
          </div>
          <div className="min-w-0">
            <h2 className="truncate text-sm font-semibold text-[#173B72]">AI Recruitment Analyst</h2>
            <p className="truncate text-[11px] text-[#64748B]">
              {analysisTitle ? `Context: ${analysisTitle}` : 'Select an analysis'}
            </p>
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          {messages.length > 0 ? (
            <button
              type="button"
              onClick={handleClear}
              title="Clear conversation"
              aria-label="Clear conversation"
              className="rounded-lg border border-[#E2E8F0] p-1.5 text-[#64748B] transition hover:bg-red-50 hover:text-[#DC4C4C]"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          ) : null}
          {onCollapse ? (
            <button
              type="button"
              onClick={onCollapse}
              title="Collapse AI Recruitment Analyst"
              aria-label="Collapse AI Recruitment Analyst"
              className="rounded-lg border border-[#E2E8F0] p-1.5 text-[#64748B] transition hover:bg-[#EAF2FF] hover:text-[#2563EB]"
            >
              <PanelRightClose className="h-3.5 w-3.5" />
            </button>
          ) : null}
        </div>
      </header>

      <div ref={scrollContainerRef} className="flex-1 space-y-3 overflow-y-auto px-4 py-3">
        {loading ? (
          <p className="py-10 text-center text-xs text-[#64748B]">Loading conversation...</p>
        ) : messages.length === 0 ? (
          <div className="space-y-3 py-4">
            <p className="text-center text-xs text-[#64748B]">
              Ask grounded questions about scores, skills, verification states, or comparisons.
              Answers can include interactive charts, tables, and candidate cards.
            </p>
            <div className="flex flex-col gap-1.5">
              {STARTER_QUESTIONS.map((q) => (
                <button
                  key={q}
                  type="button"
                  onClick={() => sendQuestion(q)}
                  disabled={!analysisId || sending}
                  className="rounded-lg border border-[#E2E8F0] bg-[#F7FAFF] px-3 py-2 text-left text-xs font-medium text-[#172B4D] transition hover:border-[#2563EB]/40 hover:bg-[#EAF2FF] hover:text-[#2563EB] disabled:opacity-50"
                >
                  {q}
                </button>
              ))}
            </div>
          </div>
        ) : (
          messages.map((msg, idx) => (
            <div
              key={msg._id || idx}
              className={`rounded-2xl px-3.5 py-2.5 text-xs leading-relaxed transition ${
                msg.role === 'user'
                  ? 'ml-auto max-w-[85%] bg-gradient-to-br from-[#2563EB] to-[#1D4ED8] text-white shadow-xs'
                  : 'mr-auto w-full border border-[#E5ECF6] bg-white text-[#172B4D] shadow-[0_2px_10px_rgba(23,59,114,0.04)]'
              }`}
            >
              {msg.role === 'assistant' ? (
                <div className="mb-1.5 flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1 text-[10px] font-semibold tracking-wide text-[#2563EB] uppercase">
                    <span className="h-1.5 w-1.5 rounded-full bg-[#16A36A]" />
                    {msg.modelName === 'deterministic_retrieval'
                      ? 'Verified Data'
                      : 'AI · Verified Data'}
                  </span>
                </div>
              ) : null}
              <p className="whitespace-pre-line">
                {msg.role === 'assistant' ? renderBoldText(msg.content) : msg.content}
              </p>
              {msg.role === 'assistant' && Array.isArray(msg.structuredResponse?.blocks)
                ? msg.structuredResponse.blocks.map((block, bi) => (
                    <VisualBlock key={bi} block={block} analysisId={analysisId} />
                  ))
                : null}
              {msg.role === 'assistant' && msg.citations?.length > 0 ? (
                <div className="mt-2 flex flex-wrap gap-1 border-t border-[#E2E8F0] pt-2">
                  {msg.citations.map((cit, ci) => (
                    <span
                      key={ci}
                      className="rounded bg-white px-1.5 py-0.5 text-[10px] font-medium text-[#173B72] ring-1 ring-[#E2E8F0]"
                    >
                      {cit.candidateName ? `${cit.candidateName}: ` : ''}
                      {cit.label || 'Evidence'}
                    </span>
                  ))}
                </div>
              ) : null}
            </div>
          ))
        )}

        {sending ? (
          <div className="mr-auto rounded-xl border border-[#E2E8F0] bg-[#F7FAFF] px-3.5 py-2.5 text-xs text-[#64748B]">
            Analysing persisted candidate records...
          </div>
        ) : null}
      </div>

      {error ? (
        <div
          role="alert"
          className="mx-4 mb-2 flex items-center justify-between gap-2 rounded-xl border border-[#BFDBFE] bg-[#EAF2FF] px-3 py-2 text-xs text-[#173B72]"
        >
          <span>{error}</span>
          {lastFailedQuestion ? (
            <button
              type="button"
              onClick={() => sendQuestion(lastFailedQuestion)}
              className="inline-flex shrink-0 items-center gap-1 font-semibold text-[#2563EB] hover:underline"
            >
              <RotateCcw className="h-3 w-3" /> Retry
            </button>
          ) : null}
        </div>
      ) : null}

      <form
        onSubmit={(e) => {
          e.preventDefault();
          sendQuestion();
        }}
        className="flex items-center gap-2 border-t border-[#E2E8F0] p-3"
      >
        <input
          type="text"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          disabled={!analysisId || sending}
          placeholder="Ask about candidates, scores, or gaps..."
          aria-label="Ask AI Analyst"
          className="flex-1 rounded-lg border border-[#E2E8F0] bg-white px-3 py-2 text-xs text-[#172B4D] placeholder-[#94A3B8] focus:border-[#2563EB] focus:ring-2 focus:ring-[#2563EB]/15 focus:outline-none disabled:bg-slate-50"
        />
        <button
          type="submit"
          disabled={!analysisId || sending || !input.trim()}
          aria-label="Send message"
          className="hl-btn-primary inline-flex items-center justify-center rounded-lg p-2 transition disabled:opacity-50"
        >
          <Send className="h-4 w-4" />
        </button>
      </form>
    </aside>
  );
}
