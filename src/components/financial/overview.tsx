import Link from "next/link";
import { useState } from "react";
import { comparison, type Report } from "@/lib/financial/report";
import { baht } from "@/lib/financial/revenue";

type Summary = NonNullable<Report["summary"]>;
function Chart({ points }: { points: Summary["points"] }) {
  const [hover, setHover] = useState<number | null>(null);
  const peak = points.reduce(
    (max, p) => Math.max(max, p.revenue, p.expenses),
    100,
  );
  const scale = 10 ** Math.floor(Math.log10(peak));
  const ceiling = Math.ceil(peak / scale) * scale;
  const x = (i: number) =>
    points.length === 1 ? 50 : (100 * i) / (points.length - 1);
  const y = (value: number) => 100 - (value / ceiling) * 100;
  const point = hover === null ? null : points[hover];
  const labels = Array.from(
    new Set([0, Math.floor((points.length - 1) / 2), points.length - 1]),
  );
  function inspectPoint(e: React.PointerEvent<HTMLDivElement>) {
    const box = e.currentTarget.getBoundingClientRect();
    const nearest = Math.round(
      ((e.clientX - box.left) / box.width) * (points.length - 1),
    );
    setHover(Math.max(0, Math.min(points.length - 1, nearest)));
  }
  const ticks = [0, 1, 2, 3, 4].map((i) => (ceiling * i) / 4);
  return (
    <section className="panel fin-panel">
      <div className="fin-between">
        <h2>รายได้และรายจ่าย</h2>
        <div className="fin-legend">
          <span>รายได้</span>
          <span>รายจ่าย</span>
        </div>
      </div>
      <div className="fin-chart">
        <div className="fin-axis">
          {ticks.toReversed().map((n) => (
            <span key={n}>{baht(n)}</span>
          ))}
        </div>
        <div
          className="fin-plot"
          role="slider"
          aria-label="รายได้และรายจ่ายตามช่วงเวลา"
          tabIndex={0}
          aria-valuemin={1}
          aria-valuemax={points.length}
          aria-valuenow={(hover ?? 0) + 1}
          aria-valuetext={
            point
              ? point.label +
                " รายได้ " +
                baht(point.revenue) +
                " รายจ่าย " +
                baht(point.expenses)
              : points[0]?.label
          }
          onPointerDown={inspectPoint}
          onPointerMove={inspectPoint}
          onPointerLeave={(e) => {
            if (e.pointerType !== "touch") setHover(null);
          }}
          onFocus={() => setHover((v) => v ?? 0)}
          onBlur={() => setHover(null)}
          onKeyDown={(e) => {
            if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
              e.preventDefault();
              setHover(
                Math.min(
                  points.length - 1,
                  Math.max(0, (hover ?? 0) + (e.key === "ArrowRight" ? 1 : -1)),
                ),
              );
            }
          }}
        >
          <svg
            viewBox="0 0 100 100"
            preserveAspectRatio="none"
            aria-hidden="true"
          >
            {ticks.map((n) => (
              <line
                key={n}
                x1="0"
                x2="100"
                y1={y(n)}
                y2={y(n)}
                stroke="var(--line)"
                vectorEffect="non-scaling-stroke"
              />
            ))}
            {(["revenue", "expenses"] as const).map((k) => (
              <polyline
                key={k}
                points={points.map((p, i) => x(i) + "," + y(p[k])).join(" ")}
                stroke={k === "revenue" ? "var(--pink)" : "#807cad"}
                strokeWidth="2.5"
                strokeLinejoin="round"
                strokeLinecap="round"
                vectorEffect="non-scaling-stroke"
                fill="none"
              />
            ))}
          </svg>
          {labels.map((i, index) => (
            <span
              key={i}
              className="fin-x"
              style={{
                left: x(i) + "%",
                transform:
                  "translateX(-" +
                  (labels.length === 1
                    ? 50
                    : (index * 100) / (labels.length - 1)) +
                  "%)",
              }}
            >
              {points[i].label.split(" – ")[0]}
            </span>
          ))}
          {points.map((p, i) =>
            points.length <= 7 || hover === i ? (
              <div key={i} className="fin-mark" style={{ left: x(i) + "%" }}>
                <i style={{ top: y(p.revenue) + "%" }} />
                <i style={{ top: y(p.expenses) + "%" }} />
              </div>
            ) : null,
          )}
          {point && hover !== null && (
            <div
              className="fin-tip"
              style={{
                left: Math.max(0, Math.min(100, x(hover))) + "%",
                transform: "translateX(-" + x(hover) + "%)",
              }}
            >
              {point.label}
              <br />
              รายได้ {baht(point.revenue)}
              <br />
              รายจ่าย {baht(point.expenses)}
            </div>
          )}
        </div>
      </div>
    </section>
  );
}

export function Overview({
  advanced = true,
  summary: s,
  cameras,
  demand,
}: {
  advanced?: boolean;
  summary: Summary;
  cameras: string;
  demand: string;
}) {
  const labels = {
    revenue: "รายได้รวม",
    cost: "รายจ่ายรวม",
    profit: "กำไรดำเนินงาน",
  };
  return (
    <>
      <div className="fin-grid">
        {(Object.keys(labels) as (keyof typeof labels)[]).map((k) => {
          const diff = comparison(s.totals[k], s.previous[k], k === "cost");
          return (
            <section className="panel fin-panel fin-kpi" key={k}>
              <h2>{labels[k]}</h2>
              <strong
                className={
                  s.totals[k] < 0
                    ? "negative"
                    : k === "revenue"
                      ? "fin-accent"
                      : ""
                }
              >
                {baht(s.totals[k])}
              </strong>
              <small className={diff.tone}>{diff.text}</small>
            </section>
          );
        })}
      </div>
      <p className="subtle fin-help">
        รายได้คำนวณจากค่าเช่าตามข้อมูลการจองที่ส่งมอบหรือคืนแล้ว
      </p>
      <Chart key={s.points[0]?.label + s.points.length} points={s.points} />
      {!advanced ? (
        <Link className="mq-note block" href="/pricing">
          ดูรายงานกำไรรายกล้องและโอกาสเช่าที่พลาดไปด้วย Max →
        </Link>
      ) : (
        <div className="fin-split">
          <section className="panel fin-panel">
            <div className="fin-between">
              <h2>กล้องที่ทำกำไรสูงสุด</h2>
              <Link prefetch={false} className="text-button" href={cameras}>
                ดูทั้งหมด
              </Link>
            </div>
            {s.top.map((u, i) => (
              <div key={u.id} className="fin-line">
                <span className="fin-rank">{i + 1}</span>
                <span>
                  {u.model} · {u.code}
                </span>
                <b className={u.profit < 0 ? "negative" : ""}>
                  {baht(u.profit)}
                </b>
              </div>
            ))}
            {!s.top.length && (
              <p className="subtle">
                ยังไม่มีประวัติเช่าหรือรายจ่ายเฉพาะกล้องในช่วงนี้
              </p>
            )}
          </section>
          <section className="panel fin-panel">
            <div className="fin-between">
              <h2>โอกาสเช่าที่พลาดไป</h2>
              <Link prefetch={false} className="text-button" href={demand}>
                ดูทั้งหมด
              </Link>
            </div>
            <div className="fin-line">
              จำนวนโอกาส<b>{s.missed.count} ครั้ง</b>
            </div>
            <div className="fin-line">
              รายได้โดยประมาณ
              {s.missed.known < s.missed.count && " (เฉพาะที่ทราบ)"}
              <b>{s.missed.known ? baht(s.missed.estimate) : "—"}</b>
            </div>
            <div className="fin-line">
              รุ่นที่ขาดมากที่สุด<b>{s.missed.top}</b>
            </div>
          </section>
        </div>
      )}
    </>
  );
}
