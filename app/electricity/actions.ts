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
import { collections } from "@/lib/electricity/db";
import { getSettings } from "@/lib/electricity/queries";
import { DEFAULT_SETTINGS, type Transaction } from "@/lib/electricity/types";

const BASE = "/electricity";

// ---------- helpers ----------

class InputError extends Error {}

const money = (n: number) => Math.round(n * 100) / 100;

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

function withParam(path: string, key: "msg" | "err", value: string) {
  const [pathname] = path.split("?");
  return `${pathname}?${key}=${encodeURIComponent(value)}`;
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
    return `৳${amount} received from ${meter.customerName}. Balance ৳${balanceAfter}`;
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
    return `Adjustment saved. Balance ৳${balanceAfter}`;
  });
}

export async function recordReading(fd: FormData) {
  await run(fd, async () => {
    const { subMeters } = await collections();
    const _id = meterId(fd);
    const reading = num(fd, "reading", { min: 0 })!;
    const meter = await subMeters.findOne({ _id });
    if (!meter) throw new InputError("Meter not found");
    if (reading < meter.lastReading) {
      throw new InputError(
        `New reading (${reading}) is lower than the last reading (${meter.lastReading})`,
      );
    }
    const units = Math.round((reading - meter.lastReading) * 100) / 100;
    if (units === 0) throw new InputError("No new units since the last reading");

    const settings = await getSettings();
    const rate = num(fd, "rate", { min: 0, required: false }) ?? settings.unitRate;
    const charge = money(units * rate);

    const { balanceAfter } = await applyToBalance(
      _id,
      -charge,
      {
        type: "usage",
        units,
        fromReading: meter.lastReading,
        toReading: reading,
        rate,
        note: text(fd, "note") || undefined,
        date: date(fd),
      },
      { lastReading: reading },
      { lastReading: meter.lastReading }, // reject if another reading landed meanwhile
    );
    return `${meter.name}: ${units} kWh × ৳${rate} = ৳${charge}. Balance ৳${balanceAfter}`;
  });
}

// ---------- main meter ----------

export async function recordRecharge(fd: FormData) {
  await run(fd, async () => {
    const { mainRecharges, settings } = await collections();
    const amount = money(num(fd, "amount", { min: 0.01 })!);
    const units = num(fd, "units", { min: 0, required: false });
    const when = date(fd);
    await mainRecharges.insertOne({
      _id: new ObjectId(),
      amount,
      units,
      note: text(fd, "note") || undefined,
      date: when,
      createdAt: new Date(),
    });
    const newBalance = num(fd, "newMainBalance", { min: 0, required: false });
    if (newBalance !== undefined) {
      await settings.updateOne(
        { _id: "settings" },
        {
          $set: { mainMeterBalance: money(newBalance), mainMeterUpdatedAt: new Date() },
          $setOnInsert: {
            unitRate: DEFAULT_SETTINGS.unitRate,
            lowBalanceThreshold: DEFAULT_SETTINGS.lowBalanceThreshold,
          },
        },
        { upsert: true },
      );
    }
    return `Main meter recharge of ৳${amount} saved`;
  });
}

export async function updateMainBalance(fd: FormData) {
  await run(fd, async () => {
    const { settings } = await collections();
    const balance = money(num(fd, "mainMeterBalance", { min: 0 })!);
    await settings.updateOne(
      { _id: "settings" },
      {
        $set: { mainMeterBalance: balance, mainMeterUpdatedAt: new Date() },
        $setOnInsert: {
          unitRate: DEFAULT_SETTINGS.unitRate,
          lowBalanceThreshold: DEFAULT_SETTINGS.lowBalanceThreshold,
        },
      },
      { upsert: true },
    );
    return `Main meter balance set to ৳${balance}`;
  });
}

export async function updateSettings(fd: FormData) {
  await run(fd, async () => {
    const { settings } = await collections();
    await settings.updateOne(
      { _id: "settings" },
      {
        $set: {
          unitRate: num(fd, "unitRate", { min: 0 })!,
          lowBalanceThreshold: money(num(fd, "lowBalanceThreshold", { min: 0 })!),
        },
        $setOnInsert: { mainMeterBalance: 0 },
      },
      { upsert: true },
    );
    return "Settings saved";
  });
}
