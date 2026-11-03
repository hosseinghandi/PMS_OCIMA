import { AlertTriangle, Loader2 } from "lucide-react";

type ErrorBannerProps = {
  message: string;
  tone?: "error" | "warning";
};

export function ErrorBanner({ message, tone = "error" }: ErrorBannerProps) {
  const warning = tone === "warning";

  return (
    <div
      role="alert"
      className={`mb-6 px-4 py-3 rounded-xl text-sm flex items-center gap-2.5 border ${
        warning
          ? "bg-amber-50 border-amber-200 text-amber-900"
          : "bg-red-50 border-red-200 text-red-900"
      }`}
    >
      {warning ? (
        <Loader2 size={18} className="text-amber-600 shrink-0 animate-spin" />
      ) : (
        <AlertTriangle size={18} className="text-red-600 shrink-0" />
      )}
      <span className="font-medium">{message}</span>
    </div>
  );
}
