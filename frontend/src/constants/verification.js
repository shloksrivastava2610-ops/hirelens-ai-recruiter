export const VERIFICATION_STATE_STYLES = {
  verified: {
    label: 'Verified',
    classes: 'bg-emerald-50 text-emerald-700 ring-emerald-200',
  },
  partially_verified: {
    label: 'Partially Verified',
    classes: 'bg-blue-50 text-blue-700 ring-blue-200',
  },
  self_reported: {
    label: 'Self-Reported',
    classes: 'bg-slate-100 text-slate-700 ring-slate-200',
  },
  not_found: {
    label: 'Not Found (404)',
    classes: 'bg-amber-50 text-amber-800 ring-amber-200',
  },
  contradicted: {
    label: 'Contradicted',
    classes: 'bg-red-50 text-red-700 ring-red-200',
  },
  unavailable: {
    label: 'Unavailable',
    classes: 'bg-slate-100 text-slate-600 ring-slate-200',
  },
  not_applicable: {
    label: 'N/A',
    classes: 'bg-slate-50 text-slate-500 ring-slate-200',
  },
};

export const ASSESSMENT_STYLES = {
  'Strong match': 'bg-emerald-50 text-emerald-700 ring-emerald-200',
  'Potential match': 'bg-blue-50 text-blue-700 ring-blue-200',
  'Needs further review': 'bg-amber-50 text-amber-800 ring-amber-200',
  'Weak match': 'bg-red-50 text-red-700 ring-red-200',
};

export const ELIGIBILITY_STYLES = {
  eligible: {
    label: 'Eligible',
    classes: 'bg-emerald-50 text-emerald-700 ring-emerald-200',
  },
  needs_review: {
    label: 'Needs Review',
    classes: 'bg-amber-50 text-amber-800 ring-amber-200',
  },
  ineligible: {
    label: 'Ineligible',
    classes: 'bg-red-50 text-red-700 ring-red-200',
  },
  insufficient_data: {
    label: 'Insufficient Data',
    classes: 'bg-slate-100 text-slate-600 ring-slate-200',
  },
};

export const DECISION_LABELS = {
  pending: 'Pending',
  approved: 'Approved',
  rejected: 'Rejected',
  needs_review: 'Needs Review',
};

export const CHART_COLORS = {
  primary: '#2563EB',
  dark: '#173B72',
  light: '#93C5FD',
  success: '#16A36A',
  warning: '#E9A23B',
  error: '#DC4C4C',
  muted: '#94A3B8',
  slate: '#CBD5E1',
};
