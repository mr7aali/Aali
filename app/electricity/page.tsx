import Link from "next/link";
import { isAuthConfigured, isAuthenticated } from "@/lib/electricity/auth";
import { getDashboard, meterStatus } from "@/lib/electricity/queries";
import {
  addMeter,
  recordPayment,
  recordReading,
  recordRecharge,
  updateMainBalance,
  updateSettings,
} from "./actions";
import {
  Action,
  Flash,
  LoginScreen,
  MeterSelect,
  Status,
  TopBar,
  fmtDate,
  fmtTaka,
  fmtUnits,
  today,
  txLabel,
  type SearchParams,
} from "./ui";

export const dynamic = "force-dynamic";

export default async function ElectricityPage({ searchParams }: { searchParams: SearchParams }) {
  const { msg, err } = await searchParams;
  const configured = isAuthConfigured() && Boolean(process.env.MONGODB_URI);
  if (!configured || !(await isAuthenticated())) {
    return <LoginScreen err={err} configured={configured} />;
  }

  const { settings, meters, totals, toCollect, toCollectTotal, recentTx, recentRecharges } =
    await getDashboard();
  const active = meters.filter((m) => m.active);
  const archived = meters.filter((m) => !m.active);
  const hasMeters = active.length > 0;

  // One combined, date-sorted activity feed.
  const activity = [
    ...recentTx.map((t) => ({
      id: t._id.toHexString(),
      date: t.date,
      label: `${t.meterName} · ${txLabel(t.type)}${t.units ? ` ${fmtUnits(t.units)}` : ""}`,
      amount: t.amount,
    })),
    ...recentRecharges.map((r) => ({
      id: r._id.toHexString(),
      date: r.date,
      label: `Main meter recharge${r.note ? ` · ${r.note}` : ""}`,
      amount: -r.amount,
    })),
  ]
    .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime())
    .slice(0, 10);

  return (
    <>
      <TopBar title="Electricity" />
      <Flash msg={msg} err={err} />

      <div className="elec-summary">
        <div>
          <span>In hand</span>
          <strong className={totals.cashOnHand < 0 ? "is-neg" : ""}>{fmtTaka(totals.cashOnHand)}</strong>
          <small>collected − recharged</small>
        </div>
        <div>
          <span>Main meter</span>
          <strong>{fmtTaka(settings.mainMeterBalance)}</strong>
          <small>updated {fmtDate(settings.mainMeterUpdatedAt)}</small>
        </div>
        <div>
          <span>Owed</span>
          <strong className={totals.totalOwed > 0 ? "is-neg" : ""}>{fmtTaka(totals.totalOwed)}</strong>
          <small>{fmtTaka(totals.prepaidCredit)} prepaid</small>
        </div>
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
        </section>
      ) : null}

      <section className="elec-block">
        <h2>
          Meters <span>৳{settings.unitRate}/kWh</span>
        </h2>
        {hasMeters ? (
          <ul className="elec-rows">
            {active.map((m) => (
              <li key={m._id.toHexString()}>
                <Link href={`/electricity/${m._id.toHexString()}`}>
                  {m.name} <span className="elec-muted">{m.customerName}</span>
                </Link>
                <span className="elec-row-end">
                  <span className={m.balance < 0 ? "is-neg" : ""}>{fmtTaka(m.balance)}</span>
                  <Status status={meterStatus(m.balance, settings.lowBalanceThreshold)} />
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="elec-muted">No meters yet. Add one below.</p>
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

      <section className="elec-block">
        <h2>Actions</h2>
        <div className="elec-actions">
          {hasMeters ? (
            <>
              <Action title="Receive payment">
                <form action={recordPayment} className="elec-form">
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
                  <button className="elec-btn" type="submit">
                    Save payment
                  </button>
                </form>
              </Action>

              <Action title="Record reading">
                <form action={recordReading} className="elec-form">
                  <MeterSelect meters={active} />
                  <label>
                    Reading kWh
                    <input type="number" name="reading" min="0" step="0.01" required />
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
            </>
          ) : null}

          <Action title="Recharge main meter">
            <form action={recordRecharge} className="elec-form">
              <label>
                Amount paid ৳
                <input type="number" name="amount" min="0.01" step="0.01" required />
              </label>
              <label>
                Units credited kWh
                <input type="number" name="units" min="0" step="0.01" placeholder="optional" />
              </label>
              <label>
                Meter balance after ৳
                <input type="number" name="newMainBalance" min="0" step="0.01" placeholder="optional" />
              </label>
              <label>
                Date
                <input type="date" name="date" defaultValue={today()} />
              </label>
              <label className="is-full">
                Token / note
                <input name="note" />
              </label>
              <button className="elec-btn" type="submit">
                Save recharge
              </button>
            </form>
          </Action>

          <Action title="Add meter" open={!hasMeters}>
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
                Opening reading kWh
                <input type="number" name="openingReading" min="0" step="0.01" defaultValue="0" required />
              </label>
              <label>
                Opening balance ৳
                <input type="number" name="openingBalance" step="0.01" defaultValue="0" />
              </label>
              <button className="elec-btn" type="submit">
                Add meter
              </button>
            </form>
          </Action>

          <Action title="Settings">
            <form action={updateMainBalance} className="elec-form">
              <label>
                Main meter balance now ৳
                <input
                  type="number"
                  name="mainMeterBalance"
                  min="0"
                  step="0.01"
                  defaultValue={settings.mainMeterBalance}
                  required
                />
              </label>
              <button className="elec-btn is-quiet" type="submit">
                Update balance
              </button>
            </form>
            <form action={updateSettings} className="elec-form">
              <label>
                Rate ৳/kWh
                <input type="number" name="unitRate" min="0" step="0.01" defaultValue={settings.unitRate} required />
              </label>
              <label>
                Minimum advance ৳
                <input
                  type="number"
                  name="lowBalanceThreshold"
                  min="0"
                  step="1"
                  defaultValue={settings.lowBalanceThreshold}
                  required
                />
              </label>
              <button className="elec-btn is-quiet" type="submit">
                Save settings
              </button>
            </form>
            {totals.unitsBought > 0 ? (
              <p className="elec-muted elec-small">
                {fmtUnits(totals.unitsBought)} bought · {fmtUnits(totals.unitsBilled)} billed
              </p>
            ) : null}
          </Action>
        </div>
      </section>

      {activity.length > 0 ? (
        <section className="elec-block">
          <h2>Recent</h2>
          <ul className="elec-rows is-compact">
            {activity.map((a) => (
              <li key={a.id}>
                <span>
                  <span className="elec-muted elec-date">{fmtDate(a.date)}</span> {a.label}
                </span>
                <span className={a.amount < 0 ? "elec-muted" : "is-pos"}>{fmtTaka(a.amount)}</span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </>
  );
}
