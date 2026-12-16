import { createHash, timingSafeEqual } from "node:crypto"

// RFC 7636; yalnız S256 (plain kabul edilmez).
const VERIFIER_RE = /^[A-Za-z0-9\-._~]{43,128}$/
const CHALLENGE_RE = /^[A-Za-z0-9_-]{43}$/

export function isValidChallenge(challenge: string | null | undefined): challenge is string {
  return typeof challenge === "string" && CHALLENGE_RE.test(challenge)
}

export function s256(verifier: string): string {
  return createHash("sha256").update(verifier).digest("base64url")
}

export function verifyPkce(verifier: string | null | undefined, challenge: string): boolean {
  if (typeof verifier !== "string" || !VERIFIER_RE.test(verifier)) return false
  const a = Buffer.from(s256(verifier))
  const b = Buffer.from(challenge)
  return a.length === b.length && timingSafeEqual(a, b)
}
