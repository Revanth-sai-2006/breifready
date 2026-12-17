export type Label = "confirmed" | "unclear" | "missing";

export type Category =
  | "type"
  | "goal"
  | "audience"
  | "scope"
  | "features"
  | "content"
  | "design"
  | "platforms"
  | "deadline"
  | "budget"
  | "tech"
  | "acceptance"
  | "maintenance"
  | "general";

export type Source = "rules" | "ai" | "user";

export interface Span {
  start: number;
  end: number;
}

export interface ReviewItem {
  id: string;
  category: Category;
  label: Label;
  /** Short human statement, e.g. "Feature: contact form" */
  text: string;
  /** Exact text copied from the original request (verified). Absent for Missing items. */
  quote?: string;
  /** Position of the evidence inside the original request. */
  span?: Span;
  /** Why it is unclear / missing, or how it was verified. */
  note?: string;
  source: Source;
  edited?: boolean;
  /** Question to put to the client about this item (for Unclear / Missing, or a follow-up on a Confirmed feature). */
  question?: string;
  questionPriority?: "must" | "should" | "nice";
  /** Set when this item came from a client reply (Upgrade 1). The quote is verified against that reply's text. */
  reply?: { id: string; quote: string };
  /** Label the item replaced when a reply resolved it (e.g. "missing" -> confirmed). */
  prevLabel?: Label;
}

export interface BriefVersion {
  n: number;
  at: string;
  reason: "analyse" | "edit" | "reply";
  /** First words of the reply, for reply versions. */
  note?: string;
  items: ReviewItem[];
  brief: BriefField[];
  /** Clarity score 0-100 at this version. */
  score: number;
}

export interface CategoryDiff {
  category: Category;
  added: string[];
  removed: string[];
  status: { from: Label; to: Label } | null;
}

export interface VersionDiff {
  from: number;
  to: number;
  changes: CategoryDiff[];
  scopeChanged: boolean;
  /** e.g. "Scope grew: +2 pages, +1 feature; budget changed" */
  summary: string;
  scoreDelta: number;
}

export interface ClientReply {
  id: string;
  text: string;
  at: string;
}

export interface ReplyChange {
  replyId: string;
  at: string;
  /** Items that moved to Confirmed (or Unclear) because of the reply. */
  moved: { category: Category; from: Label; to: Label; text: string; quote: string }[];
  /** New facts the reply added in categories that were already confirmed. */
  added: { category: Category; text: string; quote: string }[];
  /** Single-value fields (budget, deadline, type) the reply changed: the old value is replaced. */
  replaced: { category: Category; before: string; after: string; quote: string }[];
  /** Hedged answers in the reply that still need a firm answer. */
  stillUnclear: { category: Category; text: string; quote: string }[];
  /** Questions removed because they were answered. */
  answered: number;
}

export interface VagueFlag {
  id: string;
  term: string;
  span: Span;
  quote: string;
  category: Category;
  why: string;
  question: string;
}

export type Priority = "must" | "should" | "nice";

export interface ClientQuestion {
  id: string;
  priority: Priority;
  text: string;
  category: Category;
  reason?: string;
}

export interface Deliverable {
  id: string;
  text: string;
  status: "confirmed" | "tbc";
  quote?: string;
  done?: boolean;
}

export interface BriefField {
  key: Category;
  label: string;
  value: string;
  tbc: boolean;
  edited?: boolean;
}

export interface Analysis {
  request: string;
  items: ReviewItem[];
  flags: VagueFlag[];
  questions: ClientQuestion[];
  deliverables: Deliverable[];
  brief: BriefField[];
  title: string;
  engine: {
    rules: true;
    ai: "off" | "used" | "failed";
    aiModel?: string;
    aiAdded: number;
    aiDowngraded: number;
    aiRejected: number;
    ms: number;
  };
  createdAt: string;
  /** Client replies applied to this brief, oldest first. */
  replies?: ClientReply[];
  /** Snapshots: on analyse, on "Update brief", and on each applied reply. Capped at 20. */
  versions?: BriefVersion[];
  /** What the most recent reply changed. */
  lastChange?: ReplyChange;
}
