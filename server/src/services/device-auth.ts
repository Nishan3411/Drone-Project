import { timingSafeEqual } from "node:crypto";
export function authenticateDevice(
  input: { deviceId?: string | undefined; secret?: string | undefined },
  expected: { deviceId: string; secret: string },
) {
  if (input.deviceId !== expected.deviceId || !input.secret) return false;
  const actual = Buffer.from(input.secret),
    wanted = Buffer.from(expected.secret);
  return actual.length === wanted.length && timingSafeEqual(actual, wanted);
}
