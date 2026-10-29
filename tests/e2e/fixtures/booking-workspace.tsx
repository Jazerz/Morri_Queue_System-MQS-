import { createRoot } from "react-dom/client";
import { CalendarView } from "../../../src/components/calendar-view";
import { demoCatalog } from "../../../src/lib/demo";

createRoot(document.getElementById("root")!).render(
  <main className="main-content">
    <CalendarView catalog={demoCatalog} />
  </main>,
);
