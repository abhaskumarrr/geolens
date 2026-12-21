export type Severity = 'P0' | 'P1' | 'P2' | 'info';
export type CategoryName = 'access' | 'content' | 'structure';
export interface Finding {
  id: string;
  severity: Severity;
  category: CategoryName;
  title: string;
  detail: string;
  fix: string;
  evidence: string[];
}
export type BotKind = 'search' | 'user' | 'training';
export interface BotVerdict {
  bot: string;
  kind: BotKind;
  status: 'allowed' | 'blocked' | 'unverified';
  line: number | null;
  rule: string | null;
}
export interface Points {
  earned: number;
  possible: number;
}
export interface AuditReport {
  score: number | null;
  categories: Record<CategoryName, Points>;
  findings: Finding[];
  bots: BotVerdict[];
  unverified: string[];
  warnings: string[];
  words: { raw: number | null; rendered: number };
}
