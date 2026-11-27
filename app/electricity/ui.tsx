import Link from "next/link";
import type { MeterStatus } from "@/lib/electricity/queries";
import type { SubMeter, TransactionType } from "@/lib/electricity/types";
import { login, logout } from "./actions";

const taka = new Intl.NumberFormat("en-IN", { maximumFractionDigits: 2 });
const units = new Intl.NumberFormat("en-IN", { maximumFractionDigits: 2 });
const dateFmt = new Intl.DateTimeFormat("en-GB", { day: "2-digit", month: "short" });

export const fmtTaka = (n: number) => `${n < 0 ? "−" : ""}৳${taka.format(Math.abs(n))}`;
export const fmtUnits = (n: number) => `${units.format(n)} kWh`;
export const fmtDate = (d?: Date) => (d ? dateFmt.format(new Date(d)) : "—");
export const today = () => new Date().toISOString().slice(0, 10);

export type SearchParams = Promise<{ msg?: string; err?: string }>;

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
  usage: "Usage",
  adjustment: "Adjustment",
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

/** A collapsible action row. Rows sharing `group` close each other (one open at a time). */
export function Action({
  title,
  group = "elec-action",
  open,
  children,
}: {
  title: string;
  group?: string;
  open?: boolean;
  children: React.ReactNode;
}) {
  return (
    // `name` (exclusive accordion) is valid HTML but missing from React 18's types.
    <details className="elec-action" open={open} {...({ name: group } as object)}>
      <summary>{title}</summary>
      <div className="elec-action-body">{children}</div>
    </details>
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
