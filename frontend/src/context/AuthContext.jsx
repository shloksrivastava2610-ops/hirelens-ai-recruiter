import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { fetchMeApi, loginApi, logoutApi } from '../services/api-client.js';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);

  const refreshSession = useCallback(async () => {
    setLoading(true);
    try {
      const result = await fetchMeApi();
      if (result.ok && result.payload?.success && result.payload?.data?.user) {
        setUser(result.payload.data.user);
      } else {
        setUser(null);
      }
    } catch {
      setUser(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    refreshSession();
  }, [refreshSession]);

  const login = useCallback(async ({ email, password }) => {
    const result = await loginApi({ email, password });
    if (result.ok && result.payload?.success && result.payload?.data?.user) {
      setUser(result.payload.data.user);
      return { ok: true, user: result.payload.data.user };
    }
    return {
      ok: false,
      status: result.status,
      error: result.payload?.error || {
        code: 'LOGIN_FAILED',
        message: 'Unable to sign in. Please verify your credentials and try again.',
      },
    };
  }, []);

  const logout = useCallback(async () => {
    try {
      await logoutApi();
    } finally {
      setUser(null);
    }
  }, []);

  const value = useMemo(
    () => ({
      user,
      isAuthenticated: Boolean(user),
      loading,
      login,
      logout,
      refreshSession,
    }),
    [user, loading, login, logout, refreshSession]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return ctx;
}
