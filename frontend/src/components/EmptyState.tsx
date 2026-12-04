import { Sparkles } from "lucide-react";

// Shown before the first question: just the logo and a greeting, centred.
export function EmptyState() {
  return (
    <div className="flex h-full flex-col items-center justify-center px-4 text-center motion-safe:animate-fade-in">
      <div className="flex size-14 items-center justify-center rounded-2xl bg-linear-to-br from-indigo-500 to-violet-500 shadow-xl shadow-indigo-500/30">
        <Sparkles className="size-7 text-white" />
      </div>
      <h2 className="mt-5 text-2xl font-semibold tracking-tight text-slate-900 sm:text-3xl">How can I help?</h2>
    </div>
  );
}
