/** Marks calls the API makes to itself (app.inject) while building one answer. The value is new in every process and never leaves it,
 *  so a request from outside cannot claim to be internal. */
import { randomBytes } from "node:crypto";

const HEADER = "x-fo-internal";
const secret = randomBytes(24).toString("hex");
export const internalHeaders = (): Record<string, string> => ({ [HEADER]: secret });
export const isInternalCall = (headers: Record<string, unknown>) => headers[HEADER] === secret;
