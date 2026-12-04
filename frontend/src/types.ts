export type Passage = { location: string; text: string }; // location: "Page 2", "Section: Kickoff", "Row: …"

export type Source = { document: string; date: string; file_type: string; passages: Passage[] };

export type Message =
  | { role: "user"; text: string }
  | { role: "assistant"; text: string; found: boolean; sources: Source[] }
  | { role: "error"; text: string; question: string }; // question: what to resend on "Retry"

export type Chat = { id: string; title: string; messages: Message[]; updatedAt: number };

export type DocumentMeta = {
  id: string;
  title: string;
  date: string;
  file_type: string; // MD, PDF, DOCX or TXT
  uploaded: boolean;
  passages: number; // how many searchable passages were indexed
};

export type UploadStatus =
  | { state: "idle" }
  | { state: "uploading"; name: string }
  | { state: "done"; name: string; passages: number }
  | { state: "error"; message: string };

export type Health = { state: "checking" | "online" | "offline"; model?: string };
