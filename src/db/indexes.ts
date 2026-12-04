import { IndexDescription } from "mongodb";
import { getDb } from "./client.js";
import { Caregiver, Payout, Visit } from "../models/types.js";

export async function ensureIndexes(): Promise<void> {
  const db = await getDb();

  const caregiverIndexes: IndexDescription[] = [
    { key: { organizationId: 1, active: 1 } },
  ];
  await db.collection<Caregiver>("caregivers").createIndexes(caregiverIndexes);

  const visitIndexes: IndexDescription[] = [
    { key: { organizationId: 1, status: 1, createdAt: -1 } },
  ];
  await db.collection<Visit>("visits").createIndexes(visitIndexes);

  const payoutIndexes: IndexDescription[] = [
    { key: { idempotencyKey: 1 }, unique: true },
    { key: { organizationId: 1, createdAt: -1 } },
  ];
  await db.collection<Payout>("payouts").createIndexes(payoutIndexes);
}