import { useEffect } from 'react';
import { BrowserRouter, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { AuthProvider } from './context/AuthContext.jsx';
import ProtectedRoute from './components/common/ProtectedRoute.jsx';
import AppLayout from './components/layout/AppLayout.jsx';
import LoginPage from './pages/LoginPage.jsx';
import NewAnalysisPage from './pages/NewAnalysisPage.jsx';
import AnalysisHistoryPage from './pages/AnalysisHistoryPage.jsx';
import AnalysisWorkspacePage from './pages/AnalysisWorkspacePage.jsx';
import AnalysisCandidateReportPage from './pages/AnalysisCandidateReportPage.jsx';
import AnalystPage from './pages/AnalystPage.jsx';
import NotFoundPage from './pages/NotFoundPage.jsx';

function ScrollToTopOnRouteChange() {
  const { pathname } = useLocation();
  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'auto' });
  }, [pathname]);
  return null;
}

export default function App() {
  return (
    <BrowserRouter>
      <ScrollToTopOnRouteChange />
      <AuthProvider>
        <Routes>
          <Route path="/login" element={<LoginPage />} />
          <Route
            element={
              <ProtectedRoute>
                <AppLayout />
              </ProtectedRoute>
            }
          >
            <Route path="/" element={<NewAnalysisPage />} />
            <Route path="/analyst" element={<AnalystPage />} />
            <Route path="/analyses" element={<AnalysisHistoryPage />} />
            <Route path="/analyses/:analysisId" element={<AnalysisWorkspacePage />} />
            <Route
              path="/analyses/:analysisId/candidates/:candidateId"
              element={<AnalysisCandidateReportPage />}
            />
            <Route path="/verify" element={<Navigate to="/" replace />} />
            <Route path="/dashboard" element={<Navigate to="/" replace />} />
            <Route path="/index.html" element={<Navigate to="/" replace />} />
          </Route>
          <Route path="*" element={<NotFoundPage />} />
        </Routes>
      </AuthProvider>
    </BrowserRouter>
  );
}
