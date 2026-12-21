"""Write an invented workbook with the sheets and headers of the real one.

make_workbook.py <out.xlsx> < spec.json   (the spec is described in workbook.ts)
"""
import datetime
import json
import sys

from openpyxl import Workbook

SPRINT = [" ", "QA Member", "Ticket/Task ID", "Project", "Environment", "Notion Link", "Priority & Severity", "Status",
          "Start Date", "End Date", "Est Hours", "Actual Hours", "Notes / Reason ", "*info"]
HEADERS = {
    "Sprint_Backlog": SPRINT,
    "Automation_backlog": [" ", None] + SPRINT[1:],
    "Salinan dari Member_Summary": ["Sprint", "QA Member", "Tasks", "High", "Medium", "Low", "To Do", "In Progress", "Done",
                                    "Est Hours", "Actual Hours"],
    "Capacity_Planning": ["QA Member", "Working Days", "Hours/Day", "Leave Days", "Available Hours"],
}

spec = json.load(sys.stdin)
book = Workbook()
book.remove(book.active)
for title, headers in HEADERS.items():
    if title in spec.get("omit", []):
        continue
    sheet = book.create_sheet(title)
    for column, header in enumerate(headers, 1):
        sheet.cell(1, column, spec.get("rename", {}).get(header, header))
    for at, row in enumerate(spec["sheets"].get(title, []), 2):
        for column, value in enumerate(row, 1):
            cell = sheet.cell(at, column)
            if isinstance(value, dict) and "date" in value:
                cell.value = datetime.datetime.fromisoformat(value["date"])
            elif isinstance(value, dict) and "serial" in value:
                cell.value = value["serial"]
                cell.number_format = "dd/mm/yyyy"
            elif isinstance(value, dict):
                cell.value = value["text"]
                cell.hyperlink = value["link"]
            else:
                cell.value = value
    if title in spec.get("before", {}):
        at = headers.index("QA Member") + 1
        sheet.insert_cols(at)
        sheet.cell(1, at, spec["before"][title] or None)
    if title == "Capacity_Planning":
        sheet["L1"] = "Selected Sprint"
        sheet["M1"] = spec.get("capacitySprint", "Sprint7")
book.save(sys.argv[1])
