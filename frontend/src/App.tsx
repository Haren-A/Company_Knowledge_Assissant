import { useEffect, useRef, useState, type FormEvent } from "react";
import { FileText, Menu, MessageSquarePlus, SendHorizontal, ShieldCheck, Sparkles, X } from "lucide-react";
import { ChatMessage, TypingIndicator } from "./components/ChatMessage";
import { EmptyState } from "./components/EmptyState";
import { Sidebar } from "./components/Sidebar";
import type { Chat, DocumentMeta, Health, Message, UploadStatus } from "./types";

const CHATS_KEY = "cka-chats"; // chat history is kept in this browser's localStorage
const MAX_CHATS = 20;
const ALLOWED_EXTENSIONS = ["pdf", "docx", "txt"];
const MAX_UPLOAD_MB = 10;

function loadChats(): Chat[] {
  try {
    return JSON.parse(localStorage.getItem(CHATS_KEY) ?? "[]");
  } catch {
    return [];
  }
}

// The last few question/answer pairs of a chat, sent along so follow-up questions make sense.
function recentTurns(messages: Message[]) {
  const turns: { question: string; answer: string }[] = [];
  messages.forEach((message, index) => {
    const reply = messages[index + 1];
    if (message.role === "user" && reply?.role === "assistant") turns.push({ question: message.text, answer: reply.text });
  });
  return turns.slice(-3);
}

// Turn a failed response into a message a user can act on.
async function errorMessage(response: Response) {
  const data = await response.json().catch(() => null);
  if (typeof data?.detail === "string") return data.detail;
  if (response.status >= 500) return "The server isn't responding. Check that the backend is running, then try again.";
  return `Request failed (error ${response.status}).`;
}

export default function App() {
  const [chats, setChats] = useState<Chat[]>(loadChats);
  const [chatId, setChatId] = useState<string | null>(null); // null = welcome screen / new chat
  const [pendingChatId, setPendingChatId] = useState<string | null>(null); // chat waiting for an answer
  const [question, setQuestion] = useState("");
  const [sidebarOpen, setSidebarOpen] = useState(false); // only used on small screens
  const [health, setHealth] = useState<Health>({ state: "checking" });
  const [documents, setDocuments] = useState<DocumentMeta[] | null>(null);
  const [upload, setUpload] = useState<UploadStatus>({ state: "idle" });
  // When set, questions go to this one document (it is set after an upload, or by clicking a document).
  const [focusDoc, setFocusDoc] = useState<DocumentMeta | null>(null);
  const bottomRef = useRef<HTMLDivElement>(null);

  const messages = chats.find((chat) => chat.id === chatId)?.messages ?? [];
  const loading = pendingChatId !== null;

  // Check once that the backend is reachable, and load the document list.
  useEffect(() => {
    fetch("/api/health")
      .then((response) => response.json())
      .then((data) => setHealth({ state: "online", model: data.model }))
      .catch(() => setHealth({ state: "offline" }));
    loadDocuments();
  }, []);

  // Save chat history whenever it changes.
  useEffect(() => {
    localStorage.setItem(CHATS_KEY, JSON.stringify(chats.slice(0, MAX_CHATS)));
  }, [chats]);

  // Keep the newest message in view.
  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages.length, pendingChatId]);

  async function loadDocuments() {
    try {
      const response = await fetch("/api/documents");
      if (response.ok) setDocuments(await response.json());
    } catch {
      // backend offline: the sidebar keeps showing the built-in list
    }
  }

  // Change one chat's messages and move it to the top of the history.
  function updateChat(id: string, change: (messages: Message[]) => Message[], title?: string) {
    setChats((previous) => {
      const chat = previous.find((c) => c.id === id) ?? { id, title: title ?? "New chat", messages: [], updatedAt: 0 };
      const updated = { ...chat, messages: change(chat.messages), updatedAt: Date.now() };
      return [updated, ...previous.filter((c) => c.id !== id)];
    });
  }

  async function ask(text: string, isRetry = false) {
    text = text.trim();
    if (!text || loading) return;

    const id = chatId ?? crypto.randomUUID(); // the first question starts a new chat
    const history = recentTurns(messages);
    if (isRetry) {
      updateChat(id, (current) => current.slice(0, -1)); // remove the error message
    } else {
      updateChat(id, (current) => [...current, { role: "user", text }], text.length > 60 ? text.slice(0, 57) + "…" : text);
    }
    setChatId(id);
    setQuestion("");
    setPendingChatId(id);

    let reply: Message;
    try {
      // "/api" is forwarded to the FastAPI backend by the Vite proxy (see vite.config.ts).
      const response = await fetch("/api/ask", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ question: text, history, document_id: focusDoc?.id ?? null }),
      });
      if (!response.ok) throw new Error(await errorMessage(response));
      const data = await response.json();
      reply = { role: "assistant", text: data.answer, found: data.found, sources: data.sources };
    } catch (error) {
      const offline = error instanceof TypeError; // fetch itself failed: no connection
      reply = {
        role: "error",
        text: offline ? "Can't reach the server. Check your connection and that the backend is running." : (error as Error).message,
        question: text,
      };
    }
    updateChat(id, (current) => [...current, reply]);
    setPendingChatId(null);
  }

  async function uploadDocument(file: File) {
    const extension = file.name.split(".").pop()?.toLowerCase() ?? "";
    if (!ALLOWED_EXTENSIONS.includes(extension)) {
      setUpload({ state: "error", message: "Only PDF, DOCX and TXT files are supported." });
      return;
    }
    if (file.size > MAX_UPLOAD_MB * 1024 * 1024) {
      setUpload({ state: "error", message: `The file is larger than ${MAX_UPLOAD_MB} MB.` });
      return;
    }
    setUpload({ state: "uploading", name: file.name });
    try {
      const form = new FormData();
      form.append("file", file);
      const response = await fetch("/api/documents", { method: "POST", body: form });
      if (!response.ok) throw new Error(await errorMessage(response));
      const document: DocumentMeta = await response.json();
      setUpload({ state: "done", name: document.title, passages: document.passages });
      setFocusDoc(document); // the next questions are most likely about the file just added
      await loadDocuments();
    } catch (error) {
      const offline = error instanceof TypeError;
      setUpload({ state: "error", message: offline ? "Can't reach the server." : (error as Error).message });
    }
  }

  async function deleteDocument(document: DocumentMeta) {
    if (!window.confirm(`Delete "${document.title}"? It will no longer be searchable.`)) return;
    try {
      const response = await fetch(`/api/documents/${document.id}`, { method: "DELETE" });
      if (!response.ok) throw new Error(await errorMessage(response));
      setUpload({ state: "idle" });
      if (focusDoc?.id === document.id) setFocusDoc(null);
      await loadDocuments();
    } catch (error) {
      setUpload({ state: "error", message: `Couldn't delete "${document.title}": ${(error as Error).message}` });
    }
  }

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    ask(question);
  }

  function newChat() {
    setChatId(null);
    setQuestion("");
    setSidebarOpen(false);
  }

  function selectChat(id: string) {
    setChatId(id);
    setSidebarOpen(false);
  }

  function deleteChat(id: string) {
    setChats((previous) => previous.filter((chat) => chat.id !== id));
    if (id === chatId) setChatId(null);
  }

  return (
    <div className="flex h-screen bg-slate-50 font-sans text-slate-800">
      <Sidebar
        open={sidebarOpen}
        onClose={() => setSidebarOpen(false)}
        onNewChat={newChat}
        health={health}
        documents={documents}
        upload={upload}
        onUpload={uploadDocument}
        onDeleteDocument={deleteDocument}
        onDismissUpload={() => setUpload({ state: "idle" })}
        focusedId={focusDoc?.id ?? null}
        onFocusDocument={(doc) => {
          setFocusDoc(focusDoc?.id === doc.id ? null : doc); // click again to ask all documents
          setSidebarOpen(false);
        }}
        chats={chats}
        activeChatId={chatId}
        onSelectChat={selectChat}
        onDeleteChat={deleteChat}
      />

      <main className="flex min-w-0 flex-1 flex-col">
        {/* Top bar */}
        <header className="flex h-16 shrink-0 items-center gap-3 border-b border-slate-200 bg-white/80 px-4 backdrop-blur sm:px-6">
          <button
            onClick={() => setSidebarOpen(true)}
            className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 md:hidden"
            aria-label="Open menu"
          >
            <Menu className="size-5" />
          </button>
          <div className="flex size-8 items-center justify-center rounded-lg bg-linear-to-br from-indigo-500 to-violet-500 md:hidden">
            <Sparkles className="size-4 text-white" />
          </div>
          <div className="min-w-0">
            <div className="truncate text-sm font-semibold text-slate-900">Ask the knowledge base</div>
            <div className="hidden text-xs text-slate-500 sm:block">Vendors · Policies · Event recaps</div>
          </div>
          <span className="ml-auto hidden items-center gap-1.5 rounded-full bg-emerald-50 px-3 py-1 text-xs font-medium text-emerald-700 ring-1 ring-emerald-200 sm:inline-flex">
            <ShieldCheck className="size-3.5" /> Source-grounded
          </span>
          {messages.length > 0 && (
            <button
              onClick={newChat}
              className="ml-auto inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-sm font-medium text-slate-700 shadow-sm transition hover:bg-slate-50 sm:ml-0"
            >
              <MessageSquarePlus className="size-4" /> <span className="hidden sm:inline">New chat</span>
            </button>
          )}
        </header>

        {/* Conversation */}
        {/* The key makes React rebuild this area when switching chats, so it starts at the top. */}
        <div key={chatId ?? "welcome"} className="flex-1 overflow-y-auto">
          {messages.length === 0 ? (
            <EmptyState />
          ) : (
            <div className="mx-auto max-w-3xl space-y-5 px-4 py-6 sm:px-6">
              {messages.map((message, index) => (
                <ChatMessage
                  key={index}
                  message={message}
                  // Only the latest message can be retried (an error is always the last message).
                  onRetry={index === messages.length - 1 && !loading ? (text) => ask(text, true) : undefined}
                />
              ))}
              {pendingChatId === chatId && (
                <TypingIndicator label={focusDoc ? `Reading ${focusDoc.title}…` : `Searching ${documents?.length ?? 5} documents…`} />
              )}
              <div ref={bottomRef} />
            </div>
          )}
        </div>

        {/* Composer */}
        <div className="shrink-0 bg-linear-to-t from-slate-50 via-slate-50 to-transparent px-4 pt-2 pb-4 sm:px-6">
          {focusDoc && (
            <div className="mx-auto mb-2 flex max-w-3xl items-center">
              <span
                data-testid="focus-chip"
                className="inline-flex max-w-full items-center gap-2 rounded-full bg-indigo-50 py-1 pr-1 pl-3 text-xs text-indigo-700 ring-1 ring-indigo-200"
              >
                <FileText className="size-3.5 shrink-0" />
                <span className="truncate">
                  Asking about <b>{focusDoc.title}</b>
                </span>
                <button
                  onClick={() => setFocusDoc(null)}
                  aria-label="Ask all documents"
                  title="Ask all documents"
                  className="rounded-full p-1 hover:bg-indigo-100"
                >
                  <X className="size-3.5" />
                </button>
              </span>
            </div>
          )}
          <form
            onSubmit={handleSubmit}
            className="mx-auto flex max-w-3xl items-center gap-2 rounded-2xl border border-slate-200 bg-white p-2 shadow-lg shadow-slate-200/60 transition focus-within:border-indigo-300 focus-within:ring-4 focus-within:ring-indigo-100"
          >
            <input
              value={question}
              onChange={(event) => setQuestion(event.target.value)}
              placeholder="Ask a question…"
              className="min-w-0 flex-1 bg-transparent px-3 py-2 text-[15px] placeholder:text-slate-400 focus:outline-none"
            />
            <button
              type="submit"
              disabled={loading || !question.trim()}
              aria-label="Send"
              className="inline-flex items-center gap-2 rounded-xl bg-linear-to-br from-indigo-600 to-violet-600 px-4 py-2.5 text-sm font-medium text-white shadow-md shadow-indigo-600/25 transition hover:brightness-110 disabled:from-slate-300 disabled:to-slate-300 disabled:shadow-none"
            >
              <span className="hidden sm:inline">Send</span>
              <SendHorizontal className="size-4" />
            </button>
          </form>
          <p className="mx-auto mt-2 max-w-3xl text-center text-[11px] text-slate-400">
            Answers come only from the documents in the knowledge base · Press Enter to send
          </p>
        </div>
      </main>
    </div>
  );
}
