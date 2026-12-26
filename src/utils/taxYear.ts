/** The year whose return is prepared now. The server gives new clients the same one (routes/authRoutes.ts). */
export const filingYear = (now = new Date()) => now.getFullYear() - 1;

/** The year a client's screens open with: the one being filed, or their latest if they have nothing for that one. */
export const openingYear = (selected: number, engagementYears: readonly number[]) =>
  engagementYears.length === 0 || engagementYears.includes(selected) ? selected : Math.max(...engagementYears);

/** The years a document can be given: the one being filed, the five before it, and the one already chosen. */
export const documentYears = (selected: number, now = new Date()) =>
  [...new Set([...Array.from({ length: 6 }, (_, back) => filingYear(now) - back), selected])].sort((a, b) => b - a);
