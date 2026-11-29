import { Config, Duration, Schema } from "effect";

const PositiveInt = Schema.Int.check(Schema.isGreaterThan(0));

function attemptLimit(
  name: string,
  limit: number,
  window: Duration.Duration,
): Config.Config<{ limit: number; window: Duration.Duration }> {
  return Config.all({
    limit: Config.schema(PositiveInt, name).pipe(Config.withDefault(limit)),
    window: Config.Duration(`${name}_WINDOW`).pipe(Config.withDefault(window)),
  });
}

// A record of Configs, not one: each reader reads only its own variables, so a test provides only those.
export const ServerConfig = {
  // A loopback address is otherwise refused, so a request cannot make Quack reach a service on its own machine.
  allowLoopbackHttpAiClients: Config.Boolean("AI_CLIENT_LOOPBACK_HTTP").pipe(
    Config.withDefault(false),
  ),
  attemptLimits: Config.all({
    clientDocumentFetchesPerUser: attemptLimit(
      "CLIENT_DOCUMENT_FETCHES_PER_USER",
      30,
      Duration.minutes(15),
    ),
    // Each one mails both the current email and the new one.
    emailChangesPerUser: attemptLimit("EMAIL_CHANGES_PER_USER", 5, Duration.hours(1)),
    // A Session pins the User, so one counter: there is no other email to try from it.
    passwordChangeFailuresPerUser: attemptLimit(
      "PASSWORD_CHANGE_FAILURES_PER_USER",
      5,
      Duration.minutes(15),
    ),
    // Each one sends a mail: the limit on the email keeps an inbox from being flooded.
    passwordResetsPerEmail: attemptLimit("PASSWORD_RESETS_PER_EMAIL", 5, Duration.hours(1)),
    passwordResetsPerIp: attemptLimit("PASSWORD_RESETS_PER_IP", 20, Duration.hours(1)),
    signInFailuresPerEmail: attemptLimit("SIGN_IN_FAILURES_PER_EMAIL", 5, Duration.minutes(15)),
    signInFailuresPerIp: attemptLimit("SIGN_IN_FAILURES_PER_IP", 20, Duration.minutes(15)),
    signUpsPerIp: attemptLimit("SIGN_UPS_PER_IP", 10, Duration.hours(1)),
    tokenFailuresPerIp: attemptLimit("TOKEN_FAILURES_PER_IP", 20, Duration.minutes(15)),
  }),
  cookieSecure: Config.Boolean("COOKIE_SECURE").pipe(Config.withDefault(true)),
  port: Config.Port("PORT").pipe(Config.withDefault(3001)),
  // The origin AI Clients reach Quack at, the web app's: the OAuth issuer and the MCP resource are named
  // from it, never from `Host`, which the client chooses.
  publicOrigin: Config.URL("PUBLIC_URL").pipe(Config.map((url: Readonly<URL>) => url.origin)),
  // Off, the User is asked on every authorization request. On, an AI Client whose active Grant already holds
  // what it asks for, for the same resource and redirect URI, gets its code without the consent page.
  rememberConsent: Config.Boolean("OAUTH_REMEMBER_CONSENT").pipe(Config.withDefault(false)),
};

export const DatabaseConfig = Config.all({
  maxConnections: Config.schema(PositiveInt, "DATABASE_MAX_CONNECTIONS").pipe(
    Config.withDefault(10),
  ),
  url: Config.Redacted("DATABASE_URL"),
});

export type DatabaseSettings = Config.Success<typeof DatabaseConfig>;

// Links in a mail start from `ServerConfig.publicOrigin`, never from a request's Host or Origin: a forged one
// would otherwise send a real token to the attacker's domain.
export const MailConfig = {
  from: Config.NonEmptyString("MAIL_FROM"),
  // Redacted: the URL may carry the SMTP account's password.
  smtpUrl: Config.Redacted("SMTP_URL"),
};
