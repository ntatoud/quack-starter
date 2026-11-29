/**
 * Thrown by `onSubmit` when the request was refused for the value of one field, such as a wrong password: `form.Root`
 * shows `message` as that field's error, focuses it, and clears it once the value changes.
 */
export class FieldRefusedError extends Error {
  public override readonly name = "FieldRefusedError";
  public readonly field: string;

  public constructor(field: string, message: string, options?: Readonly<ErrorOptions>) {
    super(message, options);
    this.field = field;
  }
}
