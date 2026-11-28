/**
 * The links sent by email, each used once, which Password Reset and Email Change hand out. `LinkTokens.layer`
 * requires the database.
 */
export { linkLifetime, LinkTokens } from "#/modules/link-tokens/lib/link-tokens.ts";
