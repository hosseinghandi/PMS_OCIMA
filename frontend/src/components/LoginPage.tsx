import { useState, type FormEvent } from "react";
import { ArrowRight, Eye, EyeOff, ShieldCheck } from "lucide-react";
import { login, type Role } from "../lib/auth";

const roles: { id: Role; label: string; text: string; icon: typeof Eye }[] = [
  { id: "operator", label: "Operatore", text: "", icon: Eye },
  { id: "admin", label: "Amministratore", text: "", icon: ShieldCheck },
];

export function LoginPage({ onSignIn }: { onSignIn: (role: Role) => void }) {
  const [role, setRole] = useState<Role>("operator");
  const [password, setPassword] = useState("");
  const [visible, setVisible] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      onSignIn(await login(role, password));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Accesso non riuscito.");
      setBusy(false);
    }
  };

  return (
    <main
      className="relative flex min-h-dvh flex-col items-center justify-center overflow-hidden bg-sidebar px-4 py-8 text-ink"
      style={{
        backgroundImage:
          "radial-gradient(ellipse 80% 45% at 50% 108%, rgba(0,163,82,0.38), transparent 70%), radial-gradient(ellipse 50% 30% at 85% 100%, rgba(0,163,82,0.18), transparent 70%)",
      }}
    >
      <form
        onSubmit={(event) => void submit(event)}
        className="relative z-10 w-full max-w-md rounded-2xl bg-white p-7 shadow-[0_0_0_6px_rgba(255,255,255,0.07),0_0_0_7px_rgba(0,163,82,0.35),0_30px_80px_-10px_rgba(0,0,0,0.9),0_0_120px_10px_rgba(0,163,82,0.35)] sm:p-9"
      >
        <img src="/ocima-logo.png" alt="OCIMA" className="mx-auto h-40 w-auto object-contain" />
        <h1 className="mt-7 text-center text-2xl font-extrabold tracking-tight">Accesso PMS Ocima</h1>
        <p className="mt-1 text-center text-sm text-muted">Scegli la modalità di accesso</p>

        <div className="mt-6 grid grid-cols-2 gap-3" role="group" aria-label="Profilo">
          {roles.map((item) => {
            const active = role === item.id;
            const Icon = item.icon;
            return (
              <button
                key={item.id}
                type="button"
                aria-pressed={active}
                onClick={() => {
                  setRole(item.id);
                  setError(null);
                }}
                className={`flex min-h-20 cursor-pointer flex-col items-center justify-center gap-2 rounded-xl border px-2 text-sm font-bold transition ${
                  active
                    ? "border-brand-500 bg-brand-50 text-ink ring-2 ring-brand-500/30"
                    : "border-line bg-white text-ink hover:bg-canvas"
                }`}
              >
                <Icon size={18} className={active ? "text-brand-600" : "text-muted"} />
                {item.label}
              </button>
            );
          })}
        </div>
        <p className="mt-3 text-center text-xs leading-5 text-muted">{roles.find((item) => item.id === role)?.text}</p>

        {role === "admin" && (
          <label className="mt-4 block text-sm font-semibold">
            Password
            <span className="relative mt-2 block">
              <input
                type={visible ? "text" : "password"}
                autoFocus
                autoComplete="current-password"
                value={password}
                onChange={(event) => {
                  setPassword(event.target.value);
                  setError(null);
                }}
                className="min-h-11 w-full rounded-lg border border-line bg-white pl-3.5 pr-11 text-sm font-medium outline-none transition focus:border-brand-500 focus:ring-4 focus:ring-brand-100"
              />
              <button
                type="button"
                aria-label={visible ? "Nascondi password" : "Mostra password"}
                onClick={() => setVisible((value) => !value)}
                className="absolute right-2 top-1/2 -translate-y-1/2 cursor-pointer p-1.5 text-muted hover:text-ink"
              >
                {visible ? <EyeOff size={17} /> : <Eye size={17} />}
              </button>
            </span>
          </label>
        )}

        {error && (
          <p role="alert" className="mt-4 rounded-lg bg-red-50 px-3.5 py-2.5 text-sm font-semibold text-red-700">
            {error}
          </p>
        )}

        <button
          type="submit"
          disabled={busy || (role === "admin" && !password)}
          className="mt-5 flex min-h-12 w-full cursor-pointer items-center justify-center gap-2 rounded-lg bg-brand-500 px-5 text-sm font-bold text-white transition hover:bg-brand-600 disabled:opacity-50"
        >
          {busy ? "Accesso..." : role === "admin" ? "Accedi come amministratore" : "Entra come operatore"}
          <ArrowRight size={16} />
        </button>
      </form>
      <p className="absolute bottom-5 z-10 text-xs text-white/50">© 2026 OCIMA. All rights reserved.</p>
    </main>
  );
}
