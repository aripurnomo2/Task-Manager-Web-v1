# QA Task Manager

A website that replaces the QA team's sprint spreadsheet: each member logs their work per sprint, the whole team sees progress, and capacity is computed from those logs. The database schema (`supabase/`) and its tests (`tests/db/`) exist, and the app (sign in, teams, sidebar, Settings, Team, Sprints, QA tasks, Automation, My work, the task form, the ticket page, Dashboard, Capacity and Export) is built; the rest is the plan (`docs/PRD.md`), the visual direction (`docs/DESIGN.md`) and a clickable static preview (`preview/`).

## Read first

| File | Read it for |
|---|---|
| `docs/PRD.md` | What to build. Users and access (section 4), data model (5), pages (6), formulas (7), spreadsheet migration (8), technical approach (9), access rules (10), open questions (12), decisions (13) |
| `docs/DESIGN.md` | Colours, type, layout, motion, and the reason behind each choice |
| `README.md` | Setup, running the app and the tests, and the shape of `preview/data.js` |

## Layout

| Path | What |
|---|---|
| `README.md` | Setup, how to run, and the shape of `preview/data.js` |
| `docs/PRD.md`, `docs/DESIGN.md` | Project documents: product requirements and visual direction |
| `preview/index.html`, `styles.css`, `app.js` | The preview: plain HTML, CSS and JavaScript, hash routing, state in `localStorage` |
| `preview/fonts/` | Self-hosted font and its licence |
| `preview/data.js` | Real team data loaded as `window.QA_DATA`. Local only, ignored by git |
| `index.html`, `vite.config.ts`, `tsconfig*.json`, `eslint.config.js` | App entry and tooling for the React app (Vite + TypeScript) |
| `src/` | The React app: `main.tsx`, `App.tsx`, `routes.tsx`, and the folders `lib/` (Supabase calls and helpers), `ui/` (shared components), `auth/` (session and route guard), `pages/` (one file per page, plus page dialogs next to their page; `pages/team/` holds the sections of the Team page; `TaskPage.tsx` is QA tasks and Automation, `MyWork.tsx` is My work, `Ticket.tsx` is the ticket page, `Export.tsx` is Export with its data hook in `pages/export/`, and `pages/tasks/` holds what they share: the task list, filter bar, task form, inline edits and page parts), `team/` (team shell and sidebar), `styles/` (tokens and base CSS ported from the preview). `test/setup.ts` is the Vitest setup; tests sit next to the code (`*.test.ts`, `*.test.tsx`) |
| `public/` | Static files served as-is: the self-hosted font in `public/fonts/` |
| `scripts/` | Small Node scripts, e.g. `env-local.mjs`. `scripts/import/` is the spreadsheet import: `read_workbook.py` reads the file and holds no rules, `cells.ts`, `sprints.ts` and `plan.ts` hold the rules (PRD section 8), `proof.ts` counts, `report.ts` and `sql.ts` write, `build.ts` is the command |
| `import-data/` | Config, report and SQL of the import. Real team data, local only, ignored by git |
| `supabase/` | Local Supabase config (`config.jsonc`) and migrations |
| `tests/db/` | Vitest tests that call the local Supabase API with real accounts |
| `tests/import/` | Vitest tests of the import rules, with an invented workbook made by `make_workbook.py` |
| `tests/e2e/`, `playwright.config.ts` | Playwright flows in a real browser against the local Supabase, and the screenshot sheets they save |

## Commands

Everything that touches the database needs Docker and a running local Supabase: `npm test`, `npm run test:db`, `npm run test:e2e` and `npm run dev`. `npm run test:app` and `npm run test:import` do not need it. `npm run test:e2e` also needs `npm run env:local` and Chromium (`npx playwright install chromium`).

- `npm install`
- `npm run db:start`: start local Supabase
- `npm run db:reset`: rebuild the local database from migrations
- `npm test`: run all Vitest projects (`db`, `import` and `app`)
- `npm run db:stop`
- `npm run env:local`: write `.env.local` (Supabase URL and anon key) from the running local stack
- `npm run dev`: serve the app on `http://127.0.0.1:5173`
- `npm run build`: typecheck, then build to `dist/`
- `npm run typecheck`: `tsc -b` with TypeScript 7 (`typescript7` package). The `typescript` package is aliased to TypeScript 6 only because typescript-eslint does not support 7 yet
- `npm run lint`: ESLint
- `npm run test:app`: component tests (Vitest project `app`, jsdom)
- `npm run test:db`: database tests (Vitest project `db`)
- `npm run test:import`: import tests (Vitest project `import`); needs Python 3 with `openpyxl`, no database
- `npm run import:build -- "<workbook.xlsx>"`: write the import report and SQL to `import-data/`; how to run them is in `README.md`
- `npm run test:e2e`: Playwright flows against the running local Supabase; screenshots (1440, 768 and 390 px, light and dark) land in `test-results/screens/`

## Limits

- **Real team data never leaves the machine.** `preview/data.js` and any `*.xlsx`, `*.xls` or `*.csv` (spreadsheets and exports from the app) hold real names, ticket titles and internal links, and the repository is public. Do not commit them, do not remove them from `.gitignore`, and do not copy their contents into documents, commit messages, issues, examples, test data or requests to outside services. Examples use invented values and `@example.com` addresses.
- `import-data/` holds the same kind of data, generated from the workbook. Never commit it, print its contents or paste them anywhere; show counts, sprint names and row numbers only.
- Check `git status` before every commit and confirm none of these files is staged.
- Secrets stay out of the repository. Supabase keys go in `.env` (ignored); `.env.example` lists names only.

## Working rules

- **`docs/PRD.md` is the source of truth for behaviour.** A change in behaviour updates the PRD in the same change, and the preview and the PRD must agree when the work is done. A decision made on the owner's behalf is recorded in section 13; a question only the owner can answer goes in section 12.
- **The preview stays dependency-free:** no build step, no framework, no package manager. Run `node --check preview/app.js` after editing it.
- When the shape of the data stored in `localStorage` changes, raise `STORE_KEY` in `preview/app.js` so old saved state is not loaded into new code.
- If `preview/data.js` is missing, ask the user for it. Do not rebuild it from names that appear in the PRD.
- **Verify UI by looking at it.** For the app, run `npm run test:e2e` (or `npm run dev` and a browser tool). The e2e run saves screenshots in `test-results/screens/`, six per state (1440, 768 and 390 px, light and dark); combine the six images of one state with `montage` into one sheet and read the sheet. For preview work, serve the preview (`README.md`). Either way, screenshot every changed page and every dialog and form, in their empty, filled and error states, at about 1440, 768 and 390 pixels wide, in light and dark themes, and read the screenshots. Checks through the DOM alone are not enough: a dialog was once reported as passing while its radio buttons were visibly stretched across the form. Check the browser console for errors from the app as well. If no browser tool is available, say that the UI was not checked visually instead of reporting it as verified.
- The app is React (Vite + TypeScript) on Supabase, with access control in RLS (PRD sections 9 and 10); its commands are listed under Commands. Every RLS policy needs a test. When a command is added or changed, update that list.

## Conventions

- Commits follow Conventional Commits: `type(scope): subject` (feat, fix, refactor, docs, test, chore), one logical change per commit. No force-push and no rewriting of pushed history.
- Markdown prose is not hard-wrapped: one paragraph or one list item per line.
- Documents and interface text do not use em dashes.

## Language

- Project documents (`docs/PRD.md`, `docs/DESIGN.md`, `README.md`) are written in Indonesian.
- Text shown in the interface is English.
- Code, identifiers, commit messages and this file are English.
