import { ObjectId } from "mongodb";

export type VisitStatus = "PENDING" | "MATCHED" | "COMPLETED" | "CANCELLED";
export type PayoutStatus = "PENDING_EXPORT" | "PAID";

export interface Caregiver {
  _id?: ObjectId;
  organizationId: string;
  name: string;
  skills: string[]; // e.g. ["elderly-care", "dementia", "mobility"]
  serviceAreas: string[]; // e.g. ["orchard", "tampines", "jurong"]
  hourlyRateSgd: number;
  active: boolean;
  createdAt: Date;
}

export interface Visit {
  _id?: ObjectId;
  organizationId: string;
  clientName: string;
  area: string;
  requiredSkills: string[];
  durationHours: number;
  scheduledFor: string; // ISO date string for simple demo filtering
  status: VisitStatus;
  matchedCaregiverId?: string;
  matchedCaregiverName?: string;
  createdAt: Date;
  updatedAt: Date;
}

export interface Payout {
  _id?: ObjectId;
  organizationId: string;
  visitId: string;
  caregiverId: string;
  caregiverName: string;
  hours: number;
  hourlyRateSgd: number;
  amountSgd: number;
  idempotencyKey: string; // e.g. "payout:<visitId>" to prevent duplicate payouts
  status: PayoutStatus;
  createdAt: Date;
}