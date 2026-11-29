function orDefault(value: string | undefined, fallback: string): string {
  if (value === undefined || value === "") return fallback;

  return value;
}

export function devMailEnv(
  env: Readonly<Record<string, string | undefined>>,
): Record<"MAIL_FROM" | "SMTP_URL", string> {
  const { MAIL_FROM, SMTP_URL } = env;

  return {
    MAIL_FROM: orDefault(MAIL_FROM, "Quack <no-reply@quack.dev>"),
    SMTP_URL: orDefault(SMTP_URL, "smtp://127.0.0.1:10250"),
  };
}
