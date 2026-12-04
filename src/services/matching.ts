import { getDb } from "../db/client.js";
import { Caregiver, Visit } from "../models/types.js";
import { ObjectId } from "mongodb";

export async function matchCaregiverForVisit(visitId: string): Promise<Visit | null> {
  const db = await getDb();
  const visitsCol = db.collection<Visit>("visits");
  const caregiversCol = db.collection<Caregiver>("caregivers");

  if (!ObjectId.isValid(visitId)) return null;
  const oid = new ObjectId(visitId);

  const visit = await visitsCol.findOne({ _id: oid });
  if (!visit) return null;

  // Find active caregivers in the same tenant & service area with matching skills
  const candidates = await caregiversCol
    .find({
      organizationId: visit.organizationId,
      active: true,
      serviceAreas: visit.area.toLowerCase(),
      ...(visit.requiredSkills.length > 0
        ? { skills: { $all: visit.requiredSkills.map((s) => s.toLowerCase()) } }
        : {}),
    })
    .sort({ hourlyRateSgd: 1 })
    .toArray();

  const chosen = candidates[0];
  if (!chosen || !chosen._id) {
    return visit;
  }

  const now = new Date();
  await visitsCol.updateOne(
    { _id: oid },
    {
      $set: {
        status: "MATCHED",
        matchedCaregiverId: chosen._id.toString(),
        matchedCaregiverName: chosen.name,
        updatedAt: now,
      },
    }
  );

  return visitsCol.findOne({ _id: oid });
}