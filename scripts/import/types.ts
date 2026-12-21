// What the reader hands over: the cells as they are in the workbook, with no rule applied yet.

/** Dates arrive as "2026-12-01". A cell Excel marks as an error, or a date that cannot exist, is "#INVALID". */
export type Cell = string | number | null;

export type RawRow = {
  sheet: "Sprint_Backlog" | "Automation_backlog";
  row: number;
  sprint: string;
  /** Weekly automation sprint, from the column without a header. Empty in Sprint_Backlog. */
  weekly: string;
  member: string;
  ticket: string;
  project: string;
  environment: string;
  linkText: string;
  linkUrl: string;
  priority: string;
  status: string;
  start: Cell;
  end: Cell;
  est: Cell;
  actual: Cell;
  notes: string;
  notesUrl: string;
};

export type SummaryRow = { row: number; sprint: string; member: string; tasks: Cell; est: Cell; actual: Cell };
export type CapacityRow = { row: number; member: string; workingDays: Cell; hoursPerDay: Cell; leaveDays: Cell };

export type RawWorkbook = {
  rows: RawRow[];
  /** Rows that hold a sprint label and nothing else. */
  labelOnly: number;
  /** Columns with content that the import has no use for. */
  ignored: { sheet: string; column: string; cells: number }[];
  summary: SummaryRow[];
  capacity: CapacityRow[];
  /** The sprint the capacity sheet is set to. */
  capacitySprint: string;
};
