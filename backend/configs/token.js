import jwt from "jsonwebtoken";

const issuer = "my-wallet";
const audience = "my-wallet-web";
export const sessionSeconds = () => Number(process.env.JWT_TTL_SECONDS || 604800);

export const genToken = (user) => jwt.sign({ userId: String(user._id), version: user.sessionVersion ?? 0 },
  process.env.JWT_SECRET, { algorithm: "HS256", issuer, audience, expiresIn: sessionSeconds() });

export const verifyToken = (token) => jwt.verify(token, process.env.JWT_SECRET, {
  algorithms: ["HS256"], issuer, audience, clockTolerance: 0,
});

export const sessionCookieOptions = () => ({
  httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax",
  path: "/", maxAge: sessionSeconds() * 1000,
});
