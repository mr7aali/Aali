import { notFound, redirect } from "next/navigation";
import { isAuthenticated } from "@/lib/electricity/auth";
import { round2 } from "@/lib/electricity/billing";
import { getMeterDetail, meterStatus, shortfallOf } from "@/lib/electricity/queries";
import { noteReadings, recordAdjustment, recordPayment, setMeterActive, updateMeter } from "../actions";
import Sheet from "../sheet";
import {
  Flash,
  Status,
  TopBar,
  fmtDate,
  fmtTaka,
  fmtUnits,
  today,
  txLabel,
  type SearchParams,
} from "../ui";

export const dynamic = "force-dynamic";

export default async function MeterPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: SearchParams;
}) {
  if (!(await isAuthenticated())) redirect("/electricity");
  const [{ id }, { msg, err }] = await Promise.all([params, searchParams]);
  const detail = await getMeterDetail(id);
  if (!detail) notFound();

  const { meter, ledger } = detail;
  const shortfall = shortfallOf(meter);
  const hidden = (
    <>
      <input type="hidden" name="meterId" value={id} />
      <input type="hidden" name="returnTo" value={`/electricity/${id}`} />
    </>
  );

  return (
    <>
      <TopBar back title={meter.name} />
      <p className="elec-muted elec-sub">
        {meter.customerName}
        {meter.phone ? ` · ${meter.phone}` : ""}
        {meter.active ? "" : " · archived"}
      </p>
      <Flash msg={msg} err={err} />

      <div className="elec-summary">
        <div>
          <span>Balance</span>
          <strong className={meter.balance < 0 ? "is-neg" : ""}>{fmtTaka(meter.balance)}</strong>
          <small>
            <Status status={meterStatus(meter)} />
            {shortfall > 0 ? ` · ask ${fmtTaka(shortfall)}` : ""}
          </small>
        </div>
        <div>
          <span>This month</span>
          <strong>
            {meter.currentReading !== undefined
              ? fmtUnits(round2(meter.currentReading - meter.lastReading))
              : "—"}
          </strong>
          <small>
            {meter.currentReading !== undefined
              ? `${meter.currentReading} − ${meter.lastReading} (previous)`
              : `previous reading ${meter.lastReading}`}
          </small>
        </div>
        <div>
          <span>Last bill</span>
          <strong>{meter.lastBillCharge !== undefined ? fmtTaka(meter.lastBillCharge) : "—"}</strong>
          <small>&nbsp;</small>
        </div>
      </div>

      {meter.active ? (
        <div className="elec-toolbar">
          <Sheet label="+ Payment" title={`Payment from ${meter.customerName}`} primary>
            <form action={recordPayment} className="elec-form">
              {hidden}
              <label>
                Amount ৳
                <input
                  type="number"
                  name="amount"
                  min="0.01"
                  step="0.01"
                  defaultValue={shortfall > 0 ? Math.ceil(shortfall) : undefined}
                  required
                />
              </label>
              <label>
                Date
                <input type="date" name="date" defaultValue={today()} />
              </label>
              <label className="is-full">
                Note
                <input name="note" placeholder="bKash, cash…" />
              </label>
              <button className="elec-btn is-full" type="submit">
                Save payment
              </button>
            </form>
          </Sheet>

          <Sheet label="+ Reading" title={`Reading for ${meter.name}`}>
            <form action={noteReadings} className="elec-form">
              <input type="hidden" name="returnTo" value={`/electricity/${id}`} />
              <label>
                Current reading (previous {meter.lastReading})
                <input
                  type="number"
                  name={`reading_${id}`}
                  min={meter.lastReading}
                  step="0.01"
                  inputMode="decimal"
                  defaultValue={meter.currentReading}
                  required
                />
              </label>
              <label>
                Date
                <input type="date" name="date" defaultValue={today()} />
              </label>
              <p className="elec-muted elec-small is-full">
                Only notes the reading. The charge is worked out in the monthly bill.
              </p>
              <button className="elec-btn is-full" type="submit">
                Save reading
              </button>
            </form>
          </Sheet>

          <Sheet label="Correct balance" title="Correct balance">
            <form action={recordAdjustment} className="elec-form">
              {hidden}
              <input type="hidden" name="date" value={today()} />
              <label>
                Amount ৳ (+ credit, − charge)
                <input type="number" name="amount" step="0.01" required />
              </label>
              <label>
                Reason
                <input name="note" required />
              </label>
              <button className="elec-btn is-full" type="submit">
                Apply
              </button>
            </form>
          </Sheet>

          <span className="elec-toolbar-end">
            <Sheet label="Edit" title="Edit meter">
              <form action={updateMeter} className="elec-form">
                {hidden}
                <label>
                  Meter name
                  <input name="name" defaultValue={meter.name} required />
                </label>
                <label>
                  Customer
                  <input name="customerName" defaultValue={meter.customerName} required />
                </label>
                <label className="is-full">
                  Phone
                  <input name="phone" type="tel" defaultValue={meter.phone ?? ""} />
                </label>
                <button className="elec-btn is-full" type="submit">
                  Save
                </button>
              </form>
              <hr className="elec-rule" />
              <form action={setMeterActive} className="elec-archive">
                {hidden}
                <input type="hidden" name="active" value="false" />
                <span className="elec-muted elec-small">Customer moved out? History is kept.</span>
                <button className="elec-link is-danger" type="submit">
                  Archive meter
                </button>
              </form>
            </Sheet>
          </span>
        </div>
      ) : (
        <form action={setMeterActive} className="elec-toolbar">
          {hidden}
          <input type="hidden" name="active" value="true" />
          <button className="elec-btn is-quiet" type="submit">
            Re-activate meter
          </button>
        </form>
      )}

      <section className="elec-block">
        <h2>
          History <span className="elec-muted">{ledger.length}</span>
        </h2>
        {ledger.length === 0 ? (
          <p className="elec-empty">Nothing recorded yet.</p>
        ) : (
          <ul className="elec-rows is-compact">
            {ledger.map((t) => (
              <li key={t._id.toHexString()}>
                <span className="elec-record">
                  <span className="elec-muted elec-date">{fmtDate(t.date)}</span>
                  <span>
                    <span className={`elec-kind is-${t.type}`}>{txLabel(t.type)}</span>
                    <span className="elec-muted elec-detail">
                      {t.type === "usage"
                        ? `${t.fromReading} → ${t.toReading} · ${fmtUnits(t.units ?? 0)} × ৳${round2(t.rate ?? 0)}/kWh`
                        : t.type === "reading"
                          ? `${t.fromReading} → ${t.toReading} · ${fmtUnits(t.units ?? 0)} so far`
                          : t.note ?? ""}
                    </span>
                  </span>
                </span>
                <span className="elec-row-end">
                  <span className={t.amount < 0 ? "" : "is-pos"}>
                    {t.type === "reading" ? "" : fmtTaka(t.amount)}
                  </span>
                  <span className="elec-muted elec-bal">{fmtTaka(t.balanceAfter)}</span>
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  );
}
