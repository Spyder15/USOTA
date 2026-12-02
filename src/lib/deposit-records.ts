export function depositRecordStatusLabel(status: string) {
  switch (status) {
    case "PENDING": return "Pending · not verified";
    case "UNDER_REVIEW": return "Under review · not verified";
    case "FAILED": return "Review failed · not confirmed";
    case "CONFIRMED": return "Recorded as confirmed";
    default: return "Unknown status";
  }
}
