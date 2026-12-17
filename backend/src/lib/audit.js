// Every admin change and every refusal is written here. `db` may be a transaction client.
export function audit(db, actorId, action, entity, entityId, details) {
  return db.auditLog.create({
    data: { actorId: actorId ?? null, action, entity, entityId: entityId == null ? null : String(entityId), details: details ?? undefined }
  });
}
