import { createContext, useContext, useEffect, useMemo, useState } from 'react';
import { getCurrentUser, login as loginRequest, logout as logoutRequest, setAuthToken } from '../services/api.js';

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

  async function login(email, password) {
    setError('');
    const response = await loginRequest(email, password);
    setAuthToken(response.data.token);
    const me = await getCurrentUser();
    setUser(me.data);
    return me.data;
  }

  async function logout() {
    try {
      await logoutRequest();
    } catch (_error) {
      // Local logout still clears the browser session if the server token is already gone.
    }
    setAuthToken('');
    setUser(null);
  }

  const value = useMemo(() => ({
    user,
    loading,
    error,
    setError,
    login,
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
