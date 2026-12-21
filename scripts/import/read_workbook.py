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
    return "" if cell.value is None else str(cell.value).strip()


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


def backlog(ws):
    at = columns(ws, BACKLOG)
    rows, label_only = [], 0
    for cells in ws.iter_rows(min_row=2):
        row = {key: cells[i] for key, i in at.items()}
        if not any(text(cell) for cell in row.values()):
            label_only += bool(text(cells[0]))
            continue
        out = {key: text(cell) for key, cell in row.items() if key not in ("link", "start", "end", "est", "actual")}
        out.update({key: value(row[key]) for key in ("start", "end", "est", "actual")})
        out.update(
            sheet=ws.title, row=cells[0].row, sprint=text(cells[0]),
            # The weekly automation sprint has no header; it sits between Sprint and QA Member.
            weekly=text(cells[1]) if at["member"] == 2 else "",
            linkText=text(row["link"]), linkUrl=link(row["link"]), notesUrl=link(row["notes"]),
        )
        rows.append(out)
    return rows, label_only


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
    sprint_rows, a = backlog(sheet(book, "Sprint_Backlog"))
    automation_rows, b = backlog(sheet(book, "Automation_backlog"))
    capacity = sheet(book, "Capacity_Planning")
    chosen = next((text(row[i + 1]) for row in capacity.iter_rows() for i in range(len(row) - 1) if text(row[i]) == "Selected Sprint"), "")
    json.dump({
        "rows": sprint_rows + automation_rows,
        "labelOnly": a + b,
        "summary": list(table(sheet(book, "Salinan dari Member_Summary"), SUMMARY, ("sprint", "member"))),
        "capacity": list(table(capacity, CAPACITY, ("member",))),
        "capacitySprint": chosen,
    }, sys.stdout)


main(sys.argv[1])
