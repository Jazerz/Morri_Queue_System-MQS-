import { addDays, monthRange } from "../dates";
import { demoBookings, demoCatalog } from "../demo";
import type { Source } from "./report";
import type { Mutation } from "./validation";

const id = (n: number) =>
  "00000000-0000-4000-8000-" + String(n).padStart(12, "0");
export function demoSource(today: string): Source {
  const first = monthRange(today).start;
  const categories = [
    "ค่าซ่อมบำรุง",
    "ค่าอุปกรณ์",
    "ค่าจัดส่ง",
    "ค่าบรรจุภัณฑ์",
    "ค่าโฆษณา",
    "ค่าแรงพนักงาน",
    "ค่าเช่าสถานที่",
    "ค่าบริการระบบ",
    "ค่าสาธารณูปโภค",
    "อื่น ๆ",
  ];
  return {
    ...demoCatalog,
    assignments: demoBookings(today).flatMap((b) =>
      b.booking_cameras.map((c) => ({
        unit_id: c.unit_id,
        price: c.price,
        cancelled: c.cancelled,
        bookings: {
          id: b.id,
          status: b.status,
          start_date: b.start_date,
          end_date: b.end_date,
          reference: b.reference,
        },
      })),
    ),
    expense_categories: categories.map((name, i) => ({
      id: id(500 + i),
      name,
      active: true,
    })),
    expenses: [
      {
        id: id(600),
        expense_date: today,
        title: "กล่องและวัสดุกันกระแทก",
        category_id: id(503),
        expense_type: "general",
        amount: 165.5,
        camera_unit_id: null,
        notes: "",
      },
      {
        id: id(601),
        expense_date: first,
        title: "ทำความสะอาดเลนส์",
        category_id: id(500),
        expense_type: "camera",
        amount: 200,
        camera_unit_id: demoCatalog.units[0].id,
        notes: "",
      },
      {
        id: id(602),
        expense_date: monthRange(addDays(first, -1)).start,
        title: "ค่าโฆษณาร้าน",
        category_id: id(504),
        expense_type: "general",
        amount: 420,
        camera_unit_id: null,
        notes: "",
      },
    ],
    lost_demands: (["busy", "shortage", "price", "missing"] as const).map(
      (reason, i) => ({
        id: id(700 + i),
        inquiry_date: i === 0 ? today : first,
        reason,
        camera_model_id:
          i === 3 ? null : demoCatalog.models[i === 2 ? 1 : 0].id,
        requested_model_name: i === 3 ? "Ricoh GR III" : null,
        rental_start_date: addDays(today, i + 1),
        rental_end_date: addDays(today, i + 1),
        requested_quantity: i === 1 ? 2 : 1,
        estimated_amount: [450, 900, 650, null][i],
        notes: "",
      }),
    ),
  };
}

export function simulate(source: Source, changes: Mutation[]) {
  const data = { ...source };
  for (const change of changes) {
    const rows = data[change.table].filter((r) => r.id !== change.id);
    if (change.mode !== "void")
      rows.unshift({ id: change.id, ...change.values });
    Object.assign(data, { [change.table]: rows });
  }
  return data;
}
