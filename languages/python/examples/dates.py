"""What date is "next Friday"? A reminder app has to understand such words."""

from datetime import date, timedelta

DAYS = "monday tuesday wednesday thursday friday saturday sunday".split()
today = date(2026, 12, 30)


def when(phrase: str) -> date | None:
    match phrase.lower().split():
        case ["today"]:
            return today
        case ["tomorrow"]:
            return today + timedelta(days=1)
        case ["in", number, "day" | "days"]:
            return today + timedelta(days=int(number))
        case ["in", number, "week" | "weeks"]:
            return today + timedelta(weeks=int(number))
        case ["next", day] if day in DAYS:
            ahead = (DAYS.index(day) - today.weekday()) % 7
            return today + timedelta(days=ahead or 7)


for phrase in ("tomorrow", "next Friday", "in 10 days", "in 2 weeks", "someday"):
    found = when(phrase)
    print(f"{phrase:12}", f"{found:%a %d %b %Y}" if found else "?")
