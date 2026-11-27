import "server-only";
import { MongoClient, type Db } from "mongodb";
import type { Bill, MainRecharge, SubMeter, Transaction } from "./types";

const globalForMongo = globalThis as unknown as {
  _electricityMongo?: Promise<MongoClient>;
};

export function getClient(): Promise<MongoClient> {
  const uri = process.env.MONGODB_URI;
  if (!uri) {
    throw new Error("MONGODB_URI is not set. Add it to .env.");
  }
  // Reuse one connection across hot reloads and requests.
  if (!globalForMongo._electricityMongo) {
    globalForMongo._electricityMongo = new MongoClient(uri).connect();
  }
  return globalForMongo._electricityMongo;
}

let indexesReady: Promise<void> | null = null;

export async function getDb(): Promise<Db> {
  const client = await getClient();
  const db = client.db(process.env.MONGODB_DB || "electricity");
  if (!indexesReady) {
    indexesReady = Promise.all([
      db.collection("transactions").createIndex({ meterId: 1, date: -1 }),
      db.collection("main_recharges").createIndex({ date: -1 }),
      db.collection("bills").createIndex({ createdAt: -1 }),
    ]).then(() => undefined);
  }
  await indexesReady;
  return db;
}

export async function collections() {
  const db = await getDb();
  return {
    subMeters: db.collection<SubMeter>("sub_meters"),
    transactions: db.collection<Transaction>("transactions"),
    mainRecharges: db.collection<MainRecharge>("main_recharges"),
    bills: db.collection<Bill>("bills"),
  };
}
