/** The consent an AI Client asks the Current User for: depends on `identity` and `users`. */
export {
  authorizationParamsOf,
  rememberedConsentRedirect,
} from "#/features/oauth/lib/authorization-check.ts";

export { ConsentPage } from "#/features/oauth/lib/consent-page.tsx";
