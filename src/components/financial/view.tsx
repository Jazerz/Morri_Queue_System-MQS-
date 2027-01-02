"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useMemo, useEffect } from "react";
import { presets, tabs, type Selection } from "@/lib/financial/date-range";
import { thaiDate, todayBangkok } from "@/lib/dates";
import { type Report, type Source, report } from "@/lib/financial/report";
import { simulate } from "@/lib/financial/demo";
import { AddButton, Notice, PageHeading } from "../ui";
import { useDemoChanges } from "./editor";
import { ExpenseForm } from "./expense-form";
import { DemandForm } from "./demand-form";
import { Overview } from "./overview";
import { Expenses, LostDemand, Profitability } from "./tables";

type Props = { filters: Selection; advanced?: boolean } & (
  { data: Report; demo?: never } | { data?: never; demo: Source }
);
export function FinancialView({ filters, data, demo, advanced = true }: Props) {
  const changes = useDemoChanges();
  const values = useMemo(
    () => (demo ? report(simulate(demo, changes), filters) : data),
    [demo, data, changes, filters],
  );
  const { tab, preset, current } = filters;
  const [adding, setAdding] = useState(false);
  const [message, setMessage] = useState("");
  const router = useRouter();
  useEffect(() => {
    const timer = setInterval(() => {
      if (
        document.visibilityState === "visible" &&
        filters.today !== todayBangkok()
      )
        router.refresh();
    }, 60_000);
    return () => clearInterval(timer);
  }, [filters.today, router]);
  useEffect(() => {
    if (!message) return;
    const timer = setTimeout(() => setMessage(""), 3500);
    return () => clearTimeout(timer);
  }, [message]);
  function href(next = tab, range = preset) {
    const q = new URLSearchParams({ tab: next, range });
    if (range === "custom") {
      q.set("start", current.start);
      q.set("end", current.end);
    }
    return (demo ? "/demo" : "") + "/financial?" + q;
  }
  function saved() {
    setAdding(false);
    setMessage(
      demo
        ? "ปรับข้อมูลตัวอย่างแล้ว การเปลี่ยนแปลงจะหายเมื่อโหลดหน้าใหม่"
        : "บันทึกเรียบร้อยแล้ว",
    );
  }
  const editor = {
    catalog: values.catalog,
    demo: !!demo,
    onClose: () => setAdding(false),
    onSaved: saved,
  };
  const key = tab + current.start + current.end;
  return (
    <div className="financial">
      <PageHeading
        title="Financial"
        eyebrow=""
        description="ภาพรวมผลประกอบการของร้าน"
      >
        <AddButton onClick={() => setAdding(true)}>
          {tab === "demand" ? "บันทึกโอกาสที่พลาดไป" : "บันทึกรายจ่าย"}
        </AddButton>
      </PageHeading>
      <div className="fin-stack">
        <div className="fin-between fin-navigation">
          <nav aria-label="รายงานการเงิน" className="fin-tabs">
            {(Object.keys(tabs) as (keyof typeof tabs)[])
              .filter((t) => advanced || (t !== "demand" && t !== "cameras"))
              .map((t) => (
                <Link
                  key={t}
                  href={href(t)}
                  prefetch={false}
                  aria-current={tab === t ? "page" : undefined}
                >
                  {tabs[t]}
                </Link>
              ))}
          </nav>
          <div className="fin-period">
            {preset !== "custom" && (
              <span className="subtle">
                {thaiDate(current.start)}
                {current.end !== current.start &&
                  " – " + thaiDate(current.end)}{" "}
                {Number(current.end.slice(0, 4)) + 543}
              </span>
            )}
            <select
              aria-label="ช่วงเวลา"
              value={preset}
              onChange={(e) =>
                router.push(href(tab, e.target.value as Selection["preset"]))
              }
            >
              {Object.entries(presets).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
          </div>
        </div>
        {preset === "custom" && (
          <form
            key={key}
            className="fin-filters"
            onSubmit={(e) => {
              e.preventDefault();
              const fields = new FormData(e.currentTarget);
              const q = new URLSearchParams({
                tab,
                range: preset,
                start: String(fields.get("start")),
                end: String(fields.get("end")),
              });
              router.push("?" + q);
            }}
          >
            <label>
              ตั้งแต่วันที่
              <input
                required
                type="date"
                name="start"
                defaultValue={current.start}
              />
            </label>
            <label>
              ถึงวันที่
              <input
                required
                type="date"
                name="end"
                defaultValue={current.end}
              />
            </label>
            <button className="button secondary">แสดงผล</button>
          </form>
        )}
        {message && <Notice kind="success">{message}</Notice>}
        {filters.invalid ? (
          <Notice kind="error">
            กรุณาเลือกช่วงวันที่ที่ถูกต้อง วันสิ้นสุดต้องไม่ก่อนวันเริ่มต้น
          </Notice>
        ) : (
          <>
            {values.summary && (
              <Overview
                advanced={advanced}
                summary={values.summary}
                cameras={href("cameras")}
                demand={href("demand")}
              />
            )}
            {tab === "expenses" && (
              <Expenses key={key} data={values} demo={!!demo} onSaved={saved} />
            )}
            {tab === "cameras" && (
              <Profitability key={key} data={values} demo={!!demo} />
            )}
            {tab === "demand" && (
              <LostDemand
                key={key}
                data={values}
                demo={!!demo}
                onSaved={saved}
              />
            )}
          </>
        )}
      </div>
      {adding &&
        (tab === "demand" ? (
          <DemandForm {...editor} />
        ) : (
          <ExpenseForm {...editor} categories={values.categories} />
        ))}
    </div>
  );
}
