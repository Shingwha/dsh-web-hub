/**
 * Settings applied when a provider omits them.
 *
 * `maxResults: 0` means "do not ask for a count" — every provider then answers
 * with its own default, which is what the model should see unless the user
 * deliberately pins a number.
 */
export const DEFAULTS = {
  maxResults: 0,
  timeoutMs: 30_000,
}
