const safe = new Set(["GET", "HEAD", "OPTIONS"]);

export function securityHeaders(req, res, next) {
  res.set({
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "no-referrer",
    "X-Frame-Options": "DENY",
    "Cross-Origin-Opener-Policy": "same-origin-allow-popups",
    "Permissions-Policy": "camera=(self), microphone=(), geolocation=()",
    "Content-Security-Policy": "default-src 'self'; script-src 'self' https://accounts.google.com; " +
      "style-src 'self' 'unsafe-inline' https://accounts.google.com https://fonts.googleapis.com; font-src 'self' data: https://fonts.gstatic.com; " +
      "img-src 'self' data: blob: https:; worker-src 'self' blob:; " +
      "connect-src 'self' https://accounts.google.com; frame-src https://accounts.google.com; " +
      "frame-ancestors 'none'; object-src 'none'; base-uri 'self'; form-action 'self'",
  });
  if (req.secure && process.env.NODE_ENV === "production") res.set("Strict-Transport-Security", "max-age=31536000");
  next();
}

export const requireBrowserOrigin = (origin) => (req, res, next) => {
  const presented = req.get("Origin");
  const cookieSession = typeof req.cookies?.token === "string";
  if (!safe.has(req.method) && ((presented && presented !== origin) || (!presented && cookieSession))) {
    return res.status(403).json({ message: "Request origin is not allowed." });
  }
  next();
};
