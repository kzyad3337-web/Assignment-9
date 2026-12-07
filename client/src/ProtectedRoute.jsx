import { Navigate, Outlet, useLocation } from "react-router-dom";
import useAuth from "./useAuth.js";

export default function ProtectedRoute() {
  const { isAuthenticated, loading, sessionExpired } = useAuth();
  const location = useLocation();

  if (loading) return <main className="auth-shell"><p role="status">Restoring your session…</p></main>;
  if (!isAuthenticated) {
    return <Navigate to="/login" replace state={{ from: location, sessionExpired }} />;
  }

  return <Outlet />;
}
