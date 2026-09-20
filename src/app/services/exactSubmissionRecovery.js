export const MAXIMUM_EXACT_SUBMISSION_ATTEMPTS = 2;

export function permitsExactResubmissionPhase(value) {
  return [
    "signed",
    "submitted",
    "submission-unknown",
    "submitted-not-seen",
  ].includes(value);
}

export function persistedSubmissionAttempts(record) {
  const fallback = record.phase === "signed" ? 0 : 1;
  const value = record.lastObservation?.submissionAttempts ?? fallback;
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new Error("persisted submission attempt count is invalid");
  }
  return value;
}
