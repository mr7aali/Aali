import Link from "next/link";
import {
  RECORD_TABS,
  type MeterStatus,
  type RecordRow,
  type RecordTab,
} from "@/lib/electricity/queries";
import type { SubMeter, TransactionType } from "@/lib/electricity/types";
import { login, logout } from "./actions";
import ScrollIntoView from "./scroll-into-view";

const taka = new Intl.NumberFormat("en-IN", { maximumFractionDigits: 2 });
const units = new Intl.NumberFormat("en-IN", { maximumFractionDigits: 2 });
const dateFmt = new Intl.DateTimeFormat("en-GB", { day: "2-digit", month: "short" });

export const fmtTaka = (n: number) => `${n < 0 ? "−" : ""}৳${taka.format(Math.abs(n))}`;
export const fmtUnits = (n: number) => `${units.format(n)} kWh`;
export const fmtDate = (d?: Date) => (d ? dateFmt.format(new Date(d)) : "—");
export const today = () => new Date().toISOString().slice(0, 10);

export type SearchParams = Promise<{ msg?: string; err?: string; tab?: string; limit?: string }>;

export function Flash({ msg, err }: { msg?: string; err?: string }) {
  if (!msg && !err) return null;
  return (
    <p className={`elec-flash ${err ? "is-error" : "is-ok"}`} role={err ? "alert" : "status"}>
      {err ?? msg}
    </p>
  );
}

const STATUS_LABEL: Record<MeterStatus, string> = { ok: "Paid", low: "Low", due: "Due" };

export function Status({ status }: { status: MeterStatus }) {
  return <span className={`elec-status is-${status}`}>{STATUS_LABEL[status]}</span>;
}

const TX_LABEL: Record<TransactionType, string> = {
  payment: "Payment",
  usage: "Bill",
  adjustment: "Adjustment",
  reading: "Reading",
};

export const txLabel = (type: TransactionType) => TX_LABEL[type];

/** Page title row. Deliberately not a <header>: the site's global CSS fixes every header to the top. */
export function TopBar({ title, back }: { title: string; back?: boolean }) {
  return (
    <div className="elec-top">
      <div>
        {back ? (
          <Link href="/electricity" className="elec-back">
            ← Meters
          </Link>
        ) : null}
        <h1>{title}</h1>
      </div>
      <form action={logout}>
        <button className="elec-link" type="submit">
          Log out
        </button>
      </form>
    </div>
  );
}

const KIND_LABEL: Record<RecordRow["kind"], string> = {
  payment: "Payment",
  usage: "Bill",
  adjustment: "Adjustment",
  reading: "Reading",
  recharge: "Recharge",
};

const TAB_LABEL: Record<RecordTab, string> = {
  all: "All",
  payments: "Payments",
  readings: "Readings",
  bills: "Bills",
  recharges: "Recharges",
};

/** Tabbed list of everything recorded. Tabs and "show more" are plain links (?tab=&limit=). */
export function Records({
  tab,
  rows,
  total,
  limit,
  justSaved,
}: {
  tab: RecordTab;
  rows: RecordRow[];
  total: number;
  limit: number;
  /** Success message for a record just added; shown here and scrolled to. */
  justSaved?: string;
}) {
  const href = (t: RecordTab, l?: number) =>
    `/electricity?tab=${t}${l ? `&limit=${l}` : ""}#records`;

  return (
    <section className="elec-block" id="records">
      {justSaved ? (
        <>
          <ScrollIntoView trigger={justSaved} />
          <Flash msg={justSaved} />
        </>
      ) : null}
      <h2>
        Records <span className="elec-muted">{total}</span>
      </h2>
      <nav className="elec-tabs" aria-label="Record type">
        {RECORD_TABS.map((t) => (
          <Link key={t} href={href(t)} scroll={false} className={t === tab ? "is-active" : ""}>
            {TAB_LABEL[t]}
          </Link>
        ))}
      </nav>
      {rows.length === 0 ? (
        <p className="elec-empty">No {tab === "all" ? "records" : TAB_LABEL[tab].toLowerCase()} yet.</p>
      ) : (
        <ul className="elec-rows is-compact">
          {rows.map((r) => (
            <li key={r.id}>
              <span className="elec-record">
                <span className="elec-muted elec-date">{fmtDate(r.date)}</span>
                <span>
                  {r.meterId ? <Link href={`/electricity/${r.meterId}`}>{r.title}</Link> : r.title}{" "}
                  <span className={`elec-kind is-${r.kind}`}>{KIND_LABEL[r.kind]}</span>
                  {r.detail ? <span className="elec-muted elec-detail">{r.detail}</span> : null}
                </span>
              </span>
              <span className={r.kind === "payment" ? "is-pos" : r.kind === "adjustment" && r.amount < 0 ? "is-neg" : ""}>
                {r.kind === "reading" ? "" : fmtTaka(r.amount)}
              </span>
            </li>
          ))}
        </ul>
      )}
      {total > rows.length ? (
        <Link href={href(tab, limit + 50)} scroll={false} className="elec-more">
          Show more
        </Link>
      ) : null}
    </section>
  );
}

export function MeterSelect({ meters }: { meters: SubMeter[] }) {
  return (
    <label>
      Meter
      <select name="meterId" required defaultValue="">
        <option value="" disabled>
          Choose…
        </option>
        {meters.map((m) => (
          <option key={m._id.toHexString()} value={m._id.toHexString()}>
            {m.name} · {m.customerName}
          </option>
        ))}
      </select>
    </label>
  );
}

export function LoginScreen({ err, configured }: { err?: string; configured: boolean }) {
  return (
    <div className="elec-login">
      <h1>Electricity</h1>
      {configured ? (
        <form action={login} className="elec-form">
          <Flash err={err} />
          <label>
            Password
            <input type="password" name="password" required autoFocus autoComplete="current-password" />
          </label>
          <button className="elec-btn" type="submit">
            Sign in
          </button>
        </form>
      ) : (
        <p className="elec-muted">
          Set <code>MONGODB_URI</code> and <code>ELECTRICITY_ADMIN_PASSWORD</code> in <code>.env</code>, then
          restart the server.
        </p>
      )}
    </div>
  );
}
