"use client";

import { useEffect, useRef } from "react";

/** Scrolls itself into view on mount — used to bring the records list up after saving. */
export default function ScrollIntoView({ trigger }: { trigger: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    ref.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, [trigger]);
  return <span ref={ref} className="elec-anchor" aria-hidden="true" />;
}
