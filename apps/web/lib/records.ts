export function reconcileCloudRecords<T extends { id: string; createdAt?: number; cloudState?: "pending" | "synced" | "local" }>(cached: T[], cloud: T[], refreshStartedAt = Infinity): T[] {
  const merged = new Map(cached.filter(record => record.cloudState === "pending" || record.cloudState === "local" ||
    (record.createdAt !== undefined && record.createdAt >= refreshStartedAt)).map(record => [record.id, record]));
  for (const record of cloud) merged.set(record.id, { ...record, cloudState: "synced" });
  return [...merged.values()];
}

export type ReviewVerdict = "pending" | "hit" | "partial" | "miss";

export type ReviewableRecord = {
  verdict: ReviewVerdict;
  reviewAt: number;
  createdAt?: number;
};

export function dueReviewRecords<T extends ReviewableRecord>(
  records: T[],
  now = Date.now(),
): T[] {
  return records
    .filter(
      (record) =>
        record.verdict === "pending" &&
        Number.isFinite(record.reviewAt) &&
        record.reviewAt <= now,
    )
    .sort(
      (a, b) =>
        a.reviewAt - b.reviewAt || (a.createdAt ?? 0) - (b.createdAt ?? 0),
    );
}

export function sortRecordsForReview<T extends ReviewableRecord>(
  records: T[],
  now = Date.now(),
): T[] {
  return [...records].sort((a, b) => {
    const aDue = a.verdict === "pending" && a.reviewAt <= now ? 0 : 1;
    const bDue = b.verdict === "pending" && b.reviewAt <= now ? 0 : 1;
    if (aDue !== bDue) return aDue - bDue;
    if (aDue === 0) return a.reviewAt - b.reviewAt;
    return (b.createdAt ?? 0) - (a.createdAt ?? 0);
  });
}
