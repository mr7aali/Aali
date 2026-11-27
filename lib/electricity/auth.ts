import "server-only";
import { createHmac, timingSafeEqual } from "crypto";
import { cookies } from "next/headers";

const COOKIE = "elec_session";
const MAX_AGE_SECONDS = 60 * 60 * 24 * 7;

function secret(): string | null {
  const password = process.env.ELECTRICITY_ADMIN_PASSWORD;
  if (!password) return null;
  return process.env.ELECTRICITY_SESSION_SECRET || `elec:${password}`;
}

function sign(value: string, key: string) {
  return createHmac("sha256", key).update(value).digest("hex");
}

function safeEqual(a: string, b: string) {
  const ab = Buffer.from(a);
  const bb = Buffer.from(b);
  return ab.length === bb.length && timingSafeEqual(ab, bb);
}

export function isAuthConfigured() {
  return Boolean(process.env.ELECTRICITY_ADMIN_PASSWORD);
}

export function checkPassword(input: string) {
  const password = process.env.ELECTRICITY_ADMIN_PASSWORD;
  return Boolean(password) && safeEqual(input, password as string);
}

export async function createSession() {
  const key = secret();
  if (!key) return;
  const expires = String(Date.now() + MAX_AGE_SECONDS * 1000);
  const store = await cookies();
  store.set(COOKIE, `${expires}.${sign(expires, key)}`, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/electricity",
    maxAge: MAX_AGE_SECONDS,
  });
}

export async function destroySession() {
  const store = await cookies();
  store.delete({ name: COOKIE, path: "/electricity" });
}

export async function isAuthenticated() {
  const key = secret();
  if (!key) return false;
  const store = await cookies();
  const raw = store.get(COOKIE)?.value;
  if (!raw) return false;
  const [expires, sig] = raw.split(".");
  if (!expires || !sig || Number(expires) < Date.now()) return false;
  return safeEqual(sig, sign(expires, key));
}
