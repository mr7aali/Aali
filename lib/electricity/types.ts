import type { ObjectId } from "mongodb";

/** A customer's sub-meter. `balance` is their prepaid wallet in Taka (negative = they owe). */
export interface SubMeter {
  _id: ObjectId;
  name: string; // e.g. "Flat 2A"
  customerName: string;
  phone?: string;
  openingReading: number; // kWh on the sub-meter when it was added
  lastReading: number; // most recent kWh reading
  balance: number;
  active: boolean;
  createdAt: Date;
}

export type TransactionType = "payment" | "usage" | "adjustment";

/** Ledger entry for a sub-meter. `amount` is signed: payments are +, usage is -. */
export interface Transaction {
  _id: ObjectId;
  meterId: ObjectId;
  type: TransactionType;
  amount: number;
  balanceAfter: number;
  units?: number;
  fromReading?: number;
  toReading?: number;
  rate?: number;
  note?: string;
  date: Date;
  createdAt: Date;
}

/** Money spent recharging the main prepaid meter. */
export interface MainRecharge {
  _id: ObjectId;
  amount: number;
  units?: number; // kWh credited, if the token shows it
  note?: string;
  date: Date;
  createdAt: Date;
}

export interface Settings {
  _id: "settings";
  unitRate: number; // Taka charged to customers per kWh
  lowBalanceThreshold: number; // below this a customer is asked to top up
  mainMeterBalance: number; // last known balance shown on the main meter
  mainMeterUpdatedAt?: Date;
}

export const DEFAULT_SETTINGS: Settings = {
  _id: "settings",
  unitRate: 10,
  lowBalanceThreshold: 300,
  mainMeterBalance: 0,
};
