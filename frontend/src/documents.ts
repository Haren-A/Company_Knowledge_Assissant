// Display information for the five documents the backend knows.
import {
  CalendarDays,
  ShieldCheck,
  Table2,
  type LucideIcon,
} from "lucide-react";

export type DocumentInfo = {
  title: string; // exact title used by the backend (matches the "document" field of a source)
  short: string; // short name for the sidebar and source chips
  date: string; // same date the backend attaches to the document
  kind: string;
  icon: LucideIcon;
  sidebarBadge: string; // icon colours on the dark sidebar
  chip: string; // colours for source chips on the light chat area
};

export const DOCUMENTS: DocumentInfo[] = [
  {
    title: "Vendor Payment Policy (v2, updated Jan 2024)",
    short: "Vendor Payment Policy",
    date: "2024-01",
    kind: "Policy · v2",
    icon: ShieldCheck,
    sidebarBadge: "bg-emerald-500/15 text-emerald-300",
    chip: "bg-emerald-50 text-emerald-700 ring-emerald-200",
  },
  {
    title: "Preferred Vendor Rate Sheet (2024)",
    short: "Vendor Rate Sheet",
    date: "2024",
    kind: "Rate sheet",
    icon: Table2,
    sidebarBadge: "bg-sky-500/15 text-sky-300",
    chip: "bg-sky-50 text-sky-700 ring-sky-200",
  },
  {
    title: "Event Recap — Product Launch, Jaipur (March 2025)",
    short: "Product Launch · Jaipur",
    date: "2025-03",
    kind: "Event recap",
    icon: CalendarDays,
    sidebarBadge: "bg-violet-500/15 text-violet-300",
    chip: "bg-violet-50 text-violet-700 ring-violet-200",
  },
  {
    title: "Event Recap — Leadership Offsite, Goa (July 2024)",
    short: "Leadership Offsite · Goa",
    date: "2024-07",
    kind: "Event recap",
    icon: CalendarDays,
    sidebarBadge: "bg-teal-500/15 text-teal-300",
    chip: "bg-teal-50 text-teal-700 ring-teal-200",
  },
  {
    title: "Event Recap — Product Launch for a Pharma Client, Mumbai (November 2024)",
    short: "Pharma Launch · Mumbai",
    date: "2024-11",
    kind: "Event recap",
    icon: CalendarDays,
    sidebarBadge: "bg-rose-500/15 text-rose-300",
    chip: "bg-rose-50 text-rose-700 ring-rose-200",
  },
];

export function findDocument(title: string) {
  return DOCUMENTS.find((doc) => doc.title === title);
}

// "2025-03" -> "Mar 2025"; "2024" stays "2024".
export function formatDate(date: string) {
  const [year, month] = date.split("-");
  if (!month) return year;
  return new Date(Number(year), Number(month) - 1).toLocaleString("en", { month: "short", year: "numeric" });
}

