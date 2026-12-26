"use client";

import React, { useState } from "react";
import { Brain, Loader2 } from "lucide-react";

const INPUT_CLASS =
  "w-full bg-bg-tertiary border border-border rounded-lg px-3 py-2.5 text-text-primary text-sm focus:outline-none focus:border-accent-blue/50 transition-colors";

export default function AuthForm({ isSetup }: { isSetup: boolean }) {
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSetup && password !== confirm) {
      setError("The two passwords don't match.");
      return;
    }
    setError(null);
    setIsSubmitting(true);
    try {
      const res = await fetch(isSetup ? "/api/auth/setup" : "/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username, password }),
      });
      if (res.ok) {
        // Full load, so nothing cached from before the login is reused
        window.location.assign("/");
        return;
      }
      const data = await res.json().catch(() => null);
      setError(data?.error ?? "Something went wrong. Please try again.");
    } catch {
      setError("Couldn't reach the app. Check that it's still running.");
    }
    setIsSubmitting(false);
  };

  return (
    <main className="h-full overflow-auto flex items-center justify-center bg-bg p-4">
      <div className="w-full max-w-sm bg-bg-secondary border border-border rounded-2xl p-6">
        <div className="flex items-center gap-3 mb-6">
          <div className="w-10 h-10 shrink-0 rounded-lg bg-accent-blue/20 flex items-center justify-center">
            <Brain size={20} className="text-accent-blue" />
          </div>
          <div>
            <h1 className="text-text-primary font-bold text-lg leading-tight">
              {isSetup ? "Create your admin account" : "Log in to Classroom AI"}
            </h1>
            {isSetup && (
              <p className="text-text-secondary text-xs mt-1">
                You only do this once. Any classrooms you already have will
                belong to this account.
              </p>
            )}
          </div>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <label className="block text-text-secondary text-xs font-medium">
            <span className="block mb-1.5">Username</span>
            <input
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              autoComplete="username"
              autoCapitalize="none"
              autoFocus
              required
              className={INPUT_CLASS}
            />
          </label>
          <label className="block text-text-secondary text-xs font-medium">
            <span className="block mb-1.5">
              Password{isSetup && " (at least 8 characters)"}
            </span>
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoComplete={isSetup ? "new-password" : "current-password"}
              minLength={isSetup ? 8 : undefined}
              required
              className={INPUT_CLASS}
            />
          </label>
          {isSetup && (
            <label className="block text-text-secondary text-xs font-medium">
              <span className="block mb-1.5">Repeat password</span>
              <input
                type="password"
                value={confirm}
                onChange={(e) => setConfirm(e.target.value)}
                autoComplete="new-password"
                required
                className={INPUT_CLASS}
              />
            </label>
          )}

          {error && (
            <p role="alert" className="text-accent-red text-xs">
              {error}
            </p>
          )}

          <button
            type="submit"
            disabled={isSubmitting}
            className="w-full flex items-center justify-center gap-2 py-2.5 rounded-lg bg-accent-blue/20 border border-accent-blue/30 text-accent-blue text-sm font-medium hover:bg-accent-blue/30 disabled:opacity-50 transition-colors"
          >
            {isSubmitting && <Loader2 size={14} className="animate-spin" />}
            {isSetup ? "Create account" : "Log in"}
          </button>
        </form>
      </div>
    </main>
  );
}
