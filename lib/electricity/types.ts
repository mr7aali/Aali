import type { ObjectId } from "mongodb";

/** A customer's sub-meter. `balance` is their prepaid wallet in Taka (negative = they owe). */
export interface SubMeter {
  _id: ObjectId;
  name: string; // e.g. "Flat 2A"
  customerName: string;
  phone?: string;
  openingReading: number; // kWh on the sub-meter when it was added
  lastReading: number; // "previous" reading: the one the last bill ended at
  currentReading?: number; // latest noted reading, not billed yet
  currentReadingAt?: Date;
  balance: number;
  lastBillCharge?: number; // what they were charged on the last bill — the advance to ask for next time
  active: boolean;
  createdAt: Date;
}

export type TransactionType = "payment" | "usage" | "adjustment" | "reading";

/**
 * Ledger entry for a sub-meter. `amount` is signed: payments are +, usage is -.
 * A "reading" entry just notes a meter reading; its amount is always 0.
 */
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
  billId?: ObjectId;
  note?: string;
  date: Date;
  createdAt: Date;
}

/** Money spent recharging the main prepaid meter. `billId` is set once a bill has shared it out. */
export interface MainRecharge {
  _id: ObjectId;
  amount: number;
  units?: number; // kWh credited, if the token shows it
  note?: string;
  billId?: ObjectId;
  date: Date;
  createdAt: Date;
}

export interface BillLine {
  meterId: ObjectId;
  name: string;
  fromReading: number;
  toReading: number;
  units: number;
  charge: number;
}

/**
 * A month-end bill: the main meter cost shared across sub-meters by units used.
 *   amount = carriedIn + recharged − leftover
 *   rate   = amount / totalUnits
 */
export interface Bill {
  _id: ObjectId;
  date: Date;
  carriedIn: number; // main meter credit left over from the previous bill
  recharged: number; // recharges since the previous bill
  leftover: number; // credit still on the main meter now (carried to the next bill)
  amount: number;
  totalUnits: number;
  rate: number;
  lines: BillLine[];
  createdAt: Date;
}
