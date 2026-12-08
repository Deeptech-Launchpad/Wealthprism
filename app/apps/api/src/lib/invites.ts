/** Accepting an invitation. The one-time token may be seen by the person who sent it, so it must never be enough to take over an
 *  account: an account already in use keeps its password and has to present it. */
import bcrypt from "bcryptjs";
import { pool } from "./db.js";

export const EXISTING_ACCOUNT = "This e-mail already has an account. Enter its current password to accept (or use \"Forgot password\" on the sign-in page).";

export async function setInvitedPassword(userId: string, password: string): Promise<boolean> {
  const u = (await pool.query("select password_hash, account_in_use(id) in_use from users where id=$1", [userId])).rows[0];
  if (!u) return false;
  if (u.in_use) return bcrypt.compare(password, u.password_hash);
  await pool.query("update users set password_hash=$2 where id=$1", [userId, await bcrypt.hash(password, 10)]);
  return true;
}
/** Same limit as sign-in: accepting checks a password for an existing account. */
export const inviteRateLimit = () => ({ config: { rateLimit: { max: Number(process.env.AUTH_RATE_LIMIT_MAX ?? 10), timeWindow: "1 minute" } } });
