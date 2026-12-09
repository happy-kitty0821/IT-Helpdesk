// All role values the backend can return
export type RoleValue =
  | "administrator" | "service_lead" | "it_agent" | "it_noc_intern"
  | "designated_approver" | "content_editor"
  | "faculty_staff" | "student" | "visitor";

export type AuthUser = {
  id: number;
  username: string;
  email: string;
  name: string;
  is_staff: boolean;
  is_superuser: boolean;
  roles: RoleValue[];
  category_scope: string[] | null; // null = no restriction; string[] = intern scope
  // Suspension fields — populated by UserSerializer from UserProfile
  is_suspended: boolean;
  suspension_reason: string;
  // Google OAuth profile picture URL; empty string for password-registered users
  avatar_url: string;
};

// Staff roles that get access to the management portal
export const STAFF_ROLES = new Set<RoleValue>([
  "administrator", "service_lead", "it_agent", "it_noc_intern",
  "designated_approver", "content_editor",
]);

export function hasStaffRole(user: AuthUser): boolean {
  return user.is_superuser || user.roles.some((r) => STAFF_ROLES.has(r));
}

export function highestRole(user: AuthUser): RoleValue {
  const order: RoleValue[] = [
    "administrator", "service_lead", "designated_approver", "content_editor",
    "it_agent", "it_noc_intern", "faculty_staff", "student", "visitor",
  ];
  for (const r of order) {
    if (user.roles.includes(r)) return r;
  }
  return "visitor";
}

export const ROLE_LABELS: Record<RoleValue, string> = {
  administrator:       "Administrator",
  service_lead:        "Service Lead",
  it_agent:            "IT Agent",
  it_noc_intern:       "IT NOC Intern",
  designated_approver: "Designated Approver",
  content_editor:      "Content Editor",
  faculty_staff:       "Faculty / Staff",
  student:             "Student",
  visitor:             "Visitor",
};

// Error thrown when an account is suspended — carries the suspension reason
export class SuspensionError extends Error {
  readonly suspensionReason: string;
  constructor(reason: string) {
    super("Your account has been suspended.");
    this.name = "SuspensionError";
    this.suspensionReason = reason;
  }
}

// Payload shape shared by every /api/v1/auth/ JSON response — user data on
// success, or one of the 2FA flow codes ('2fa_required', '2fa_enrollment_required',
// '2fa_locked_out') with their extra fields.
export type AuthPayload = Partial<AuthUser> & {
  code?: string;
  pending_token?: string;
  detail?: string;
  suspension_reason?: string;
  [field: string]: unknown;
};

export async function csrfToken() {
  const response = await fetch("/api/v1/auth/csrf/", { credentials: "include" });
  if (!response.ok) throw new Error("Could not start a secure sign-in session.");
  return (await response.json() as { csrfToken: string }).csrfToken;
}

// POST /api/v1/auth/<path>/ that never throws — the login/2FA flows need to
// inspect non-error statuses (202 pending, 403 enrollment) themselves.
export async function authPostRaw(path: string, body: object): Promise<{ response: Response; data: AuthPayload }> {
  const token = await csrfToken();
  const response = await fetch(`/api/v1/auth/${path}/`, {
    method: "POST",
    credentials: "include",
    headers: { "Content-Type": "application/json", "X-CSRFToken": token },
    body: JSON.stringify(body),
  });
  const data = await response.json().catch(() => ({})) as AuthPayload;
  return { response, data };
}

// GET /api/v1/auth/<path>/ — returns the parsed body or null on failure.
export async function authGet<T>(path: string): Promise<T | null> {
  const response = await fetch(`/api/v1/auth/${path}/`, { credentials: "include", cache: "no-store" });
  if (!response.ok) return null;
  return await response.json() as T;
}

export async function authPost(path: string, body: object): Promise<AuthUser> {
  const { response, data } = await authPostRaw(path, body);
  if (!response.ok) {
    // Suspension gets its own typed error so the login page can show a distinct UI
    if (data.code === "account_suspended") {
      throw new SuspensionError(data.suspension_reason ?? "");
    }
    const fieldMessage = Object.values(data).flat().find((value) => typeof value === "string");
    throw new Error(data.detail ?? String(fieldMessage ?? "The request could not be completed."));
  }
  return data as AuthUser;
}
