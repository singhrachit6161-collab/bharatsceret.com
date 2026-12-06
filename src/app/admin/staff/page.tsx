import { setStaffRole } from "@/app/admin/actions/staff";
import { ActionForm } from "@/components/admin/ActionForm";
import { PageHeader, Table, Td, Th } from "@/components/admin/ui";
import { ADMIN_ROLES, hasAnyRole, requireStaffPage } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

const ROLE_INFO = {
  owner: "Everything, including managing staff.",
  admin: "Catalogue, prices, coupons, homepage, settings, refunds and reports. Cannot manage staff.",
  operations: "Orders, shipping, inventory, customers, reviews and support. No prices, refunds or settings.",
} as const;

export default async function AdminStaffPage({ searchParams }: { searchParams: Promise<{ removed?: string }> }) {
  const { user, roles } = await requireStaffPage(ADMIN_ROLES);
  const isOwner = hasAnyRole(roles, ["owner"]);
  const { removed } = await searchParams;
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("admin_staff_list");
  const staff = (data ?? []) as { user_id: string; email: string; full_name: string | null; roles: string[]; last_sign_in_at: string | null }[];

  return (
    <div className="space-y-6">
      <PageHeader title="Staff & access" description="Who can use this admin panel, and what each person can do." />
      {removed && <p className="rounded-md bg-success/10 p-3 text-sm text-success" role="status">Access removed.</p>}
      <ul className="grid gap-3 md:grid-cols-3">
        {Object.entries(ROLE_INFO).map(([role, text]) => (
          <li key={role} className="card p-4 text-sm">
            <p className="font-semibold text-walnut capitalize">{role}</p>
            <p className="mt-1 text-muted">{text}</p>
          </li>
        ))}
      </ul>

      {error ? (
        <p className="text-danger">Could not load staff.</p>
      ) : (
        <Table>
          <thead><tr><Th>Person</Th><Th>Roles</Th><Th>Last sign-in</Th>{isOwner && <Th>Remove a role</Th>}</tr></thead>
          <tbody>
            {staff.map((s) => (
              <tr key={s.user_id}>
                <Td>
                  <span className="font-medium">{s.full_name || "—"}</span>
                  <span className="block text-xs text-muted">{s.email}{s.user_id === user.id ? " (you)" : ""}</span>
                </Td>
                <Td className="capitalize">{s.roles.join(", ")}</Td>
                <Td>{s.last_sign_in_at ? new Date(s.last_sign_in_at).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Kolkata" }) : "Never"}</Td>
                {isOwner && (
                  <Td>
                    <div className="flex flex-wrap gap-2">
                      {s.roles.map((r) => (
                        <ActionForm key={r} action={setStaffRole} submitLabel={`Remove ${r}`} variant="outline" className="flex items-center gap-2">
                          <input type="hidden" name="email" value={s.email} />
                          <input type="hidden" name="role" value={r} />
                          <input type="hidden" name="grant" value="0" />
                        </ActionForm>
                      ))}
                    </div>
                  </Td>
                )}
              </tr>
            ))}
          </tbody>
        </Table>
      )}

      {isOwner ? (
        <div className="card max-w-xl p-5">
          <h2 className="mb-1 font-semibold text-walnut">Add staff</h2>
          <p className="mb-4 text-sm text-muted">The person first registers a normal account on the store with this email. Then give them a role here; they see the admin panel next time they sign in.</p>
          <ActionForm action={setStaffRole} submitLabel="Give access" resetOnSuccess>
            <input type="hidden" name="grant" value="1" />
            <label htmlFor="st-email" className="label">Their account email</label>
            <input id="st-email" name="email" type="email" required className="input" autoComplete="off" />
            <label htmlFor="st-role" className="label">Role</label>
            <select id="st-role" name="role" defaultValue="operations" className="input">
              <option value="operations">Operations</option>
              <option value="admin">Admin</option>
              <option value="owner">Owner</option>
            </select>
            <label htmlFor="st-confirm" className="label">Only when adding an owner: type OWNER</label>
            <input id="st-confirm" name="confirm" autoComplete="off" className="input" />
          </ActionForm>
        </div>
      ) : (
        <p className="card p-4 text-sm text-muted">Only an owner can add or remove staff.</p>
      )}
    </div>
  );
}
