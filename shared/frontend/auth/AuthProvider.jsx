import { createContext, useContext, useEffect, useMemo, useState } from 'react';
import { getCurrentUser, login as loginRequest, logout as logoutRequest, setAuthToken, verifyTwoFactor as verifyTwoFactorRequest } from '../services/api.js';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let cancelled = false;

    async function loadUser() {
      try {
        const response = await getCurrentUser();
        if (!cancelled) setUser(response.data);
      } catch (_error) {
        setAuthToken('');
        if (!cancelled) setUser(null);
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    loadUser();
    return () => {
      cancelled = true;
    };
  }, []);

  async function login(email, password, rememberMe = false) {
    setError('');
    const loginResponse = await loginRequest(email, password, rememberMe);
    if (loginResponse.data?.requiresTwoFactor) return loginResponse.data;
    const nextUser = loginResponse.data?.user;
    setUser(nextUser);
    return nextUser;
  }

  async function verifyTwoFactor(challengeId, code) {
    setError('');
    const response = await verifyTwoFactorRequest(challengeId, code);
    const nextUser = response.data?.user;
    setUser(nextUser);
    return nextUser;
  }

  async function logout() {
    try {
      await logoutRequest();
    } catch (_error) {
      // Local logout still clears the browser session if the server token is already gone.
    }
    setAuthToken('');
    setUser(null);
    window.sessionStorage.removeItem('paradigm.returnTo');
    try {
      window.localStorage.removeItem('paradigm.authToken');
    } catch (_error) {
      // Storage can be unavailable in hardened/private browser contexts.
    }
  }

  const value = useMemo(() => ({
    user,
    loading,
    error,
    setError,
    login,
    verifyTwoFactor,
    logout,
    isAuthenticated: Boolean(user)
  }), [user, loading, error]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used inside AuthProvider.');
  }
  return context;
}
