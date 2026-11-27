"use client";

import { useRef } from "react";

/**
 * A button that opens a bottom sheet (native <dialog>) holding `children`.
 * The sheet closes on submit, Esc, the × button, or a click on the backdrop.
 */
export default function Sheet({
  label,
  title,
  primary,
  children,
}: {
  label: string;
  title: string;
  primary?: boolean;
  children: React.ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);

  const open = () => {
    const dialog = ref.current;
    if (!dialog || dialog.open) return;
    dialog.classList.remove("is-closing");
    dialog.showModal();
  };

  const close = () => {
    const dialog = ref.current;
    if (!dialog?.open || dialog.classList.contains("is-closing")) return;
    dialog.classList.add("is-closing");
    window.setTimeout(() => {
      dialog.classList.remove("is-closing");
      dialog.close();
    }, 200);
  };

  const onBackdropClick = (e: React.MouseEvent<HTMLDialogElement>) => {
    if (e.target !== ref.current) return;
    const r = ref.current.getBoundingClientRect();
    const inside = e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom;
    if (!inside) close();
  };

  return (
    <>
      <button type="button" className={`elec-btn ${primary ? "" : "is-quiet"}`} onClick={open}>
        {label}
      </button>
      <dialog
        ref={ref}
        className="elec-sheet"
        aria-label={title}
        onClick={onBackdropClick}
        onCancel={(e) => {
          e.preventDefault();
          close();
        }}
        // The form's server action keeps running; we just slide the sheet away.
        onSubmit={close}
      >
        <div className="elec-sheet-handle" aria-hidden="true" />
        <div className="elec-sheet-head">
          <h2>{title}</h2>
          <button type="button" className="elec-sheet-close" onClick={close} aria-label="Close">
            ×
          </button>
        </div>
        {children}
      </dialog>
    </>
  );
}
