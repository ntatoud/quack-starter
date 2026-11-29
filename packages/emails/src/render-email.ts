import type { ReactElement } from "react";
import { render } from "react-email";

export interface RenderedEmail {
  readonly subject: string;
  readonly html: string;
  readonly text: string;
}

export async function renderEmail(
  subject: string,
  email: Readonly<ReactElement>,
): Promise<RenderedEmail> {
  return {
    html: await render(email),
    subject,
    text: await render(email, { plainText: true }),
  };
}
