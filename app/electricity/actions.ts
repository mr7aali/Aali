"use server";

import { ObjectId } from "mongodb";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import {
  checkPassword,
  createSession,
  destroySession,
  isAuthenticated,
} from "@/lib/electricity/auth";
import { billAmount, round2, splitBill } from "@/lib/electricity/billing";
import { collections, getClient } from "@/lib/electricity/db";
import type { Transaction } from "@/lib/electricity/types";

const BASE = "/electricity";

// ---------- helpers ----------

class InputError extends Error {}

const money = (n: number) => Math.round(n * 100) / 100;
const tk = (n: number) => `${n < 0 ? "−" : ""}৳${Math.abs(n)}`;

function text(fd: FormData, key: string, required = false) {
  const value = String(fd.get(key) ?? "").trim();
  if (required && !value) throw new InputError(`${key} is required`);
  return value;
}

function num(fd: FormData, key: string, opts: { min?: number; required?: boolean } = {}) {
  const raw = String(fd.get(key) ?? "").trim();
  if (!raw) {
    if (opts.required !== false) throw new InputError(`Enter a value for ${key}`);
    return undefined;
  }
  const value = Number(raw);
  if (!Number.isFinite(value)) throw new InputError(`${key} must be a number`);
  if (opts.min !== undefined && value < opts.min) {
    throw new InputError(`${key} must be at least ${opts.min}`);
  }
  return value;
}

function date(fd: FormData) {
  const raw = text(fd, "date");
  if (!raw) return new Date();
  const d = new Date(`${raw}T12:00:00`);
  if (Number.isNaN(d.getTime())) throw new InputError("Invalid date");
  return d;
}

function meterId(fd: FormData) {
  const id = text(fd, "meterId", true);
  if (!ObjectId.isValid(id)) throw new InputError("Pick a valid meter");
  return new ObjectId(id);
}

function returnTo(fd: FormData) {
  const target = text(fd, "returnTo");
  return target.startsWith(BASE) && !target.startsWith("//") ? target : BASE;
}

/** Adds a msg/err to the return path, keeping its other query params (e.g. ?tab=). */
function withParam(path: string, key: "msg" | "err", value: string) {
  const url = new URL(path, "http://local");
  url.searchParams.delete("msg");
  url.searchParams.delete("err");
  url.searchParams.set(key, value);
  return `${url.pathname}${url.search}${url.hash}`;
}

/** Runs a protected mutation, then redirects back with a success or error message. */
async function run(fd: FormData, fn: () => Promise<string>) {
  const back = returnTo(fd);
  if (!(await isAuthenticated())) redirect(BASE);

  let destination: string;
  try {
    const message = await fn();
    revalidatePath(BASE, "layout");
    destination = withParam(back, "msg", message);
  } catch (error) {
    if (!(error instanceof InputError)) console.error("[electricity]", error);
    const message = error instanceof InputError ? error.message : "Something went wrong. Try again.";
    destination = withParam(back, "err", message);
  }
  redirect(destination);
}

// ---------- auth ----------

export async function login(fd: FormData) {
  if (!checkPassword(String(fd.get("password") ?? ""))) {
    redirect(withParam(BASE, "err", "Wrong password"));
  }
  await createSession();
  redirect(BASE);
}

export async function logout() {
  await destroySession();
  redirect(BASE);
}

// ---------- sub-meters ----------

export async function addMeter(fd: FormData) {
  await run(fd, async () => {
    const { subMeters } = await collections();
    const name = text(fd, "name", true);
    const openingReading = num(fd, "openingReading", { min: 0 })!;
    const openingBalance = money(num(fd, "openingBalance", { required: false }) ?? 0);

    const exists = await subMeters.findOne({ name, active: true });
    if (exists) throw new InputError(`A meter named "${name}" already exists`);

    const { insertedId } = await subMeters.insertOne({
      _id: new ObjectId(),
      name,
      customerName: text(fd, "customerName", true),
      phone: text(fd, "phone") || undefined,
      openingReading,
      lastReading: openingReading,
      balance: openingBalance,
      active: true,
      createdAt: new Date(),
    });

    if (openingBalance !== 0) {
      const { transactions } = await collections();
      await transactions.insertOne({
        _id: new ObjectId(),
        meterId: insertedId,
        type: "adjustment",
        amount: openingBalance,
        balanceAfter: openingBalance,
        note: "Opening balance",
        date: new Date(),
        createdAt: new Date(),
      });
    }
    return `Added ${name}`;
  });
}

export async function updateMeter(fd: FormData) {
  await run(fd, async () => {
    const { subMeters } = await collections();
    const _id = meterId(fd);
    await subMeters.updateOne(
      { _id },
      {
        $set: {
          name: text(fd, "name", true),
          customerName: text(fd, "customerName", true),
          phone: text(fd, "phone") || undefined,
        },
      },
    );
    return "Meter details saved";
  });
}

export async function setMeterActive(fd: FormData) {
  await run(fd, async () => {
    const { subMeters } = await collections();
    const active = text(fd, "active") === "true";
    await subMeters.updateOne({ _id: meterId(fd) }, { $set: { active } });
    return active ? "Meter re-activated" : "Meter archived";
  });
}

// ---------- money in / usage ----------

async function applyToBalance(
  _id: ObjectId,
  delta: number,
  entry: Omit<Transaction, "_id" | "meterId" | "amount" | "balanceAfter" | "createdAt">,
  extraSet: Record<string, unknown> = {},
  guard: Record<string, unknown> = {},
) {
  const { subMeters, transactions } = await collections();
  const updated = await subMeters.findOneAndUpdate(
    { _id, active: true, ...guard },
    { $inc: { balance: delta }, ...(Object.keys(extraSet).length ? { $set: extraSet } : {}) },
    { returnDocument: "after" },
  );
  if (!updated) {
    throw new InputError("Meter changed or is archived — reload and try again");
  }
  const balanceAfter = money(updated.balance);
  if (balanceAfter !== updated.balance) {
    await subMeters.updateOne({ _id }, { $set: { balance: balanceAfter } });
  }
  await transactions.insertOne({
    _id: new ObjectId(),
    meterId: _id,
    amount: delta,
    balanceAfter,
    createdAt: new Date(),
    ...entry,
  });
  return { meter: updated, balanceAfter };
}

export async function recordPayment(fd: FormData) {
  await run(fd, async () => {
    const amount = money(num(fd, "amount", { min: 0.01 })!);
    const { meter, balanceAfter } = await applyToBalance(meterId(fd), amount, {
      type: "payment",
      note: text(fd, "note") || undefined,
      date: date(fd),
    });
    return `৳${amount} received from ${meter.customerName}. Balance ${tk(balanceAfter)}`;
  });
}

export async function recordAdjustment(fd: FormData) {
  await run(fd, async () => {
    const amount = money(num(fd, "amount")!);
    if (amount === 0) throw new InputError("Adjustment cannot be 0");
    const note = text(fd, "note", true);
    const { balanceAfter } = await applyToBalance(meterId(fd), amount, {
      type: "adjustment",
      note,
      date: date(fd),
    });
    return `Adjustment saved. Balance ${tk(balanceAfter)}`;
  });
}

// ---------- readings ----------

/**
 * Notes current sub-meter readings without charging anyone. Fields are `reading_<meterId>`;
 * blank ones are skipped. The monthly bill starts from these readings.
 */
export async function noteReadings(fd: FormData) {
  await run(fd, async () => {
    const { subMeters, transactions } = await collections();
    const meters = await subMeters.find({ active: true }).toArray();
    const when = date(fd);

    // Validate everything first so a bad reading saves nothing.
    const entries = meters.flatMap((m) => {
      const raw = text(fd, `reading_${m._id.toHexString()}`);
      if (!raw) return [];
      const reading = Number(raw);
      if (!Number.isFinite(reading)) throw new InputError(`${m.name}: reading must be a number`);
      if (reading < m.lastReading) {
        throw new InputError(`${m.name}: ${reading} is lower than the previous reading (${m.lastReading})`);
      }
      return [{ m, reading, units: round2(reading - m.lastReading) }];
    });
    if (entries.length === 0) throw new InputError("Enter at least one reading");

    for (const { m, reading, units } of entries) {
      await subMeters.updateOne(
        { _id: m._id },
        { $set: { currentReading: reading, currentReadingAt: when } },
      );
      await transactions.insertOne({
        _id: new ObjectId(),
        meterId: m._id,
        type: "reading",
        amount: 0,
        balanceAfter: m.balance,
        fromReading: m.lastReading,
        toReading: reading,
        units,
        date: when,
        createdAt: new Date(),
      });
    }
    return entries.length === 1
      ? `${entries[0].m.name}: ${entries[0].reading} − ${entries[0].m.lastReading} = ${entries[0].units} units so far`
      : `Saved ${entries.length} readings`;
  });
}

// ---------- monthly bill ----------

/**
 * Month-end bill. Reads every active sub-meter, then shares the main meter cost by units:
 *   amount = credit carried from last bill + recharges since then − credit still on the meter
 *   rate   = amount / total units used by all sub-meters
 * Everything is written in one MongoDB transaction, so a bill is saved completely or not at all.
 */
export async function generateBill(fd: FormData) {
  await run(fd, async () => {
    const client = await getClient();
    const session = client.startSession();
    let message = "";
    try {
      await session.withTransaction(async () => {
        const { subMeters, transactions, mainRecharges, bills } = await collections();
        const [meters, lastBill, unbilled] = await Promise.all([
          subMeters.find({ active: true }, { session }).sort({ name: 1 }).toArray(),
          bills.find({}, { session }).sort({ createdAt: -1 }).limit(1).next(),
          mainRecharges.find({ billId: { $exists: false } }, { session }).toArray(),
        ]);
        if (meters.length === 0) throw new InputError("Add a sub-meter first");

        const readings = meters.map((m) => {
          const reading = num(fd, `reading_${m._id.toHexString()}`, { min: 0 })!;
          if (reading < m.lastReading) {
            throw new InputError(`${m.name}: reading ${reading} is lower than the last one (${m.lastReading})`);
          }
          return reading;
        });
        const units = meters.map((m, i) => round2(readings[i] - m.lastReading));

        const carriedIn = lastBill?.leftover ?? 0;
        const recharged = round2(unbilled.reduce((s, r) => s + r.amount, 0));
        const leftover = round2(num(fd, "leftover", { min: 0, required: false }) ?? 0);
        const amount = billAmount(carriedIn, recharged, leftover);
        if (amount <= 0) {
          throw new InputError(
            recharged + carriedIn === 0
              ? "Nothing to bill: record the main meter recharge first"
              : "Credit left on the main meter can't be more than the amount to share",
          );
        }

        const split = splitBill(amount, units);
        if (split.totalUnits <= 0) throw new InputError("No units used since the last bill");

        const billId = new ObjectId();
        const when = date(fd);
        const now = new Date();
        const lines = [];

        for (let i = 0; i < meters.length; i++) {
          const m = meters[i];
          const charge = split.charges[i];
          const updated = await subMeters.findOneAndUpdate(
            { _id: m._id, lastReading: m.lastReading },
            {
              $inc: { balance: -charge },
              $set: { lastReading: readings[i], lastBillCharge: charge },
              $unset: { currentReading: "", currentReadingAt: "" }, // billed: it's now the previous reading
            },
            { session, returnDocument: "after" },
          );
          if (!updated) throw new InputError("A meter changed while saving. Reload and try again");
          const balanceAfter = round2(updated.balance);
          if (balanceAfter !== updated.balance) {
            await subMeters.updateOne({ _id: m._id }, { $set: { balance: balanceAfter } }, { session });
          }
          if (charge > 0) {
            await transactions.insertOne(
              {
                _id: new ObjectId(),
                meterId: m._id,
                type: "usage",
                amount: -charge,
                balanceAfter,
                units: units[i],
                fromReading: m.lastReading,
                toReading: readings[i],
                rate: split.rate,
                billId,
                date: when,
                createdAt: now,
              },
              { session },
            );
          }
          lines.push({
            meterId: m._id,
            name: m.name,
            fromReading: m.lastReading,
            toReading: readings[i],
            units: units[i],
            charge,
          });
        }

        if (unbilled.length > 0) {
          await mainRecharges.updateMany(
            { _id: { $in: unbilled.map((r) => r._id) } },
            { $set: { billId } },
            { session },
          );
        }
        await bills.insertOne(
          {
            _id: billId,
            date: when,
            carriedIn,
            recharged,
            leftover,
            amount,
            totalUnits: split.totalUnits,
            rate: split.rate,
            lines,
            createdAt: now,
          },
          { session },
        );

        message = `Bill saved: ${tk(amount)} ÷ ${split.totalUnits} kWh = ৳${round2(split.rate)}/kWh`;
      });
    } finally {
      await session.endSession();
    }
    return message;
  });
}

// ---------- main meter ----------

export async function recordRecharge(fd: FormData) {
  await run(fd, async () => {
    const { mainRecharges } = await collections();
    const amount = money(num(fd, "amount", { min: 0.01 })!);
    await mainRecharges.insertOne({
      _id: new ObjectId(),
      amount,
      units: num(fd, "units", { min: 0, required: false }),
      note: text(fd, "note") || undefined,
      date: date(fd),
      createdAt: new Date(),
    });
    return `Main meter recharge of ${tk(amount)} saved`;
  });
}
