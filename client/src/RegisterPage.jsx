import { useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import useAuth from "./useAuth.js";

export default function RegisterPage() {
  const { register } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(event) {
    event.preventDefault();
    setSubmitting(true);
    setError("");
    try {
      await register({ email, password });
      const destination = location.state?.from;
      navigate(destination?.pathname ? `${destination.pathname}${destination.search || ""}${destination.hash || ""}` : "/", { replace: true });
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <main className="auth-shell">
      <section className="auth-card">
        <p className="auth-eyebrow">Reading List</p>
        <h1>Create your account</h1>
        {error && <p role="alert" className="auth-error">{error}</p>}
        <form onSubmit={handleSubmit}>
          <label htmlFor="register-email">Email</label>
          <input id="register-email" type="email" autoComplete="email" required value={email} onChange={event => setEmail(event.target.value)} />
          <label htmlFor="register-password">Password</label>
          <input id="register-password" type="password" autoComplete="new-password" minLength={8} required value={password} onChange={event => setPassword(event.target.value)} />
          <small>Use at least 8 characters. The server enforces the 72-byte maximum.</small>
          <button type="submit" disabled={submitting}>{submitting ? "Creating account…" : "Register"}</button>
        </form>
        <p className="auth-switch">Already registered? <Link to="/login">Log in</Link></p>
      </section>
    </main>
  );
}
