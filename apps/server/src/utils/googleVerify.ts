import { OAuth2Client } from "google-auth-library";
import type { GoogleIdentity } from "../types";

export async function verifyGoogleIdToken(
  credential: string,
  clientId: string,
): Promise<GoogleIdentity> {
  const client = new OAuth2Client(clientId);
  const ticket = await client.verifyIdToken({
    idToken: credential,
    audience: clientId,
  });
  const payload = ticket.getPayload();
  const email = typeof payload?.email === "string" ? payload.email : null;
  if (!payload?.sub || !email || payload.email_verified !== true) {
    throw new Error("Rejected Google token");
  }
  return { subject: payload.sub, email, emailVerified: true };
}
