import { createRoot } from "react-dom/client";
import { CalendarView } from "../../../src/components/calendar-view";
import { demoCatalog } from "../../../src/lib/demo";

const initialDate =
  new URLSearchParams(location.search).get("date") ?? undefined;
createRoot(document.getElementById("root")!).render(
  <main className="main-content">
    <CalendarView
      catalog={demoCatalog}
      presentation={location.pathname === "/test-table" ? "table" : "calendar"}
      initialDate={initialDate}
      calendarHref="/test-workspace"
    />
  </main>,
);
