/** Bound auth requests so a stalled browser/network request cannot leave the form spinning forever. */
export async function withAuthTimeout<T>(
  operation: PromiseLike<T>,
  timeoutMs = 20_000,
): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      Promise.resolve(operation),
      new Promise<never>((_, reject) => {
        timer = setTimeout(
          () => reject(new Error('The authentication request timed out. Check your connection and try again.')),
          timeoutMs,
        );
      }),
    ]);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}
