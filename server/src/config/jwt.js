function getJwtSecret() {
  const secret = process.env.JWT_SECRET?.trim();

  if (secret) {
    return secret;
  }

  console.warn("JWT_SECRET is missing. Using a local development fallback.");
  return "local-development-jwt-secret";
}

module.exports = getJwtSecret;
