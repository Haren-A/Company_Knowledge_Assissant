import { useState, type ReactNode } from "react";
import { Check, ChevronDown, Copy, FileText, Quote, RotateCcw, SearchX, ShieldCheck, Sparkles, WifiOff } from "lucide-react";
import { findDocument, formatDate } from "../documents";
import type { Message, Source } from "../types";

type Props = { message: Message; onRetry?: (question: string) => void };

export function ChatMessage({ message, onRetry }: Props) {
  const [openSource, setOpenSource] = useState<string | null>(null); // which source's passages are shown
  if (message.role === "user") {
    return (
      <div data-role="user" className="flex justify-end motion-safe:animate-fade-in">
        <div className="max-w-[85%] rounded-2xl rounded-br-md bg-linear-to-br from-indigo-600 to-violet-600 px-4 py-2.5 text-[15px] text-white shadow-md shadow-indigo-600/20">
          {message.text}
        </div>
      </div>
    );
  }

  if (message.role === "error") {
    return (
      <AssistantRow role="error">
        <div className="flex items-start gap-3 rounded-2xl rounded-tl-md border border-slate-200 bg-white p-4 shadow-sm">
          <IconBadge className="bg-slate-100 text-slate-500">
            <WifiOff className="size-4" />
          </IconBadge>
          <div>
            <div className="text-sm font-semibold text-slate-800">Couldn't get an answer</div>
            <p className="mt-0.5 text-sm text-slate-600">{message.text}</p>
            {onRetry && (
              <button
                onClick={() => onRetry(message.question)}
                className="mt-3 inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 shadow-sm transition hover:bg-slate-50"
              >
                <RotateCcw className="size-3.5" /> Retry
              </button>
            )}
          </div>
        </div>
      </AssistantRow>
    );
  }

  if (!message.found) {
    // Not-found answers are amber: an honest "not in the documents", not an error.
    return (
      <AssistantRow role="notfound">
        <div className="flex items-start gap-3 rounded-2xl rounded-tl-md border border-amber-200 bg-amber-50 p-4">
          <IconBadge className="bg-amber-100 text-amber-600">
            <SearchX className="size-4" />
          </IconBadge>
          <div>
            <div className="text-sm font-semibold text-amber-900">Not in the documents</div>
            <p className="mt-0.5 text-sm text-amber-800">{message.text}</p>
            <p className="mt-2 text-xs text-amber-700/80">
              Try rephrasing, or ask about vendors, the payment policy or past events.
            </p>
          </div>
        </div>
      </AssistantRow>
    );
  }

  const count = message.sources.length;
  return (
    <AssistantRow role="assistant">
      <div className="rounded-2xl rounded-tl-md border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
        <div className="mb-3 flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-2.5 py-1 text-xs font-medium text-emerald-700 ring-1 ring-emerald-200">
            <ShieldCheck className="size-3.5" /> Grounded in {count} source{count === 1 ? "" : "s"}
          </span>
          <CopyButton text={message.text} />
        </div>
        <AnswerText text={message.text} />
        <div className="mt-4 border-t border-slate-100 pt-3">
          <div className="mb-2 text-[11px] font-semibold tracking-wider text-slate-400 uppercase">
            Sources <span className="font-normal tracking-normal normal-case">· click to see the exact passage</span>
          </div>
          <div className="flex flex-wrap gap-2">
            {message.sources.map((source) => (
              <SourceChip
                key={source.document}
                source={source}
                open={openSource === source.document}
                onClick={() => setOpenSource(openSource === source.document ? null : source.document)}
              />
            ))}
          </div>
          {message.sources
            .filter((source) => source.document === openSource)
            .map((source) => (
              <SourcePassages key={source.document} source={source} />
            ))}
        </div>
      </div>
    </AssistantRow>
  );
}

export function TypingIndicator({ label }: { label: string }) {
  return (
    <AssistantRow role="loading">
      <div className="inline-flex items-center gap-3 rounded-2xl rounded-tl-md border border-slate-200 bg-white px-4 py-3 shadow-sm">
        <span className="flex gap-1">
          <span className="size-2 rounded-full bg-indigo-400 motion-safe:animate-bounce [animation-delay:-0.3s]" />
          <span className="size-2 rounded-full bg-indigo-400 motion-safe:animate-bounce [animation-delay:-0.15s]" />
          <span className="size-2 rounded-full bg-indigo-400 motion-safe:animate-bounce" />
        </span>
        <span className="text-sm text-slate-500">{label}</span>
      </div>
    </AssistantRow>
  );
}

// Shows the answer, turning lines that start with "- " into a bulleted list.
function AnswerText({ text }: { text: string }) {
  // Group the lines in order: consecutive "- " lines become one list, other lines are paragraphs.
  const blocks: string[][] = [];
  for (const line of text.split("\n").map((l) => l.trim()).filter(Boolean)) {
    const last = blocks[blocks.length - 1];
    const isBullet = line.startsWith("- ");
    if (isBullet && last && last[0].startsWith("- ")) last.push(line);
    else blocks.push([line]);
  }
  return (
    <div className="space-y-2 text-[15px] leading-relaxed text-slate-700">
      {blocks.map((block, index) =>
        block[0].startsWith("- ") ? (
          <ul key={index} className="list-disc space-y-1.5 pl-5 marker:text-indigo-400">
            {block.map((line, i) => (
              <li key={i}>{line.slice(2)}</li>
            ))}
          </ul>
        ) : (
          <p key={index}>{block[0]}</p>
        ),
      )}
    </div>
  );
}

function AssistantRow({ role, children }: { role: string; children: ReactNode }) {
  return (
    <div data-role={role} className="flex gap-3 motion-safe:animate-fade-in">
      <div className="flex size-8 shrink-0 items-center justify-center rounded-full bg-linear-to-br from-indigo-500 to-violet-500 text-white shadow-sm">
        <Sparkles className="size-4" />
      </div>
      <div className="max-w-[85%] min-w-0 flex-1">{children}</div>
    </div>
  );
}

function IconBadge({ className, children }: { className: string; children: ReactNode }) {
  return <div className={`flex size-8 shrink-0 items-center justify-center rounded-lg ${className}`}>{children}</div>;
}

function SourceChip({ source, open, onClick }: { source: Source; open: boolean; onClick: () => void }) {
  const doc = findDocument(source.document);
  const Icon = doc?.icon ?? FileText;
  const [first, ...rest] = source.passages.map((passage) => passage.location);
  return (
    <button
      data-testid="source-chip"
      title={`${source.document} — click to see the passage`}
      onClick={onClick}
      aria-expanded={open}
      className={`inline-flex items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs font-medium ring-1 transition hover:brightness-95 ${
        doc?.chip ?? "bg-indigo-50 text-indigo-700 ring-indigo-200"
      } ${open ? "ring-2" : ""}`}
    >
      <Icon className="size-3.5 shrink-0" />
      <span>{doc?.short ?? source.document}</span>
      {first && (
        <span className="text-[11px] font-normal opacity-80">
          · {first}
          {rest.length > 0 && ` +${rest.length}`}
        </span>
      )}
      <span className="rounded bg-white/80 px-1.5 py-0.5 text-[11px] whitespace-nowrap text-slate-500">
        {formatDate(source.date)}
      </span>
      <ChevronDown className={`size-3.5 shrink-0 transition ${open ? "rotate-180" : ""}`} />
    </button>
  );
}

// The exact passages the answer is based on, so readers can check the citation themselves.
function SourcePassages({ source }: { source: Source }) {
  return (
    <div data-testid="source-passages" className="mt-3 rounded-xl bg-slate-50 p-3 ring-1 ring-slate-200 motion-safe:animate-fade-in">
      <div className="mb-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500">
        <span className="font-semibold text-slate-700">{source.document}</span>
        <span className="rounded bg-white px-1.5 py-0.5 font-semibold ring-1 ring-slate-200">{source.file_type}</span>
        <span>{formatDate(source.date)}</span>
      </div>
      <ul className="space-y-2">
        {source.passages.map((passage, index) => (
          <li key={index} className="rounded-lg bg-white p-3 ring-1 ring-slate-200">
            <div className="mb-1 inline-flex items-center gap-1 text-[11px] font-semibold text-indigo-600">
              <Quote className="size-3" /> {passage.location}
            </div>
            <p className="text-sm leading-relaxed whitespace-pre-line text-slate-600">{passage.text}</p>
          </li>
        ))}
      </ul>
    </div>
  );
}

function CopyButton({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  async function copy() {
    await navigator.clipboard.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  }
  return (
    <button
      onClick={copy}
      className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs text-slate-400 transition hover:bg-slate-100 hover:text-slate-700"
      aria-label="Copy answer"
    >
      {copied ? <Check className="size-3.5 text-emerald-600" /> : <Copy className="size-3.5" />}
      {copied ? "Copied" : "Copy"}
    </button>
  );
}
