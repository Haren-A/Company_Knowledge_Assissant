import { useRef } from "react";
import {
  CheckCircle2,
  FileText,
  Library,
  Loader2,
  MessageSquare,
  MessageSquarePlus,
  Plus,
  ShieldCheck,
  Sparkles,
  Trash2,
  TriangleAlert,
  X,
} from "lucide-react";
import { DOCUMENTS, findDocument, formatDate } from "../documents";
import type { Chat, DocumentMeta, Health, UploadStatus } from "../types";

type Props = {
  open: boolean;
  onClose: () => void;
  onNewChat: () => void;
  health: Health;
  documents: DocumentMeta[] | null; // null until loaded (or if the backend is offline)
  upload: UploadStatus;
  onUpload: (file: File) => void;
  onDeleteDocument: (doc: DocumentMeta) => void;
  onDismissUpload: () => void;
  focusedId: string | null; // the document questions are currently limited to
  onFocusDocument: (doc: DocumentMeta) => void;
  chats: Chat[];
  activeChatId: string | null;
  onSelectChat: (id: string) => void;
  onDeleteChat: (id: string) => void;
};

// Until the document list loads, show the five built-in documents.
const BUILT_IN: DocumentMeta[] = DOCUMENTS.map((doc) => ({
  id: doc.title, title: doc.title, date: doc.date, file_type: "MD", uploaded: false, passages: 0,
}));

export function Sidebar(props: Props) {
  const { open, onClose, onNewChat, health, upload, chats, activeChatId } = props;
  const fileInput = useRef<HTMLInputElement>(null);
  const documents = props.documents ?? BUILT_IN;

  return (
    <>
      {/* Dark backdrop behind the sidebar on small screens */}
      {open && <div className="fixed inset-0 z-30 bg-slate-950/50 md:hidden" onClick={onClose} />}

      <aside
        className={`${open ? "flex" : "hidden"} fixed inset-y-0 left-0 z-40 w-80 flex-col bg-slate-950 text-slate-300 md:static md:flex`}
      >
        {/* Brand */}
        <div className="flex items-center gap-3 px-5 pt-6 pb-5">
          <div className="flex size-10 items-center justify-center rounded-xl bg-linear-to-br from-indigo-500 to-violet-500 shadow-lg shadow-indigo-500/30">
            <Sparkles className="size-5 text-white" />
          </div>
          <div className="leading-tight">
            <h1 className="text-[15px] font-semibold text-white">Company Knowledge Assistant</h1>
            <p className="text-xs text-slate-400">Answers from your documents</p>
          </div>
          <button onClick={onClose} className="ml-auto rounded-lg p-1.5 text-slate-400 hover:bg-white/10 md:hidden" aria-label="Close menu">
            <X className="size-5" />
          </button>
        </div>

        <div className="px-4">
          <button
            onClick={onNewChat}
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-white/10 px-3 py-2.5 text-sm font-medium text-white ring-1 ring-white/10 transition hover:bg-white/15"
          >
            <MessageSquarePlus className="size-4" /> New chat
          </button>
        </div>

        <div className="mt-6 flex-1 space-y-6 overflow-y-auto px-4 pb-2">
          {/* Knowledge base */}
          <section>
            <div className="mb-3 flex items-center gap-2 px-1 text-[11px] font-semibold tracking-wider text-slate-500 uppercase">
              <Library className="size-3.5" /> Knowledge base
              <span className="ml-auto rounded-full bg-white/10 px-2 py-0.5 text-[10px] text-slate-300">
                {documents.length} docs
              </span>
            </div>

            <button
              onClick={() => fileInput.current?.click()}
              disabled={upload.state === "uploading"}
              className="mb-2 flex w-full items-center justify-center gap-1.5 rounded-xl border border-dashed border-indigo-400/40 bg-indigo-500/10 px-3 py-2 text-sm font-medium text-indigo-200 transition hover:border-indigo-300/60 hover:bg-indigo-500/20 disabled:opacity-50"
            >
              <Plus className="size-4" /> Add Document
            </button>
            <input
                ref={fileInput}
                type="file"
                accept=".pdf,.docx,.txt"
                className="hidden"
                data-testid="file-input"
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  if (file) props.onUpload(file);
                  event.target.value = ""; // allow choosing the same file again
                }}
              />

            <UploadBanner upload={upload} onDismiss={props.onDismissUpload} />

            <ul className="space-y-1.5">
              {documents.map((doc) => (
                <DocumentRow
                  key={doc.id}
                  doc={doc}
                  focused={props.documents !== null && doc.id === props.focusedId}
                  onFocus={() => props.documents && props.onFocusDocument(doc)}
                  onDelete={() => props.onDeleteDocument(doc)}
                />
              ))}
            </ul>
            <p className="mt-2 px-1 text-[11px] text-slate-600">
              PDF, DOCX or TXT · up to 10 MB · click a document to ask only about it
            </p>
          </section>

          {/* Chat history */}
          {chats.length > 0 && (
            <section>
              <div className="mb-2 flex items-center gap-2 px-1 text-[11px] font-semibold tracking-wider text-slate-500 uppercase">
                <MessageSquare className="size-3.5" /> Recent chats
              </div>
              <ul className="space-y-0.5">
                {chats.map((chat) => (
                  <li key={chat.id} className="group relative">
                    <button
                      onClick={() => props.onSelectChat(chat.id)}
                      className={`w-full truncate rounded-lg py-2 pr-8 pl-3 text-left text-sm transition ${
                        chat.id === activeChatId ? "bg-white/10 text-white" : "text-slate-400 hover:bg-white/5 hover:text-slate-200"
                      }`}
                    >
                      {chat.title}
                    </button>
                    <button
                      onClick={() => props.onDeleteChat(chat.id)}
                      aria-label={`Delete chat ${chat.title}`}
                      className="absolute top-1/2 right-1.5 -translate-y-1/2 rounded-md p-1 text-slate-500 transition hover:bg-white/10 hover:text-rose-300 md:opacity-0 md:group-hover:opacity-100"
                    >
                      <Trash2 className="size-3.5" />
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>

        {/* Trust note + backend status */}
        <div className="space-y-3 p-4">
          <div className="rounded-xl bg-linear-to-br from-indigo-500/15 to-violet-500/10 p-3.5 ring-1 ring-indigo-400/20">
            <div className="flex items-center gap-2 text-sm font-medium text-indigo-200">
              <ShieldCheck className="size-4" /> Grounded answers only
            </div>
            <p className="mt-1.5 text-xs leading-relaxed text-slate-400">
              Every answer comes only from the knowledge base and names its source. If the answer isn't there,
              the assistant says so instead of guessing.
            </p>
          </div>
          <div className="flex items-center gap-2 px-1 text-xs text-slate-500">
            <span
              className={`size-2 rounded-full ${
                health.state === "online" ? "bg-emerald-400" : health.state === "offline" ? "bg-rose-400" : "bg-slate-500"
              }`}
            />
            {health.state === "online" && <>Online · {health.model}</>}
            {health.state === "offline" && <>Backend offline</>}
            {health.state === "checking" && <>Connecting…</>}
          </div>
        </div>
      </aside>
    </>
  );
}

type RowProps = { doc: DocumentMeta; focused: boolean; onFocus: () => void; onDelete: () => void };

function DocumentRow({ doc, focused, onFocus, onDelete }: RowProps) {
  const builtIn = findDocument(doc.title); // display info for the five built-in documents
  const Icon = builtIn?.icon ?? FileText;
  return (
    <li
      title={focused ? `${doc.title} — questions go to this document only (click to ask all)` : `${doc.title} — click to ask only about it`}
      onClick={onFocus}
      aria-current={focused}
      className={`group flex cursor-pointer items-center gap-3 rounded-xl px-2.5 py-2.5 transition ${
        focused ? "bg-indigo-500/15 ring-1 ring-indigo-400/40" : "hover:bg-white/5"
      }`}
    >
      <div
        className={`flex size-9 shrink-0 items-center justify-center rounded-lg ${
          builtIn?.sidebarBadge ?? "bg-indigo-500/15 text-indigo-300"
        }`}
      >
        <Icon className="size-4" />
      </div>
      <div className="min-w-0 flex-1">
        <div className="truncate text-sm font-medium text-slate-100">{builtIn?.short ?? doc.title}</div>
        <div className="flex items-center gap-1.5 text-xs text-slate-500">
          {doc.uploaded ? (
            <>
              <CheckCircle2 className="size-3 text-emerald-400" />
              <span>
                Indexed · {doc.passages} passage{doc.passages === 1 ? "" : "s"}
              </span>
            </>
          ) : (
            <span className="truncate">
              {builtIn?.kind ?? "Document"} · {formatDate(doc.date)}
            </span>
          )}
        </div>
      </div>
      <span className="rounded bg-white/5 px-1.5 py-0.5 text-[10px] font-semibold text-slate-400 ring-1 ring-white/10">
        {doc.file_type}
      </span>
      {doc.uploaded && (
        <button
          onClick={(event) => {
            event.stopPropagation(); // deleting shouldn't also focus the document
            onDelete();
          }}
          aria-label={`Delete ${doc.title}`}
          className="rounded-md p-1 text-slate-500 transition hover:bg-white/10 hover:text-rose-300 md:opacity-0 md:group-hover:opacity-100"
        >
          <Trash2 className="size-3.5" />
        </button>
      )}
    </li>
  );
}

function UploadBanner({ upload, onDismiss }: { upload: UploadStatus; onDismiss: () => void }) {
  if (upload.state === "idle") return null;
  const styles = {
    uploading: "bg-indigo-500/10 text-indigo-200 ring-indigo-400/20",
    done: "bg-emerald-500/10 text-emerald-200 ring-emerald-400/20",
    error: "bg-rose-500/10 text-rose-200 ring-rose-400/20",
  }[upload.state];
  return (
    <div data-testid="upload-status" className={`mb-2 flex items-start gap-2 rounded-xl px-3 py-2.5 text-xs ring-1 ${styles}`}>
      {upload.state === "uploading" && <Loader2 className="mt-0.5 size-3.5 shrink-0 motion-safe:animate-spin" />}
      {upload.state === "done" && <CheckCircle2 className="mt-0.5 size-3.5 shrink-0" />}
      {upload.state === "error" && <TriangleAlert className="mt-0.5 size-3.5 shrink-0" />}
      <div className="min-w-0 flex-1">
        {upload.state === "uploading" && <>Uploading and indexing <b className="break-all">{upload.name}</b>…</>}
        {upload.state === "done" && (
          <>
            <b className="break-all">{upload.name}</b> is indexed ({upload.passages} passage{upload.passages === 1 ? "" : "s"}) and
            ready to ask about.
          </>
        )}
        {upload.state === "error" && upload.message}
      </div>
      {upload.state !== "uploading" && (
        <button onClick={onDismiss} aria-label="Dismiss" className="rounded p-0.5 hover:bg-white/10">
          <X className="size-3.5" />
        </button>
      )}
    </div>
  );
}
