// Shared schema — keep field names identical to the Kotlin Android app.
// Timestamps may arrive as Firestore Timestamp, epoch millis or ISO string (Android compatibility).
export type TimeValue = { toDate: () => Date } | { seconds: number; nanoseconds?: number } | number | string | null | undefined;

// `school` = school/college department ("Department" in the Android app). `user` = new self-registration awaiting assignment.
export type Role = 'admin' | 'school' | 'driver' | 'student' | 'user';
export const ROLES: Role[] = ['admin', 'school', 'driver', 'student', 'user'];
export type InstitutionType = 'school' | 'college';
export type AccountStatus = 'active' | 'inactive' | 'suspended';
export type ApprovalStatus = 'pending' | 'approved' | 'rejected';
export type InstitutionStatus = 'active' | 'inactive' | 'suspended';
export type TripStatus = 'active' | 'completed' | 'cancelled' | 'scheduled';
export type SosStatus = 'active' | 'acknowledged' | 'resolved';

export interface UserDoc {
  id: string;
  uid: string;
  name?: string;
  email?: string;
  phone?: string;
  role?: Role;
  institution_id?: string | null;
  institution_type?: InstitutionType | null;
  status?: AccountStatus;
  approval_status?: ApprovalStatus;
  photo_url?: string;
  created_at?: TimeValue;
  last_login?: TimeValue;
  fcm_token?: string;
  fcm_tokens?: string[];
  is_institution_admin?: boolean;
  requested_institution_id?: string | null;
  requested_institution_name?: string | null;
  assigned_bus_id?: string | null;
  assigned_route_id?: string | null;
  pickup_stop?: string | null;
  drop_stop?: string | null;
}

export interface InstitutionDoc {
  id: string;
  institution_id: string;
  name: string;
  institution_type: InstitutionType;
  email?: string;
  phone?: string;
  address?: string;
  city?: string;
  state?: string;
  pin_code?: string;
  contact_person?: string;
  logo_url?: string;
  admin_uid?: string | null;
  status: InstitutionStatus;
  created_at?: TimeValue;
  updated_at?: TimeValue;
}

export interface BusDoc {
  id: string;
  bus_id?: string;
  bus_number?: string;
  registration_number?: string;
  institution_id?: string;
  driver_id?: string | null;
  route_id?: string | null;
  capacity?: number;
  status?: string;
  created_at?: TimeValue;
}

export interface RouteDoc {
  id: string;
  route_id?: string;
  name?: string;
  route_name?: string;
  institution_id?: string;
  bus_id?: string | null;
  stops?: unknown[];
  status?: string;
  created_at?: TimeValue;
}

export interface TripDoc {
  id: string;
  trip_id?: string;
  institution_id?: string;
  bus_id?: string;
  driver_id?: string;
  route_id?: string;
  start_time?: TimeValue;
  end_time?: TimeValue;
  status?: string;
  distance?: number;
  trip_type?: string;
  path?: { latitude?: number; longitude?: number; lat?: number; lng?: number }[];
  created_at?: TimeValue;
}

export interface SosDoc {
  id: string;
  alert_id?: string;
  institution_id?: string;
  bus_id?: string;
  driver_id?: string;
  trip_id?: string;
  latitude?: number;
  longitude?: number;
  message?: string;
  status?: SosStatus;
  created_at?: TimeValue;
  acknowledged_at?: TimeValue;
  acknowledged_by?: string;
  resolved_at?: TimeValue;
  resolved_by?: string;
  resolution_note?: string;
  source?: 'rtdb' | 'firestore';
}

export interface NotificationDoc {
  id: string;
  title: string;
  message: string;
  target_audience: string;
  institution_ids?: string[];
  user_ids?: string[];
  roles?: string[];
  notification_type: string;
  status: 'queued' | 'sent' | 'partial' | 'failed' | 'no_recipients';
  recipient_count?: number;
  token_count?: number;
  success_count?: number;
  failure_count?: number;
  error?: string;
  sent_by?: string;
  created_at?: TimeValue;
}

export interface BusLocation {
  bus_id: string;
  latitude: number;
  longitude: number;
  speed?: number;
  heading?: number;
  updated_at?: number;
  driver_id?: string;
  institution_id?: string;
  trip_id?: string;
  is_active?: boolean;
}

export interface ActivityDoc {
  id: string;
  action: string;
  actor_uid?: string;
  actor_email?: string;
  institution_id?: string | null;
  target_type?: string;
  target_id?: string;
  details?: Record<string, unknown>;
  created_at?: TimeValue;
}
