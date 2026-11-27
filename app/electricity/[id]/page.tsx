import { notFound, redirect } from "next/navigation";
import { isAuthenticated } from "@/lib/electricity/auth";
import { getMeterDetail, meterStatus } from "@/lib/electricity/queries";
import {
  recordAdjustment,
  recordPayment,
  recordReading,
  setMeterActive,
  updateMeter,
} from "../actions";
import {
  Action,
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

  const { meter, ledger, settings } = detail;
  const self = `/electricity/${id}`;
  const status = meterStatus(meter.balance, settings.lowBalanceThreshold);
  const shortfall = settings.lowBalanceThreshold - meter.balance;
  const hidden = (
    <>
      <input type="hidden" name="meterId" value={id} />
      <input type="hidden" name="returnTo" value={self} />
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
            <Status status={status} />
            {shortfall > 0 ? ` · ask ${fmtTaka(shortfall)}` : ""}
          </small>
        </div>
        <div>
          <span>Last reading</span>
          <strong>{fmtUnits(meter.lastReading)}</strong>
          <small>{fmtUnits(meter.lastReading - meter.openingReading)} since added</small>
        </div>
      </div>

      {meter.active ? (
        <section className="elec-block">
          <h2>Actions</h2>
          <div className="elec-actions">
            <Action title="Receive payment" open={shortfall > 0}>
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
                <button className="elec-btn" type="submit">
                  Save payment
                </button>
              </form>
            </Action>

            <Action title="Record reading">
              <form action={recordReading} className="elec-form">
                {hidden}
                <label>
                  Reading kWh
                  <input
                    type="number"
                    name="reading"
                    min={meter.lastReading}
                    step="0.01"
                    placeholder={`last ${meter.lastReading}`}
                    required
                  />
                </label>
                <label>
                  Rate ৳/kWh
                  <input type="number" name="rate" min="0" step="0.01" placeholder={String(settings.unitRate)} />
                </label>
                <label>
                  Date
                  <input type="date" name="date" defaultValue={today()} />
                </label>
                <button className="elec-btn" type="submit">
                  Charge usage
                </button>
              </form>
            </Action>

            <Action title="Correct balance">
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
                <button className="elec-btn is-quiet" type="submit">
                  Apply
                </button>
              </form>
            </Action>

            <Action title="Edit meter">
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
                <label>
                  Phone
                  <input name="phone" type="tel" defaultValue={meter.phone ?? ""} />
                </label>
                <button className="elec-btn is-quiet" type="submit">
                  Save
                </button>
              </form>
              <form action={setMeterActive} className="elec-archive">
                {hidden}
                <input type="hidden" name="active" value="false" />
                <span className="elec-muted elec-small">Customer moved out? History is kept.</span>
                <button className="elec-link is-danger" type="submit">
                  Archive meter
                </button>
              </form>
            </Action>
          </div>
        </section>
      ) : (
        <form action={setMeterActive} className="elec-block">
          {hidden}
          <input type="hidden" name="active" value="true" />
          <button className="elec-btn is-quiet" type="submit">
            Re-activate meter
          </button>
        </form>
      )}

      <section className="elec-block">
        <h2>History</h2>
        {ledger.length === 0 ? (
          <p className="elec-muted">Nothing yet.</p>
        ) : (
          <ul className="elec-rows is-compact">
            {ledger.map((t) => (
              <li key={t._id.toHexString()}>
                <span>
                  <span className="elec-muted elec-date">{fmtDate(t.date)}</span> {txLabel(t.type)}
                  <span className="elec-muted">
                    {t.type === "usage"
                      ? ` ${t.fromReading} → ${t.toReading} · ${fmtUnits(t.units ?? 0)} × ৳${t.rate}`
                      : ""}
                    {t.note ? ` · ${t.note}` : ""}
                  </span>
                </span>
                <span className="elec-row-end">
                  <span className={t.amount < 0 ? "" : "is-pos"}>{fmtTaka(t.amount)}</span>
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
