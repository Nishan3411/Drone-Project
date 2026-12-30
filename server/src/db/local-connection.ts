import { env } from "../config/env";

/**
 * After MySQL restarts, the first login needs its public key. Fetching that key without TLS is
 * only safe when the database is on this computer, so any other host still has to use TLS.
 */
export const localConnectionOptions = {
  allowPublicKeyRetrieval: ["127.0.0.1", "localhost", "::1"].includes(env.DB_HOST),
};
