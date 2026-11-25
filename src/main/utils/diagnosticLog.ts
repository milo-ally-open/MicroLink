const nonEnglishText = /[^\x09\x0a\x0d\x20-\x7e]/;

/** Format diagnostics for logs without changing messages shown to the user. */
export function diagnosticError(error: unknown): string {
  if (!(error instanceof Error)) {
    const value = String(error);
    return nonEnglishText.test(value) ? "Error details were omitted because the source message is not in English." : value;
  }

  const code = (error as NodeJS.ErrnoException).code;
  const codeSuffix = code ? ` (${code})` : "";
  if (nonEnglishText.test(error.message)) {
    return `${error.name}${codeSuffix}: Error details were omitted because the source message is not in English.`;
  }

  const frames = error.stack?.split(/\r?\n/).slice(1).filter((line) => !nonEnglishText.test(line)) ?? [];
  return `${error.name}${codeSuffix}: ${error.message}${frames.length ? `\n${frames.join("\n")}` : ""}`;
}
