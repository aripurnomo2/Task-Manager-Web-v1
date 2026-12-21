import type { ExportCriteria } from "../../lib/export";

/** Criteria changed on the Export page, per person and team ("profileId:teamId"). In memory: a page reload starts fresh. */
export const savedCriteria = new Map<string, ExportCriteria>();
