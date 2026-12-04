import { getDb } from "../db/client.js";
import { Caregiver, Payout, Visit } from "../models/types.js";
import { ObjectId } from "mongodb";

export async function createPayoutForVisit(visitId: string): Promise<{
  payout: Payout | null;
  alreadyExists: boolean;
  error?: string;
}> {
  const db = await getDb();
  const visitsCol = db.collection<Visit>("visits");
  const caregiversCol = db.collection<Caregiver>("caregivers");
  const payoutsCol = db.collection<Payout>("payouts");

  if (!ObjectId.isValid(visitId)) {
    return { payout: null, alreadyExists: false, error: "Invalid visit ID" };
  }

  const visit = await visitsCol.findOne({ _id: new ObjectId(visitId) });
  if (!visit) {
    return { payout: null, alreadyExists: false, error: "Visit not found" };
  }

  if (visit.status !== "COMPLETED") {
    return {
      payout: null,
      alreadyExists: false,
      error: `Visit must be COMPLETED before generating a payout (current: ${visit.status})`,
    };
  }

  if (!visit.matchedCaregiverId || !ObjectId.isValid(visit.matchedCaregiverId)) {
    return {
      payout: null,
      alreadyExists: false,
      error: "Visit has no matched caregiver",
    };
  }

  const caregiver = await caregiversCol.findOne({
    _id: new ObjectId(visit.matchedCaregiverId),
  });
  if (!caregiver) {
    return { payout: null, alreadyExists: false, error: "Matched caregiver not found" };
  }

  const idempotencyKey = `payout:${visit._id!.toString()}`;
  const existing = await payoutsCol.findOne({ idempotencyKey });
  if (existing) {
    return { payout: existing, alreadyExists: true };
  }

  const amountSgd = Number((visit.durationHours * caregiver.hourlyRateSgd).toFixed(2));
  const payoutDoc: Payout = {
    organizationId: visit.organizationId,
    visitId: visit._id!.toString(),
    caregiverId: caregiver._id!.toString(),
    caregiverName: caregiver.name,
    hours: visit.durationHours,
    hourlyRateSgd: caregiver.hourlyRateSgd,
    amountSgd,
    idempotencyKey,
    status: "PENDING_EXPORT",
    createdAt: new Date(),
  };

  try {
    const insertRes = await payoutsCol.insertOne(payoutDoc);
    return {
      payout: { ...payoutDoc, _id: insertRes.insertedId },
      alreadyExists: false,
    };
  } catch (err: unknown) {
    // Handle race condition if two requests tried to create the same payout simultaneously
    if (typeof err === "object" && err !== null && "code" in err && err.code === 11000) {
      const racedPayout = await payoutsCol.findOne({ idempotencyKey });
      return { payout: racedPayout, alreadyExists: true };
    }
    throw err;
  }
}