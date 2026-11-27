"use client";

import { useState } from "react";
import { billAmount, round2, splitBill } from "@/lib/electricity/billing";

type MeterInput = { id: string; name: string; customer: string; lastReading: number; currentReading?: number };

const tk = (n: number) =>
  `${n < 0 ? "−" : ""}৳${Math.abs(n).toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;

/**
 * Month-end bill with a live preview. The server recomputes everything on save;
 * the preview uses the same `splitBill` so what you see is what gets charged.
 */
export default function BillForm({
  meters,
  carriedIn,
  recharged,
  rechargeCount,
  action,
  today,
}: {
  meters: MeterInput[];
  carriedIn: number;
  recharged: number;
  rechargeCount: number;
  action: (fd: FormData) => Promise<void>;
  today: string;
}) {
  // Start from readings already noted with "+ Reading"; they can still be changed here.
  const [readings, setReadings] = useState<Record<string, string>>(() =>
    Object.fromEntries(
      meters.filter((m) => m.currentReading !== undefined).map((m) => [m.id, String(m.currentReading)]),
    ),
  );
  const [leftover, setLeftover] = useState("");

  const units = meters.map((m) => {
    const v = Number(readings[m.id]);
    return readings[m.id] && Number.isFinite(v) ? round2(Math.max(0, v - m.lastReading)) : 0;
  });
  const amount = billAmount(carriedIn, recharged, Number(leftover) || 0);
  const { totalUnits, rate, charges } = splitBill(amount, units);
  const allEntered = meters.every((m) => readings[m.id] !== undefined && readings[m.id] !== "");

  return (
    <form action={action} className="elec-bill">
      <input type="hidden" name="returnTo" value="/electricity?tab=bills" />

      <div className="elec-bill-amount">
        <div>
          <span>Recharged since last bill</span>
          <b>{tk(recharged)}</b>
          <small>
            {rechargeCount} recharge{rechargeCount === 1 ? "" : "s"}
          </small>
        </div>
        {carriedIn > 0 ? (
          <div>
            <span>+ Carried from last bill</span>
            <b>{tk(carriedIn)}</b>
          </div>
        ) : null}
        <label>
          − Credit still on main meter (0 if it ran out)
          <input
            type="number"
            name="leftover"
            min="0"
            step="0.01"
            placeholder="0"
            value={leftover}
            onChange={(e) => setLeftover(e.target.value)}
          />
        </label>
      </div>

      <table className="elec-bill-table">
        <thead>
          <tr>
            <th>Sub-meter</th>
            <th>Current reading</th>
            <th className="num">Units</th>
            <th className="num">Bill</th>
          </tr>
        </thead>
        <tbody>
          {meters.map((m, i) => (
            <tr key={m.id}>
              <td>
                {m.name}
                <small>previous {m.lastReading}</small>
              </td>
              <td>
                <input
                  type="number"
                  name={`reading_${m.id}`}
                  min={m.lastReading}
                  step="0.01"
                  required
                  inputMode="decimal"
                  aria-label={`${m.name} reading now`}
                  value={readings[m.id] ?? ""}
                  onChange={(e) => setReadings((r) => ({ ...r, [m.id]: e.target.value }))}
                />
              </td>
              <td className="num">{units[i] || "—"}</td>
              <td className="num">{charges[i] ? tk(charges[i]) : "—"}</td>
            </tr>
          ))}
        </tbody>
      </table>

      <p className="elec-muted elec-small">Units = current reading − previous reading</p>

      <p className="elec-bill-formula">
        <span>
          {tk(amount)} ÷ {totalUnits || 0} kWh =
        </span>
        <strong>{rate ? `৳${round2(rate)}/kWh` : "—"}</strong>
      </p>

      <label>
        Bill date
        <input type="date" name="date" defaultValue={today} />
      </label>

      <button className="elec-btn" type="submit" disabled={!allEntered || amount <= 0 || totalUnits <= 0}>
        Save bill
      </button>
      {amount <= 0 ? (
        <p className="elec-small is-neg">Record the main meter recharge first; there is nothing to share yet.</p>
      ) : null}
    </form>
  );
}
