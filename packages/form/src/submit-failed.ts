export class SubmitFailedError extends Error {
  public override readonly name = "SubmitFailedError";
}

/** Waits for `work`, and fails the submit with `message` when it rejects. */
export async function orSubmitFailed<Value>(
  work: PromiseLike<Value>,
  message: string,
): Promise<Value> {
  try {
    return await work;
  } catch (error) {
    throw new SubmitFailedError(message, { cause: error });
  }
}
