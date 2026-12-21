"""Print the sheets of the sprint workbook as JSON. Holds no import rule; those are in plan.ts.

read_workbook.py <workbook.xlsx>
"""
import datetime
import json
import os
import sys
import warnings

try:
    from openpyxl import load_workbook
    from openpyxl.utils import get_column_letter
    from openpyxl.utils.escape import unescape
except ImportError:
    sys.exit("Python package openpyxl is needed: pip install openpyxl")

BACKLOG = {
    "member": "QA Member", "ticket": "Ticket/Task ID", "project": "Project", "environment": "Environment", "link": "Notion Link",
    "priority": "Priority & Severity", "status": "Status", "start": "Start Date", "end": "End Date", "est": "Est Hours",
    "actual": "Actual Hours", "notes": "Notes / Reason",
}
SUMMARY = {"sprint": "Sprint", "member": "QA Member", "tasks": "Tasks", "est": "Est Hours", "actual": "Actual Hours"}
CAPACITY = {"member": "QA Member", "workingDays": "Working Days", "hoursPerDay": "Hours/Day", "leaveDays": "Leave Days"}


def text(cell):
    return "" if cell.value is None else unescape(str(cell.value)).strip()


def value(cell):
    if cell.data_type == "e":
        return "#INVALID"
    if isinstance(cell.value, (datetime.datetime, datetime.date)):
        return cell.value.strftime("%Y-%m-%d")
    if isinstance(cell.value, float) and cell.value.is_integer():
        return int(cell.value)
    if cell.value is None or isinstance(cell.value, (int, float)):
        return cell.value
    return str(cell.value).strip() or None


def link(cell):
    return (cell.hyperlink.target or "") if cell.hyperlink else ""


def sheet(book, title):
    if title not in book.sheetnames:
        sys.exit(f'Sheet "{title}" not found')
    return book[title]


def columns(ws, wanted):
    at = {text(cell): cell.column - 1 for cell in reversed(ws[1]) if text(cell)}
    for header in wanted.values():
        if header not in at:
            sys.exit(f'{ws.title}: column "{header}" not found')
    return {key: at[header] for key, header in wanted.items()}


def backlog(ws, weekly):
    """`weekly`: the sheet has the weekly sprint, in a column without a header between the sprint and QA Member."""
    at = columns(ws, BACKLOG)
    front = [text(cell) for cell in ws[1][: at["member"]]]
    if len(front) != 1 + weekly or front[0] not in ("", "Sprint") or any(front[1:]):
        names = "the sprint, the weekly sprint without a header, and QA Member" if weekly else "the sprint and QA Member"
        sys.exit(f"{ws.title}: the first columns must be {names}")
    rows, label_only = [], 0
    ignored = {i: 0 for i in range(at["member"], ws.max_column) if i not in at.values()}
    for cells in ws.iter_rows(min_row=2):
        row = {key: cells[i] for key, i in at.items()}
        for i in ignored:
            ignored[i] += bool(text(cells[i]))
        if not any(text(cell) for cell in row.values()):
            label_only += bool(text(cells[0]))
            continue
        out = {key: text(cell) for key, cell in row.items() if key not in ("link", "start", "end", "est", "actual")}
        out.update({key: value(row[key]) for key in ("start", "end", "est", "actual")})
        out.update(
            sheet=ws.title, row=cells[0].row, sprint=text(cells[0]),
            weekly=text(cells[1]) if weekly else "",
            linkText=text(row["link"]), linkUrl=link(row["link"]), notesUrl=link(row["notes"]),
        )
        rows.append(out)
    unread = [{"sheet": ws.title, "column": text(ws.cell(1, i + 1)) or f"column {get_column_letter(i + 1)}", "cells": n} for i, n in ignored.items() if n]
    return rows, label_only, unread


def table(ws, wanted, texts):
    at = columns(ws, wanted)
    for cells in ws.iter_rows(min_row=2):
        if text(cells[at["member"]]):
            yield {"row": cells[0].row, **{key: (text if key in texts else value)(cells[i]) for key, i in at.items()}}


def main(path):
    if not os.path.isfile(path):
        sys.exit("Workbook not found")
    warnings.simplefilter("ignore")
    # Stored results instead of formulas. The file is only read, never saved.
    book = load_workbook(path, data_only=True)
    sprint_rows, a, unread_a = backlog(sheet(book, "Sprint_Backlog"), False)
    automation_rows, b, unread_b = backlog(sheet(book, "Automation_backlog"), True)
    capacity = sheet(book, "Capacity_Planning")
    chosen = next((text(row[i + 1]) for row in capacity.iter_rows() for i in range(len(row) - 1) if text(row[i]) == "Selected Sprint"), "")
    json.dump({
        "rows": sprint_rows + automation_rows,
        "labelOnly": a + b,
        "ignored": unread_a + unread_b,
        "summary": list(table(sheet(book, "Salinan dari Member_Summary"), SUMMARY, ("sprint", "member"))),
        "capacity": list(table(capacity, CAPACITY, ("member",))),
        "capacitySprint": chosen,
    }, sys.stdout)


main(sys.argv[1])
