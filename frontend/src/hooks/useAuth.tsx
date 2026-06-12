import React, { createContext, useContext, useState, useCallback, ReactNode } from 'react';
import { authApi, setToken, clearToken, isAuthenticated } from './api';

interface AuthState {
  authenticated: boolean;
  loading: boolean;
  error: string | null;
  step: 'login' | 'verify';
  login: string;
}

interface AuthContextType extends AuthState {
  requestCode: (login: string, password: string) => Promise<void>;
  verifyCode: (code: string) => Promise<void>;
  logout: () => void;
}

const AuthContext = createContext<AuthContextType | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<AuthState>({
    authenticated: isAuthenticated(),
    loading: false,
    error: null,
    step: 'login',
    login: '',
  });

  const requestCode = useCallback(async (login: string, password: string) => {
    setState(s => ({ ...s, loading: true, error: null }));
    try {
      await authApi.requestCode({ login, password });
      setState(s => ({ ...s, loading: false, step: 'verify', login }));
    } catch (err: any) {
      setState(s => ({ ...s, loading: false, error: err.message }));
    }
  }, []);

  const verifyCode = useCallback(async (code: string) => {
    setState(s => ({ ...s, loading: true, error: null }));
    try {
      const res = await authApi.verifyCode({ login: state.login, code });
      setToken(res.token, res.expires);
      setState(s => ({ ...s, loading: false, authenticated: true }));
    } catch (err: any) {
      setState(s => ({ ...s, loading: false, error: err.message }));
    }
  }, [state.login]);

  const logout = useCallback(() => {
    clearToken();
    setState({
      authenticated: false,
      loading: false,
      error: null,
      step: 'login',
      login: '',
    });
  }, []);

  return (
    <AuthContext.Provider value={{ ...state, requestCode, verifyCode, logout }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be inside AuthProvider');
  return ctx;
}
