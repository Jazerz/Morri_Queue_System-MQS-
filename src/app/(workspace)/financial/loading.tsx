export default function Loading() {
  return (
    <div
      className="fin-stack"
      role="status"
      aria-label="กำลังโหลดข้อมูลการเงิน"
    >
      <div className="fin-grid">
        {[1, 2, 3].map((i) => (
          <div key={i} className="panel h-32" />
        ))}
      </div>
      <div className="panel h-64 loading">กำลังโหลดข้อมูลการเงิน…</div>
    </div>
  );
}
