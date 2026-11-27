import "server-only";
import { ObjectId } from "mongodb";
import { collections } from "./db";
import type { SubMeter } from "./types";

export type MeterStatus = "ok" | "low" | "due";

/** How much to ask a customer for: enough to cover a bill like their last one. */
export function shortfallOf(m: Pick<SubMeter, "balance" | "lastBillCharge">) {
  const target = m.lastBillCharge ?? 0;
  return Math.max(0, Math.round((target - m.balance) * 100) / 100);
}

export function meterStatus(m: Pick<SubMeter, "balance" | "lastBillCharge">): MeterStatus {
  if (m.balance < 0) return "due";
  if (shortfallOf(m) > 0) return "low";
  return "ok";
}

/** Inputs for the next bill: credit carried from the last bill + recharges not yet billed. */
export async function getNextBillContext() {
  const { bills, mainRecharges } = await collections();
  const [lastBill, unbilled] = await Promise.all([
    bills.find({}).sort({ createdAt: -1 }).limit(1).next(),
    mainRecharges
      .aggregate<{ amount: number; count: number }>([
        { $match: { billId: { $exists: false } } },
        { $group: { _id: null, amount: { $sum: "$amount" }, count: { $sum: 1 } } },
      ])
      .toArray(),
  ]);
  return {
    lastBill,
    carriedIn: lastBill?.leftover ?? 0,
    recharged: unbilled[0]?.amount ?? 0,
    rechargeCount: unbilled[0]?.count ?? 0,
  };
}

export async function getDashboard() {
  const { subMeters, transactions, mainRecharges } = await collections();

  const [meters, txTotals, rechargeTotals, next] = await Promise.all([
    subMeters.find({}).sort({ active: -1, name: 1 }).toArray(),
    transactions
      .aggregate<{ _id: string; amount: number }>([
        { $group: { _id: "$type", amount: { $sum: "$amount" } } },
      ])
      .toArray(),
    mainRecharges
      .aggregate<{ amount: number }>([{ $group: { _id: null, amount: { $sum: "$amount" } } }])
      .toArray(),
    getNextBillContext(),
  ]);

  const totalCollected = txTotals.find((t) => t._id === "payment")?.amount ?? 0;
  const totalRecharged = rechargeTotals[0]?.amount ?? 0;

  const active = meters.filter((m) => m.active);
  const prepaidCredit = active.reduce((s, m) => s + Math.max(0, m.balance), 0);
  const totalOwed = active.reduce((s, m) => s + Math.max(0, -m.balance), 0);

  // Customers who must top up before the main meter needs recharging, and by how much.
  const toCollect = active
    .map((m) => ({ meter: m, shortfall: shortfallOf(m) }))
    .filter((c) => c.shortfall > 0)
    .sort((a, b) => b.shortfall - a.shortfall);

  return {
    meters,
    next,
    totals: {
      totalCollected,
      totalRecharged,
      cashOnHand: totalCollected - totalRecharged,
      prepaidCredit,
      totalOwed,
    },
    toCollect,
    toCollectTotal: toCollect.reduce((s, c) => s + c.shortfall, 0),
  };
}

export const RECORD_TABS = ["all", "payments", "readings", "bills", "recharges"] as const;
export type RecordTab = (typeof RECORD_TABS)[number];

export interface RecordRow {
  id: string;
  date: Date;
  kind: "payment" | "usage" | "adjustment" | "reading" | "recharge";
  meterId?: string;
  title: string;
  detail: string;
  amount: number;
}

const fmtRate = (r: number) => `৳${Math.round(r * 100) / 100}/kWh`;

/** Everything that has been recorded, newest first, optionally filtered to one kind. */
export async function getRecords(tab: RecordTab, limit: number) {
  const { subMeters, transactions, mainRecharges } = await collections();
  const wantTx = tab !== "recharges";
  const wantRecharges = tab === "all" || tab === "recharges";
  const txType = { payments: "payment", readings: "reading", bills: "usage" } as const;
  const txFilter = tab in txType ? { type: txType[tab as keyof typeof txType] } : {};
  const sort = { date: -1, createdAt: -1 } as const;

  const [meters, txs, recharges, txCount, rechargeCount] = await Promise.all([
    subMeters.find({}, { projection: { name: 1 } }).toArray(),
    wantTx ? transactions.find(txFilter).sort(sort).limit(limit).toArray() : [],
    wantRecharges ? mainRecharges.find({}).sort(sort).limit(limit).toArray() : [],
    wantTx ? transactions.countDocuments(txFilter) : 0,
    wantRecharges ? mainRecharges.countDocuments({}) : 0,
  ]);
  const names = new Map(meters.map((m) => [m._id.toHexString(), m.name]));

  const rows: (RecordRow & { createdAt: Date })[] = [
    ...txs.map((t) => ({
      id: t._id.toHexString(),
      date: t.date,
      createdAt: t.createdAt,
      kind: t.type,
      meterId: t.meterId.toHexString(),
      title: names.get(t.meterId.toHexString()) ?? "Removed meter",
      detail:
        t.type === "usage"
          ? `${t.fromReading} → ${t.toReading} · ${t.units} kWh × ${fmtRate(t.rate ?? 0)}`
          : t.type === "reading"
            ? `${t.fromReading} → ${t.toReading} · ${t.units} kWh so far`
            : t.note ?? "",
      amount: t.amount,
    })),
    ...recharges.map((r) => ({
      id: r._id.toHexString(),
      date: r.date,
      createdAt: r.createdAt,
      kind: "recharge" as const,
      title: "Main meter",
      detail: [r.units ? `${r.units} kWh` : "", r.note ?? "", r.billId ? "" : "not billed yet"]
        .filter(Boolean)
        .join(" · "),
      amount: r.amount,
    })),
  ];

  rows.sort(
    (a, b) =>
      new Date(b.date).getTime() - new Date(a.date).getTime() ||
      new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
  );

  return { rows: rows.slice(0, limit), total: txCount + rechargeCount };
}

export async function getMeterDetail(id: string) {
  if (!ObjectId.isValid(id)) return null;
  const { subMeters, transactions } = await collections();
  const _id = new ObjectId(id);
  const [meter, ledger] = await Promise.all([
    subMeters.findOne({ _id }),
    transactions.find({ meterId: _id }).sort({ date: -1, createdAt: -1 }).limit(200).toArray(),
  ]);
  if (!meter) return null;
  return { meter, ledger };
}
