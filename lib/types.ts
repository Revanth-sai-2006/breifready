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
}
