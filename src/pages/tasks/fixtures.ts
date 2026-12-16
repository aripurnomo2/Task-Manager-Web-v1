import type { Owner, Task } from "../../lib/work";

export const task = (o: Partial<Task> & Pick<Task, "id">): Task => ({
  sprintId: "s1", track: "qa", ownerId: "m1", ticketId: "tk1", ticketCode: "BILL-2145", ticketTitle: "Invoice rounding",
  ticketUrl: null, projectId: "p1", projectName: "Billing", isOffDay: false, environment: "Dev", priority: "High",
  status: "To Do", startDate: "2026-12-01", endDate: "2026-12-04", estHours: 4, actualHours: null,
  links: [], notes: null, createdAt: "2026-12-01T09:00:00Z", ...o,
});

export const OWNERS = new Map<string, Owner>([
  ["m1", { memberId: "m1", name: "Dina Test", isYou: true, isMember: true, active: true }],
  ["m2", { memberId: "m2", name: "Eka Test", isYou: false, isMember: true, active: true }],
]);
