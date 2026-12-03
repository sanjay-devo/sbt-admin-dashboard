import { setGlobalOptions } from 'firebase-functions/v2';

/** Region for callable functions — must match VITE_FUNCTIONS_REGION in the web app. */
export const REGION = 'asia-south1';
/** Realtime Database triggers must run in the database's region (default instance: us-central1). */
export const RTDB_REGION = 'us-central1';
/**
 * Firestore triggers must run in (or within) the Firestore database location.
 * Check Firebase Console → Firestore → location. nam5 → 'us-central1', asia-south1 → 'asia-south1'.
 */
export const FIRESTORE_REGION = 'asia-south1';

setGlobalOptions({ region: REGION, maxInstances: 10 });

/** Stored roles. `school` = school/college department (the Android app calls it "Department"). `user` = fresh self-registration awaiting assignment (not a dashboard role). */
export const ROLES = ['admin', 'school', 'driver', 'student', 'user'] as const;
export type Role = (typeof ROLES)[number];
export const ACCOUNT_STATUSES = ['active', 'inactive', 'suspended'] as const;
export const APPROVAL_STATUSES = ['pending', 'approved', 'rejected'] as const;
export const INSTITUTION_STATUSES = ['active', 'inactive', 'suspended'] as const;
export const INSTITUTION_TYPES = ['school', 'college'] as const;
