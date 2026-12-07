import { useCallback, useEffect, useMemo, useState } from "react";
import AuthContext from "./AuthContext.js";
import { getCurrentUser, login as loginRequest, register as registerRequest } from "./api/auth.js";
import { setAccessToken, setUnauthorizedHandler } from "./api/request.js";

const SESSION_KEY = "reading-list-session";
function readSession() {
  try {
    const session = JSON.parse(localStorage.getItem(SESSION_KEY) || "null");
    return session && typeof session.token === "string" && session.user
      ? { token: session.token, user: session.user }
      : { token: null, user: null };
  } catch {
    localStorage.removeItem(SESSION_KEY);
    return { token: null, user: null };
  }
}

export function AuthProvider({ children }) {
  const [initialSession] = useState(readSession);
  const [session, setSession] = useState(initialSession);
  const [loading, setLoading] = useState(Boolean(initialSession.token));
  const [sessionExpired, setSessionExpired] = useState(false);

  const logout = useCallback(() => {
    localStorage.removeItem(SESSION_KEY);
    setAccessToken(null);
    setSession({ token: null, user: null });
    setSessionExpired(false);
  }, []);

  const saveSession = useCallback(value => {
    if (!value?.token || !value?.user) throw new Error("The server returned an invalid login response.");
    const nextSession = { token: value.token, user: value.user };
    localStorage.setItem(SESSION_KEY, JSON.stringify(nextSession));
    setAccessToken(nextSession.token);
    setSession(nextSession);
    setSessionExpired(false);
    return nextSession.user;
  }, []);

  const login = useCallback(async credentials => {
    const result = await loginRequest(credentials);
    return saveSession(result);
  }, [saveSession]);

  const register = useCallback(async credentials => {
    await registerRequest(credentials);
    return login(credentials);
  }, [login]);

  useEffect(() => {
    setUnauthorizedHandler(() => {
      logout();
      setSessionExpired(true);
    });
    const initial = initialSession;
    if (!initial.token) {
      return () => setUnauthorizedHandler(null);
    }

    setAccessToken(initial.token);
    getCurrentUser()
      .then(user => setSession({ token: initial.token, user }))
      .finally(() => setLoading(false));

    return () => setUnauthorizedHandler(null);
  }, [initialSession, logout]);

  const value = useMemo(() => ({
    token: session.token,
    user: session.user,
    loading,
    sessionExpired,
    isAuthenticated: Boolean(session.token && session.user),
    login,
    register,
    logout
  }), [session, loading, sessionExpired, login, register, logout]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
