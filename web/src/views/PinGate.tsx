import { KeyRound, Lock } from "lucide-react";
import { type FormEvent, useEffect, useRef, useState } from "react";
import type { AuthStatus } from "../../../shared/types.ts";
import { Button } from "../components/ui.tsx";
import { api, errorMessage } from "../lib/api.ts";

export function PinGate({ onAuthenticated }: { onAuthenticated: (status: AuthStatus) => void }) {
  const [pin, setPin] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!pin.trim() || busy) {
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const status = await api.login(pin.trim());
      if (status.authenticated) {
        onAuthenticated(status);
      } else {
        setError("Invalid PIN");
      }
    } catch (err) {
      setError(errorMessage(err));
      setPin("");
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="flex min-h-dvh items-center justify-center bg-slate-950 px-4">
      <form
        onSubmit={submit}
        className="w-full max-w-sm rounded-2xl border border-slate-800 bg-slate-900/80 p-6 shadow-2xl shadow-black/40"
      >
        <div className="mb-6 flex flex-col items-center gap-3 text-center">
          <img src="/icon.svg" alt="" className="h-14 w-14 rounded-xl" />
          <h1 className="text-lg font-semibold text-slate-50">AZ-900 Adaptive Trainer</h1>
          <p className="flex items-center gap-1.5 text-sm text-slate-400">
            <Lock className="h-4 w-4" aria-hidden="true" />
            Enter your PIN to continue
          </p>
        </div>
        <label htmlFor="pin" className="sr-only">
          PIN
        </label>
        <input
          id="pin"
          ref={inputRef}
          type="password"
          inputMode="numeric"
          autoComplete="current-password"
          value={pin}
          onChange={(e) => setPin(e.target.value)}
          className="mb-3 h-12 w-full rounded-lg border border-slate-700 bg-slate-950 px-4 text-center font-mono text-xl tracking-[0.5em] text-slate-50 focus:border-sky-500 focus:ring-2 focus:ring-sky-500/30 focus:outline-none"
          placeholder="••••"
        />
        {error ? (
          <p role="alert" className="mb-3 text-center text-sm text-rose-300">
            {error}
          </p>
        ) : null}
        <Button
          type="submit"
          variant="primary"
          size="lg"
          className="w-full"
          loading={busy}
          disabled={!pin.trim()}
          icon={<KeyRound className="h-4 w-4" aria-hidden="true" />}
        >
          Unlock
        </Button>
      </form>
    </main>
  );
}
