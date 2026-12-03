/**
 * Was this Supabase access token issued by a link sent to the person's e-mail? Supabase records how a session began in
 * the token's "amr" claim: "otp" / "recovery" for e-mail links, "password" for an ordinary sign-in.
 * Only call it on a token Supabase has already verified (auth.getUser): this reads the claim, not the signature.
 */
export function fromEmailLink(token: string): boolean {
  try {
    const claims = JSON.parse(Buffer.from(token.split(".")[1] ?? "", "base64url").toString()) as { amr?: unknown };
    const methods = (Array.isArray(claims.amr) ? claims.amr : []).map((a) => (a as { method?: unknown })?.method);
    return !methods.includes("password") && (methods.includes("otp") || methods.includes("recovery"));
  } catch {
    return false;
  }
}
