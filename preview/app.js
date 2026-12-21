"use strict";

/*
  QA Task Manager preview. Plain JS, no build step.
  Data lives in localStorage so sign-in, teams and edits survive a reload. "Reset preview data" restores the spreadsheet import.
  Nothing saves on its own: inline edits are collected and saved together from the save bar; forms save with their own button.
*/
(function () {
  var STORE_KEY = "qa-preview-v9";
  var STATUSES = ["To Do", "In Progress", "Done", "Blocked", "Pending"];
  var PRIORITIES = ["High", "Medium", "Low"];
  var ENVS = ["Created", "Dev", "Prod"];
  var OFFDAY = "OffDay";
  // Imported rows with no ticket number, no work name and no link share one block.
  var NO_TICKET = "No ticket";
  function noTicket(e) { return e.ticket === NO_TICKET; }
  var TRACK_LABEL = { qa: "QA tasks", automation: "Automation" };
  var TRACK_ONE = { qa: "QA task", automation: "Automation" };
  var TRACK_NOUN = { qa: "QA tasks", automation: "automation tasks" };
  // Ticket prefix to project, for guessing the project while a ticket number is typed. The team's real project
  // names and prefixes come from data.js and are never written in this file.
  var PREFIX_PROJECT = seedPrefixes(window.QA_DATA);
  var STATUS_CLASS = { "Done": "done", "In Progress": "progress", "Blocked": "blocked", "To Do": "todo", "Pending": "pending" };
  var STATUS_ORDER = ["Done", "In Progress", "To Do", "Pending", "Blocked", "No status"];
  var GROUP_ORDER = ["Blocked", "In Progress", "To Do", "Pending", "Done", null];
  var SORTS = [
    { value: "newest", label: "Newest added" },
    { value: "oldest", label: "Oldest added" },
    { value: "start", label: "Start date, latest first" },
    { value: "priority", label: "Priority, high first" },
    { value: "status", label: "Status, blocked first" },
    { value: "owner", label: "Owner, A to Z" },
    { value: "ticket", label: "Ticket, A to Z" }
  ];
  var CSV_TASK_COLS = ["Sprint", "Type", "Ticket", "Title", "Project", "Owner", "Environment", "Status", "Priority", "Start date", "End date", "Estimate (h)", "Actual (h)", "Ticket link", "Other links", "Notes"];
  var CSV_CAP_COLS = ["Month", "Member", "Working days", "Hours per day", "Leave days", "Available (h)", "Estimate (h)", "Actual (h)", "Remaining (h)", "Utilization (%)"];
  var EMPTY_FILTERS = { q: "", owner: "", status: "", project: "", env: "", priority: "", from: "", to: "", mine: false, missing: false };

  var params = new URLSearchParams(location.search);
  var forcedState = params.get("state");
  var $ = function (id) { return document.getElementById(id); };
  var authEl = $("auth"), appEl = $("app"), view = $("view"), sidebar = $("sidebar"), scrim = $("scrim"), menuBtn = $("menu-toggle");
  var entryDialog = $("entry-dialog"), entryForm = $("entry-form"), sprintDialog = $("sprint-dialog"), sprintForm = $("sprint-form");
  var confirmDialog = $("confirm-dialog");

  var db = null;            // persisted: users, teams, session
  var ui = {                // not persisted
    sprintByTeam: {}, filters: clone(EMPTY_FILTERS), trackFilters: {}, sort: "newest", filtersOpen: false, mineTrack: "qa",
    pending: {},            // inline edits not saved yet: { entryId: { status, actual } }
    groupOpen: {},          // ticket blocks the user opened or closed by hand: { key: true/false }
    capDraft: null,         // capacity row being edited
    editingId: null, editingSprint: null, sprintTrack: "qa", workingDaysTouched: false,
    authMode: "signin",     // sign-in screen: "signin" or "signup"
    inviteCode: null,       // code from an invite link, kept until the invite is accepted or declined
    exp: null,              // export criteria, kept while moving between pages
    ticketFrom: null, cameFromApp: false, returnScroll: 0,
    lastHash: location.hash, skipGuard: false
  };

  // ---------- helpers ----------
  function clone(o) { return JSON.parse(JSON.stringify(o)); }
  function esc(v) {
    return String(v == null ? "" : v).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function hours(n) { return n == null || isNaN(n) ? "" : (Math.round(n * 10) / 10).toString(); }
  function hoursOrDash(n) { return hours(n) || "–"; }
  function pct(n) { return Math.round(n * 100) + "%"; }
  function sum(list, key) { return list.reduce(function (a, e) { return a + (Number(e[key]) || 0); }, 0); }
  function uniq(list) { return Array.from(new Set(list)); }
  function slug(s) { return s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "team"; }
  function initials(name) { return name.split(/\s+/).map(function (p) { return p[0]; }).join("").slice(0, 2).toUpperCase(); }
  function plural(n, one, many) { return n + " " + (n === 1 ? one : many); }
  function numOrNull(v) { return v === "" || v == null ? null : Number(v); }
  var MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  function parseISO(iso) { var p = iso.split("-"); return new Date(Date.UTC(+p[0], +p[1] - 1, +p[2])); }
  function toISO(d) { return d.toISOString().slice(0, 10); }
  function todayISO() { return toISO(new Date(Date.now() - new Date().getTimezoneOffset() * 60000)); }
  function fmtDate(iso, year) { if (!iso) return ""; var p = iso.split("-"); return +p[2] + " " + MONTHS[+p[1] - 1] + (year ? " " + p[0] : ""); }
  function weekdaysBetween(a, b) {
    if (!a || !b || b < a) return 0;
    var d = parseISO(a), end = parseISO(b), n = 0;
    while (d <= end) { var w = d.getUTCDay(); if (w !== 0 && w !== 6) n++; d.setUTCDate(d.getUTCDate() + 1); }
    return n;
  }
  function dateRange(e) {
    if (!e.start && !e.end) return '<span class="muted">No dates</span>';
    if (e.start && e.end && e.start === e.end) return esc(fmtDate(e.start));
    if (e.start && e.end) return esc(fmtDate(e.start)) + " – " + esc(fmtDate(e.end));
    return e.start ? "From " + esc(fmtDate(e.start)) : "Until " + esc(fmtDate(e.end));
  }
  function options(list, selected, emptyLabel) {
    var out = emptyLabel != null ? '<option value="">' + esc(emptyLabel) + "</option>" : "";
    return out + list.map(function (v) {
      var val = typeof v === "object" ? v.value : v, label = typeof v === "object" ? v.label : v;
      return '<option value="' + esc(val) + '"' + (val === selected ? " selected" : "") + ">" + esc(label) + "</option>";
    }).join("");
  }
  function toast(msg) {
    var t = $("toast");
    t.textContent = msg;
    t.classList.add("show");
    clearTimeout(toast.timer);
    toast.timer = setTimeout(function () { t.classList.remove("show"); }, 3400);
  }
  function stateBlock(kind, title, body, actionHtml) {
    return '<section class="state ' + kind + '"><h2>' + esc(title) + "</h2><p>" + esc(body) + "</p>" + (actionHtml || "") + "</section>";
  }
  function isEmail(s) { return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s); }
  function isUrl(s) { return /^https?:\/\/[^\s]+$/i.test(s); }
  function isOffDay(e) { return e.project === OFFDAY; }

  // Confirmation dialog with a button named after the action (replaces window.confirm).
  function ask(o) {
    return new Promise(function (resolve) {
      $("confirm-title").textContent = o.title;
      $("confirm-body").textContent = o.body || "";
      var ok = $("confirm-ok");
      ok.textContent = o.confirm;
      ok.className = "btn " + (o.danger ? "btn-danger-solid" : "btn-primary");
      $("confirm-cancel").textContent = o.cancel || "Cancel";
      confirmDialog.returnValue = "";
      confirmDialog.addEventListener("close", function onClose() {
        confirmDialog.removeEventListener("close", onClose);
        resolve(confirmDialog.returnValue === "ok");
      });
      confirmDialog.showModal();
      $("confirm-cancel").focus();
    });
  }

  // Links are shown by service name, never as a full URL.
  function linkLabel(url) {
    var u;
    try { u = new URL(url); } catch (e) { return "Link"; }
    var h = u.hostname.replace(/^www\./, ""), p = u.pathname;
    if (/(^|\.)notion\.(so|site|com)$/.test(h)) return "Notion";
    if (h === "docs.google.com") {
      if (p.indexOf("/spreadsheets") === 0) return "Google Sheets";
      if (p.indexOf("/document") === 0) return "Google Docs";
      if (p.indexOf("/presentation") === 0) return "Google Slides";
      if (p.indexOf("/forms") === 0) return "Google Forms";
      return "Google Docs";
    }
    if (h === "drive.google.com") return "Google Drive";
    if (h === "github.com") return "GitHub";
    if (/(^|\.)gitlab\.com$/.test(h)) return "GitLab";
    if (/(^|\.)slack\.com$/.test(h)) return "Slack";
    if (/(^|\.)figma\.com$/.test(h)) return "Figma";
    if (/(^|\.)atlassian\.net$/.test(h)) return "Jira";
    if (/(^|\.)loom\.com$/.test(h)) return "Loom";
    return h;
  }
  function chip(url) {
    return '<a class="link-chip" href="' + esc(url) + '" target="_blank" rel="noopener noreferrer">' + esc(linkLabel(url)) +
      '<span class="vh"> (opens in a new tab)</span></a>';
  }
  // Stops before a closing bracket, and never ends on sentence punctuation, as in the app.
  var URL_RE = /https?:\/\/[^\s<>"')]*[^\s<>"').,;:!?]/g;
  function notesHtml(text) {
    if (!text) return "";
    var out = "", last = 0, m;
    URL_RE.lastIndex = 0;
    while ((m = URL_RE.exec(text))) { out += esc(text.slice(last, m.index)) + chip(m[0]); last = m.index + m[0].length; }
    return out + esc(text.slice(last));
  }
  // Ticket link and Other links only; links inside notes stay inside the notes.
  function linksOf(e) { return uniq([e.url].concat(e.links || []).filter(Boolean)); }

  // ---------- store ----------
  function save() { try { localStorage.setItem(STORE_KEY, JSON.stringify(db)); } catch (e) {} }
  // data.js may list the projects per type of work. Without that list, the projects used by the entries are taken.
  function seedProjects(src, track) {
    var list = (src.projects && src.projects[track]) || src.entries.filter(function (e) { return e.track === track; }).map(function (e) { return e.project; }).filter(Boolean);
    return uniq(list.filter(function (p) { return p !== OFFDAY; }).concat(OFFDAY));
  }
  // data.js may map ticket prefixes to projects. Without that map, each prefix gets the project its entries use most.
  function seedPrefixes(src) {
    if (!src) return {};
    if (src.prefixes) return src.prefixes;
    var count = {}, out = {};
    src.entries.forEach(function (e) {
      var m = /^([A-Za-z]+)-\d/.exec(e.ticket || "");
      if (!m || !e.project || e.project === OFFDAY) return;
      var k = m[1].toUpperCase(), c = count[k] || (count[k] = {});
      c[e.project] = (c[e.project] || 0) + 1;
      if (!out[k] || c[e.project] > c[out[k]]) out[k] = e.project;
    });
    return out;
  }
  function seed() {
    var src = window.QA_DATA;
    var names = uniq(src.entries.map(function (e) { return e.owner; }).concat(src.capacity.map(function (c) { return c.member; }))).filter(Boolean).sort();
    var users = names.map(function (n) { return { id: slug(n), name: n, email: null }; });
    var id = 1;
    var team = {
      id: "portament", name: "Portament",
      // Preview assumption: the first person by name stands in for the QA admin. The real QA admin is set at import.
      // Access is two independent switches: Admin manages the team, Member logs own work. A person can have both.
      members: users.map(function (u, i) { return { userId: u.id, admin: i === 0, member: true }; }),
      invites: [],
      projects: { qa: seedProjects(src, "qa"), automation: seedProjects(src, "automation") },
      // Each type of work has its own sprints and sprint length. QA tasks run per month; automation moves to weekly
      // sprints after the split, so its imported sprints stay monthly and only new ones default to a week.
      cadence: { qa: { n: 1, unit: "months" }, automation: { n: 1, unit: "weeks" } },
      sprints: src.sprints.map(function (s) {
        return { track: "qa", name: s.name, start: s.start, end: s.end, workingDays: s.workingDays, active: s.status === "active", closed: s.status === "closed" };
      }).concat(seedAutomationSprints(src)),
      entries: src.entries.map(function (e) {
        var x = Object.assign({}, e); x.id = id++; x.owner = slug(e.owner); x.links = [];
        // Some spreadsheet rows hold a title in the link column; move it to the title.
        if (x.url && !isUrl(x.url)) { if (!x.title && x.url.trim() !== "-") x.title = x.url.trim(); x.url = null; }
        // A cell with several ticket numbers stays one task on the first ticket. The other numbers go to the
        // start of the notes, so task counts and hours match the spreadsheet and search still finds them.
        var codes = String(x.ticket || "").split(/\n+/).map(function (c) { return c.trim(); }).filter(Boolean);
        if (codes.length > 1) { x.ticket = codes[0]; x.notes = "Also covers " + codes.slice(1).join(", ") + "." + (x.notes ? " " + x.notes : ""); }
        // A cell with only "-" or blanks has no ticket. The row is still imported, because its hours count.
        if (x.project !== OFFDAY && /^[-\s]*$/.test(x.ticket || "")) { x.ticket = NO_TICKET; x.noId = true; }
        return x;
      }),
      // Capacity is a monthly allowance shared by QA tasks and automation; the spreadsheet's Sprint7 is December.
      capacity: src.capacity.map(function (c) { var sp = src.sprints.filter(function (x) { return x.name === c.sprint; })[0]; return { month: sp.start.slice(0, 7), member: slug(c.member), workingDays: c.workingDays, hoursPerDay: c.hoursPerDay, leaveDays: c.leaveDays }; })
    };
    team.nextId = id;
    return { users: users, teams: [team], session: { userId: null, teamId: null } };
  }
  // Until the split, automation ran in the same sprints as QA tasks. Each imported automation sprint keeps the
  // spreadsheet name and dates, so the totals per sprint stay the same.
  function seedAutomationSprints(src) {
    var used = uniq(src.entries.filter(function (e) { return e.track === "automation"; }).map(function (e) { return e.sprint; }));
    return src.sprints.filter(function (s) { return used.indexOf(s.name) >= 0; }).map(function (s) {
      return { track: "automation", name: s.name, start: s.start, end: s.end, workingDays: s.workingDays, active: s.status === "active", closed: s.status === "closed" };
    });
  }
  function load() {
    var raw = null;
    try { raw = localStorage.getItem(STORE_KEY); } catch (e) {}
    if (raw) { try { return JSON.parse(raw); } catch (e) {} }
    return seed();
  }

  // ---------- session accessors ----------
  function me() { return db.users.filter(function (u) { return u.id === db.session.userId; })[0] || null; }
  function team() { return db.teams.filter(function (t) { return t.id === db.session.teamId; })[0] || null; }
  function userName(id) { var u = db.users.filter(function (x) { return x.id === id; })[0]; return u ? u.name : id; }
  function roleIn(t, userId) { return t.members.filter(function (x) { return x.userId === userId; })[0] || null; }
  function myAccess() { var t = team(); return t ? roleIn(t, db.session.userId) : null; }
  function isAdmin() { var m = myAccess(); return !!(m && m.admin); }
  function isWorker() { var m = myAccess(); return !!(m && m.member); }
  function accessText(a) { return a.admin && a.member ? "Admin and member" : a.admin ? "Admin" : "Member"; }
  function accessWords(a) { return a.admin && a.member ? "an admin and member" : a.admin ? "an admin" : "a member"; }
  function teamsOf(userId) { return db.teams.filter(function (t) { return roleIn(t, userId); }); }
  // Emails are not verified (no email is ever sent), so an email match alone must not open a team.
  // An invite is only shown and accepted with the code from its invite link.
  var CODE_CHARS = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
  function newCode() {
    var a = new Uint8Array(12); crypto.getRandomValues(a);
    return Array.from(a, function (b) { return CODE_CHARS[b % CODE_CHARS.length]; }).join("").replace(/(.{4})(?=.)/g, "$1-");
  }
  // Accepts a bare code or a pasted invite link.
  function cleanCode(text) { var m = String(text || "").match(/join\/([^\s?#]+)\s*$/); return (m ? m[1] : String(text || "")).toUpperCase().replace(/[^A-Z0-9]/g, ""); }
  function inviteByCode(code) {
    var c = cleanCode(code), found = null;
    if (c) db.teams.forEach(function (t) { t.invites.forEach(function (i) { if (cleanCode(i.code) === c) found = { team: t, invite: i }; }); });
    return found;
  }
  function inviteLink(i) { return location.href.split("#")[0] + "#/join/" + i.code; }
  function invitesFor(user) { var x = user ? inviteByCode(ui.inviteCode) : null; return x ? [x] : []; }
  function inviteFits(user, i) { return !!(user && user.email && user.email.toLowerCase() === i.email.toLowerCase()); }
  // Sprints belong to a type of work. Capacity is per month: a sprint's tasks count toward the month
  // that holds most of its working days.
  var MAIN = "qa";
  // Sprint length is any number of working days, weeks (Monday to Friday) or months.
  var LENGTH_UNITS = { days: { one: "working day", many: "working days", max: 60 }, weeks: { one: "week", many: "weeks", max: 26 }, months: { one: "month", many: "months", max: 12 } };
  var OLD_CADENCE = { weekly: { n: 1, unit: "weeks" }, biweekly: { n: 2, unit: "weeks" }, monthly: { n: 1, unit: "months" } };
  function lengthText(c) { var u = LENGTH_UNITS[c.unit]; return c.n + " " + (c.n === 1 ? u.one : u.many); }
  function unitOptions(n, unit) {
    return Object.keys(LENGTH_UNITS).map(function (k) { var u = LENGTH_UNITS[k]; return '<option value="' + k + '"' + (k === unit ? " selected" : "") + ">" + (n === 1 ? u.one : u.many) + "</option>"; }).join("");
  }
  function sprintTrack(s) { return s.track || MAIN; }
  function sprints(track) { var k = track || MAIN; return team().sprints.filter(function (s) { return sprintTrack(s) === k; }); }
  function sprintByName(n, track) { return sprints(track).filter(function (s) { return s.name === n; })[0]; }
  function cadenceOf(track) {
    var c = (team().cadence || {})[track] || (track === "automation" ? "weekly" : "monthly");
    return typeof c === "string" ? OLD_CADENCE[c] : c;
  }
  function currentSprintName(track) {
    var t = team(), k = track || MAIN, key = t.id + "|" + k, n = ui.sprintByTeam[key];
    if (n && sprintByName(n, k)) return n;
    var list = sprints(k), act = list.filter(function (s) { return s.active; })[0] || list[list.length - 1];
    ui.sprintByTeam[key] = act ? act.name : null;
    return ui.sprintByTeam[key];
  }
  function setCurrentSprint(track, name) { ui.sprintByTeam[team().id + "|" + (track || MAIN)] = name; }
  function current(track) { var n = currentSprintName(track); return n ? sprintByName(n, track) : null; }
  function isClosed(name, track) { var s = sprintByName(name, track); return !!(s && s.closed); }
  // Tasks in the selected sprint of one type of work.
  function inSprint(track) {
    var k = track || MAIN, n = currentSprintName(k);
    return team().entries.filter(function (e) { return e.track === k && e.sprint === n; });
  }
  var MONTH_NAMES = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
  function monthLabel(m) { return MONTH_NAMES[+m.slice(5, 7) - 1] + " " + m.slice(0, 4); }
  // The month a sprint counts toward: the one holding most of its working days; on a tie, the later one.
  function monthOf(s) {
    var counts = {}, d = parseISO(s.start), end = parseISO(s.end), best = s.start.slice(0, 7), most = 0;
    for (; d <= end; d.setUTCDate(d.getUTCDate() + 1)) { var w = d.getUTCDay(); if (w !== 0 && w !== 6) { var k = toISO(d).slice(0, 7); counts[k] = (counts[k] || 0) + 1; } }
    Object.keys(counts).sort().forEach(function (k) { if (counts[k] >= most) { most = counts[k]; best = k; } });
    return best;
  }
  function sprintsInMonth(m, track) { return sprints(track).filter(function (s) { return monthOf(s) === m; }); }
  function inMonth(m) {
    var keys = {};
    team().sprints.forEach(function (s) { if (monthOf(s) === m) keys[sprintTrack(s) + "|" + s.name] = 1; });
    return team().entries.filter(function (e) { return keys[e.track + "|" + e.sprint]; });
  }
  // Months that have a sprint, plus this month, newest first.
  function capMonths() { return uniq(team().sprints.map(monthOf).concat([todayISO().slice(0, 7)])).sort().reverse(); }
  function currentMonth() { if (!ui.capMonth || capMonths().indexOf(ui.capMonth) < 0) ui.capMonth = todayISO().slice(0, 7); return ui.capMonth; }
  function monthClosed(m) { var ss = team().sprints.filter(function (s) { return monthOf(s) === m; }); return ss.length > 0 && ss.every(function (s) { return s.closed; }); }
  function weekdaysInMonth(m) { var last = new Date(Date.UTC(+m.slice(0, 4), +m.slice(5, 7), 0)); return weekdaysBetween(m + "-01", toISO(last)); }
  function monthPicker() {
    return '<label class="sprint-field"><span class="vh">Month</span><select class="month-select" id="month-select">' + options(capMonths().map(function (m) { return { value: m, label: monthLabel(m) }; }), currentMonth()) + "</select></label>";
  }
  function sprintLabel(x) { return x.name + " (" + fmtDate(x.start) + " to " + fmtDate(x.end) + ")"; }
  function sprintPicker(track) {
    var list = sprints(track); if (!list.length) return "";
    var opts = list.slice().sort(function (a, b) { return b.start.localeCompare(a.start); }).map(function (x) { return { value: x.name, label: sprintLabel(x) }; });
    return '<label class="sprint-field"><span class="vh">' + (track === "automation" ? "Automation sprint" : "Sprint") + '</span><select class="sprint-select" id="sprint-select-' + track + '" data-track="' + track + '">' + options(opts, currentSprintName(track)) + "</select></label>";
  }
  function work(list) { return list.filter(function (e) { return !isOffDay(e); }); }
  function entryById(id) { return team().entries.filter(function (x) { return x.id === +id; })[0]; }
  function capacityRows(m) { return team().capacity.filter(function (c) { return c.month === m; }); }
  function members() { return team().members.map(function (m) { return m.userId; }); }
  // People whose work can be listed: anyone with Member access, plus anyone who already has tasks or capacity.
  function people() {
    var t = team();
    var ids = t.members.filter(function (m) { return m.member; }).map(function (m) { return m.userId; })
      .concat(t.entries.map(function (e) { return e.owner; }), t.capacity.map(function (c) { return c.member; }));
    return uniq(ids).sort(function (a, b) { return userName(a).localeCompare(userName(b)); });
  }
  function canEdit(e) { return e.owner === db.session.userId && !isClosed(e.sprint, e.track) && isWorker(); }
  function available(c) { return Math.max(0, ((Number(c.workingDays) || 0) - (Number(c.leaveDays) || 0)) * (Number(c.hoursPerDay) || 0)); }
  // The tone follows the rounded percent pct() prints, so "100%" is never red and "70%" never yellow.
  function utilStatus(u) {
    var shown = Math.round(u * 100);
    if (shown > 100) return { label: "Overloaded", cls: "blocked" };
    if (shown >= 70) return { label: "Optimal", cls: "done" };
    return { label: "Underutilized", cls: "progress" };
  }
  // The percentage itself carries the state through its color; the word stays for screen readers only.
  function utilHtml(u) {
    var st = utilStatus(u);
    return '<b class="util util-' + st.cls + '">' + pct(u) + '<span class="vh"> (' + st.label.toLowerCase() + ")</span></b>";
  }
  function sprintStatus(s) {
    if (s.closed) return "Closed";
    if (s.active) return "Active";
    if (s.start && s.start > todayISO()) return "Upcoming";
    return "Open";
  }

  // ---------- unsaved changes ----------
  function isChanged(e) {
    var p = ui.pending[e.id];
    if (!p) return false;
    return (p.status != null && p.status !== e.status) || (p.actual !== undefined && numOrNull(p.actual) !== (e.actual == null ? null : e.actual));
  }
  function pendingCount() {
    if (!team()) return 0;
    return Object.keys(ui.pending).filter(function (id) { var e = entryById(id); return e && isChanged(e); }).length;
  }
  function dirty() { return pendingCount() > 0 || !!ui.capDraft; }
  function clearDrafts() { ui.pending = {}; ui.capDraft = null; }
  function unsavedText() {
    var n = pendingCount();
    return n ? "You have " + plural(n, "unsaved change", "unsaved changes") + ". They will be lost." : "Your capacity changes are not saved yet. They will be lost.";
  }
  function guardThen(action) {
    if (!dirty()) { action(); return; }
    ask({ title: "Discard unsaved changes?", body: unsavedText(), confirm: "Discard changes", danger: true }).then(function (ok) {
      if (ok) { clearDrafts(); action(); }
    });
  }

  // ---------- small renderers ----------
  function statusLabel(s) { return '<span class="status status-' + (STATUS_CLASS[s] || "none") + '">' + esc(s || "No status") + "</span>"; }
  function envCell(env) {
    var idx = ENVS.indexOf(env);
    if (idx < 0) return '<span class="muted">No environment</span>';
    var segs = ENVS.map(function (_, i) { return "<i" + (i <= idx ? ' class="on"' : "") + "></i>"; }).join("");
    return '<span class="env"><span class="env-track" aria-hidden="true">' + segs + "</span>" + esc(env) + "</span>";
  }
  function ticketLink(e) {
    if (isOffDay(e)) return '<span class="code">Off day</span>';
    var href = "#/ticket/" + encodeURIComponent(e.ticket), multi = e.ticket.indexOf("\n") >= 0 ? " code-multi" : "";
    if (noTicket(e)) return '<a class="ticket-name" href="' + href + '">' + NO_TICKET + "</a>";
    if (e.noId) return '<a class="ticket-name" href="' + href + '">' + esc(e.ticket) + '</a> <span class="tag tag-line">No ticket ID</span>';
    return '<a class="code' + multi + '" href="' + href + '">' + esc(e.ticket) + "</a>";
  }
  function entryLabel(e) { return isOffDay(e) ? "Off day" + (e.start ? " " + fmtDate(e.start) : "") : noTicket(e) ? "task without a ticket" : e.ticket + " " + (e.env || ""); }
  function trackTag(t) { return '<span class="tag tag-line">' + esc(TRACK_ONE[t]) + "</span>"; }
  function youTag(id) { return id === db.session.userId ? ' <span class="tag tag-own">You</span>' : ""; }
  function closedBanner(track) {
    var s = current(track);
    if (!s || !s.closed) return "";
    return '<div class="banner" role="note"><span><b>' + esc(s.name) + " is closed.</b> Tasks and capacity are read only.</span>" +
      (isAdmin() ? '<a href="#/sprints">Manage sprints</a>' : "") + "</div>";
  }
  function addButton(track) {
    var s = current(track);
    if (!s || s.closed || !isWorker()) return "";
    return '<button type="button" class="btn btn-primary" data-action="new-entry" data-track="' + track + '">Add new task</button>';
  }
  function workBar(left, right, track) {
    if (track) return '<div class="work-bar"><div class="work-scope">' + left + '</div><div class="work-actions" id="bar-actions" data-track="' + track + '">' + right + '</div></div><p class="form-error" id="pending-error" role="alert"></p>';
    return '<div class="work-bar"><div class="work-scope">' + left + "</div>" + (right ? '<div class="work-actions">' + right + "</div>" : "") + "</div>";
  }
  function noSprintBlock(track) {
    var k = track || MAIN, what = k === "automation" ? "automation sprint" : "sprint";
    return stateBlock("", "This team has no " + what + " yet",
      isAdmin() ? "Create the first " + what + ", then everyone can add tasks to it." : "Ask a team admin to create the first " + what + ".",
      isAdmin() ? '<button type="button" class="btn btn-primary" data-action="new-sprint" data-track="' + k + '">Create ' + what + "</button>" : "");
  }

  // ---------- task list: one block per ticket, one row per person and environment ----------
  function listHead(opts) {
    return '<div class="list-head" aria-hidden="true">' + (opts.owner ? '<span class="c-owner">Owner</span>' : "") +
      "<span>Environment</span><span>Status</span><span>Priority</span><span>Dates</span><span class=\"c-hours\">Est / actual (h)</span><span></span></div>";
  }
  function groupByTicket(list) {
    var map = {}, order = [];
    list.forEach(function (e) {
      var k = isOffDay(e) ? "__offday" : e.ticket;
      if (!map[k]) { map[k] = []; order.push(k); }
      map[k].push(e);
    });
    return order.map(function (k) { return map[k]; });
  }
  function rowHtml(e, opts) {
    var p = ui.pending[e.id] || {}, editable = opts.inline && canEdit(e), label = esc(entryLabel(e));
    var status = p.status != null ? p.status : e.status;
    var actualVal = p.actual !== undefined ? p.actual : (e.actual == null ? "" : e.actual);
    var statusCell = editable
      ? '<label class="cell-label" for="st-' + e.id + '">Status<span class="vh"> of ' + label + '</span></label><select id="st-' + e.id + '" data-inline="status" data-id="' + e.id + '">' + options(STATUSES, status, status ? null : "No status") + "</select>"
      : statusLabel(e.status);
    var hoursCell;
    if (editable && !isOffDay(e)) {
      hoursCell = '<span class="cell-label">Est</span>' + hoursOrDash(e.est) + ' <span aria-hidden="true">/</span> ' +
        '<label class="cell-label" for="ac-' + e.id + '">Actual<span class="vh"> hours for ' + label + '</span></label>' +
        '<input class="actual-input" id="ac-' + e.id + '" type="number" min="0" step="0.5" inputmode="decimal" data-inline="actual" data-id="' + e.id + '" value="' + esc(actualVal) + '">';
    } else {
      hoursCell = '<span class="cell-label">Est / actual (h)</span>' + hoursOrDash(e.est) + " / " + hoursOrDash(e.actual);
    }
    var act = actHtml(e, opts.readOnly);
    return '<li data-id="' + e.id + '" class="' + (isChanged(e) ? "is-changed" : "") + '"><div class="row">' +
      (opts.owner ? '<span class="c-owner">' + esc(userName(e.owner)) + youTag(e.owner) + "</span>" : "") +
      '<span class="c-env">' + (isOffDay(e) ? '<span class="muted">Day off</span>' : envCell(e.env)) + "</span>" +
      '<span class="c-status">' + statusCell + "</span>" +
      '<span class="c-prio"><span class="cell-label">Priority </span>' + esc(e.priority || "–") + "</span>" +
      '<span class="c-dates">' + dateRange(e) + "</span>" +
      '<span class="c-hours">' + hoursCell + "</span>" +
      '<span class="c-act">' + act + "</span></div>" +
      (e.notes ? '<p class="notes row-notes">' + notesHtml(e.notes) + "</p>" : "") + "</li>";
  }
  // A changed row is saved or undone right where it was changed; otherwise the row offers Edit.
  function actHtml(e, readOnly) {
    var label = esc(entryLabel(e));
    if (readOnly || !canEdit(e)) return e.owner === db.session.userId ? "" : '<span class="vh">Read only, owned by ' + esc(userName(e.owner)) + "</span>";
    if (isChanged(e)) return '<button type="button" class="btn btn-small btn-blue" data-action="save-row" data-id="' + e.id + '">Save<span class="vh"> ' + label + "</span></button>" +
      '<button type="button" class="btn btn-small btn-quiet" data-action="undo-row" data-id="' + e.id + '">Undo<span class="vh"> changes to ' + label + "</span></button>";
    return '<button type="button" class="btn btn-small" data-action="edit-entry" data-id="' + e.id + '" aria-label="Edit ' + label + '">Edit</button>';
  }
  function groupHtml(entries, opts) {
    var first = entries[0], titled = entries.filter(function (e) { return e.title; })[0];
    var projects = uniq(entries.map(function (e) { return e.project; }).filter(Boolean));
    var links = uniq([].concat.apply([], entries.map(linksOf)));
    var title = isOffDay(first) ? '<span class="muted">Days off, 0 hours</span>' : noTicket(first) ? '<span class="muted">Imported without a ticket</span>' : titled ? '<span class="title">' + esc(titled.title) + "</span>" : '<span class="title muted">No title</span>';
    // Blocks where every task is Done start closed; anything still open, or with unsaved edits, starts open.
    var key = (opts.ctx || "") + "|" + (isOffDay(first) ? "__offday" : first.ticket);
    var hasPending = entries.some(isChanged);
    var pref = listPref();
    var open = ui.groupOpen[key] != null ? ui.groupOpen[key] : hasPending || (pref === "all" ? true : pref === "none" ? false : entries.some(function (e) { return e.status !== "Done"; }));
    var rowsId = "rows-" + (++groupHtml.seq);
    // Closed blocks keep one short line per task in the same columns as the header: owner, environment, status.
    var summary = '<div class="tg-summary">' + entries.map(function (e) {
      var p = ui.pending[e.id] || {};
      return '<div class="tg-mini">' + (opts.owner ? '<span class="c-owner">' + esc(userName(e.owner)) + "</span>" : "") +
        "<span>" + (isOffDay(e) ? '<span class="muted">Day off</span>' : envCell(e.env)) + "</span><span>" + statusLabel(p.status != null ? p.status : e.status) + "</span></div>";
    }).join("") + "</div>";
    var what = (isOffDay(first) ? "off day" : first.ticket);
    return '<article class="tgroup' + (open ? "" : " is-collapsed") + '" data-key="' + esc(key) + '"><div class="tg-head">' +
      '<div class="tg-title"><button type="button" class="tg-toggle" data-action="toggle-group" aria-expanded="' + open + '" aria-controls="' + rowsId + '"><span class="vh">Tasks for ' + esc(what) + "</span></button>" + ticketLink(first) + title + "</div>" +
      '<div class="tg-side">' + (isOffDay(first) ? "" : projects.length ? "<span>" + esc(projects.join(", ")) + "</span>" : '<span class="muted">No project</span>') +
      (links.length ? '<span class="links">' + links.map(chip).join("") + "</span>" : "") + "</div>" + summary + "</div>" +
      '<ul class="rows" id="' + rowsId + '"' + (open ? "" : " hidden") + ">" + entries.map(function (e) { return rowHtml(e, opts); }).join("") + "</ul></article>";
  }
  groupHtml.seq = 0;
  function setGroup(article, open) {
    ui.groupOpen[article.dataset.key] = open;
    article.classList.toggle("is-collapsed", !open);
    article.querySelector(".tg-toggle").setAttribute("aria-expanded", String(open));
    article.querySelector(".rows").hidden = !open;
  }
  function groupTools() {
    return '<span class="group-tools"><button type="button" class="btn btn-quiet btn-small" data-action="expand-all">Expand all</button><button type="button" class="btn btn-quiet btn-small" data-action="collapse-all">Collapse all</button></span>';
  }
  function taskList(list, opts) {
    return '<div class="task-list' + (opts.owner ? "" : " no-owner") + '">' + (opts.head === false ? "" : listHead(opts)) +
      groupByTicket(list).map(function (g) { return groupHtml(g, opts); }).join("") + "</div>";
  }
  // One column header for a page of sections (weeks, statuses); the sections inside add none of their own.
  function sectionedList(opts, inner) {
    return '<div class="task-list' + (opts.owner ? "" : " no-owner") + '">' + listHead(opts) + inner + "</div>";
  }
  // With two or more changed rows the bar above the list offers Save all; otherwise its main action stays.
  function barActionsHtml(track) {
    var n = pendingCount();
    if (n < 2) return addButton(track);
    return '<span class="pending-note" role="status">' + plural(n, "unsaved change", "unsaved changes") + "</span>" +
      '<button type="button" class="btn btn-quiet" data-action="discard-pending">Discard all</button>' +
      '<button type="button" class="btn btn-primary" data-action="save-pending">Save all</button>';
  }
  function updateSavebar() {
    var b = $("bar-actions"), err = $("pending-error");
    if (b) b.innerHTML = barActionsHtml(b.dataset.track);
    if (err && !view.querySelector('[data-inline][aria-invalid="true"]')) err.textContent = "";
  }

  // ---------- auth screens ----------
  function wordmarkHtml(mark, name) {
    return '<p class="wordmark"><span class="wordmark-mark">' + esc(mark) + "</span><span>" + esc(name) + "</span></p>";
  }
  var GONE_NOTE = '<p class="auth-note" role="status">This invite link was already used or cancelled. Ask the team admin for a new one.</p>';
  function renderLogin() {
    var signup = ui.authMode === "signup", x = inviteByCode(ui.inviteCode);
    var invited = [];
    db.teams.forEach(function (t) { t.invites.forEach(function (i) { if (!db.users.some(function (u) { return u.email && u.email.toLowerCase() === i.email.toLowerCase(); })) invited.push(i); }); });
    var notice = ui.inviteGone ? GONE_NOTE : x ? '<p class="auth-note" role="status">You are invited to join <b>' + esc(x.team.name) + "</b>. " + (signup ? "Create an account" : "Sign in or create an account") + " with <b>" + esc(x.invite.email) + "</b> to accept.</p>" : "";
    var pw = '<label class="field"><span>Password</span><input name="password" type="password" autocomplete="' + (signup ? "new-password" : "current-password") + '"' + (signup ? ' aria-describedby="pw-hint"' : "") + "></label>" +
      (signup ? '<p class="hint" id="pw-hint">At least 8 characters.</p>' : "") +
      '<button type="button" class="link-btn pw-toggle" data-action="toggle-password" aria-pressed="false">Show password</button>';
    var form = signup
      ? '<form id="signup-form" class="auth-panel" novalidate><label class="field"><span>Name</span><input name="name" autocomplete="name" value="' + esc(x ? x.invite.name : "") + '"></label>' +
        '<label class="field"><span>Work email</span><input name="email" type="email" autocomplete="username" value="' + esc(x ? x.invite.email : "") + '"></label>' + pw +
        '<p class="form-error" id="auth-error" role="alert"></p><button type="submit" class="btn btn-primary btn-block">Create account</button></form>'
      : '<form id="email-form" class="auth-panel" novalidate><label class="field"><span>Work email</span><input name="email" type="email" autocomplete="username"></label>' + pw +
        '<p class="form-error" id="auth-error" role="alert"></p><button type="submit" class="btn btn-primary btn-block">Sign in</button>' +
        '<p class="hint">Forgot your password? Ask the person who runs this site to reset it. Reset by email is not available yet.</p></form>';
    var previewAccounts = signup ? "" : '<section class="auth-panel" aria-labelledby="preview-accounts"><h2 id="preview-accounts">Preview accounts</h2>' +
      '<p class="hint">Preview only: sign in as someone from the spreadsheet. Passwords are not checked or saved here, so any password of 8 or more characters works.</p><div class="people">' +
      db.users.map(function (u) {
        var ts = teamsOf(u.id).map(function (t) { return t.name; }).join(", ");
        return '<button type="button" class="person" data-action="sign-in-as" data-user="' + esc(u.id) + '"><span class="avatar" aria-hidden="true">' + esc(initials(u.name)) + "</span><span>" + esc(u.name) + "<small>" + esc(ts || "Not in a team yet") + "</small></span></button>";
      }).join("") +
      invited.map(function (i) {
        return '<button type="button" class="person" data-action="sign-in-invited" data-email="' + esc(i.email) + '" data-name="' + esc(i.name) + '" data-code="' + esc(i.code) + '"><span class="avatar" aria-hidden="true">' + esc(initials(i.name)) + "</span><span>" + esc(i.name) + "<small>Invited, " + esc(i.email) + "</small></span></button>";
      }).join("") + "</div></section>";
    return '<div class="auth-box">' + wordmarkHtml("QA", "Task Manager") +
      "<h1>" + (signup ? "Create an account" : "Sign in") + "</h1><p>" + (signup ? "You need a name, your work email and a password. No email is sent." : "Use your work email and password.") + "</p>" +
      notice + form + previewAccounts +
      '<div class="auth-foot"><span>' + (signup ? 'Already have an account? <button type="button" class="link-btn" data-action="auth-mode" data-mode="signin">Sign in</button>'
        : 'No account yet? <button type="button" class="link-btn" data-action="auth-mode" data-mode="signup">Create an account</button>') + "</span>" +
      '<button type="button" class="link-btn" data-action="toggle-theme">Switch theme</button></div></div>';
  }

  function renderTeams() {
    var u = me();
    var mine = teamsOf(u.id), inv = invitesFor(u);
    var list = mine.length
      ? '<div class="team-list">' + mine.map(function (t) {
          var role = roleIn(t, u.id);
          return '<div class="team-row"><span><b>' + esc(t.name) + "</b><small>" + plural(t.members.length, "person", "people") + ", you are " + accessWords(role) + '</small></span><button type="button" class="btn btn-blue btn-small" data-action="open-team" data-team="' + esc(t.id) + '">Open</button></div>';
        }).join("") + "</div>"
      : '<p class="muted">' + (inv.length ? "You are not in a team yet. Join a team that invited you, or create your own."
        : "You are not in a team yet. Paste an invite link below, or create your own team.") + "</p>";
    var invHtml = inv.length
      ? '<h2>Invitations</h2><div class="team-list">' + inv.map(function (x) {
          var fits = inviteFits(u, x.invite);
          return '<div class="team-row"><span><b>' + esc(x.team.name) + "</b><small>Invited as " + esc(accessText(x.invite).toLowerCase()) + (fits ? "" : ". This invite is for " + esc(x.invite.email) + ". Sign out and use that email to join.") + "</small></span>" +
            (fits ? '<span class="row-actions"><button type="button" class="btn btn-small" data-action="decline-invite" data-team="' + esc(x.team.id) + '">Decline</button><button type="button" class="btn btn-blue btn-small" data-action="accept-invite" data-team="' + esc(x.team.id) + '">Join team</button></span>' : "") + "</div>";
        }).join("") + "</div>"
      : "";
    return '<div class="auth-box wide">' + wordmarkHtml("QA", "Task Manager") +
      "<h1>Choose a team</h1><p>Signed in as " + esc(u.name) + ". Each team only sees its own data.</p>" + (ui.inviteGone ? GONE_NOTE : "") +
      '<div class="auth-panel"><h2>Your teams</h2>' + list + invHtml + "</div>" +
      '<form id="join-form" class="auth-panel" novalidate><h2>Join a team</h2>' +
      '<label class="field"><span>Invite link or code</span><input name="code" autocomplete="off" aria-describedby="join-hint"></label>' +
      '<p class="hint" id="join-hint">A team admin sends you this link. It works once.</p>' +
      '<p class="form-error" id="join-error" role="alert"></p>' +
      '<button type="submit" class="btn">Find invitation</button></form>' +
      '<form id="team-form" class="auth-panel" novalidate><h2>Create a team</h2>' +
      '<label class="field"><span>Team name</span><input name="name" autocomplete="off" placeholder="For example: Portament QA"></label>' +
      '<p class="form-error" id="team-error" role="alert"></p>' +
      '<button type="submit" class="btn btn-primary">Create team</button><small class="hint">You become the admin of the new team.</small></form>' +
      '<div class="auth-foot"><button type="button" class="link-btn" data-action="sign-out">Sign out</button></div></div>';
  }

  // ---------- sidebar ----------
  function renderSidebar(route) {
    var t = team(), u = me(), admin = isAdmin();
    var has = t.sprints.length > 0;
    var openIn = function (track, filter) { return work(inSprint(track)).filter(function (e) { return e.status !== "Done" && filter(e); }).length; };
    var all = function () { return true; }, own = function (e) { return e.owner === u.id; };
    function link(r, label, count) {
      return '<li><a href="#/' + r + '"' + (route === r ? ' aria-current="page"' : "") + "><span>" + esc(label) + "</span>" +
        (count != null ? '<span class="nav-count">' + count + " open</span>" : "") + "</a></li>";
    }
    sidebar.innerHTML =
      '<div class="team-head">' + wordmarkHtml("QA", t.name) + '<a class="btn btn-small" href="#/teams">Switch<span class="vh"> team</span></a></div>' +
      '<nav aria-label="Main"><ul class="nav-list">' + link("dashboard", "Dashboard") +
      (isWorker() ? link("mine", "My work", has ? openIn("qa", own) + openIn("automation", own) : null) : "") +
      link("qa", "QA tasks", has ? openIn("qa", all) : null) +
      link("automation", "Automation", has ? openIn("automation", all) : null) + "</ul>" +
      '<ul class="nav-list">' + link("capacity", "Capacity") + link("export", "Export") + (admin ? link("sprints", "Sprints") : "") + link("team", "Team") + link("settings", "Settings") + "</ul></nav>" +
      '<div class="sidebar-foot"><span class="me"><span class="avatar" aria-hidden="true">' + esc(initials(u.name)) + '</span><b>' + esc(u.name) + "</b></span>" +
      '<button type="button" class="btn btn-small" data-action="sign-out">Sign out</button></div>';
    $("mobile-team").innerHTML = '<span class="wordmark-mark">QA</span><span>' + esc(t.name) + "</span>";
  }

  // ---------- dashboard ----------
  function statusSummary(list) {
    var counts = {};
    list.forEach(function (e) { var k = e.status || "No status"; counts[k] = (counts[k] || 0) + 1; });
    var present = STATUS_ORDER.filter(function (s) { return counts[s]; });
    return {
      counts: counts,
      html: '<div class="statusbar" role="img" aria-label="' + esc(present.map(function (s) { return s + " " + counts[s]; }).join(", ")) + '">' +
        present.map(function (s) { return '<span class="fill-' + (STATUS_CLASS[s] || "none") + '" style="width:' + (counts[s] / list.length * 100) + '%"></span>'; }).join("") +
        '</div><ul class="legend">' + present.map(function (s) { return "<li>" + statusLabel(s === "No status" ? null : s) + " <b>" + counts[s] + "</b></li>"; }).join("") + "</ul>"
    };
  }
  // Progress verdict for one sprint: working days used against tasks done.
  function verdictOf(s, list) {
    var today = todayISO();
    var total = weekdaysBetween(s.start, s.end) || 1;
    var elapsed = s.closed ? total : today < s.start ? 0 : weekdaysBetween(s.start, today > s.end ? s.end : today);
    var done = list.filter(function (e) { return e.status === "Done"; }).length;
    var v = { total: total, elapsed: elapsed, done: done, count: list.length, timeP: elapsed / total, workP: list.length ? done / list.length : 0, cls: "" };
    // Nobody can add a task to a closed sprint, so it only says the sprint is closed (below).
    if (!list.length) { v.word = "No tasks yet"; v.sentence = today < s.start ? "The sprint starts " + fmtDate(s.start) + "." : s.closed ? "" : "Add the first task to start tracking."; }
    else if (today < s.start) { v.word = "Not started"; v.sentence = plural(list.length, "task is", "tasks are") + " planned. The sprint starts " + fmtDate(s.start) + "."; }
    else if (elapsed >= total) { v.word = "Sprint ended"; v.sentence = pct(v.workP) + " of tasks were done."; }
    else if (v.workP + 0.05 >= v.timeP) { v.word = "On track"; v.cls = " is-good"; v.sentence = pct(v.workP) + " of tasks are done after " + pct(v.timeP) + " of the working days."; }
    else { v.word = "Behind"; v.cls = " is-behind"; v.sentence = pct(v.timeP) + " of the working days are used and " + pct(v.workP) + " of tasks are done."; }
    if (s.closed) v.sentence = [v.sentence, s.name + " is closed."].filter(Boolean).join(" ");
    return v;
  }
  function barsHtml(v) {
    return '<div class="bars">' +
      '<div class="bar-row"><span class="label">Working days</span><span class="track" role="img" aria-label="' + pct(v.timeP) + ' of working days used"><span class="fill-time" style="width:' + (v.timeP * 100) + '%"></span></span><span class="value">' + Math.min(v.elapsed, v.total) + " / " + v.total + "</span></div>" +
      '<div class="bar-row"><span class="label">Tasks done</span><span class="track" role="img" aria-label="' + pct(v.workP) + ' of tasks done"><span class="fill-work" style="width:' + (v.workP * 100) + '%"></span></span><span class="value">' + v.done + " / " + v.count + "</span></div></div>";
  }
  // One panel per type of work, each with its own sprint: QA tasks run monthly, automation weekly.
  function workPanel(track) {
    var s = current(track), label = TRACK_LABEL[track];
    var head = '<div class="panel-head"><h2>' + esc(label) + "</h2>" + sprintPicker(track) + "</div>";
    if (!s) return '<section class="panel work-panel">' + head + '<p class="muted">No ' + (track === "automation" ? "automation sprint" : "sprint") + " yet." + (isAdmin() ? ' <a href="#/sprints">Create one on Sprints</a>.' : "") + "</p></section>";
    var list = work(inSprint(track)), v = verdictOf(s, list);
    return '<section class="panel work-panel" aria-label="' + esc(label) + " in " + esc(s.name) + '">' + head +
      '<p class="verdict-word' + v.cls + '">' + esc(v.word) + '</p><p class="verdict">' + esc(v.sentence) + "</p>" + barsHtml(v) +
      (list.length ? statusSummary(list).html : "") +
      '<div class="panel-foot"><span class="hint">' + hours(sum(list, "est")) + " h estimated, " + hours(sum(list, "actual")) + ' h actual</span><a href="#/' + track + '">Open list</a></div></section>';
  }
  function renderDashboard() {
    var s = current(MAIN);
    var head = '<div class="page-head"><div><h1>Dashboard</h1><p>Progress of the whole team, for each type of work in its own sprint.</p></div></div>';
    if (!team().sprints.length) return head + noSprintBlock();
    var panels = '<div class="panels">' + workPanel("qa") + workPanel("automation") + "</div>";
    // Blocked work should not vanish when a weekly sprint ends: cover both selected sprints and every automation sprint in the QA task sprint's month.
    // Without a QA task sprint, only the selected automation sprint is covered.
    var month = s ? monthOf(s) : null, seen = {};
    var monthAuto = month ? inMonth(month).filter(function (e) { return e.track === "automation"; }) : [];
    var shown = work((s ? inSprint("qa") : []).concat(inSprint("automation"), monthAuto)).filter(function (e) { if (seen[e.id]) return false; seen[e.id] = 1; return true; });
    var attention = shown.filter(function (e) { return e.status === "Blocked" || e.status === "Pending"; }).sort(function (a, b) { return b.id - a.id; });
    // Done without actual hours is counted in each type's selected sprint, so the number on a link is the number of rows it opens.
    var missing = ["qa", "automation"].map(function (track) {
      return { track: track, count: current(track) ? work(inSprint(track)).filter(function (e) { return e.status === "Done" && e.actual == null; }).length : 0 };
    }).filter(function (m) { return m.count; });
    var missingTotal = missing.reduce(function (n, m) { return n + m.count; }, 0);
    var scope = s ? "Blocked and pending tasks in the sprints selected above and in every automation sprint of " + esc(monthLabel(month)) + "."
      : "Blocked and pending tasks in the automation sprint selected above.";
    var attentionHtml = '<section class="section"><h2>Needs attention</h2><p class="section-note">' + scope +
      (missingTotal ? " " + plural(missingTotal, "done task has", "done tasks have") + " no actual hours yet: " + missing.map(function (m) {
        return '<a href="#/' + m.track + '" data-action="filter-missing" data-track="' + m.track + '">' + m.count + " in " + esc(TRACK_LABEL[m.track]) + "</a>";
      }).join(", ") + "." : "") + "</p>" +
      (attention.length ? taskList(attention, { owner: true, inline: false, readOnly: true, ctx: "dash" }) : stateBlock("", "Nothing blocked or pending", "No task in these sprints is Blocked or Pending.")) + "</section>";
    return head + panels + attentionHtml;
  }

  // ---------- QA tasks and Automation ----------
  var PRIORITY_RANK = { High: 0, Medium: 1, Low: 2 };
  var STATUS_RANK = { Blocked: 0, "In Progress": 1, "To Do": 2, Pending: 3, Done: 4 };
  function rank(map, k) { return map[k] == null ? 9 : map[k]; }
  function sortEntries(list) {
    var s = ui.sort, out = list.slice();
    out.sort(function (a, b) {
      switch (s) {
        case "oldest": return a.id - b.id;
        case "start": return (b.start || "").localeCompare(a.start || "") || b.id - a.id;
        case "priority": return (rank(PRIORITY_RANK, a.priority) - rank(PRIORITY_RANK, b.priority)) || b.id - a.id;
        case "status": return (rank(STATUS_RANK, a.status) - rank(STATUS_RANK, b.status)) || b.id - a.id;
        case "owner": return userName(a.owner).localeCompare(userName(b.owner)) || b.id - a.id;
        case "ticket": return a.ticket.localeCompare(b.ticket, undefined, { numeric: true }) || b.id - a.id;
        default: return b.id - a.id;
      }
    });
    return out;
  }
  function moreFilterCount() {
    var f = ui.filters;
    return ["project", "env", "priority", "from", "to"].filter(function (k) { return f[k]; }).length + (f.mine ? 1 : 0) + (f.missing ? 1 : 0);
  }
  function anyFilter() { var f = ui.filters; return !!(f.q || f.owner || f.status || moreFilterCount()); }
  // Search: every word must appear in the ticket, title, notes, person, status, project, environment, priority or sprint.
  function searchText(e) {
    return [isOffDay(e) ? "off day" : e.ticket, e.title, e.notes, userName(e.owner), e.status || "no status", e.project, e.env, e.priority, e.sprint].join(" ").toLowerCase();
  }
  function matchesQuery(e, q) {
    var words = (q || "").trim().toLowerCase().split(/\s+/).filter(Boolean);
    if (!words.length) return true;
    var text = searchText(e);
    return words.every(function (w) { return text.indexOf(w) >= 0; });
  }
  function filtered(track) {
    var f = ui.filters;
    return inSprint(track).filter(function (e) {
      if (f.owner && e.owner !== f.owner) return false;
      if (f.status && e.status !== f.status) return false;
      if (f.project && e.project !== f.project) return false;
      if (f.env && e.env !== f.env) return false;
      if (f.priority && e.priority !== f.priority) return false;
      if (f.from && (!e.start || e.start < f.from)) return false;
      if (f.to && (!e.start || e.start > f.to)) return false;
      if (f.mine && e.owner !== db.session.userId) return false;
      if (f.missing && !(e.status === "Done" && e.actual == null)) return false;
      if (!matchesQuery(e, f.q)) return false;
      return true;
    });
  }
  function mondayOf(iso) { var d = parseISO(iso), w = d.getUTCDay(); d.setUTCDate(d.getUTCDate() - (w === 0 ? 6 : w - 1)); return toISO(d); }
  // Automation was planned per week in the spreadsheet ("14-18 Desember"), so its list is grouped by week.
  function weekGroups(list, opts) {
    var groups = {}, order = [];
    list.forEach(function (e) { var k = e.start ? mondayOf(e.start) : "none"; if (!groups[k]) { groups[k] = []; order.push(k); } groups[k].push(e); });
    var asc = ui.sort === "oldest";
    order.sort(function (a, b) { return a === "none" ? 1 : b === "none" ? -1 : asc ? a.localeCompare(b) : b.localeCompare(a); });
    return order.map(function (k) {
      var label = "No start date";
      if (k !== "none") { var fri = parseISO(k); fri.setUTCDate(fri.getUTCDate() + 4); label = "Week of " + fmtDate(k) + " to " + fmtDate(toISO(fri)); }
      return '<h2 class="week-head">' + esc(label) + ' <span class="count">' + groups[k].length + "</span></h2>" + taskList(groups[k], { owner: opts.owner, inline: true, head: false, ctx: "au" + k });
    }).join("");
  }
  function renderResults(track) {
    var list = sortEntries(filtered(track));
    if (!list.length) return stateBlock("", "No tasks match these filters", "Try another member or status, or clear the filters.", '<button type="button" class="btn" data-action="clear-filters">Clear filters</button>');
    // With one owner in the results (Only my tasks, or one member), the Owner column would repeat one name on every row.
    var opts = { owner: uniq(list.map(function (e) { return e.owner; })).length > 1, inline: true };
    // A sprint longer than a week is split into weeks so a long automation list stays readable.
    var cur = current(track);
    if (track === "automation" && cur && weekdaysBetween(cur.start, cur.end) > 5) return sectionedList(opts, weekGroups(list, opts));
    opts.ctx = "qa";
    return taskList(list, opts);
  }
  function resultText(track) {
    var list = filtered(track), tickets = groupByTicket(list).length, owners = uniq(list.map(function (e) { return e.owner; }));
    var who = owners.length === 1 ? ", all by " + (owners[0] === db.session.userId ? "you" : userName(owners[0])) : "";
    return plural(list.length, "task", "tasks") + " in " + plural(tickets, "ticket", "tickets") + who + (anyFilter() ? ", filtered from " + inSprint(track).length : "");
  }
  function renderWork(track) {
    var s = current(track);
    var sub = track === "qa" ? "Testing, bug finding and support work. You can update your own rows here." : "Automation scenarios and scripts, in their own sprints. You can update your own rows here.";
    var head = '<div class="page-head"><div><h1>' + esc(TRACK_LABEL[track]) + "</h1><p>" + esc(sub) + "</p></div></div>";
    if (!s) return head + noSprintBlock(track);
    var all = inSprint(track);
    if (!all.length) return head + workBar(sprintPicker(track)) + closedBanner(track) + stateBlock("", "No " + TRACK_NOUN[track] + " in " + s.name + " yet", "Tasks from the whole team will be listed here.", addButton(track));
    var f = ui.filters, t = team();
    // A member or project kept from another sprint stays listed, so the select names the filter still applied.
    var projects = uniq(t.projects[track].concat(all.map(function (e) { return e.project; }), [f.project]).filter(Boolean));
    var memberOpts = uniq(people().concat(f.owner ? [f.owner] : [])).map(function (m) { return { value: m, label: userName(m) }; });
    var mc = moreFilterCount();
    var toolbar = '<form class="toolbar" role="search" onsubmit="return false">' +
      '<label class="field search"><span>Search</span><input type="search" data-filter="q" value="' + esc(f.q) + '" placeholder="Ticket, title, person, status, project, env, priority"></label>' +
      '<label class="field"><span>Member</span><select data-filter="owner">' + options(memberOpts, f.owner, "Everyone") + "</select></label>" +
      '<label class="field"><span>Status</span><select data-filter="status">' + options(STATUSES, f.status, "Any status") + "</select></label>" +
      '<label class="field"><span>Sort by</span><select data-sort>' + options(SORTS, ui.sort) + "</select></label>" +
      '<button type="button" class="btn" data-action="toggle-filters" aria-expanded="' + ui.filtersOpen + '" aria-controls="filter-panel">More filters <span class="badge-count" id="more-count"' + (mc ? "" : " hidden") + ">" + mc + "</span></button></form>" +
      '<div class="filter-panel" id="filter-panel"' + (ui.filtersOpen ? "" : " hidden") + ">" +
      '<label class="field"><span>Project</span><select data-filter="project">' + options(projects, f.project, "Any project") + "</select></label>" +
      '<label class="field"><span>Environment</span><select data-filter="env">' + options(ENVS, f.env, "Any environment") + "</select></label>" +
      '<label class="field"><span>Priority</span><select data-filter="priority">' + options(PRIORITIES, f.priority, "Any priority") + "</select></label>" +
      '<label class="field"><span>Started from</span><input type="date" data-filter="from" value="' + esc(f.from) + '"></label>' +
      '<label class="field"><span>Started until</span><input type="date" data-filter="to" value="' + esc(f.to) + '"></label>' +
      '<label class="check"><input type="checkbox" data-filter="mine"' + (f.mine ? " checked" : "") + "> Only my tasks</label>" +
      '<label class="check"><input type="checkbox" data-filter="missing"' + (f.missing ? " checked" : "") + "> Done without actual hours</label></div>" +
      '<div class="result-line"><span id="result-count" role="status">' + resultText(track) + "</span>" +
      '<button type="button" class="btn btn-quiet btn-small" data-action="clear-filters" id="clear-filters"' + (anyFilter() ? "" : " hidden") + ">Clear filters</button>" + '<button type="button" class="btn btn-quiet btn-small" data-action="export-filtered" id="export-these"' + (filtered(track).length ? "" : " hidden") + '>Export these</button>' + groupTools() + "</div>";
    return head + workBar(sprintPicker(track), barActionsHtml(track), track) + closedBanner(track) + toolbar + '<div id="task-results">' + renderResults(track) + "</div>";
  }
  function rerenderResults() {
    var r = currentRoute();
    if (r.name !== "qa" && r.name !== "automation") return;
    $("task-results").innerHTML = renderResults(r.name);
    $("result-count").textContent = resultText(r.name);
    $("clear-filters").hidden = !anyFilter();
    $("export-these").hidden = !filtered(r.name).length;
    var mc = $("more-count"), n = moreFilterCount();
    mc.textContent = n; mc.hidden = !n;
  }

  // ---------- my work ----------
  function renderMine() {
    var t = ui.mineTrack, s = current(t);
    var head = '<div class="page-head"><div><h1>My work</h1><p>Your own tasks. Change status or actual hours, then save once.</p></div></div>';
    if (!s) return head + noSprintBlock(t);
    if (!isWorker()) return '<div class="page-head"><div><h1>My work</h1></div></div>' + stateBlock("", "You have Admin access only", "Logging tasks needs Member access. An admin can add it on the Team page.", '<a class="btn" href="#/team">Open Team</a>');
    var uid = db.session.userId;
    var mineAll = inSprint("qa").concat(inSprint("automation")).filter(function (e) { return e.owner === uid; }), mine = mineAll.filter(function (e) { return e.track === t; });
    var seg = '<fieldset style="border:0;padding:0;margin:0"><legend class="vh">Type of work</legend><div class="seg">' + ["qa", "automation"].map(function (k) {
      return '<label><input type="radio" name="mine-track" value="' + k + '"' + (k === t ? " checked" : "") + "><span>" + esc(TRACK_LABEL[k]) + " (" + mineAll.filter(function (e) { return e.track === k; }).length + ")</span></label>";
    }).join("") + "</div></fieldset>";
    if (!mine.length) return head + workBar(seg + sprintPicker(t)) + closedBanner(t) + '<div class="section">' + stateBlock("", "You have no " + TRACK_NOUN[t] + " in " + s.name, s.closed ? "This sprint is closed." : "Add what you work on this sprint and it shows up here.", addButton(t)) + "</div>";
    var groups = GROUP_ORDER.map(function (st) {
      var items = mine.filter(function (e) { return (e.status || null) === st; }).sort(function (a, b) { return b.id - a.id; });
      if (!items.length) return "";
      return '<section class="status-group"><h2>' + statusLabel(st) + ' <span class="count">' + items.length + "</span></h2>" + taskList(items, { owner: false, inline: true, head: false, ctx: "mine" + st }) + "</section>";
    }).join("");
    groups = sectionedList({ owner: false }, groups);
    return head + workBar(seg + sprintPicker(t), barActionsHtml(t), t) + closedBanner(t) + '<div class="result-line">' + groupTools() + "</div>" + groups;
  }

  // ---------- ticket ----------
  function ticketParent(list) {
    if (ui.ticketFrom) return ui.ticketFrom;
    return list.length && list[0].track === "automation" ? "automation" : "qa";
  }
  function renderTicket(code) {
    var list = team().entries.filter(function (e) { return e.ticket === code && !isOffDay(e); });
    var parent = ticketParent(list);
    var crumbRow = '<div class="crumb-row"><button type="button" class="btn btn-small back-btn" data-action="go-back" data-to="' + parent + '">Back<span class="vh"> to ' + esc(TITLES[parent]) + '</span></button><span class="crumb-slot"></span></div>';
    if (!list.length) return '<div class="page-head">' + crumbRow + "<div><h1>" + esc(code) + "</h1><p>Not found in this team.</p></div></div>" +
      stateBlock("", "Ticket " + code + " is not in this team", "It may belong to another team, or to a sprint before Sprint6 that this preview does not hold.", '<a class="btn" href="#/qa">Back to QA tasks</a>');
    var sorted = list.slice().sort(function (a, b) { return (a.start || "9").localeCompare(b.start || "9") || a.id - b.id; });
    var t = list.filter(function (e) { return e.title; })[0], last = list.slice().sort(function (a, b) { return b.id - a.id; })[0];
    var links = uniq([].concat.apply([], list.map(linksOf)));
    var types = uniq(list.map(function (e) { return e.track; }));
    var canAdd = isWorker() && current(last.track) && !current(last.track).closed && code !== NO_TICKET;
    var head = '<div class="page-head">' + crumbRow +
      '<div><h1><span class="h-code">' + esc(code) + "</span> " + (code === NO_TICKET ? '<span class="muted">Imported without a ticket</span>' : t ? esc(t.title) : '<span class="muted">No title</span>') + "</h1>" +
      '<dl class="head-facts"><div><dt>People</dt><dd>' + esc(uniq(list.map(function (e) { return userName(e.owner); })).join(", ")) + "</dd></div>" +
      "<div><dt>Project</dt><dd>" + esc(uniq(list.map(function (e) { return e.project; }).filter(Boolean)).join(", ") || "No project") + "</dd></div>" +
      "<div><dt>Type</dt><dd>" + esc(types.map(function (k) { return TRACK_ONE[k]; }).join(", ")) + "</dd></div>" +
      "<div><dt>Hours</dt><dd>" + hours(sum(list, "est")) + " est, " + hours(sum(list, "actual")) + " actual</dd></div>" +
      (links.length ? '<div><dt>Links</dt><dd class="links">' + links.map(chip).join("") + "</dd></div>" : "") + "</dl></div>" +
      "</div>";
    var mixed = types.length > 1;
    var rows = sorted.map(function (e) {
      return '<tr><td data-label="Sprint">' + esc(e.sprint) + "</td>" + (mixed ? '<td data-label="Type">' + esc(TRACK_ONE[e.track]) + "</td>" : "") +
        '<td data-label="Person"><span>' + esc(userName(e.owner)) + youTag(e.owner) + '</span></td><td data-label="Environment">' + envCell(e.env) + '</td><td data-label="Status">' + statusLabel(e.status) + "</td>" +
        '<td data-label="Priority">' + esc(e.priority || "–") + '</td><td data-label="Dates">' + dateRange(e) + '</td><td data-label="Est / actual (h)" class="num">' + hoursOrDash(e.est) + " / " + hoursOrDash(e.actual) + "</td>" +
        '<td data-label="Notes" class="notes-cell">' + (e.notes ? notesHtml(e.notes) : "") + "</td>" +
        '<td data-label="">' + (canEdit(e) ? '<button type="button" class="btn btn-small" data-action="edit-entry" data-id="' + e.id + '" aria-label="Edit ' + esc(entryLabel(e)) + '">Edit</button>' : "") + "</td></tr>";
    }).join("");
    return head + '<section class="section"><div class="section-head"><h2>History</h2>' + (canAdd ? '<button type="button" class="btn btn-primary" data-action="add-to-ticket" data-ticket="' + esc(code) + '">Add new task</button>' : "") + '</div><p class="section-note">Every task on this ticket across sprints and people, oldest first.</p>' +
      '<div class="table-wrap"><table class="stack-table history-table"><thead><tr><th scope="col">Sprint</th>' + (mixed ? '<th scope="col">Type</th>' : "") +
      '<th scope="col">Person</th><th scope="col">Environment</th><th scope="col">Status</th><th scope="col">Priority</th><th scope="col">Dates</th><th scope="col" class="num">Est / actual (h)</th><th scope="col">Notes</th><th scope="col"><span class="vh">Actions</span></th></tr></thead><tbody>' +
      rows + "</tbody></table></div></section>";
  }

  // ---------- capacity (edit, then one save) ----------
  function capInput(field, label, value) {
    return '<input class="cap-input" type="number" min="0" step="0.1" inputmode="decimal" data-cap="' + field + '" value="' + esc(value == null ? "" : value) + '" aria-label="' + esc(label) + '">';
  }
  function capTotals(rows, list) {
    var uid = db.session.userId, t = { avail: 0, est: 0, act: 0 };
    rows.forEach(function (c) {
      var v = c.member === uid && ui.capDraft ? ui.capDraft : c, mine = list.filter(function (e) { return e.owner === c.member; });
      t.avail += available(v); t.est += sum(mine, "est"); t.act += sum(mine, "actual");
    });
    return t;
  }
  function renderCapacity() {
    var m = currentMonth(), label = monthLabel(m), locked = monthClosed(m);
    var head = '<div class="page-head"><div><h1>Capacity</h1><p>Hours each person has per month, shared by QA tasks and automation. Available hours = (working days − leave days) × hours per day. Everyone fills in their own row.</p></div></div>';
    var uid = db.session.userId, caps = capacityRows(m), mineRow = caps.filter(function (c) { return c.member === uid; })[0];
    var draft = ui.capDraft;
    var right = draft ? '<span class="pending-note">Editing your row</span><button type="button" class="btn btn-quiet" data-action="cancel-capacity">Discard</button><button type="button" class="btn btn-primary" data-action="save-capacity">Save capacity</button>'
      : !locked && isWorker() && (mineRow || caps.length) ? '<button type="button" class="btn" data-action="edit-capacity">' + (mineRow ? "Edit my capacity" : "Add my capacity") + "</button>" : "";
    var qs = sprintsInMonth(m, "qa").map(function (x) { return x.name; }), as = sprintsInMonth(m, "automation").map(function (x) { return x.name; });
    var which = [qs.length ? "QA task " + qs.join(", ") : "", as.length ? "automation " + as.join(", ") : ""].filter(Boolean).join(" and ");
    var bar = workBar(monthPicker(), right) + (draft ? '<p class="form-error" id="cap-error" role="alert"></p>' : "") +
      '<p class="section-note">' + (which ? "Estimate and actual count every task in the sprints of " + esc(label) + ": " + esc(which) + "." : "No sprint falls in " + esc(label) + " yet, so there are no hours to count.") + "</p>" +
      (locked ? '<div class="banner" role="note"><span>Every sprint in ' + esc(label) + " is closed, so capacity is read only.</span></div>" : "");
    var rows = caps.slice();
    // A new row sits at the top while it is being filled in.
    if (draft && !mineRow) rows.unshift({ month: m, member: uid, workingDays: draft.workingDays, hoursPerDay: draft.hoursPerDay, leaveDays: draft.leaveDays });
    if (!rows.length) return head + bar + stateBlock("", "Capacity for " + label + " was not recorded", locked ? "Every sprint in this month is closed." : "Add your working days, hours per day and leave for this month.", locked || !isWorker() ? "" : '<button type="button" class="btn btn-primary" data-action="edit-capacity">Add my capacity</button>');
    var list = work(inMonth(m));
    var body = rows.map(function (c) {
      var own = c.member === uid, editing = own && draft, v = editing ? draft : c;
      var mine = list.filter(function (e) { return e.owner === c.member; });
      var avail = available(v), est = sum(mine, "est"), act = sum(mine, "actual"), u = avail ? act / avail : 0;
      return '<tr class="' + (editing ? "is-changed" : own ? "is-own" : "") + '"' + (editing ? ' data-own-row' : "") + '><td data-label="Member">' + esc(userName(c.member)) + youTag(c.member) + "</td>" +
        '<td data-label="Working days" class="num">' + (editing ? capInput("workingDays", "Working days", v.workingDays) : hours(c.workingDays)) + "</td>" +
        '<td data-label="Hours per day" class="num">' + (editing ? capInput("hoursPerDay", "Hours per day", v.hoursPerDay) : hours(c.hoursPerDay)) + "</td>" +
        '<td data-label="Leave days" class="num">' + (editing ? capInput("leaveDays", "Leave days", v.leaveDays) : hours(c.leaveDays)) + "</td>" +
        '<td data-label="QA tasks done" class="num">' + doneOf(mine, "qa") + '</td><td data-label="Automation done" class="num">' + doneOf(mine, "automation") + "</td>" +
        '<td data-label="Available (h)" class="num" data-out="avail">' + hours(avail) + '</td><td data-label="Estimate (h)" class="num">' + hours(est) + '</td><td data-label="Actual (h)" class="num">' + hours(act) + "</td>" +
        '<td data-label="Remaining (h)" class="num" data-out="remain">' + hours(avail - act) + '</td><td data-label="Utilization" data-out="util">' + utilHtml(u) + "</td></tr>";
    }).join("");
    var tot = capTotals(rows, list), inRows = rows.map(function (c) { return c.member; });
    var teamList = list.filter(function (e) { return inRows.indexOf(e.owner) >= 0; });
    var missing = uniq(list.map(function (e) { return e.owner; })).filter(function (m) { return inRows.indexOf(m) < 0; });
    // The Team row says how many people it covers when someone with tasks has no row yet.
    var people = inRows.length + missing.length, teamCount = inRows.length < people ? '<span class="team-count">' + inRows.length + " of " + people + " people</span>" : "";
    return head + bar +
      '<div class="table-wrap"><table class="stack-table cap-table"><thead><tr><th scope="col">Member</th><th scope="col" class="num">Working days</th><th scope="col" class="num">Hours per day</th><th scope="col" class="num">Leave days</th><th scope="col" class="num">QA tasks done</th><th scope="col" class="num">Automation done</th><th scope="col" class="num">Available (h)</th><th scope="col" class="num">Estimate (h)</th><th scope="col" class="num">Actual (h)</th><th scope="col" class="num">Remaining (h)</th><th scope="col">Utilization</th></tr></thead><tbody>' + body +
      '<tr class="total" data-team-row><td data-label="Member">Team' + teamCount + '</td><td data-label=""></td><td data-label=""></td><td data-label=""></td><td data-label="QA tasks done" class="num">' + doneOf(teamList, "qa") + '</td><td data-label="Automation done" class="num">' + doneOf(teamList, "automation") + "</td>" + '<td data-label="Available (h)" class="num" data-out="avail">' + hours(tot.avail) + '</td><td data-label="Estimate (h)" class="num">' + hours(tot.est) + '</td><td data-label="Actual (h)" class="num">' + hours(tot.act) + '</td><td data-label="Remaining (h)" class="num" data-out="remain">' + hours(tot.avail - tot.act) + '</td><td data-label="Utilization" data-out="util">' + utilHtml(tot.avail ? tot.act / tot.avail : 0) + "</td></tr></tbody></table></div>" +
      (missing.length ? '<p class="section-note" style="margin-top:10px"><b>No capacity yet:</b> ' + esc(missing.map(userName).join(", ")) + ". Their tasks are not in the Team row.</p>" : "") +
      '<p class="section-note" style="margin-top:10px">Done is done tasks out of all tasks in the month. Utilization is actual hours divided by available hours for the whole month: <b class="util util-done">green</b> from 70% to 100%, <b class="util util-progress">yellow</b> below 70%, <b class="util util-blocked">red</b> above 100%.</p>';
  }
  function doneOf(list, track) {
    var a = list.filter(function (e) { return e.track === track; });
    return a.filter(function (e) { return e.status === "Done"; }).length + " / " + a.length;
  }
  function refreshCapacityTotals() {
    var m = currentMonth(), d = ui.capDraft, uid = db.session.userId;
    var list = work(inMonth(m)), own = view.querySelector("[data-own-row]"), teamRow = view.querySelector("[data-team-row]");
    var act = sum(list.filter(function (e) { return e.owner === uid; }), "actual"), avail = available(d), u = avail ? act / avail : 0;
    own.querySelector('[data-out="avail"]').textContent = hours(avail);
    own.querySelector('[data-out="remain"]').textContent = hours(avail - act);
    own.querySelector('[data-out="util"]').innerHTML = utilHtml(u);
    var rows = capacityRows(m).slice();
    if (!rows.some(function (c) { return c.member === uid; })) rows.push({ member: uid });
    var tot = capTotals(rows, list);
    teamRow.querySelector('[data-out="avail"]').textContent = hours(tot.avail);
    teamRow.querySelector('[data-out="remain"]').textContent = hours(tot.avail - tot.act);
    teamRow.querySelector('[data-out="util"]').innerHTML = utilHtml(tot.avail ? tot.act / tot.avail : 0);
  }

  // ---------- sprints (admin) ----------
  // The hint previews the next new sprint for the length being typed, so the number and unit never need guessing.
  function lengthHint(track, c) {
    var d = nextSprintDefaults(track, c);
    return "Next new sprint: " + d.name + ", " + fmtDate(d.start) + " to " + fmtDate(d.end, true) + " (" + plural(d.workingDays, "working day", "working days") + ")." + (c.unit === "weeks" ? " Weeks run Monday to Friday." : c.unit === "days" ? " Weekends are skipped." : "") + " Existing sprints keep their dates.";
  }
  function readLength(f) {
    var unit = f.unit.value, raw = f.n.value.trim(), n = Number(raw), max = LENGTH_UNITS[unit].max;
    if (!raw || !Number.isInteger(n) || n < 1 || n > max) return { error: "Enter a whole number from 1 to " + max + " " + LENGTH_UNITS[unit].many + "." };
    return { n: n, unit: unit };
  }
  function onLengthInput(f) {
    var tr = f.dataset.track, lid = "len-" + tr, c = readLength(f), sel = f.unit, keep = sel.value;
    var n = Number(f.n.value);
    sel.innerHTML = unitOptions(n === 1 ? 1 : 2, keep); sel.value = keep;
    f.n.max = LENGTH_UNITS[keep].max;
    if (c.error) { $(lid + "-hint").textContent = "Existing sprints keep their dates."; return; }
    f.n.removeAttribute("aria-invalid"); $(lid + "-error").textContent = "";
    $(lid + "-hint").textContent = lengthHint(tr, c);
  }
  function renderSprints() {
    var head = '<div class="page-head"><div><h1>Sprints</h1><p>QA tasks and automation each have their own sprints and sprint length. Capacity is set per month: a sprint counts toward the month that holds most of its working days.</p></div></div>';
    if (!isAdmin()) return head + stateBlock("", "Only team admins manage sprints", "Ask an admin of " + team().name + " if a sprint needs to change.");
    return head + sprintSection("qa") + sprintSection("automation") +
      '<p class="section-note" style="margin-top:10px">Active is the sprint everyone sees first. Closed sprints are read only until reopened.</p>';
  }
  function sprintSection(track) {
    var t = team(), list = sprints(track), label = track === "qa" ? "QA task sprints" : "Automation sprints";
    var c = cadenceOf(track), lid = "len-" + track;
    var cad = '<form class="inline-form cadence-form" data-track="' + track + '" novalidate><fieldset class="field length-field"><legend>Sprint length</legend><div class="length-inputs">' +
      '<input type="number" name="n" min="1" max="' + LENGTH_UNITS[c.unit].max + '" step="1" inputmode="numeric" value="' + c.n + '" aria-label="Number" aria-describedby="' + lid + '-hint">' +
      '<select name="unit" aria-label="Unit">' + unitOptions(c.n, c.unit) + "</select></div></fieldset>" +
      '<button type="submit" class="btn">Save length</button><p class="form-error" id="' + lid + '-error" role="alert"></p><span class="hint" id="' + lid + '-hint">' + esc(lengthHint(track, c)) + "</span></form>";
    var rows = list.slice().reverse().map(function (s) {
      var e = t.entries.filter(function (x) { return x.track === track && x.sprint === s.name; });
      var a = [];
      var n = ' data-name="' + esc(s.name) + '" data-track="' + track + '"';
      if (!s.closed) a.push('<button type="button" class="btn btn-small" data-action="edit-sprint"' + n + ">Edit</button>");
      if (!s.closed && !s.active) a.push('<button type="button" class="btn btn-small" data-action="activate-sprint"' + n + ">Make active</button>");
      if (!s.closed) a.push('<button type="button" class="btn btn-small" data-action="close-sprint"' + n + ">Close</button>");
      if (s.closed) a.push('<button type="button" class="btn btn-small" data-action="reopen-sprint"' + n + ">Reopen</button>");
      if (!e.length && !s.active) a.push('<button type="button" class="btn btn-small btn-danger" data-action="delete-sprint"' + n + ">Delete</button>");
      return '<tr><td data-label="Sprint"><b>' + esc(s.name) + '</b></td><td data-label="Dates" class="nowrap">' + esc(fmtDate(s.start)) + " – " + esc(fmtDate(s.end, true)) + "</td>" +
        '<td data-label="Working days" class="num">' + esc(s.workingDays) + '</td><td data-label="Status"><b>' + esc(sprintStatus(s)) + "</b></td>" +
        '<td data-label="Tasks" class="num">' + e.length + "</td>" + '<td data-label="Capacity month">' + esc(monthLabel(monthOf(s))) + "</td>" +
        '<td data-label=""><div class="row-actions" style="justify-content:flex-end">' + a.join("") + "</div></td></tr>";
    }).join("");
    var table = list.length ? '<div class="table-wrap"><table class="stack-table"><thead><tr><th scope="col">Sprint</th><th scope="col">Dates</th><th scope="col" class="num">Working days</th><th scope="col">Status</th><th scope="col" class="num">Tasks</th>' +
      '<th scope="col">Capacity month</th><th scope="col"><span class="vh">Actions</span></th></tr></thead><tbody>' + rows + "</tbody></table></div>"
      : '<p class="muted">No ' + label.toLowerCase() + " yet.</p>";
    return '<section class="section sprint-section"><div class="section-head"><h2>' + esc(label) + '</h2><button type="button" class="btn btn-blue" data-action="new-sprint" data-track="' + track + '">New ' + (track === "qa" ? "QA task sprint" : "automation sprint") + "</button></div>" +
      cad + table + "</section>";
  }

  // ---------- team and projects ----------
  function renderTeam() {
    var t = team(), admin = isAdmin(), uid = db.session.userId;
    var head = '<div class="page-head"><div><h1>Team</h1><p>People in ' + esc(t.name) + " and the projects they log work against. You are " + accessWords(myAccess()) + "." + (admin ? "" : " Only admins can change this page.") + "</p></div></div>";
    var nameForm = admin ? '<section class="section" style="margin-top:0"><h2>Team name</h2><form id="team-name-form" class="inline-form" novalidate><label class="field"><span>Name</span><input name="name" value="' + esc(t.name) + '" autocomplete="off"></label><button type="submit" class="btn">Save name</button></form><p class="form-error" id="team-name-error" role="alert"></p></section>' : "";
    var adminCount = t.members.filter(function (m) { return m.admin; }).length;
    var memberRows = t.members.map(function (m) {
      var u = db.users.filter(function (x) { return x.id === m.userId; })[0];
      var count = t.entries.filter(function (e) { return e.owner === m.userId; }).length, a = [];
      var lastAdmin = m.admin && adminCount === 1;
      var link = t.invites.filter(function (i) { return i.linkUser === m.userId; })[0];
      if (admin && !u.email && !link) a.push('<button type="button" class="btn btn-small" data-action="link-email" data-user="' + esc(m.userId) + '" aria-label="Link an email to ' + esc(u.name) + '">Link email</button>');
      if (admin) a.push('<button type="button" class="btn btn-small" data-action="edit-access" data-user="' + esc(m.userId) + '" aria-label="Edit access for ' + esc(u.name) + '">Edit access</button>');
      if (admin && m.userId !== uid) a.push('<button type="button" class="btn btn-small btn-danger" data-action="remove-member" data-user="' + esc(m.userId) + '">Remove</button>');
      return '<tr><td data-label="Member"><span style="display:inline-flex;gap:10px;align-items:center"><span class="avatar" aria-hidden="true">' + esc(initials(u.name)) + "</span>" + esc(u.name) + youTag(m.userId) + "</span></td>" +
        '<td data-label="Email"><span>' + (u.email ? esc(u.email) : link ? esc(link.email) + ' <span class="muted">(invited, has not joined yet)</span>' : '<span class="muted">No account yet</span>') + '</span></td><td data-label="Access"><span>' + accessText(m) + (lastAdmin ? ' <span class="muted">(only admin)</span>' : "") + "</span></td>" +
        '<td data-label="Tasks" class="num">' + count + '</td><td data-label=""><div class="row-actions" style="justify-content:flex-end">' + a.join("") + "</div></td></tr>";
    }).join("");
    var invites = t.invites.length ? '<h3 style="margin:18px 0 8px">Pending invitations</h3><div class="table-wrap"><table class="stack-table"><thead><tr><th scope="col">Name</th><th scope="col">Email</th><th scope="col">Access</th>' + (admin ? '<th scope="col">Invite code</th>' : "") + '<th scope="col"><span class="vh">Actions</span></th></tr></thead><tbody>' +
      t.invites.map(function (i) { return '<tr><td data-label="Name">' + esc(i.name) + (i.linkUser ? ' <span class="muted">(already in the team)</span>' : "") + '</td><td data-label="Email">' + esc(i.email) + '</td><td data-label="Access">' + esc(accessText(i)) + "</td>" + (admin ? '<td data-label="Invite code"><span class="invite-code">' + esc(i.code) + "</span></td>" : "") + '<td data-label="">' +
        (admin ? '<div class="row-actions"><button type="button" class="btn btn-small" data-action="copy-invite" data-email="' + esc(i.email) + '" aria-label="Copy the invite link for ' + esc(i.name) + '">Copy invite link</button><button type="button" class="btn btn-small" data-action="cancel-invite" data-email="' + esc(i.email) + '">Cancel invite</button></div>' : "") + "</td></tr>"; }).join("") + "</tbody></table></div>" : "";
    var inviteForm = admin ? '<h3 style="margin:18px 0 8px">Invite someone</h3><form id="invite-form" class="inline-form" novalidate>' +
      '<label class="field"><span>Name</span><input name="name" autocomplete="off"></label>' +
      '<label class="field"><span>Email</span><input name="email" type="email" autocomplete="off"></label>' +
      '<fieldset class="access-pick"><legend>Access</legend><label class="check"><input type="checkbox" name="admin"> Admin</label><label class="check"><input type="checkbox" name="member" checked> Member</label></fieldset>' +
      '<button type="submit" class="btn btn-blue">Create invite</button></form><p class="form-error" id="invite-error" role="alert"></p>' : "";
    function projectTable(track) {
      return '<h3 style="margin:18px 0 8px">' + esc(TRACK_LABEL[track]) + '</h3><div class="table-wrap"><table class="stack-table"><thead><tr><th scope="col">Project</th><th scope="col" class="num">Tasks</th><th scope="col"><span class="vh">Actions</span></th></tr></thead><tbody>' +
        t.projects[track].map(function (p) {
          var used = t.entries.filter(function (e) { return e.track === track && e.project === p; }).length;
          return '<tr><td data-label="Project">' + esc(p) + (p === OFFDAY ? ' <span class="muted">(no ticket, 0 hours)</span>' : "") + '</td><td data-label="Tasks" class="num">' + used + '</td><td data-label="">' +
            (admin ? (used ? '<span class="muted">In use</span>' : '<button type="button" class="btn btn-small btn-danger" data-action="remove-project" data-track="' + track + '" data-project="' + esc(p) + '">Remove</button>') : "") + "</td></tr>";
        }).join("") + "</tbody></table></div>";
    }
    var projectForm = admin ? '<h3 style="margin:18px 0 8px">Add a project</h3><form id="project-form" class="inline-form" novalidate>' +
      '<label class="field"><span>Name</span><input name="name" autocomplete="off"></label>' +
      '<label class="field"><span>Used for</span><select name="track">' + options([{ value: "qa", label: "QA tasks" }, { value: "automation", label: "Automation" }], "qa") + "</select></label>" +
      '<button type="submit" class="btn btn-blue">Add project</button></form><p class="form-error" id="project-error" role="alert"></p>' : "";
    return head + nameForm +
      '<section class="section"' + (admin ? "" : ' style="margin-top:0"') + '><h2>People</h2><p class="section-note">Access can be Admin, Member, or both. <b>Admin</b> manages sprints, projects and people. <b>Member</b> logs their own tasks and capacity.' + (admin && t.members.some(function (m) { var u = db.users.filter(function (x) { return x.id === m.userId; })[0]; return !u.email; }) ? " People imported from the spreadsheet have no account yet. Use <b>Link email</b> so they can sign in and keep their tasks." : "") + "</p>" + '<div class="table-wrap"><table class="stack-table"><thead><tr><th scope="col">Person</th><th scope="col">Email</th><th scope="col">Access</th><th scope="col" class="num">Tasks</th><th scope="col"><span class="vh">Actions</span></th></tr></thead><tbody>' + memberRows + "</tbody></table></div>" + invites + inviteForm + "</section>" +
      '<section class="section"><h2>Projects</h2><p class="section-note">Projects that are in use cannot be removed, so old tasks keep their label.</p>' + projectTable("qa") + projectTable("automation") + projectForm + "</section>";
  }

  // ---------- access (Admin, Member, or both) ----------
  function openAccessDialog(userId) {
    var t = team(), m = roleIn(t, userId), f = $("access-form");
    f.dataset.user = userId;
    $("access-title").textContent = "Access for " + userName(userId);
    f.admin.checked = !!m.admin; f.member.checked = !!m.member;
    var n = t.entries.filter(function (e) { return e.owner === userId; }).length;
    $("access-note").textContent = n ? userName(userId) + " has " + plural(n, "task", "tasks") + ". Without Member access they stay in the team's numbers, but cannot be added to or edited." : "";
    $("access-error").textContent = "";
    $("access-dialog").showModal();
    f.admin.focus();
  }
  // ---------- link an email to a person who has no account yet ----------
  function noAccount(t, name) {
    return db.users.filter(function (u) { return !u.email && roleIn(t, u.id) && u.name.toLowerCase() === name.toLowerCase(); })[0] || null;
  }
  function openLinkDialog(userId) {
    var t = team(), f = $("link-form"), name = userName(userId);
    var n = t.entries.filter(function (e) { return e.owner === userId; }).length;
    f.dataset.user = userId;
    $("link-title").textContent = "Link an email to " + name;
    $("link-note").textContent = name + " has no account yet. Create an invite for their email, then send them its link. When they join " + t.name + " with it, they take over " + name + "'s " + (n ? plural(n, "task", "tasks") + " and " : "") + "capacity.";
    f.email.value = ""; f.email.removeAttribute("aria-invalid");
    $("link-error").textContent = "";
    $("link-dialog").showModal();
    f.email.focus();
  }
  function saveAccess(ev) {
    ev.preventDefault();
    var f = $("access-form"), t = team(), m = roleIn(t, f.dataset.user), err = $("access-error");
    var next = { admin: f.admin.checked, member: f.member.checked };
    if (!next.admin && !next.member) { err.textContent = "Choose at least one: Admin or Member. To take someone out of the team, use Remove."; f.admin.focus(); return; }
    var otherAdmins = t.members.filter(function (x) { return x.admin && x !== m; }).length;
    if (m.admin && !next.admin && !otherAdmins) { err.textContent = t.name + " needs at least one admin. Give someone else Admin first."; f.admin.focus(); return; }
    m.admin = next.admin; m.member = next.member;
    save(); $("access-dialog").close(); render();
    toast("Access saved: " + userName(m.userId) + " is now " + accessWords(m) + ".");
  }

  // ---------- settings ----------
  function listPref() { var u = me(); return (u && u.prefs && u.prefs.lists) || "smart"; }
  function themePref() { var v = null; try { v = localStorage.getItem("qa-theme-pref"); } catch (e) {} return v === "light" || v === "dark" ? v : "system"; }
  function applyTheme(mode) {
    var dark = mode === "dark" || (mode === "system" && window.matchMedia("(prefers-color-scheme: dark)").matches);
    document.documentElement.dataset.theme = dark ? "dark" : "light";
  }
  window.matchMedia("(prefers-color-scheme: dark)").addEventListener("change", function () { if (themePref() === "system") applyTheme("system"); });
  function radioList(name, items, value) {
    return items.map(function (it) {
      return '<label class="check"><input type="radio" name="' + name + '" value="' + it.value + '"' + (it.value === value ? " checked" : "") + '><span>' + esc(it.label) + (it.hint ? "<small>" + esc(it.hint) + "</small>" : "") + "</span></label>";
    }).join("");
  }
  function renderSettings() {
    var u = me(), t = team(), a = myAccess();
    var themeSeg = '<div class="seg">' + [["system", "Same as device"], ["light", "Light"], ["dark", "Dark"]].map(function (o) {
      return '<label><input type="radio" name="theme" value="' + o[0] + '"' + (themePref() === o[0] ? " checked" : "") + "><span>" + o[1] + "</span></label>";
    }).join("") + "</div>";
    return '<div class="page-head"><div><h1>Settings</h1><p>Your name, how the app looks, and how task lists open. These apply to you only.</p></div></div>' +
      '<form id="settings-form" class="settings" novalidate>' +
      '<div class="set-row"><h2 id="set-profile">Profile</h2><div class="set-field">' +
        '<label class="field"><span>Name</span><input name="name" value="' + esc(u.name) + '" maxlength="40" autocomplete="name"></label>' +
        '<p class="set-note">Email: ' + (u.email ? esc(u.email) : "not set yet, this account came from the spreadsheet import") + "</p>" +
        '<p class="set-note">Access in ' + esc(t.name) + ": <b>" + esc(accessText(a)) + "</b>. " + (isAdmin() ? 'Change it on the <a href="#/team">Team</a> page.' : "An admin can change it on the Team page.") + "</p></div></div>" +
      '<div class="set-row" role="group" aria-labelledby="set-theme"><h2 id="set-theme">Theme</h2><div class="set-field">' + themeSeg + '<p class="set-note">Same as device is the default: the app follows the light or dark setting of your computer or phone.</p></div></div>' +
      '<div class="set-row" role="group" aria-labelledby="set-lists"><h2 id="set-lists">Task lists open with</h2><div class="set-field set-radios">' + radioList("lists", [
        { value: "smart", label: "Unfinished tickets open", hint: "Tickets where every task is Done start closed. Default." },
        { value: "all", label: "All tickets open" },
        { value: "none", label: "All tickets closed", hint: "One line per task: owner, environment, status." }
      ], listPref()) + "</div></div>" +
      '<div class="set-foot"><p class="form-error" id="settings-error" role="alert"></p><button type="submit" class="btn btn-primary">Save settings</button></div></form>';
  }
  function saveSettings(f) {
    var name = f.name.value.trim(), err = $("settings-error");
    f.name.removeAttribute("aria-invalid");
    if (!name) { f.name.setAttribute("aria-invalid", "true"); err.textContent = "Enter your name. It shows on your tasks."; f.name.focus(); return; }
    var u = me(); u.name = name; u.prefs = u.prefs || {}; u.prefs.lists = f.querySelector('input[name="lists"]:checked').value;
    var mode = f.querySelector('input[name="theme"]:checked').value;
    try { if (mode === "system") localStorage.removeItem("qa-theme-pref"); else localStorage.setItem("qa-theme-pref", mode); } catch (e) {}
    applyTheme(mode);
    ui.groupOpen = {};
    save(); render(); toast("Settings saved.");
  }

  // ---------- export ----------
  function exportDefaults() {
    var keys = ["qa", "automation"].map(function (k) { var n = currentSprintName(k); return n ? k + "|" + n : null; }).filter(Boolean);
    var s = current(MAIN) || current("automation");
    return { what: "tasks", sprints: keys, months: [s ? monthOf(s) : todayISO().slice(0, 7)], tracks: ["qa", "automation"], owners: people(),
      statuses: STATUSES.concat([""]), envs: ENVS.concat([""]), priorities: PRIORITIES.concat([""]), project: "", from: "", to: "", q: "", missing: false, offday: true, format: "csv" };
  }
  function exp() { if (!ui.exp) ui.exp = exportDefaults(); return ui.exp; }
  function exportFromFilters() {
    var r = currentRoute(), f = ui.filters, x = exportDefaults();
    x.tracks = [r.name];
    x.sprints = currentSprintName(r.name) ? [r.name + "|" + currentSprintName(r.name)] : [];
    if (f.owner) x.owners = [f.owner]; else if (f.mine) x.owners = [db.session.userId];
    if (f.status) x.statuses = [f.status];
    x.project = f.project; x.from = f.from; x.to = f.to; x.q = f.q; x.missing = f.missing;
    if (f.env) x.envs = [f.env];
    if (f.priority) x.priorities = [f.priority];
    guardThen(function () { ui.exp = x; go("#/export"); });
  }
  function exportTasks(x) {
    var t = team();
    var startOf = sprintStarts();
    return t.entries.filter(function (e) {
      if (x.sprints.indexOf(e.track + "|" + e.sprint) < 0 || x.tracks.indexOf(e.track) < 0 || x.owners.indexOf(e.owner) < 0) return false;
      if (x.statuses.indexOf(e.status || "") < 0) return false;
      if (x.envs.indexOf(e.env || "") < 0 || x.priorities.indexOf(e.priority || "") < 0) return false;
      if (!x.offday && isOffDay(e)) return false;
      if (x.project && e.project !== x.project) return false;
      if (x.from && (!e.start || e.start < x.from)) return false;
      if (x.to && (!e.start || e.start > x.to)) return false;
      if (x.missing && !(e.status === "Done" && e.actual == null)) return false;
      if (!matchesQuery(e, x.q)) return false;
      return true;
    }).sort(function (a, b) { return (startOf[a.track + "|" + a.sprint] || "").localeCompare(startOf[b.track + "|" + b.sprint] || "") || a.id - b.id; });
  }
  function sprintStarts() { var m = {}; team().sprints.forEach(function (s) { m[sprintTrack(s) + "|" + s.name] = s.start; }); return m; }
  function exportCapacity(x) {
    var t = team();
    return t.capacity.filter(function (c) { return x.months.indexOf(c.month) >= 0 && x.owners.indexOf(c.member) >= 0; })
      .sort(function (a, b) { return a.month.localeCompare(b.month) || userName(a.member).localeCompare(userName(b.member)); });
  }
  // Spreadsheet apps run cells that start with = + - @ as formulas; a leading apostrophe keeps them as text.
  function csvCell(v) {
    if (v == null) return "";
    if (typeof v === "number") return String(Math.round(v * 100) / 100);
    var s = String(v);
    if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
    return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  }
  function expRow(id, label, body, opts) {
    opts = opts || {};
    return '<div class="exp-row"' + (opts.tasksOnly ? " data-tasks-only" + (exp().what === "capacity" ? " hidden" : "") : "") + (opts.capOnly ? " data-cap-only" + (exp().what === "capacity" ? "" : " hidden") : "") + ' role="group" aria-labelledby="xl-' + id + '">' +
      '<div class="exp-label"><span id="xl-' + id + '">' + esc(label) + "</span>" +
      '</div><div class="exp-field">' + body + "</div></div>";
  }
  // Multi-select dropdown: a button that sums up the choice and opens a list of checkboxes.
  function msel(name, rowId, items, chosen, allWord) {
    return '<div class="msel" data-all="' + esc(allWord) + '"><button type="button" class="msel-btn" data-action="msel-toggle" aria-expanded="false" aria-controls="ms-' + name + '" aria-labelledby="xl-' + rowId + ' mv-' + name + '">' +
      '<span class="msel-val" id="mv-' + name + '"></span></button>' +
      '<div class="msel-pop" id="ms-' + name + '" hidden><div class="msel-tools"><button type="button" class="btn btn-quiet btn-small" data-action="exp-all" data-group="' + name + '">Select all</button>' +
      '<button type="button" class="btn btn-quiet btn-small" data-action="exp-none" data-group="' + name + '">Clear</button></div><div class="msel-list">' +
      items.map(function (it) {
        return '<label class="check"><input type="checkbox" name="' + name + '" value="' + esc(it.value) + '" data-short="' + esc(it.short || it.label) + '"' + (chosen.indexOf(it.value) >= 0 ? " checked" : "") + "> " + esc(it.label) + "</label>";
      }).join("") + "</div></div></div>";
  }
  function mselSummary(box) {
    var all = box.querySelectorAll("input[type=checkbox]"), on = Array.prototype.filter.call(all, function (c) { return c.checked; });
    if (!on.length) return "None selected";
    if (on.length === all.length && all.length > 1) return box.dataset.all;
    var names = on.map(function (c) { return c.dataset.short; });
    return names.length <= 2 ? names.join(", ") : names[0] + ", " + names[1] + " and " + (names.length - 2) + " more";
  }
  function syncMsel(root) { (root || view).querySelectorAll(".msel").forEach(function (b) { b.querySelector(".msel-val").textContent = mselSummary(b); }); }
  function closeMsel(except) {
    view.querySelectorAll(".msel-btn[aria-expanded=true]").forEach(function (b) {
      if (b === except) return;
      b.setAttribute("aria-expanded", "false"); $(b.getAttribute("aria-controls")).hidden = true;
    });
  }
  function expSeg(name, items, value) {
    return '<div class="seg">' + items.map(function (w) { return '<label><input type="radio" name="' + name + '" value="' + w[0] + '"' + (value === w[0] ? " checked" : "") + "><span>" + w[1] + "</span></label>"; }).join("") + "</div>";
  }
  function downloadLabel(x) { return x.format === "xlsx" ? "Download Excel file" : "Download CSV"; }
  function renderExport() {
    var x = exp(), t = team();
    var head = '<div class="page-head"><div><h1>Export</h1><p>Download tasks or capacity as a CSV or Excel file.</p></div></div>';
    if (!t.sprints.length) return head + noSprintBlock();
    var sprintItems = function (track) { return sprints(track).slice().sort(function (a, b) { return b.start.localeCompare(a.start); }).map(function (s) { return { value: track + "|" + s.name, label: sprintLabel(s), short: s.name }; }); };
    var peopleItems = people().map(function (id) { return { value: id, label: userName(id) + (id === db.session.userId ? " (you)" : ""), short: userName(id) }; });
    var valueItems = function (values, none) { return values.map(function (s) { return { value: s, label: s }; }).concat([{ value: "", label: none }]); };
    var statusItems = valueItems(STATUSES, "No status");
    var projects = uniq(t.projects.qa.concat(t.projects.automation, t.entries.map(function (e) { return e.project; }).filter(Boolean)));
    return head + '<form id="export-form" class="export-form" onsubmit="return false">' +
      expRow("data", "Data", expSeg("exp-what", [["tasks", "Tasks"], ["capacity", "Capacity"]], x.what)) +
      expRow("format", "File type", expSeg("exp-format", [["csv", "CSV"], ["xlsx", "Excel (.xlsx)"]], x.format)) +
      expRow("month", "Months", msel("exp-month", "month", capMonths().map(function (m) { return { value: m, label: monthLabel(m) }; }), x.months, "All months"), { capOnly: true }) +
      (!sprints("qa").length ? "" : expRow("sprint-qa", "QA task sprints", msel("exp-sprint-qa", "sprint-qa", sprintItems("qa"), x.sprints, "All QA task sprints"), { tasksOnly: true })) +
      (!sprints("automation").length ? "" : expRow("sprint-au", "Automation sprints", msel("exp-sprint-automation", "sprint-au", sprintItems("automation"), x.sprints, "All automation sprints"), { tasksOnly: true })) +
      expRow("owner", "People", msel("exp-owner", "owner", peopleItems, x.owners, "Everyone")) +
      expRow("track", "Type", msel("exp-track", "track", [{ value: "qa", label: "QA tasks" }, { value: "automation", label: "Automation" }], x.tracks, "QA tasks and automation"), { tasksOnly: true }) +
      expRow("status", "Status", msel("exp-status", "status", statusItems, x.statuses, "Any status"), { tasksOnly: true }) +
      expRow("env", "Environment", msel("exp-env", "env", valueItems(ENVS, "No environment"), x.envs, "Any environment"), { tasksOnly: true }) +
      expRow("priority", "Priority", msel("exp-priority", "priority", valueItems(PRIORITIES, "No priority"), x.priorities, "Any priority"), { tasksOnly: true }) +
      expRow("more", "More criteria", '<div class="exp-more">' +
        '<label class="field"><span>Project</span><select name="exp-project">' + options(projects, x.project, "Any project") + "</select></label>" +
        '<label class="field"><span>Started from</span><input type="date" name="exp-from" value="' + esc(x.from) + '"></label>' +
        '<label class="field"><span>Started until</span><input type="date" name="exp-to" value="' + esc(x.to) + '"></label>' +
        '<label class="field"><span>Search</span><input type="search" name="exp-q" placeholder="Ticket, title, person, status, project, env, priority" value="' + esc(x.q) + '"></label></div>' +
        '<div class="exp-checks"><label class="check"><input type="checkbox" name="exp-offday"' + (x.offday ? " checked" : "") + "> Include off days</label>" +
        '<label class="check"><input type="checkbox" name="exp-missing"' + (x.missing ? " checked" : "") + "> Only done tasks without actual hours</label></div>", { tasksOnly: true }) +
      '<div class="exp-foot"><div><p id="export-summary" role="status">' + esc(exportSummary(x)) + '</p><p class="hint" id="export-cols">Columns: ' + esc(exportCols(x).join(", ")) + "</p>" +
      '<p class="form-error" id="export-error" role="alert"></p></div>' +
      '<button type="button" class="btn btn-primary" id="export-download" data-action="download-export">' + downloadLabel(x) + "</button></div></form>";
  }
  function exportCols(x) { return x.what === "capacity" ? CSV_CAP_COLS : CSV_TASK_COLS; }
  function readExportForm() {
    var f = $("export-form"); if (!f) return;
    var x = exp(), vals = function (n) { return Array.prototype.filter.call(f.querySelectorAll('input[name="' + n + '"]'), function (c) { return c.checked; }).map(function (c) { return c.value; }); };
    x.what = f.querySelector('input[name="exp-what"]:checked').value;
    x.format = f.querySelector('input[name="exp-format"]:checked').value;
    x.sprints = vals("exp-sprint-qa").concat(vals("exp-sprint-automation")); x.months = vals("exp-month"); x.tracks = vals("exp-track"); x.owners = vals("exp-owner"); x.statuses = vals("exp-status"); x.envs = vals("exp-env"); x.priorities = vals("exp-priority");
    x.project = f.querySelector('[name="exp-project"]').value; x.from = f.querySelector('[name="exp-from"]').value; x.to = f.querySelector('[name="exp-to"]').value;
    x.q = f.querySelector('[name="exp-q"]').value; x.offday = f.querySelector('[name="exp-offday"]').checked; x.missing = f.querySelector('[name="exp-missing"]').checked;
    f.querySelectorAll("[data-tasks-only]").forEach(function (d) { d.hidden = x.what === "capacity"; });
    f.querySelectorAll("[data-cap-only]").forEach(function (d) { d.hidden = x.what !== "capacity"; });
    $("export-summary").textContent = exportSummary(x);
    $("export-cols").textContent = "Columns: " + exportCols(x).join(", ");
    $("export-download").textContent = downloadLabel(x);
    $("export-error").textContent = "";
    syncMsel(f);
  }
  function exportRows(x) {
    if (x.what === "capacity") {
      return [CSV_CAP_COLS].concat(exportCapacity(x).map(function (c) {
        var mine = work(inMonth(c.month)).filter(function (e) { return e.owner === c.member; });
        var av = available(c), act = sum(mine, "actual");
        return [monthLabel(c.month), userName(c.member), Number(c.workingDays), Number(c.hoursPerDay), Number(c.leaveDays), av, sum(mine, "est"), act, av - act, av ? Math.round(act / av * 100) : 0];
      }));
    }
    return [CSV_TASK_COLS].concat(exportTasks(x).map(function (e) {
      return [e.sprint, TRACK_ONE[e.track], isOffDay(e) || noTicket(e) ? "" : e.ticket, e.title, e.project, userName(e.owner), e.env, e.status, e.priority,
        e.start, e.end, e.est, e.actual, e.url, (e.links || []).join(" "), e.notes];
    }));
  }
  function buildCsv(rows) {
    return "﻿" + rows.map(function (r) { return r.map(csvCell).join(","); }).join("\r\n") + "\r\n";
  }

  // Excel file written in the browser: a zip (stored, not compressed) holding the minimum SpreadsheetML parts.
  // No library and no network request. Header row is bold, frozen, and has a filter.
  var CRC_TABLE = (function () { var t = [], c, n, k; for (n = 0; n < 256; n++) { c = n; for (k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
  function crc32(b) { var c = 0xFFFFFFFF; for (var i = 0; i < b.length; i++) c = CRC_TABLE[(c ^ b[i]) & 0xFF] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; }
  function zipStore(files) {
    var enc = new TextEncoder(), parts = [], central = [], offset = 0;
    files.forEach(function (f) {
      var name = enc.encode(f.name), data = enc.encode(f.text), crc = crc32(data), n = data.length;
      var h = new DataView(new ArrayBuffer(30));
      h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint16(6, 0x0800, true); h.setUint16(8, 0, true);
      h.setUint16(10, 0, true); h.setUint16(12, 0x21, true); h.setUint32(14, crc, true); h.setUint32(18, n, true); h.setUint32(22, n, true);
      h.setUint16(26, name.length, true); h.setUint16(28, 0, true);
      parts.push(new Uint8Array(h.buffer), name, data);
      var c = new DataView(new ArrayBuffer(46));
      c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true); c.setUint16(6, 20, true); c.setUint16(8, 0x0800, true); c.setUint16(10, 0, true);
      c.setUint16(12, 0, true); c.setUint16(14, 0x21, true); c.setUint32(16, crc, true); c.setUint32(20, n, true); c.setUint32(24, n, true);
      c.setUint16(28, name.length, true); c.setUint32(42, offset, true);
      central.push(new Uint8Array(c.buffer), name);
      offset += 30 + name.length + n;
    });
    var size = central.reduce(function (a, b) { return a + b.length; }, 0), e = new DataView(new ArrayBuffer(22));
    e.setUint32(0, 0x06054b50, true); e.setUint16(8, files.length, true); e.setUint16(10, files.length, true); e.setUint32(12, size, true); e.setUint32(16, offset, true);
    return new Blob(parts.concat(central, [new Uint8Array(e.buffer)]), { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
  }
  // Excel calls a file with a cell over 32,767 characters damaged, so a longer text is cut.
  function xmlText(v) { v = String(v); if (v.length > 32767) v = v.slice(0, 32766) + "…"; return v.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;"); }
  function colName(i) { var s = ""; i++; while (i > 0) { var m = (i - 1) % 26; s = String.fromCharCode(65 + m) + s; i = Math.floor((i - 1) / 26); } return s; }
  function buildXlsx(rows, sheetName) {
    var NS = 'xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"', R = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
    var last = colName(rows[0].length - 1) + rows.length;
    var widths = rows[0].map(function (_, c) { return Math.min(60, Math.max(8, rows.reduce(function (m, r) { return Math.max(m, r[c] == null ? 0 : String(r[c]).length); }, 0) + 2)); });
    var data = rows.map(function (r, ri) {
      return '<row r="' + (ri + 1) + '">' + r.map(function (v, ci) {
        var ref = colName(ci) + (ri + 1), st = ri === 0 ? ' s="1"' : "";
        if (v == null || v === "") return "";
        if (typeof v === "number" && isFinite(v)) return '<c r="' + ref + '"' + st + "><v>" + Math.round(v * 100) / 100 + "</v></c>";
        return '<c r="' + ref + '"' + st + ' t="inlineStr"><is><t xml:space="preserve">' + xmlText(v) + "</t></is></c>";
      }).join("") + "</row>";
    }).join("");
    var head = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
    return zipStore([
      { name: "[Content_Types].xml", text: head + '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>' },
      { name: "_rels/.rels", text: head + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="' + R + '/officeDocument" Target="xl/workbook.xml"/></Relationships>' },
      { name: "xl/workbook.xml", text: head + "<workbook " + NS + ' xmlns:r="' + R + '"><sheets><sheet name="' + sheetName + '" sheetId="1" r:id="rId1"/></sheets><definedNames><definedName name="_xlnm._FilterDatabase" localSheetId="0" hidden="1">' + sheetName + "!$A$1:$" + last.replace(/(\d+)$/, "\$$1") + "</definedName></definedNames></workbook>" },
      { name: "xl/_rels/workbook.xml.rels", text: head + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="' + R + '/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="' + R + '/styles" Target="styles.xml"/></Relationships>' },
      { name: "xl/styles.xml", text: head + "<styleSheet " + NS + '><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>' },
      { name: "xl/worksheets/sheet1.xml", text: head + "<worksheet " + NS + '><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols>' +
        widths.map(function (w, i) { return '<col min="' + (i + 1) + '" max="' + (i + 1) + '" width="' + w + '" customWidth="1"/>'; }).join("") + "</cols><sheetData>" + data + '</sheetData><autoFilter ref="A1:' + last + '"/></worksheet>' }
    ]);
  }
  function exportFileName(x) {
    var keys = expKeys(x), cap = x.what === "capacity";
    var sp = keys.length === 1 ? slug(cap ? keys[0] : keys[0].split("|")[1]) : keys.length + (cap ? "-months" : "-sprints");
    return slug(team().name) + "-" + x.what + "-" + sp + "-" + todayISO() + "." + (x.format === "xlsx" ? "xlsx" : "csv");
  }
  // Capacity is chosen by month, tasks by sprint.
  function expKeys(x) { return x.what === "capacity" ? x.months || [] : x.sprints; }
  function exportSummary(x) {
    if (!expKeys(x).length) return x.what === "capacity" ? "Choose at least one month." : "Choose at least one sprint.";
    if (!x.owners.length) return "Choose at least one person.";
    if (x.what === "capacity") {
      var c = exportCapacity(x);
      return c.length ? plural(c.length, "capacity row", "capacity rows") + " from " + plural(uniq(c.map(function (r) { return r.month; })).length, "month", "months") + "." : "No capacity rows match. Capacity is only recorded for some months.";
    }
    if (!x.tracks.length) return "Choose QA tasks, Automation, or both.";
    if (!x.statuses.length) return "Choose at least one status.";
    if (!x.envs.length) return "Choose at least one environment.";
    if (!x.priorities.length) return "Choose at least one priority.";
    var list = exportTasks(x);
    if (!list.length) return "No tasks match these criteria. Choose more sprints, people or statuses.";
    return plural(list.length, "task", "tasks") + " from " + plural(uniq(list.map(function (e) { return e.track + "|" + e.sprint; })).length, "sprint", "sprints") + ", " + plural(uniq(list.map(function (e) { return e.owner; })).length, "person", "people") + ".";
  }
  function downloadExport() {
    readExportForm();
    var x = exp(), count = x.what === "capacity" ? exportCapacity(x).length : exportTasks(x).length;
    if (!expKeys(x).length || !x.owners.length || !count) { $("export-error").textContent = exportSummary(x); return; }
    var rows = exportRows(x), name = exportFileName(x);
    var blob = x.format === "xlsx" ? buildXlsx(rows, x.what === "capacity" ? "Capacity" : "Tasks") : new Blob([buildCsv(rows)], { type: "text/csv;charset=utf-8" });
    var a = document.createElement("a");
    a.href = URL.createObjectURL(blob); a.download = name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 1000);
    toast("Downloaded " + name + " (" + plural(count, x.what === "capacity" ? "row" : "task", x.what === "capacity" ? "rows" : "tasks") + ").");
  }

  // ---------- sticky page header ----------
  // The title and main action stay at the top while the list scrolls; the list's column header sticks just below it.
  var headIO = null, headRO = null;
  function setupStickyHead() {
    if (headIO) headIO.disconnect();
    if (headRO) headRO.disconnect();
    var h = view.querySelector(".page-head");
    if (!h) { document.documentElement.style.setProperty("--stick-top", "0px"); return; }
    var sentinel = document.createElement("div");
    sentinel.className = "stick-sentinel";
    h.parentNode.insertBefore(sentinel, h);
    headIO = new IntersectionObserver(function (es) { h.classList.toggle("is-stuck", !es[0].isIntersecting); });
    headIO.observe(sentinel);
    headRO = new ResizeObserver(function () {
      document.documentElement.style.setProperty("--stick-top", (getComputedStyle(h).position === "sticky" ? h.offsetHeight : 0) + "px");
    });
    headRO.observe(h);
  }

  // ---------- routing ----------
  var APP_ROUTES = ["dashboard", "mine", "qa", "automation", "capacity", "export", "sprints", "team", "settings"];
  var TITLES = { dashboard: "Dashboard", mine: "My work", qa: "QA tasks", automation: "Automation", capacity: "Capacity", export: "Export", sprints: "Sprints", team: "Team", settings: "Settings" };
  function currentRoute() {
    var h = location.hash.replace(/^#\/?/, "");
    if (h.indexOf("ticket/") === 0) return { name: "ticket", code: decodeURIComponent(h.slice(7)) };
    if (h === "login" || h === "teams") return { name: h };
    return { name: APP_ROUTES.indexOf(h) >= 0 ? h : "dashboard" };
  }
  function go(hash) { ui.skipGuard = true; if (location.hash !== hash) location.hash = hash; else { ui.skipGuard = false; render(); } }

  function render() {
    if (forcedState === "loading" || forcedState === "error" || !window.QA_DATA) {
      authEl.hidden = true; appEl.hidden = false;
      sidebar.innerHTML = wordmarkHtml("QA", "Task Manager");
      view.innerHTML = forcedState === "loading"
        ? '<section class="state" aria-busy="true"><h2>Loading sprint data</h2><p>Fetching tasks for your team.</p><div class="loading-rows" aria-hidden="true"><span></span><span></span><span></span></div></section>'
        : stateBlock("error", "Could not load sprint data", "The server did not respond, so nothing was changed. Check your connection, then try again.", '<a class="btn" href="./">Try again</a>');
      return;
    }
    var jm = location.hash.match(/^#\/join\/(.+)$/);
    if (jm) {
      ui.inviteCode = cleanCode(decodeURIComponent(jm[1]));
      // A link that was used or cancelled says so, instead of quietly showing a plain sign-in page.
      ui.inviteGone = !inviteByCode(ui.inviteCode);
      if (ui.inviteGone) ui.inviteCode = null;
      return go(me() ? "#/teams" : "#/login");
    }
    var r = currentRoute(), u = me();
    if (!u) { if (r.name !== "login") return go("#/login"); return showAuth(renderLogin(), "Sign in"); }
    if (r.name === "login") return go(team() ? "#/dashboard" : "#/teams");
    if (r.name === "teams" || !team() || !roleIn(team(), u.id)) {
      if (r.name !== "teams") { db.session.teamId = null; save(); return go("#/teams"); }
      return showAuth(renderTeams(), "Choose a team");
    }
    authEl.hidden = true; authEl.innerHTML = ""; appEl.hidden = false;
    appEl.querySelector("main").id = "main";
    renderSidebar(r.name);
    var html = r.name === "qa" || r.name === "automation" ? renderWork(r.name) : r.name === "mine" ? renderMine() : r.name === "capacity" ? renderCapacity() : r.name === "export" ? renderExport() :
      r.name === "sprints" ? renderSprints() : r.name === "team" ? renderTeam() : r.name === "settings" ? renderSettings() : r.name === "ticket" ? renderTicket(r.code) : renderDashboard();
    view.innerHTML = html;
    addCrumbs(r);
    syncMsel();
    setupStickyHead();
    document.title = (r.name === "ticket" ? r.code.split("\n")[0] : TITLES[r.name]) + " - " + team().name + " - QA Task Manager";
  }
  // Breadcrumb: team, then page, then the ticket when one is open. The team links to its dashboard.
  function addCrumbs(r) {
    var h = view.querySelector(".page-head"); if (!h) return;
    var items = [{ label: team().name, href: "#/dashboard" }];
    if (r.name === "ticket") {
      var p = ticketParent(team().entries.filter(function (e) { return e.ticket === r.code; }));
      items.push({ label: TITLES[p], href: "#/" + p }, { label: r.code.split("\n")[0] });
    } else items.push({ label: TITLES[r.name] });
    var nav = '<nav class="crumbs" aria-label="Breadcrumb"><ol>' + items.map(function (it, i) {
      return "<li>" + (i < items.length - 1 ? '<a href="' + it.href + '">' + esc(it.label) + "</a>" : '<span aria-current="page">' + esc(it.label) + "</span>") + "</li>";
    }).join("") + "</ol></nav>";
    var slot = h.querySelector(".crumb-slot");
    if (slot) slot.outerHTML = nav;
    else h.insertAdjacentHTML("afterbegin", nav);
  }
  function showAuth(html, title) {
    appEl.hidden = true; authEl.hidden = false; view.innerHTML = "";
    // Only one element may carry id="main": the app's main is renamed while the auth screen shows.
    appEl.querySelector("main").id = "main-app";
    authEl.innerHTML = '<main class="auth" id="main" tabindex="-1">' + html + "</main>";
    document.title = title + " - QA Task Manager";
  }

  // ---------- entry dialog ----------
  function knownTicket(code) {
    var c = code.trim().toLowerCase();
    if (!c) return null;
    var list = team().entries.filter(function (e) { return !isOffDay(e) && e.ticket.toLowerCase() === c; });
    return list.length ? list : null;
  }
  function formTrack() { var r = entryForm.querySelector('input[name="track"]:checked'); return r ? r.value : "qa"; }
  function setTrack(t) { entryForm.querySelectorAll('input[name="track"]').forEach(function (r) { r.checked = r.value === t; }); }
  function setProjectOptions(track, selected) {
    var list = team().projects[track].slice();
    if (selected && list.indexOf(selected) < 0) list.push(selected);
    entryForm.project.innerHTML = options(list, selected || "", "Choose a project");
    setSprintOptions(track, entryForm.dataset.track === track ? entryForm.sprint.value : null);
  }
  // Each type lists only its own open sprints; the default is the sprint selected on that type's page.
  function setSprintOptions(track, selected) {
    var open = sprints(track).filter(function (s) { return !s.closed; }).sort(function (a, b) { return b.start.localeCompare(a.start); });
    var names = open.map(function (s) { return s.name; }), n = currentSprintName(track);
    var pick = selected && names.indexOf(selected) >= 0 ? selected : names.indexOf(n) >= 0 ? n : names[0];
    entryForm.sprint.innerHTML = options(open.map(function (s) { return { value: s.name, label: sprintLabel(s) }; }), pick);
    entryForm.dataset.track = track;
  }
  function applyOffDay() {
    var off = entryForm.project.value === OFFDAY;
    entryForm.querySelectorAll("[data-ticket-field]").forEach(function (el) { el.hidden = off; });
    $("offday-hint").hidden = !off;
    entryForm.env.closest(".field").hidden = off;
    [entryForm.est, entryForm.actual].forEach(function (inp) { if (off) inp.value = "0"; inp.disabled = off; });
    updateMoreSummary();
  }
  function updateMoreSummary() {
    var bits = [];
    var links = (entryForm.project.value === OFFDAY ? [] : [entryForm.url.value].concat(entryForm.links.value.split("\n"))).filter(function (s) { return s.trim(); }).length;
    if (links) bits.push(plural(links, "link", "links"));
    if (entryForm.notes.value.trim()) bits.push("notes");
    if (entryForm.sprint.value && entryForm.sprint.value !== currentSprintName(formTrack())) bits.push(entryForm.sprint.value);
    $("form-more-summary").textContent = bits.length ? "(" + bits.join(", ") + ")" : "";
  }
  function openEntryDialog(entry, preset) {
    var e = entry || preset || {}, track = e.track || "qa", p = entry ? ui.pending[entry.id] || {} : {};
    ui.editingId = entry ? entry.id : null;
    $("entry-dialog-title").textContent = entry ? "Edit " + entryLabel(entry) : preset && preset.ticket ? "New task from " + preset.ticket : "New task";
    $("entry-submit").textContent = entry ? "Save changes" : "Add task";
    $("entry-owner").textContent = "Owner: " + me().name + " (you)";
    setTrack(track);
    var needsTicket = !!entry && noTicket(entry);
    entryForm.ticket.value = needsTicket ? "" : e.ticket || "";
    entryForm.title.value = e.title || "";
    entryForm.url.value = e.url || "";
    entryForm.links.value = (e.links || []).join("\n");
    var defProject = e.project || (track === "automation" && !entry && team().projects.automation.indexOf("Automation Test") >= 0 ? "Automation Test" : "");
    setProjectOptions(track, defProject);
    setSprintOptions(track, e.sprint);
    // An imported row may lack environment, status or priority; the form asks for them instead of guessing.
    var env = e.env || (entry && !isOffDay(entry) ? "" : "Dev"), status = p.status || e.status || (entry ? "" : "To Do"), priority = e.priority || (entry ? "" : "Medium");
    entryForm.env.innerHTML = options(ENVS, env, env ? null : "Choose an environment");
    entryForm.priority.innerHTML = options(PRIORITIES, priority, priority ? null : "Choose a priority");
    entryForm.status.innerHTML = options(STATUSES, status, status ? null : "Choose a status");
    entryForm.start.value = e.start || "";
    entryForm.end.value = e.end || "";
    entryForm.est.value = e.est == null ? "" : e.est;
    entryForm.actual.value = p.actual !== undefined ? p.actual : e.actual == null ? "" : e.actual;
    entryForm.notes.value = e.notes || "";
    entryForm.ticket.readOnly = !!entry && !isOffDay(entry) && !needsTicket;
    // A ticket preset by the ticket page or Copy as Prod task keeps its preset values, so the hint only names the ticket.
    var presetKnown = !entry && preset && preset.ticket ? knownTicket(preset.ticket) : null;
    $("ticket-hint").textContent = needsTicket ? "This task was imported without a ticket. Enter its ticket to save it." : entry ? "A saved task keeps its ticket. To use another ticket, delete this task and add a new one."
      : presetKnown ? "Known ticket with " + plural(presetKnown.length, "task", "tasks") + "."
      : preset && preset.ticket ? "New ticket. It is created when you add the task."
      : "Type a known ticket to fill in its title, link and project.";
    $("ticket-list").innerHTML = uniq(work(team().entries).map(function (x) { return x.ticket; })).sort().map(function (c) { return '<option value="' + esc(c) + '"></option>'; }).join("");
    entryForm.querySelector('[data-action="delete-entry"]').hidden = !entry;
    entryForm.querySelector('[data-action="duplicate-prod"]').hidden = !(entry && entry.env === "Dev" && !isOffDay(entry));
    $("form-more").open = false;
    clearErrors(entryForm, "form-error");
    applyOffDay();
    // What the form held when it opened, so Copy as Prod task can tell whether edits would be dropped.
    ui.entryOpened = JSON.stringify(readEntryForm());
    entryDialog.showModal();
    (entry ? entryForm.status : entryForm.ticket).focus();
  }
  function clearErrors(form, errId) {
    $(errId).textContent = "";
    form.querySelectorAll("[aria-invalid]").forEach(function (el) { el.removeAttribute("aria-invalid"); });
  }
  function onTicketTyped() {
    if (entryForm.ticket.readOnly) return;
    var code = entryForm.ticket.value.trim(), hint = $("ticket-hint");
    if (!code) { hint.textContent = "Type a known ticket to fill in its title, link and project."; return; }
    var list = knownTicket(code);
    if (list) {
      var last = list.slice().sort(function (a, b) { return b.id - a.id; })[0];
      var t = list.filter(function (e) { return e.title; })[0], u = list.filter(function (e) { return e.url; })[0];
      if (!entryForm.title.value && t) entryForm.title.value = t.title;
      if (!entryForm.url.value && u) entryForm.url.value = u.url;
      setTrack(last.track); setProjectOptions(last.track, last.project);
      hint.textContent = "Known ticket with " + plural(list.length, "task", "tasks") + ". Type, title, link and project were filled in.";
    } else {
      var proj = PREFIX_PROJECT[code.split("-")[0].toUpperCase()];
      if (proj && !entryForm.project.value) {
        var tr = proj === "Automation Test" ? "automation" : formTrack();
        setTrack(tr); setProjectOptions(tr, team().projects[tr].indexOf(proj) >= 0 ? proj : "");
      }
      hint.textContent = "New ticket. It is created when you add the task.";
    }
    applyOffDay();
  }
  function readEntryForm() {
    var off = entryForm.project.value === OFFDAY;
    return {
      track: formTrack(), ticket: off ? "" : entryForm.ticket.value.trim(), title: off ? null : entryForm.title.value.trim() || null, url: off ? null : entryForm.url.value.trim() || null,
      links: off ? [] : entryForm.links.value.split(/\s*\n\s*/).map(function (s) { return s.trim(); }).filter(Boolean),
      project: entryForm.project.value, sprint: entryForm.sprint.value, env: off ? null : entryForm.env.value, priority: entryForm.priority.value, status: entryForm.status.value,
      start: entryForm.start.value || null, end: entryForm.end.value || null,
      est: off ? 0 : numOrNull(entryForm.est.value), actual: off ? 0 : numOrNull(entryForm.actual.value), notes: entryForm.notes.value.trim() || null
    };
  }
  function validateEntry(d) {
    clearErrors(entryForm, "form-error");
    var problems = [];
    var bad = function (el, msg) { el.setAttribute("aria-invalid", "true"); problems.push(msg); };
    if (d.project !== OFFDAY && (/^[-\s]*$/.test(d.ticket || "") || d.ticket.toLowerCase() === NO_TICKET.toLowerCase())) bad(entryForm.ticket, "Enter a ticket.");
    if (!d.project) bad(entryForm.project, "Choose a project.");
    if (d.project !== OFFDAY && !d.env) bad(entryForm.env, "Choose an environment.");
    if (!d.status) bad(entryForm.status, "Choose a status.");
    if (!d.priority) bad(entryForm.priority, "Choose a priority.");
    if (!d.sprint) bad(entryForm.sprint, "Every " + (d.track === "automation" ? "automation " : "") + "sprint is closed. Ask an admin to reopen or create one.");
    if (d.url && !isUrl(d.url)) bad(entryForm.url, "Ticket link must start with http:// or https://.");
    if (d.links.some(function (l) { return !isUrl(l); })) bad(entryForm.links, "Each other link must start with http:// or https://.");
    if (d.start && d.end && d.end < d.start) bad(entryForm.end, "End date cannot be before the start date.");
    if (d.est != null && (isNaN(d.est) || d.est < 0)) bad(entryForm.est, "Estimate cannot be negative.");
    if (d.actual != null && (isNaN(d.actual) || d.actual < 0)) bad(entryForm.actual, "Actual hours cannot be negative.");
    if (problems.length) {
      $("form-error").textContent = problems.join(" ");
      var first = entryForm.querySelector('[aria-invalid="true"]');
      if (first && first.closest("details")) first.closest("details").open = true;
      if (first) first.focus();
      return false;
    }
    return true;
  }
  function saveEntry(ev) {
    ev.preventDefault();
    var d = readEntryForm();
    if (!validateEntry(d)) return;
    var t = team(), isNew = !ui.editingId, label;
    if (!isNew) {
      var e = entryById(ui.editingId);
      if (!e || !canEdit(e)) { $("form-error").textContent = "You can only edit your own tasks in open sprints."; return; }
      if (d.project !== OFFDAY && !isOffDay(e)) {
        if (!noTicket(e)) d.ticket = e.ticket;
        else { var known = knownTicket(d.ticket); if (known) d.ticket = known[0].ticket; e.noId = false; }
      }
      Object.assign(e, d);
      delete ui.pending[e.id];
      label = entryLabel(e);
    } else {
      var existing = d.project === OFFDAY ? null : knownTicket(d.ticket);
      if (existing) d.ticket = existing[0].ticket;
      var x = Object.assign({ id: t.nextId++, owner: db.session.userId, noId: false }, d);
      t.entries.push(x);
      label = entryLabel(x);
    }
    // Title and ticket link belong to the ticket, so every task on it shows the new value.
    if (d.project !== OFFDAY) t.entries.forEach(function (x) { if (x.ticket === d.ticket && !isOffDay(x)) { x.title = d.title; x.url = d.url; } });
    save();
    entryDialog.close();
    setCurrentSprint(d.track, d.sprint);
    render();
    toast(isNew ? "Task added: " + label + "." : "Changes saved: " + label + ".");
  }

  // ---------- sprint dialog ----------
  // Next sprint of a type: starts after the last one and lasts the type's sprint length.
  function nextSprintDefaults(track, cad) {
    var list = sprints(track), c = cad || cadenceOf(track), n = c.n;
    var last = list.slice().sort(function (a, b) { return (a.end || "").localeCompare(b.end || ""); }).pop();
    var start = last ? parseISO(last.end) : parseISO(todayISO()), end;
    if (last) start.setUTCDate(start.getUTCDate() + 1);
    var dow = start.getUTCDay();
    if (c.unit === "months") {
      // From the 1st: whole calendar months. From another day: up to the day before the same date n months later.
      var y = start.getUTCFullYear(), m = start.getUTCMonth(), d = start.getUTCDate();
      var lastDay = new Date(Date.UTC(y, m + n + 1, 0)).getUTCDate();
      end = d === 1 ? new Date(Date.UTC(y, m + n, 0)) : new Date(Date.UTC(y, m + n, Math.min(d, lastDay) - 1));
    } else if (c.unit === "weeks") {
      // Weeks run Monday to Friday: start on the next Monday (for a new team on a weekday, this week's Monday), end on the last Friday.
      if (!last && dow !== 0 && dow !== 6) start.setUTCDate(start.getUTCDate() - (dow - 1));
      else if (dow !== 1) start.setUTCDate(start.getUTCDate() + ((8 - dow) % 7));
      end = new Date(start); end.setUTCDate(end.getUTCDate() + 7 * n - 3);
    } else {
      // Working days: start on the next weekday and count n weekdays.
      while (start.getUTCDay() === 0 || start.getUTCDay() === 6) start.setUTCDate(start.getUTCDate() + 1);
      end = new Date(start);
      for (var k = 1; k < n; ) { end.setUTCDate(end.getUTCDate() + 1); if (end.getUTCDay() !== 0 && end.getUTCDay() !== 6) k++; }
    }
    // The name continues this type's own numbering ("Sprint7" then "Sprint8"), whatever the sprint length.
    var st = toISO(start), en = toISO(end);
    var pm = last && /^(.*?)(\d+)$/.exec(last.name), prefix = pm ? pm[1] : "Sprint";
    var nums = list.map(function (s) { var m = /^(.*?)(\d+)$/.exec(s.name); return m && m[1] === prefix ? +m[2] : 0; });
    var n = Math.max.apply(null, nums.concat(0)) + 1, name = prefix + n;
    while (sprintByName(name, track)) name = prefix + ++n;
    return { name: name, start: st, end: en, workingDays: weekdaysBetween(st, en) };
  }
  function openSprintDialog(s, track) {
    ui.sprintTrack = s ? sprintTrack(s) : track || MAIN;
    var d = s || nextSprintDefaults(ui.sprintTrack);
    ui.editingSprint = s ? s.name : null;
    ui.workingDaysTouched = !!s;
    $("sprint-dialog-title").textContent = s ? "Edit " + s.name : ui.sprintTrack === "automation" ? "New automation sprint" : "New QA task sprint";
    $("sprint-submit").textContent = s ? "Save changes" : "Create sprint";
    sprintForm.name.value = d.name; sprintForm.start.value = d.start; sprintForm.end.value = d.end; sprintForm.workingDays.value = d.workingDays;
    updateWorkingDaysHint();
    clearErrors(sprintForm, "sprint-form-error");
    sprintDialog.showModal();
    sprintForm.name.focus();
  }
  function updateWorkingDaysHint() {
    var n = weekdaysBetween(sprintForm.start.value, sprintForm.end.value);
    $("working-days-hint").textContent = n + " weekdays between the dates. Lower it for public holidays.";
    var ordered = sprintForm.start.value && sprintForm.end.value && sprintForm.end.value >= sprintForm.start.value;
    $("sprint-capacity-month").textContent = ordered ? "Capacity month: " + monthLabel(monthOf({ start: sprintForm.start.value, end: sprintForm.end.value })) + "." : "";
    return n;
  }
  function saveSprint(ev) {
    ev.preventDefault();
    var name = sprintForm.name.value.trim(), start = sprintForm.start.value, end = sprintForm.end.value;
    var wd = numOrNull(sprintForm.workingDays.value);
    clearErrors(sprintForm, "sprint-form-error");
    var problems = [], bad = function (el, msg) { el.setAttribute("aria-invalid", "true"); problems.push(msg); };
    if (!name) bad(sprintForm.name, "Enter a name.");
    else if (sprints(ui.sprintTrack).some(function (s) { return s.name.toLowerCase() === name.toLowerCase() && s.name !== ui.editingSprint; })) bad(sprintForm.name, "Another " + (ui.sprintTrack === "automation" ? "automation " : "QA task ") + "sprint already has this name.");
    if (!start) bad(sprintForm.start, "Choose a start date.");
    if (!end) bad(sprintForm.end, "Choose an end date.");
    if (start && end && end < start) bad(sprintForm.end, "End date cannot be before the start date.");
    if (wd == null || isNaN(wd) || wd < 0 || wd > 31) bad(sprintForm.workingDays, "Working days must be between 0 and 31.");
    if (problems.length) { $("sprint-form-error").textContent = problems.join(" "); sprintForm.querySelector('[aria-invalid="true"]').focus(); return; }
    var t = team(), editing = ui.editingSprint, tr = ui.sprintTrack;
    if (editing) {
      var s = sprintByName(editing, tr), old = s.name;
      Object.assign(s, { name: name, start: start, end: end, workingDays: wd });
      if (old !== name) {
        t.entries.forEach(function (e) { if (e.track === tr && e.sprint === old) e.sprint = name; });
        if (currentSprintName(tr) === old) setCurrentSprint(tr, name);
      }
    } else {
      var ns = { track: tr, name: name, start: start, end: end, workingDays: wd, active: !sprints(tr).some(function (x) { return x.active; }), closed: false };
      t.sprints.push(ns);
      t.sprints.sort(function (a, b) { return a.start.localeCompare(b.start); });
      setCurrentSprint(tr, name);
    }
    save(); sprintDialog.close(); render();
    toast(editing ? "Changes saved: " + name + "." : "Sprint created: " + name + ".");
  }

  // ---------- drawer ----------
  function setMenu(open) {
    sidebar.classList.toggle("open", open);
    scrim.hidden = !open;
    menuBtn.setAttribute("aria-expanded", String(open));
    if (open) { var a = sidebar.querySelector("a, select, button"); if (a) a.focus(); }
  }
  menuBtn.addEventListener("click", function () { setMenu(!sidebar.classList.contains("open")); });
  scrim.addEventListener("click", function () { setMenu(false); menuBtn.focus(); });
  document.addEventListener("keydown", function (ev) {
    if (ev.key !== "Escape") return;
    var box = ev.target.closest && ev.target.closest(".msel"), btn = box && box.querySelector(".msel-btn[aria-expanded=true]");
    if (btn) { ev.stopPropagation(); closeMsel(); btn.focus(); }
  }, true);
  document.addEventListener("keydown", function (ev) { if (ev.key === "Escape" && sidebar.classList.contains("open") && !document.querySelector("dialog[open]")) { setMenu(false); menuBtn.focus(); } });
  sidebar.addEventListener("click", function (ev) { if (ev.target.closest(".nav-list a, .team-head a")) setMenu(false); });

  // ---------- theme ----------
  function toggleTheme() {
    var next = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
    document.documentElement.dataset.theme = next;
    try { localStorage.setItem("qa-theme-pref", next); } catch (e) {}
  }

  // ---------- sign in / teams ----------
  function signIn(userId) {
    db.session.userId = userId;
    ui.authMode = "signin";
    var ts = teamsOf(userId);
    db.session.teamId = ts.length === 1 && !invitesFor(me()).length ? ts[0].id : null;
    save();
    go(db.session.teamId ? "#/dashboard" : "#/teams");
    toast("Signed in as " + me().name + ".");
  }
  function ensureUser(name, email) {
    var u = db.users.filter(function (x) { return x.email && x.email.toLowerCase() === email.toLowerCase(); })[0];
    if (u) return u;
    var base = slug(name), id = base, i = 2;
    while (db.users.some(function (x) { return x.id === id; })) id = base + "-" + i++;
    u = { id: id, name: name, email: email };
    db.users.push(u);
    return u;
  }
  function resetUiForTeam() { ui.filters = clone(EMPTY_FILTERS); ui.trackFilters = {}; clearDrafts(); ui.filtersOpen = false; ui.exp = null; }

  // ---------- inline edits ----------
  function onInlineEdit(el) {
    var e = entryById(el.dataset.id);
    if (!e || !canEdit(e)) return;
    var p = ui.pending[e.id] || (ui.pending[e.id] = {});
    if (el.dataset.inline === "status") p.status = el.value || null;
    else { p.actual = el.value; el.removeAttribute("aria-invalid"); }
    if (!isChanged(e)) delete ui.pending[e.id];
    var li = el.closest("li");
    if (li) { li.classList.toggle("is-changed", isChanged(e)); var ca = li.querySelector(".c-act"); if (ca && !ca.contains(document.activeElement)) ca.innerHTML = actHtml(e); }
    var art = el.closest(".tgroup");
    if (art) ui.groupOpen[art.dataset.key] = true;
    updateSavebar();
  }
  function savePending(only) {
    var ids = Object.keys(ui.pending).filter(function (id) { var e = entryById(id); return e && canEdit(e) && isChanged(e) && (!only || +id === +only); });
    var bad = ids.filter(function (id) { var a = ui.pending[id].actual; return a !== undefined && a !== "" && (isNaN(Number(a)) || Number(a) < 0); });
    if (bad.length) {
      var perr = $("pending-error");
      if (perr) perr.textContent = "Actual hours must be 0 or more. Fix the highlighted " + (bad.length === 1 ? "field" : "fields") + ", then save.";
      bad.forEach(function (id) { var inp = $("ac-" + id); if (inp) inp.setAttribute("aria-invalid", "true"); });
      var f = $("ac-" + bad[0]); if (f) f.focus();
      return;
    }
    ids.forEach(function (id) {
      var e = entryById(id), p = ui.pending[id];
      if (p.status != null) e.status = p.status;
      if (p.actual !== undefined) e.actual = numOrNull(p.actual);
    });
    ids.forEach(function (id) { delete ui.pending[id]; });
    save(); render();
    if (only) { var eb = view.querySelector('[data-action="edit-entry"][data-id="' + only + '"]'); if (eb) eb.focus(); }
    toast(only ? "Saved " + entryLabel(entryById(only)) + "." : "Changes saved: " + plural(ids.length, "task", "tasks") + ".");
  }

  // ---------- events ----------
  document.addEventListener("click", function (ev) {
    // Clicking the empty part of a ticket header opens or closes it, like the arrow button.
    var head = ev.target.closest(".tg-head");
    if (head && !ev.target.closest("a, button, select, input, label") && !getSelection().toString()) {
      var art = head.closest(".tgroup"); setGroup(art, art.classList.contains("is-collapsed")); return;
    }
    if (!ev.target.closest(".msel")) closeMsel();
    var el = ev.target.closest("[data-action]");
    if (!el || el.tagName === "SELECT" || el.tagName === "INPUT") return;
    var a = el.dataset.action, t = team(), name = el.dataset.name, s = name && t ? sprintByName(name, el.dataset.track) : null;
    switch (a) {
      case "sign-in-as": signIn(el.dataset.user); break;
      case "sign-in-invited": { ui.inviteCode = el.dataset.code; var iu = ensureUser(el.dataset.name, el.dataset.email); save(); signIn(iu.id); break; }
      case "auth-mode": { ui.authMode = el.dataset.mode; ui.inviteGone = false; render(); var fi = authEl.querySelector("form input"); if (fi) fi.focus(); break; }
      case "toggle-password": {
        var pwi = el.closest("form").elements.password, show = pwi.type === "password";
        pwi.type = show ? "text" : "password"; el.setAttribute("aria-pressed", String(show)); el.textContent = show ? "Hide password" : "Show password"; break;
      }
      case "copy-invite": {
        var ci = t.invites.filter(function (i) { return i.email === el.dataset.email; })[0];
        if (!ci) break;
        var copied = function () { toast("Invite link copied. Send it to " + ci.name + "."); }, notCopied = function () { toast("Could not copy the link. Send the invite code " + ci.code + " instead."); };
        if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(inviteLink(ci)).then(copied, notCopied); else notCopied();
        break;
      }
      case "toggle-theme": toggleTheme(); break;
      case "sign-out":
        guardThen(function () { resetUiForTeam(); db.session = { userId: null, teamId: null }; save(); setMenu(false); go("#/login"); toast("Signed out."); });
        break;
      case "open-team": db.session.teamId = el.dataset.team; resetUiForTeam(); save(); go("#/dashboard"); break;
      case "accept-invite": {
        var jt = db.teams.filter(function (x) { return x.id === el.dataset.team; })[0], u = me();
        var ax = inviteByCode(ui.inviteCode), inv = ax && ax.team === jt && inviteFits(u, ax.invite) ? ax.invite : null;
        if (!inv) break;
        ui.inviteCode = null;
        var old = inv.linkUser, oldRow = old && old !== u.id ? roleIn(jt, old) : null, moved = 0;
        if (oldRow) {
          // The person was imported without an account: their row, tasks and capacity now belong to this account.
          oldRow.userId = u.id;
          jt.entries.forEach(function (e) { if (e.owner === old) { e.owner = u.id; moved++; } });
          jt.capacity.forEach(function (c) { if (c.member === old) c.member = u.id; });
          if (!db.teams.some(function (x) { return roleIn(x, old); })) db.users = db.users.filter(function (x) { return x.id !== old; });
        } else jt.members.push({ userId: u.id, admin: !!inv.admin, member: !!inv.member });
        jt.invites = jt.invites.filter(function (i) { return i !== inv; });
        db.session.teamId = jt.id; resetUiForTeam(); save(); go("#/dashboard");
        toast("You joined " + jt.name + "." + (oldRow ? " " + plural(moved, "imported task is", "imported tasks are") + " now yours." : "")); break;
      }
      case "decline-invite": {
        var dt = db.teams.filter(function (x) { return x.id === el.dataset.team; })[0], du = me();
        ask({ title: "Decline the invitation to " + dt.name + "?", body: "A team admin can invite you again later.", confirm: "Decline invitation", danger: true }).then(function (ok) {
          if (!ok) return;
          var dx = inviteByCode(ui.inviteCode);
          if (dx && dx.team === dt && inviteFits(du, dx.invite)) dt.invites = dt.invites.filter(function (i) { return i !== dx.invite; });
          ui.inviteCode = null;
          save(); render(); toast("Invitation to " + dt.name + " declined.");
        });
        break;
      }
      case "reset-preview":
        ask({ title: "Reset the preview?", body: "Teams, sign-in and every change go back to the spreadsheet import.", confirm: "Reset preview data", danger: true }).then(function (ok) {
          if (!ok) return;
          try { localStorage.removeItem(STORE_KEY); localStorage.removeItem("qa-theme-pref"); } catch (e) {}
          applyTheme("system");
          db = seed(); resetUiForTeam(); ui.sprintByTeam = {}; ui.authMode = "signin"; ui.inviteCode = null; go("#/login"); toast("Preview data reset.");
        });
        break;
      case "new-entry": openEntryDialog(null, { track: el.dataset.track || "qa" }); break;
      case "edit-entry": { var e = entryById(el.dataset.id); if (e && canEdit(e)) openEntryDialog(e); break; }
      case "close-dialog": entryDialog.close(); break;
      case "close-sprint-dialog": sprintDialog.close(); break;
      case "delete-entry": {
        var target = entryById(ui.editingId);
        if (!target || !canEdit(target)) break;
        ask({ title: "Delete your " + entryLabel(target) + " task?", body: "This cannot be undone.", confirm: "Delete task", danger: true }).then(function (ok) {
          if (!ok) return;
          t.entries = t.entries.filter(function (x) { return x !== target; }); delete ui.pending[target.id];
          save(); entryDialog.close(); render(); toast("Task deleted: " + entryLabel(target) + ".");
        });
        break;
      }
      case "duplicate-prod": {
        // Copies the saved task; unsaved edits in the form are dropped only after asking.
        var src = entryById(ui.editingId);
        var copyProd = function () {
          entryDialog.close();
          openEntryDialog(null, { track: src.track, ticket: src.ticket, title: src.title, url: src.url, links: src.links, project: src.project, sprint: src.sprint, env: "Prod", priority: src.priority, status: "To Do", est: src.est });
        };
        if (JSON.stringify(readEntryForm()) === ui.entryOpened) copyProd();
        else ask({ title: "Discard unsaved changes?", body: "Your changes to this task are not saved. The Prod task is copied from the saved task.", confirm: "Discard and copy", danger: true }).then(function (ok) { if (ok) copyProd(); });
        break;
      }
      case "toggle-filters": {
        ui.filtersOpen = !ui.filtersOpen;
        $("filter-panel").hidden = !ui.filtersOpen;
        el.setAttribute("aria-expanded", String(ui.filtersOpen));
        if (ui.filtersOpen) $("filter-panel").querySelector("select").focus();
        break;
      }
      case "clear-filters": ui.filters = clone(EMPTY_FILTERS); render(); break;
      case "filter-missing": ev.preventDefault(); ui.skipGuard = true; location.hash = "#/" + (el.dataset.track || "qa"); ui.filters = clone(EMPTY_FILTERS); ui.filters.missing = true; ui.filtersOpen = true; ui.keepFilters = true; break;
      case "toggle-group": { var g = el.closest(".tgroup"); setGroup(g, g.classList.contains("is-collapsed")); break; }
      case "expand-all": case "collapse-all":
        view.querySelectorAll(".tgroup").forEach(function (g) { setGroup(g, a === "expand-all"); });
        break;
      case "discard-pending": ui.pending = {}; render(); toast("Changes discarded."); break;
      case "save-pending": savePending(); break;
      case "save-row": savePending(el.dataset.id); break;
      case "undo-row": {
        delete ui.pending[el.dataset.id]; render();
        var ub = view.querySelector('[data-action="edit-entry"][data-id="' + el.dataset.id + '"]'); if (ub) ub.focus();
        break;
      }
      case "edit-capacity": {
        var cm = currentMonth(), row = capacityRows(cm).filter(function (c) { return c.member === db.session.userId; })[0];
        var prev = t.capacity.filter(function (c) { return c.member === db.session.userId; }).pop();
        ui.capDraft = row ? { workingDays: row.workingDays, hoursPerDay: row.hoursPerDay, leaveDays: row.leaveDays }
          : { workingDays: weekdaysInMonth(cm), hoursPerDay: prev ? prev.hoursPerDay : null, leaveDays: 0 };
        render(); var ci = view.querySelector("[data-cap]"); if (ci) ci.focus(); break;
      }
      case "cancel-capacity": ui.capDraft = null; render(); break;
      case "save-capacity": {
        var d = ui.capDraft, err = $("cap-error");
        var vals = ["workingDays", "hoursPerDay", "leaveDays"].map(function (k) { return d[k]; });
        if (vals.some(function (v) { return v == null || isNaN(v) || v < 0; })) { err.textContent = "Fill in working days, hours per day and leave days with numbers of 0 or more."; return; }
        if (d.leaveDays > d.workingDays) { err.textContent = "Leave days cannot be more than working days."; return; }
        var sm = currentMonth(), r = capacityRows(sm).filter(function (c) { return c.member === db.session.userId; })[0];
        if (r) Object.assign(r, d); else t.capacity.push(Object.assign({ month: sm, member: db.session.userId }, d));
        ui.capDraft = null; save(); render(); toast("Capacity saved for " + monthLabel(sm) + "."); break;
      }
      case "new-sprint": openSprintDialog(null, el.dataset.track); break;
      case "edit-sprint": if (s) openSprintDialog(s); break;
      case "activate-sprint": {
        var str = sprintTrack(s), was = sprints(str).filter(function (x) { return x.active && !x.closed; })[0];
        var doIt = function () { sprints(str).forEach(function (x) { x.active = x === s; }); setCurrentSprint(str, s.name); save(); render(); toast(s.name + " is now the active " + (str === "automation" ? "automation " : "") + "sprint."); };
        if (!was) { doIt(); break; }
        ask({ title: "Make " + s.name + " the active sprint?", body: "Everyone opens " + s.name + " first. " + was.name + " stays open until you close it.", confirm: "Make " + s.name + " active" }).then(function (ok) { if (ok) doIt(); });
        break;
      }
      case "close-sprint": {
        var open = work(t.entries).filter(function (x) { return x.track === sprintTrack(s) && x.sprint === s.name && x.status !== "Done"; }).length;
        ask({ title: "Close " + s.name + "?", body: "Tasks and capacity become read only." + (open ? " " + plural(open, "task is", "tasks are") + " not done; owners can add them to the next sprint." : ""), confirm: "Close " + s.name }).then(function (ok) {
          if (!ok) return;
          s.closed = true; save(); render(); toast(s.name + " is closed.");
        });
        break;
      }
      case "reopen-sprint": s.closed = false; save(); render(); toast(s.name + " is open again."); break;
      case "delete-sprint":
        ask({ title: "Delete " + s.name + "?", body: "It has no tasks and no capacity rows.", confirm: "Delete sprint", danger: true }).then(function (ok) {
          if (!ok) return;
          t.sprints = t.sprints.filter(function (x) { return x !== s; }); save(); render(); toast("Sprint deleted: " + s.name + ".");
        });
        break;
      case "edit-access": openAccessDialog(el.dataset.user); break;
      case "close-access": $("access-dialog").close(); break;
      case "link-email": openLinkDialog(el.dataset.user); break;
      case "close-link": $("link-dialog").close(); break;
      case "export-filtered": exportFromFilters(); break;
      case "go-back":
        ui.keepFilters = true;
        if (ui.cameFromApp) history.back(); else go("#/" + el.dataset.to);
        break;
      case "msel-toggle": {
        var open = el.getAttribute("aria-expanded") !== "true";
        closeMsel(el);
        el.setAttribute("aria-expanded", String(open)); $(el.getAttribute("aria-controls")).hidden = !open;
        if (open) { var first = $(el.getAttribute("aria-controls")).querySelector("input"); if (first) first.focus(); }
        break;
      }
      case "add-to-ticket": {
        var srcList = team().entries.filter(function (x) { return x.ticket === el.dataset.ticket; }).sort(function (p, q) { return q.id - p.id; }), last = srcList[0];
        openEntryDialog(null, { track: last.track, ticket: last.ticket, title: last.title, url: last.url, links: last.links, project: last.project, sprint: currentSprintName(last.track), priority: last.priority, status: "To Do" });
        break;
      }
      case "exp-all": case "exp-none":
        view.querySelectorAll('input[name="' + el.dataset.group + '"]').forEach(function (c) { c.checked = a === "exp-all"; });
        readExportForm(); break;
      case "download-export": downloadExport(); break;
      case "remove-member": {
        var rm = el.dataset.user;
        ask({ title: "Remove " + userName(rm) + " from " + t.name + "?", body: "They lose access to the team. Their past tasks stay, so old sprints keep their numbers.", confirm: "Remove member", danger: true }).then(function (ok) {
          if (!ok) return;
          t.members = t.members.filter(function (x) { return x.userId !== rm; });
          t.invites = t.invites.filter(function (i) { return i.linkUser !== rm; }); save(); render(); toast(userName(rm) + " was removed from " + t.name + ".");
        });
        break;
      }
      case "cancel-invite": t.invites = t.invites.filter(function (i) { return i.email !== el.dataset.email; }); save(); render(); toast("Invite cancelled."); break;
      case "remove-project": {
        var tr = el.dataset.track, p = el.dataset.project;
        ask({ title: "Remove the project " + p + "?", body: "No task uses it yet.", confirm: "Remove project", danger: true }).then(function (ok) {
          if (!ok) return;
          t.projects[tr] = t.projects[tr].filter(function (x) { return x !== p; }); save(); render(); toast("Project removed: " + p + ".");
        });
        break;
      }
    }
  });

  document.addEventListener("change", function (ev) {
    var el = ev.target;
    if (el.classList.contains("sprint-select")) {
      var next = el.value, tr = el.dataset.track;
      el.value = currentSprintName(tr);
      guardThen(function () { setCurrentSprint(tr, next); render(); var again = $("sprint-select-" + tr); if (again) again.focus(); });
      return;
    }
    if (el.id === "month-select") {
      var nm = el.value; el.value = currentMonth();
      guardThen(function () { ui.capMonth = nm; render(); var ms = $("month-select"); if (ms) ms.focus(); });
      return;
    }
    if (el.closest && el.closest("#export-form")) { readExportForm(); return; }
    if (el.name === "mine-track") { ui.mineTrack = el.value; render(); var r = view.querySelector('input[name="mine-track"]:checked'); if (r) r.focus(); return; }
    if (el.dataset.inline === "status") { onInlineEdit(el); return; }
    if (el.dataset.sort != null) { ui.sort = el.value; rerenderResults(); return; }
    if (el.dataset.filter && el.dataset.filter !== "q") {
      ui.filters[el.dataset.filter] = el.type === "checkbox" ? el.checked : el.value;
      rerenderResults();
    }
  });
  document.addEventListener("input", function (ev) {
    var el = ev.target;
    if (el.closest && el.closest("#export-form")) { readExportForm(); return; }
    if (el.dataset.filter === "q") { ui.filters.q = el.value; rerenderResults(); return; }
    if (el.dataset.inline === "actual") { onInlineEdit(el); return; }
    if (el.dataset.cap && ui.capDraft) { ui.capDraft[el.dataset.cap] = numOrNull(el.value); refreshCapacityTotals(); }
    var lf = el.closest && el.closest(".cadence-form"); if (lf) onLengthInput(lf);
  });

  document.addEventListener("submit", function (ev) {
    var f = ev.target;
    if (f.id === "email-form" || f.id === "signup-form") {
      ev.preventDefault();
      var signup = f.id === "signup-form", email = f.elements.email.value.trim(), pw = f.elements.password.value, err = $("auth-error");
      f.querySelectorAll("[aria-invalid]").forEach(function (x) { x.removeAttribute("aria-invalid"); });
      var fail = function (el, msg) { el.setAttribute("aria-invalid", "true"); err.textContent = msg; el.focus(); };
      var existing = db.users.filter(function (u) { return u.email && u.email.toLowerCase() === email.toLowerCase(); })[0];
      if (signup && !f.elements.name.value.trim()) return fail(f.elements.name, "Enter your name.");
      if (!isEmail(email)) return fail(f.elements.email, "Enter an email address like name@company.com.");
      if (signup) {
        if (pw.length < 8) return fail(f.elements.password, "Use a password of at least 8 characters.");
        if (existing) return fail(f.elements.email, "This email already has an account. Sign in instead.");
        var nu = ensureUser(f.elements.name.value.trim(), email); save(); signIn(nu.id);
      } else {
        if (!pw) return fail(f.elements.password, "Enter your password.");
        // The preview keeps no passwords. A real sign-in gives this one message for a wrong email and for a wrong password.
        if (!existing || pw.length < 8) return fail(f.elements.email, "Email or password is not right.");
        signIn(existing.id);
      }
    } else if (f.id === "join-form") {
      ev.preventDefault();
      var jx = inviteByCode(f.elements.code.value), jerr = $("join-error");
      if (!jx) { f.elements.code.setAttribute("aria-invalid", "true"); jerr.textContent = cleanCode(f.elements.code.value) ? "No open invitation matches this code. Ask the team admin for a new link." : "Paste the invite link or code."; f.elements.code.focus(); return; }
      ui.inviteCode = jx.invite.code; ui.inviteGone = false; render();
      var jb = authEl.querySelector('[data-action="accept-invite"]') || authEl.querySelector(".team-row"); if (jb && jb.focus) jb.focus();
    } else if (f.id === "link-form") {
      ev.preventDefault();
      var lt = team(), luser = f.dataset.user, lm = roleIn(lt, luser), lemail = f.email.value.trim(), lerr = $("link-error"), lprob = "";
      f.email.removeAttribute("aria-invalid");
      if (!isEmail(lemail)) lprob = "Enter an email address like name@company.com.";
      else if (lt.invites.some(function (x) { return x.email.toLowerCase() === lemail.toLowerCase(); })) lprob = "This email already has an invite.";
      else if (lt.members.some(function (m) { var u = db.users.filter(function (x) { return x.id === m.userId; })[0]; return u.email && u.email.toLowerCase() === lemail.toLowerCase(); })) lprob = "This email already belongs to someone in the team.";
      if (lprob) { f.email.setAttribute("aria-invalid", "true"); lerr.textContent = lprob; f.email.focus(); return; }
      // The invite points at the person who is already in the team, so joining links the account instead of adding a second person.
      lt.invites.push({ name: userName(luser), email: lemail, admin: !!lm.admin, member: !!lm.member, linkUser: luser, code: newCode() });
      save(); $("link-dialog").close(); render(); toast("Invite created for " + userName(luser) + ". Copy its link and send it to them.");
    } else if (f.id === "team-form") {
      ev.preventDefault();
      var tn = f.name.value.trim(), terr = $("team-error");
      if (!tn) { f.name.setAttribute("aria-invalid", "true"); terr.textContent = "Enter a team name."; f.name.focus(); return; }
      if (db.teams.some(function (t) { return t.name.toLowerCase() === tn.toLowerCase() && roleIn(t, db.session.userId); })) { f.name.setAttribute("aria-invalid", "true"); terr.textContent = "You already have a team with this name."; f.name.focus(); return; }
      var id = slug(tn), i = 2; while (db.teams.some(function (t) { return t.id === id; })) id = slug(tn) + "-" + i++;
      db.teams.push({ id: id, name: tn, members: [{ userId: db.session.userId, admin: true, member: true }], invites: [],
        // Starter projects for a new team; admins add their own on the Team page.
        projects: { qa: ["General", OFFDAY], automation: ["Automation Test", OFFDAY] }, cadence: { qa: { n: 1, unit: "months" }, automation: { n: 1, unit: "weeks" } }, sprints: [], entries: [], capacity: [], nextId: 1 });
      db.session.teamId = id; resetUiForTeam(); save(); go("#/dashboard"); toast("Team created: " + tn + ". You are its admin.");
    } else if (f.id === "team-name-form") {
      ev.preventDefault();
      var nn = f.name.value.trim();
      if (!nn) { f.name.setAttribute("aria-invalid", "true"); $("team-name-error").textContent = "Enter a team name."; f.name.focus(); return; }
      team().name = nn; save(); render(); toast("Team name saved.");
    } else if (f.id === "invite-form") {
      ev.preventDefault();
      var t = team(), iname = f.name.value.trim(), iemail = f.email.value.trim(), ierr = $("invite-error");
      f.querySelectorAll("[aria-invalid]").forEach(function (x) { x.removeAttribute("aria-invalid"); });
      var probs = [];
      if (!iname) { f.name.setAttribute("aria-invalid", "true"); probs.push("Enter a name."); }
      // Someone imported without an account is linked, not invited again, or they would be in the team twice.
      else if (noAccount(t, iname)) { f.name.setAttribute("aria-invalid", "true"); probs.push(noAccount(t, iname).name + " is already in this team without an account. Use Link email on their row instead."); }
      if (!isEmail(iemail)) { f.email.setAttribute("aria-invalid", "true"); probs.push("Enter a valid email."); }
      else if (t.invites.some(function (x) { return x.email.toLowerCase() === iemail.toLowerCase(); })) { f.email.setAttribute("aria-invalid", "true"); probs.push("This email already has an invite."); }
      else if (t.members.some(function (m) { var u = db.users.filter(function (x) { return x.id === m.userId; })[0]; return u.email && u.email.toLowerCase() === iemail.toLowerCase(); })) { f.email.setAttribute("aria-invalid", "true"); probs.push("This person is already in the team."); }
      if (!f.admin.checked && !f.member.checked) probs.push("Choose at least one access: Admin or Member.");
      if (probs.length) { ierr.textContent = probs.join(" "); var bad = f.querySelector('[aria-invalid="true"]') || f.member; bad.focus(); return; }
      t.invites.push({ name: iname, email: iemail, admin: f.admin.checked, member: f.member.checked, code: newCode() }); save(); render(); toast("Invite created for " + iname + ". Copy its link and send it to them.");
    } else if (f.id === "project-form") {
      ev.preventDefault();
      var pt = team(), pn = f.name.value.trim(), ptr = f.track.value, perr = $("project-error");
      if (!pn) { f.name.setAttribute("aria-invalid", "true"); perr.textContent = "Enter a project name."; f.name.focus(); return; }
      if (pt.projects[ptr].some(function (x) { return x.toLowerCase() === pn.toLowerCase(); })) { f.name.setAttribute("aria-invalid", "true"); perr.textContent = "This project already exists for " + TRACK_LABEL[ptr] + "."; f.name.focus(); return; }
      pt.projects[ptr].push(pn); save(); render(); toast("Project added: " + pn + ".");
    }
  });

  entryForm.addEventListener("submit", saveEntry);
  entryForm.ticket.addEventListener("change", onTicketTyped);
  entryForm.project.addEventListener("change", function () { clearErrors(entryForm, "form-error"); applyOffDay(); });
  [entryForm.url, entryForm.links, entryForm.notes, entryForm.sprint].forEach(function (el) { el.addEventListener("input", updateMoreSummary); el.addEventListener("change", updateMoreSummary); });
  entryForm.querySelectorAll('input[name="track"]').forEach(function (r) {
    r.addEventListener("change", function () {
      setProjectOptions(formTrack(), r.value === "automation" && team().projects.automation.indexOf("Automation Test") >= 0 ? "Automation Test" : "");
      applyOffDay();
    });
  });
  sprintForm.addEventListener("submit", saveSprint);
  $("access-form").addEventListener("submit", saveAccess);
  view.addEventListener("submit", function (ev) {
    if (ev.target.id === "settings-form") { ev.preventDefault(); saveSettings(ev.target); }
    if (ev.target.classList.contains("cadence-form")) {
      ev.preventDefault();
      var t = team(), tr = ev.target.dataset.track, v = readLength(ev.target);
      if (v.error) { $("len-" + tr + "-error").textContent = v.error; ev.target.n.setAttribute("aria-invalid", "true"); ev.target.n.focus(); return; }
      t.cadence = t.cadence || {}; t.cadence[tr] = v; save(); render();
      toast((tr === "automation" ? "Automation" : "QA task") + " sprint length saved: " + lengthText(v) + ".");
    }
  });
  sprintForm.workingDays.addEventListener("input", function () { ui.workingDaysTouched = true; });
  [sprintForm.start, sprintForm.end].forEach(function (inp) { inp.addEventListener("change", function () { var n = updateWorkingDaysHint(); if (!ui.workingDaysTouched) sprintForm.workingDays.value = n; }); });

  // Unsaved changes stay until saved or discarded: leaving the page asks first.
  window.addEventListener("hashchange", function () {
    if (ui.skipGuard) ui.skipGuard = false;
    else if (dirty()) {
      var target = location.hash;
      history.replaceState(null, "", ui.lastHash || "#/dashboard");
      ask({ title: "Leave without saving?", body: unsavedText(), confirm: "Discard and leave", danger: true }).then(function (ok) {
        if (!ok) return;
        clearDrafts(); ui.skipGuard = true; location.hash = target;
      });
      return;
    }
    var from = ui.lastHash.replace(/^#\/?/, ""), to = currentRoute(), restore = null;
    if (to.name === "ticket") {
      // Opening a ticket keeps the list's filters and scroll position, so Back returns to the same spot.
      if (from.indexOf("ticket/") !== 0) { ui.ticketFrom = APP_ROUTES.indexOf(from) >= 0 && from !== "export" ? from : null; ui.returnScroll = window.scrollY; ui.cameFromApp = !!ui.ticketFrom; }
    } else if (ui.keepFilters) { ui.keepFilters = false; restore = ui.returnScroll; }
    else {
      // Filters stay per type of work for the session; More filters opens again when it is in use.
      var list = from.indexOf("ticket/") === 0 ? ui.ticketFrom : from;
      if (list === "qa" || list === "automation") ui.trackFilters[list] = ui.filters;
      ui.filters = ui.trackFilters[to.name] || clone(EMPTY_FILTERS);
      ui.filtersOpen = moreFilterCount() > 0;
    }
    if (to.name !== "ticket") { ui.ticketFrom = null; ui.cameFromApp = false; }
    clearDrafts();
    ui.lastHash = location.hash;
    render();
    var m = $("main"); if (m) m.focus({ preventScroll: true });
    window.scrollTo(0, restore || 0);
  });
  window.addEventListener("beforeunload", function (ev) { if (db && dirty()) { ev.preventDefault(); ev.returnValue = ""; } });

  // ---------- boot ----------
  if (window.QA_DATA) db = load();
  if (!location.hash) history.replaceState(null, "", db && db.session.userId ? "#/dashboard" : "#/login");
  ui.lastHash = location.hash;
  render();
})();
