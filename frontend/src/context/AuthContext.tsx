import { createContext, ReactNode, useCallback, useContext, useEffect, useState } from 'react';
import { setAuthFailureHandler } from '../services/api';
import { authService } from '../services/auth.service';
import { tokenStorage } from '../services/storage';
import type { User } from '../types/api';

interface AuthContextValue {
  user: User | null;
  accessToken: string | null;
  isAuthenticated: boolean;
  isLoading: boolean;
  login: (email: string, password: string) => Promise<void>;
  register: (name: string, email: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(() => tokenStorage.getUser());
  const [accessToken, setAccessToken] = useState<string | null>(() =>
    tokenStorage.getAccessToken(),
  );
  const [isLoading, setIsLoading] = useState(true);

  const clearSession = useCallback(() => {
    tokenStorage.clear();
    setUser(null);
    setAccessToken(null);
  }, []);

  useEffect(() => {
    setAuthFailureHandler(clearSession);
    return () => setAuthFailureHandler(null);
  }, [clearSession]);

  useEffect(() => {
    let active = true;

    async function hydrate() {
      const token = tokenStorage.getAccessToken();
      if (!token) {
        if (active) setIsLoading(false);
        return;
      }

      try {
        const profile = await authService.me();
        if (!active) return;
        const latestToken = tokenStorage.getAccessToken();
        const latestRefresh = tokenStorage.getRefreshToken();
        if (latestToken && latestRefresh) {
          tokenStorage.setSession(latestToken, latestRefresh, profile);
          setAccessToken(latestToken);
        }
        setUser(profile);
      } catch {
        if (active) clearSession();
      } finally {
        if (active) setIsLoading(false);
      }
    }

    void hydrate();
    return () => {
      active = false;
    };
  }, [clearSession]);

  const login = useCallback(async (email: string, password: string) => {
    const res = await authService.login({ email, password });
    tokenStorage.setSession(res.accessToken, res.refreshToken, res.user);
    setUser(res.user);
    setAccessToken(res.accessToken);
  }, []);

  const register = useCallback(async (name: string, email: string, password: string) => {
    const res = await authService.register({ name, email, password });
    tokenStorage.setSession(res.accessToken, res.refreshToken, res.user);
    setUser(res.user);
    setAccessToken(res.accessToken);
  }, []);

  const logout = useCallback(async () => {
    const refreshToken = tokenStorage.getRefreshToken();
    try {
      await authService.logout(refreshToken);
    } catch {
      // Clear local session even if backend token already expired
    } finally {
      clearSession();
    }
  }, [clearSession]);

  return (
    <AuthContext.Provider
      value={{
        user,
        accessToken,
        isAuthenticated: Boolean(user && accessToken),
        isLoading,
        login,
        register,
        logout,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used within AuthProvider');
  }
  return ctx;
}
