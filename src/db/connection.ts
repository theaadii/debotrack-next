/**
 * How to reach the database, shared by the app (db/index.ts) and the seed script.
 *
 * `sslmode` is removed from the URL because pg would then verify the certificate against public CAs, which Supabase does
 * not use. With DATABASE_CA_CERT set (Supabase dashboard → Database settings → SSL → download certificate) the server's
 * certificate is checked against it; without it the connection is encrypted but the server's identity is not verified.
 */
export function pgConnection(url: string) {
  const u = new URL(url);
  u.searchParams.delete("sslmode");
  const ca = process.env.DATABASE_CA_CERT?.replace(/\\n/g, "\n");
  return { connectionString: u.toString(), ssl: ca ? { ca } : { rejectUnauthorized: false } };
}
