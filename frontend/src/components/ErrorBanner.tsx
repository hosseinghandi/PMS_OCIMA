import { AlertTriangle } from "lucide-react";

type ErrorBannerProps = {
  message: string;
};

export function ErrorBanner({ message }: ErrorBannerProps) {
  return (
    <div
      role="alert"
      className="mb-6 bg-red-100 border border-red-400 text-red-900 px-4 py-3 rounded-xl text-sm flex items-center gap-2 shadow-sm"
    >
      <AlertTriangle size={18} className="text-red-700 flex-shrink-0" />
      <span>{message}</span>
    </div>
  );
}
