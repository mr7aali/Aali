import Link from "next/link";
import { isAuthConfigured, isAuthenticated } from "@/lib/electricity/auth";
import { round2 } from "@/lib/electricity/billing";
import {
  RECORD_TABS,
  getDashboard,
  getRecords,
  meterStatus,
  type RecordTab,
} from "@/lib/electricity/queries";
import { addMeter, generateBill, noteReadings, recordPayment, recordRecharge } from "./actions";
import BillForm from "./bill-form";
import Sheet from "./sheet";
import {
  Flash,
  LoginScreen,
  MeterSelect,
  Records,
  Status,
  TopBar,
  fmtDate,
  fmtTaka,
  today,
  type SearchParams,
} from "./ui";

export const dynamic = "force-dynamic";

/** Hidden field that sends the user back to the list showing what they just added. */
const BackTo = ({ tab }: { tab: RecordTab }) => (
  <input type="hidden" name="returnTo" value={`/electricity?tab=${tab}`} />
);

export default async function ElectricityPage({ searchParams }: { searchParams: SearchParams }) {
  const sp = await searchParams;
  const configured = isAuthConfigured() && Boolean(process.env.MONGODB_URI);
  if (!configured || !(await isAuthenticated())) {
    return <LoginScreen err={sp.err} configured={configured} />;
  }

  const tab: RecordTab = RECORD_TABS.includes(sp.tab as RecordTab) ? (sp.tab as RecordTab) : "all";
  const limit = Math.min(Math.max(Number(sp.limit) || 50, 50), 1000);

  const [{ meters, next, totals, toCollect, toCollectTotal }, records] = await Promise.all([
    getDashboard(),
    getRecords(tab, limit),
  ]);
  const active = meters.filter((m) => m.active);
  const archived = meters.filter((m) => !m.active);
  const hasMeters = active.length > 0;
  const justSavedRecord = sp.tab && sp.msg ? sp.msg : undefined;
  const lastBill = next.lastBill;

  return (
    <>
      <TopBar title="Electricity" />
      {/* A record just saved shows its message above the records list instead. */}
      <Flash msg={justSavedRecord ? undefined : sp.msg} err={sp.err} />

      <div className="elec-summary">
        <div>
          <span>In hand</span>
          <strong className={totals.cashOnHand < 0 ? "is-neg" : ""}>{fmtTaka(totals.cashOnHand)}</strong>
          <small>collected − recharged</small>
        </div>
        <div>
          <span>Last bill</span>
          <strong>{lastBill ? `৳${round2(lastBill.rate)}` : "—"}</strong>
          <small>
            {lastBill
              ? `per kWh · ${fmtDate(lastBill.date)}`
              : next.recharged > 0
                ? `${fmtTaka(next.recharged)} ready to bill`
                : "no bill yet"}
          </small>
        </div>
        <div>
          <span>Owed</span>
          <strong className={totals.totalOwed > 0 ? "is-neg" : ""}>{fmtTaka(totals.totalOwed)}</strong>
          <small>{fmtTaka(totals.prepaidCredit)} prepaid</small>
        </div>
      </div>

      {/* ---------- add buttons (each opens a bottom sheet) ---------- */}
      <div className="elec-toolbar">
        {hasMeters ? (
          <>
            <Sheet label="+ Payment" title="Receive payment" primary>
              <form action={recordPayment} className="elec-form">
                <BackTo tab="payments" />
                <MeterSelect meters={active} />
                <label>
                  Amount ৳
                  <input type="number" name="amount" min="0.01" step="0.01" required />
                </label>
                <label>
                  Date
                  <input type="date" name="date" defaultValue={today()} />
                </label>
                <label>
                  Note
                  <input name="note" placeholder="bKash, cash…" />
                </label>
                <button className="elec-btn is-full" type="submit">
                  Save payment
                </button>
              </form>
            </Sheet>

            <Sheet label="+ Reading" title="Note sub-meter readings">
              <form action={noteReadings} className="elec-bill">
                <BackTo tab="readings" />
                <table className="elec-bill-table">
                  <thead>
                    <tr>
                      <th>Sub-meter</th>
                      <th>Current reading</th>
                    </tr>
                  </thead>
                  <tbody>
                    {active.map((m) => (
                      <tr key={m._id.toHexString()}>
                        <td>
                          {m.name}
                          <small>previous {m.lastReading}</small>
                        </td>
                        <td>
                          <input
                            type="number"
                            name={`reading_${m._id.toHexString()}`}
                            min={m.lastReading}
                            step="0.01"
                            inputMode="decimal"
                            placeholder={m.currentReading !== undefined ? String(m.currentReading) : ""}
                            aria-label={`${m.name} current reading`}
                          />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <label>
                  Date
                  <input type="date" name="date" defaultValue={today()} />
                </label>
                <p className="elec-muted elec-small">
                  Only notes the readings, nobody is charged. Leave a box empty to skip that meter.
                </p>
                <button className="elec-btn" type="submit">
                  Save readings
                </button>
              </form>
            </Sheet>

            <Sheet label="+ Monthly bill" title="Monthly bill">
              <BillForm
                meters={active.map((m) => ({
                  id: m._id.toHexString(),
                  name: m.name,
                  customer: m.customerName,
                  lastReading: m.lastReading,
                  currentReading: m.currentReading,
                }))}
                carriedIn={next.carriedIn}
                recharged={next.recharged}
                rechargeCount={next.rechargeCount}
                action={generateBill}
                today={today()}
              />
            </Sheet>
          </>
        ) : null}

        <Sheet label="+ Recharge" title="Recharge main meter" primary={!hasMeters}>
          <form action={recordRecharge} className="elec-form">
            <BackTo tab="recharges" />
            <label>
              Amount paid ৳
              <input type="number" name="amount" min="0.01" step="0.01" required />
            </label>
            <label>
              Units credited kWh
              <input type="number" name="units" min="0" step="0.01" placeholder="optional" />
            </label>
            <label>
              Date
              <input type="date" name="date" defaultValue={today()} />
            </label>
            <label>
              Token / note
              <input name="note" />
            </label>
            {totals.cashOnHand < 0 ? (
              <p className="elec-small is-neg is-full">
                You&apos;ve already spent {fmtTaka(-totals.cashOnHand)} more than customers paid.
              </p>
            ) : null}
            <button className="elec-btn is-full" type="submit">
              Save recharge
            </button>
          </form>
        </Sheet>

        <span className="elec-toolbar-end">
          <Sheet label="+ Meter" title="Add sub-meter">
            <form action={addMeter} className="elec-form">
              <label>
                Meter name
                <input name="name" placeholder="Flat 2A" required />
              </label>
              <label>
                Customer
                <input name="customerName" required />
              </label>
              <label>
                Phone
                <input name="phone" type="tel" />
              </label>
              <label>
                Current reading kWh
                <input type="number" name="openingReading" min="0" step="0.01" defaultValue="0" required />
              </label>
              <label>
                Opening balance ৳
                <input type="number" name="openingBalance" step="0.01" defaultValue="0" />
              </label>
              <button className="elec-btn is-full" type="submit">
                Add meter
              </button>
            </form>
          </Sheet>
        </span>
      </div>

      {toCollect.length > 0 ? (
        <section className="elec-block">
          <h2>
            Collect before next recharge <span>{fmtTaka(toCollectTotal)}</span>
          </h2>
          <ul className="elec-rows">
            {toCollect.map(({ meter, shortfall }) => (
              <li key={meter._id.toHexString()}>
                <Link href={`/electricity/${meter._id.toHexString()}`}>
                  {meter.name} <span className="elec-muted">{meter.customerName}</span>
                </Link>
                <span>{fmtTaka(shortfall)}</span>
              </li>
            ))}
          </ul>
          <p className="elec-muted elec-small">Enough for each customer to cover a bill like their last one.</p>
        </section>
      ) : null}

      <section className="elec-block">
        <h2>Meters</h2>
        {hasMeters ? (
          <ul className="elec-rows">
            {active.map((m) => (
              <li key={m._id.toHexString()}>
                <span>
                  <Link href={`/electricity/${m._id.toHexString()}`}>
                    {m.name} <span className="elec-muted">{m.customerName}</span>
                  </Link>
                  <span className="elec-muted elec-detail">
                    {m.currentReading !== undefined
                      ? `${m.lastReading} → ${m.currentReading} = ${round2(m.currentReading - m.lastReading)} units this month`
                      : `previous reading ${m.lastReading}`}
                  </span>
                </span>
                <span className="elec-row-end">
                  <span className={m.balance < 0 ? "is-neg" : ""}>{fmtTaka(m.balance)}</span>
                  <Status status={meterStatus(m)} />
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="elec-empty">No meters yet. Use “+ Meter” to add one.</p>
        )}
        {archived.length > 0 ? (
          <p className="elec-muted elec-small">
            Archived:{" "}
            {archived.map((m, i) => (
              <span key={m._id.toHexString()}>
                {i > 0 ? ", " : ""}
                <Link href={`/electricity/${m._id.toHexString()}`}>{m.name}</Link>
              </span>
            ))}
          </p>
        ) : null}
      </section>

      <Records tab={tab} rows={records.rows} total={records.total} limit={limit} justSaved={justSavedRecord} />
    </>
  );
}
