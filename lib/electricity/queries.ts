import "server-only";
import { ObjectId } from "mongodb";
import { collections } from "./db";
import { DEFAULT_SETTINGS, type Settings } from "./types";

export type MeterStatus = "ok" | "low" | "due";

export function meterStatus(balance: number, threshold: number): MeterStatus {
  if (balance < 0) return "due";
  if (balance < threshold) return "low";
  return "ok";
}

export async function getSettings(): Promise<Settings> {
  const { settings } = await collections();
  const doc = await settings.findOne({ _id: "settings" });
  return { ...DEFAULT_SETTINGS, ...(doc ?? {}) };
}

export async function getDashboard() {
  const { subMeters, transactions, mainRecharges } = await collections();

  const [settings, meters, txTotals, rechargeTotals, recentTx, recentRecharges] =
    await Promise.all([
      getSettings(),
      subMeters.find({}).sort({ active: -1, name: 1 }).toArray(),
      transactions
        .aggregate<{ _id: string; amount: number; units: number }>([
          {
            $group: {
              _id: "$type",
              amount: { $sum: "$amount" },
              units: { $sum: { $ifNull: ["$units", 0] } },
            },
          },
        ])
        .toArray(),
      mainRecharges
        .aggregate<{ amount: number; units: number }>([
          {
            $group: {
              _id: null,
              amount: { $sum: "$amount" },
              units: { $sum: { $ifNull: ["$units", 0] } },
            },
          },
        ])
        .toArray(),
      transactions.find({}).sort({ date: -1, createdAt: -1 }).limit(12).toArray(),
      mainRecharges.find({}).sort({ date: -1, createdAt: -1 }).limit(6).toArray(),
    ]);

  const byType = Object.fromEntries(txTotals.map((t) => [t._id, t]));
  const totalCollected = byType.payment?.amount ?? 0;
  const unitsBilled = byType.usage?.units ?? 0;
  const totalRecharged = rechargeTotals[0]?.amount ?? 0;
  const unitsBought = rechargeTotals[0]?.units ?? 0;

  const active = meters.filter((m) => m.active);
  const prepaidCredit = active.reduce((s, m) => s + Math.max(0, m.balance), 0);
  const totalOwed = active.reduce((s, m) => s + Math.max(0, -m.balance), 0);

  // Customers who must top up before the next main-meter recharge, and by how much.
  const toCollect = active
    .filter((m) => m.balance < settings.lowBalanceThreshold)
    .map((m) => ({ meter: m, shortfall: settings.lowBalanceThreshold - m.balance }))
    .sort((a, b) => b.shortfall - a.shortfall);

  const meterNames = new Map(meters.map((m) => [m._id.toHexString(), m.name]));

  return {
    settings,
    meters,
    totals: {
      totalCollected,
      totalRecharged,
      cashOnHand: totalCollected - totalRecharged,
      prepaidCredit,
      totalOwed,
      unitsBilled,
      unitsBought,
    },
    toCollect,
    toCollectTotal: toCollect.reduce((s, c) => s + c.shortfall, 0),
    recentTx: recentTx.map((t) => ({
      ...t,
      meterName: meterNames.get(t.meterId.toHexString()) ?? "Removed meter",
    })),
    recentRecharges,
  };
}

export async function getMeterDetail(id: string) {
  if (!ObjectId.isValid(id)) return null;
  const { subMeters, transactions } = await collections();
  const _id = new ObjectId(id);
  const [meter, ledger, settings] = await Promise.all([
    subMeters.findOne({ _id }),
    transactions.find({ meterId: _id }).sort({ date: -1, createdAt: -1 }).limit(200).toArray(),
    getSettings(),
  ]);
  if (!meter) return null;
  return { meter, ledger, settings };
}
