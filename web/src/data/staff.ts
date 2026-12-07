import {
  getStaff as fetchStaff,
  getStaffMemberBySlug as fetchStaffMemberBySlug,
} from "./sanity/services/staff.service";

import type { StaffMember } from "../types/models";

export const getStaff = async ({ signal }: { signal?: AbortSignal } = {}): Promise<StaffMember[]> => fetchStaff(signal);

export const getStaffMemberBySlug = async (
  slug: string, signal?: AbortSignal
): Promise<StaffMember | null> => fetchStaffMemberBySlug(slug, signal);
