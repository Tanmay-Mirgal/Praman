import { Schema, Types, type Aggregate, type Query } from "mongoose";
import { getTenantId } from "./context";

// Queries/aggregates explicitly opted out of tenant scoping (seed + login lookup only).
const unscopedSet = new WeakSet<object>();

/** Explicit escape hatch: `unscoped(User.findOne({ email }))`. Use only in seed and login. */
export function unscoped<T extends object>(q: T): T {
  unscopedSet.add(q);
  return q;
}

/** String tenant id of any tenant-scoped document (the field is added by the plugin, so untyped). */
export const tenantIdOf = (doc: unknown): string => String((doc as { tenantId: unknown }).tenantId);

function requireTenant(op: string): Types.ObjectId {
  const id = getTenantId();
  if (!id) throw new Error(`Tenant context required for ${op}`);
  return new Types.ObjectId(id);
}

const QUERY_OPS = [
  "find",
  "findOne",
  "countDocuments",
  "distinct",
  "findOneAndUpdate",
  "findOneAndDelete",
  "findOneAndReplace",
  "updateOne",
  "updateMany",
  "replaceOne",
  "deleteOne",
  "deleteMany",
] as const;

export function tenantPlugin(schema: Schema, opts: { index?: boolean } = {}): void {
  schema.add({
    tenantId: {
      type: Schema.Types.ObjectId,
      ref: "Tenant",
      required: true,
      index: opts.index ?? true,
    },
  });

  // Auto-filter every read/update/delete by the current tenant.
  schema.pre([...QUERY_OPS], function (this: Query<unknown, unknown>, next) {
    if (unscopedSet.has(this)) return next();
    this.where({ tenantId: requireTenant((this as unknown as { op: string }).op) });
    next();
  });

  schema.pre("aggregate", function (this: Aggregate<unknown>, next) {
    if (unscopedSet.has(this)) return next();
    this.pipeline().unshift({ $match: { tenantId: requireTenant("aggregate") } });
    next();
  });

  // Stamp tenantId on create; refuse cross-tenant writes.
  schema.pre("validate", function (next) {
    const tenantId = requireTenant("save");
    const current = this.get("tenantId") as Types.ObjectId | undefined;
    if (!current) this.set("tenantId", tenantId);
    else if (!current.equals(tenantId)) return next(new Error("Cross-tenant write refused"));
    next();
  });

  schema.pre("insertMany", function (next, docs: Array<Record<string, unknown>>) {
    const tenantId = requireTenant("insertMany");
    for (const d of docs) {
      if (!d.tenantId) d.tenantId = tenantId;
      else if (!tenantId.equals(d.tenantId as Types.ObjectId)) {
        return next(new Error("Cross-tenant write refused"));
      }
    }
    next();
  });
}
