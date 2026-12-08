"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { adminContext, denied, formString, type AdminFormState } from "@/lib/admin";
import { friendlyError } from "@/lib/errors";

const schema = z.object({
  email: z.email("Enter the person's account email."),
  role: z.enum(["owner", "admin", "operations"]),
  grant: z.enum(["1", "0"]),
});

/**
 * Owner-only: give or take away a staff role. The person must already have a
 * customer account (they register on the site first). The database refuses
 * non-owners and never removes the last owner.
 */
export async function setStaffRole(_prev: AdminFormState, fd: FormData): Promise<AdminFormState> {
  try {
    const { db } = await adminContext(["owner"]);
    const parsed = schema.safeParse({ email: formString(fd, "email").toLowerCase(), role: formString(fd, "role"), grant: formString(fd, "grant") });
    if (!parsed.success) return { ok: false, message: parsed.error.issues[0].message };
    const { email, role, grant } = parsed.data;
    if (grant === "1" && role === "owner" && formString(fd, "confirm") !== "OWNER") {
      return { ok: false, message: "Owners have full control. Type OWNER to confirm." };
    }
    const { error } = await db.rpc("admin_set_staff_role", { p_email: email, p_role: role, p_grant: grant === "1" });
    if (error) return { ok: false, message: friendlyError(error) };
    revalidatePath("/admin/staff");
    if (grant === "1") return { ok: true, message: `${email} is now ${role === "operations" ? "operations staff" : `an ${role}`}.` };
  } catch (e) {
    return denied(e);
  }
  // The person's row may disappear from the table, so confirm at page level.
  redirect("/admin/staff?removed=1");
}
