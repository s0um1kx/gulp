import { useState, type FormEvent } from "react";
import { loginUser, registerUser, type AuthUser } from "../../platform/sync-client.ts";

interface AuthModalProps {
  open: boolean;
  onClose: () => void;
  onAuthenticated: (user: AuthUser) => void;
}

export function AuthModal({ open, onClose, onAuthenticated }: AuthModalProps) {
  const [mode, setMode] = useState<"login" | "register">("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!open) return null;

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const user =
        mode === "login"
          ? await loginUser(email, password)
          : await registerUser(email, password);
      setPassword("");
      onAuthenticated(user);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Authentication failed");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="gulp-fr w-full max-w-md space-y-4 p-6"
      >
        <div className="flex items-center justify-between gap-2">
          <h2 className="font-display m-0 text-[24px] font-extrabold tracking-[-0.04em]">
            {mode === "login" ? "Sign in to sync" : "Create Gulp account"}
          </h2>
          <button type="button" onClick={onClose} className="gulp-btn gulp-btn-sm">
            Close
          </button>
        </div>

        <p className="m-0 text-[14px] text-[var(--soft)]">
          {mode === "login"
            ? "Sign in with the same email on any phone or browser to view your screenshots, tags, and trash."
            : "Create an account to sync screenshot thumbnails, tags, and verdicts across devices."}
        </p>

        <form onSubmit={handleSubmit} className="space-y-3">
          <div>
            <label htmlFor="gulp-auth-email" className="block text-[13px] font-semibold">
              Email
            </label>
            <input
              id="gulp-auth-email"
              type="email"
              required
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@example.com"
              className="mt-1 w-full rounded-[14px] border border-[var(--line)] bg-white px-3.5 py-2.5 text-[15px] outline-none focus:border-[var(--ink)]"
            />
          </div>

          <div>
            <label htmlFor="gulp-auth-password" className="block text-[13px] font-semibold">
              Password
            </label>
            <input
              id="gulp-auth-password"
              type="password"
              required
              minLength={8}
              autoComplete={mode === "login" ? "current-password" : "new-password"}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="At least 8 characters"
              className="mt-1 w-full rounded-[14px] border border-[var(--line)] bg-white px-3.5 py-2.5 text-[15px] outline-none focus:border-[var(--ink)]"
            />
          </div>

          {error && (
            <div className="rounded-[12px] bg-[var(--tint-review)] px-3.5 py-2 text-[13px] font-medium text-[var(--ink)]">
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="gulp-btn gulp-btn-primary w-full"
          >
            {submitting
              ? "Please wait..."
              : mode === "login"
                ? "Sign in"
                : "Create account"}
          </button>
        </form>

        <div className="text-center text-[13.5px] text-[var(--soft)]">
          {mode === "login" ? (
            <button
              type="button"
              onClick={() => {
                setMode("register");
                setError(null);
              }}
              className="cursor-pointer font-semibold text-[var(--ink)] underline underline-offset-4"
            >
              Need an account? Create one
            </button>
          ) : (
            <button
              type="button"
              onClick={() => {
                setMode("login");
                setError(null);
              }}
              className="cursor-pointer font-semibold text-[var(--ink)] underline underline-offset-4"
            >
              Already have an account? Sign in
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
