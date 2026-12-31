"use client";
import { useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { saveFinancial } from "@/app/financial-actions";
import { mutation, type Mutation } from "@/lib/financial/validation";
import { Modal, Notice } from "../ui";

// Demo writes live only in this browser document. Never send them to an action.
const empty: Mutation[] = [];
let changes = empty;
const listeners = new Set<() => void>();
function subscribe(fn: () => void) {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}
export function useDemoChanges() {
  return useSyncExternalStore(
    subscribe,
    () => changes,
    () => empty,
  );
}

export type EditorProps = {
  demo: boolean;
  onClose: () => void;
  onSaved: () => void;
};
export function Editor({
  title,
  children,
  build,
  demo,
  onClose,
  onSaved,
  confirm = false,
}: EditorProps & {
  title: string;
  children: ReactNode;
  build: (fields: FormData, id: string) => Mutation;
  confirm?: boolean;
}) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const lock = useRef(false);
  const request = useRef("");
  function close() {
    if (!lock.current) onClose();
  }
  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (lock.current) return;
    lock.current = true;
    setPending(true);
    setError("");
    try {
      request.current ||= crypto.randomUUID();
      const parsed = mutation.safeParse(
        build(new FormData(e.currentTarget), request.current),
      );
      if (!parsed.success) {
        setError("กรุณาตรวจสอบข้อมูล วันที่ และจำนวนเงินอีกครั้ง");
        return;
      }
      if (demo) {
        changes = [...changes, parsed.data];
        listeners.forEach((fn) => fn());
      } else {
        const result = await saveFinancial(parsed.data);
        if (!result.ok) {
          setError(result.error);
          return;
        }
      }
      onSaved();
    } catch {
      setError("เชื่อมต่อไม่สำเร็จ กรุณาลองใหม่");
    } finally {
      lock.current = false;
      setPending(false);
    }
  }
  return (
    <Modal title={title} onClose={close}>
      <form onSubmit={submit}>
        <div className="form-body fin-stack">
          {children}
          {error && <Notice kind="error">{error}</Notice>}
        </div>
        <div className="form-footer">
          <button
            className="button secondary"
            type="button"
            disabled={pending}
            onClick={close}
          >
            ยกเลิก
          </button>
          <button type="submit" className="button primary" disabled={pending}>
            {pending
              ? "กำลังบันทึก…"
              : confirm
                ? "ยืนยันการยกเลิกรายการ"
                : "บันทึก"}
          </button>
        </div>
      </form>
    </Modal>
  );
}
export function VoidEditor({
  id,
  table,
  label,
  ...props
}: EditorProps & {
  id: string;
  table: "expenses" | "lost_demands";
  label: string;
}) {
  return (
    <Editor
      {...props}
      title="ยกเลิกรายการนี้หรือไม่"
      confirm
      build={() => ({ id, table, mode: "void" })}
    >
      <p>เมื่อยืนยันแล้ว “{label}” จะไม่รวมอยู่ในรายงานอีกต่อไป</p>
    </Editor>
  );
}
export function Notes({ value }: { value?: string }) {
  return (
    <label>
      หมายเหตุ (ไม่บังคับ)
      <textarea name="notes" rows={2} maxLength={2000} defaultValue={value} />
    </label>
  );
}
export const field = (form: FormData, name: string) =>
  String(form.get(name) ?? "").trim();
