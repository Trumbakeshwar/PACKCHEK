import crypto from 'node:crypto';
import type { Request, Response, NextFunction } from 'express';

export type AuthRole = 'inspector' | 'controller' | 'brand';

export interface AuthUser {
  id: string;
  email: string;
  name: string;
  role: AuthRole;
  designation: string;
}

export interface StoredAuthAccount extends AuthUser {
  passwordHash: string;
}

export interface JwtClaims {
  sub: string;
  email: string;
  name: string;
  role: AuthRole;
  designation: string;
  iat: number;
  exp: number;
}

declare global {
  namespace Express {
    interface Request {
      authUser?: AuthUser;
    }
  }
}

export function hashPassword(password: string, saltHex?: string): string {
  const salt = saltHex || crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, expectedHex] = parts;
  if (!salt || !expectedHex) return false;
  try {
    const derived = crypto.scryptSync(password, salt, 64);
    const expectedBuf = Buffer.from(expectedHex, 'hex');
    if (derived.length !== expectedBuf.length) return false;
    return crypto.timingSafeEqual(derived, expectedBuf);
  } catch {
    return false;
  }
}

function base64UrlEncode(input: string | Buffer): string {
  return Buffer.from(input)
    .toString('base64')
    .replace(/=/g, '')
    .replace(/\+/g, '-')
    .replace(/\//g, '_');
}

function base64UrlDecode(input: string): string {
  const padded = input.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((input.length + 3) % 4);
  return Buffer.from(padded, 'base64').toString('utf8');
}

export function signJwt(
  user: AuthUser,
  secret: string,
  expiresInSeconds = 8 * 60 * 60
): string {
  const nowSec = Math.floor(Date.now() / 1000);
  const header = base64UrlEncode(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const claims: JwtClaims = {
    sub: user.id,
    email: user.email,
    name: user.name,
    role: user.role,
    designation: user.designation,
    iat: nowSec,
    exp: nowSec + expiresInSeconds,
  };
  const payload = base64UrlEncode(JSON.stringify(claims));
  const data = `${header}.${payload}`;
  const sig = base64UrlEncode(crypto.createHmac('sha256', secret).update(data).digest());
  return `${data}.${sig}`;
}

export function verifyJwt(token: string, secret: string): JwtClaims | null {
  if (!token || !secret) return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [headerB64, payloadB64, sigB64] = parts;
  if (!headerB64 || !payloadB64 || !sigB64) return null;

  try {
    const data = `${headerB64}.${payloadB64}`;
    const expectedSigB64 = base64UrlEncode(
      crypto.createHmac('sha256', secret).update(data).digest()
    );
    const sigBuf = Buffer.from(sigB64);
    const expectedBuf = Buffer.from(expectedSigB64);
    if (sigBuf.length !== expectedBuf.length) return null;
    if (!crypto.timingSafeEqual(sigBuf, expectedBuf)) return null;

    const header = JSON.parse(base64UrlDecode(headerB64));
    if (header?.alg !== 'HS256') return null;

    const claims = JSON.parse(base64UrlDecode(payloadB64)) as JwtClaims;
    const nowSec = Math.floor(Date.now() / 1000);
    if (typeof claims.exp !== 'number' || claims.exp <= nowSec) return null;
    if (!claims.sub || !['inspector', 'controller', 'brand'].includes(claims.role)) {
      return null;
    }
    return claims;
  } catch {
    return null;
  }
}

export function parseCookieToken(cookieHeader: string | undefined, cookieName = 'lm_session'): string | null {
  if (!cookieHeader) return null;
  const pairs = cookieHeader.split(';');
  for (const pair of pairs) {
    const eqIdx = pair.indexOf('=');
    if (eqIdx === -1) continue;
    const key = pair.slice(0, eqIdx).trim();
    if (key === cookieName) {
      return decodeURIComponent(pair.slice(eqIdx + 1).trim());
    }
  }
  return null;
}

export function extractRequestToken(req: Request): string | null {
  const authHeader = req.headers.authorization;
  if (authHeader && /^Bearer\s+/i.test(authHeader)) {
    const bearer = authHeader.replace(/^Bearer\s+/i, '').trim();
    if (bearer) return bearer;
  }
  return parseCookieToken(req.headers.cookie);
}

export function buildDefaultAccounts(envJson?: string): StoredAuthAccount[] {
  if (envJson && envJson.trim()) {
    try {
      const parsed = JSON.parse(envJson);
      if (Array.isArray(parsed)) {
        return parsed.filter(
          (u) => u && u.email && u.passwordHash && ['inspector', 'controller', 'brand'].includes(u.role)
        );
      }
    } catch {
      console.warn('Invalid AUTH_USERS_JSON ignored.');
    }
  }

  // Only expose local sandbox accounts when explicitly permitted (non-production or ALLOW_DEMO_AUTH=true)
  if (process.env.NODE_ENV === 'production' && process.env.ALLOW_DEMO_AUTH !== 'true') {
    return [];
  }

  return [
    {
      id: 'LMO-DL-ND-03',
      email: 'inspector@lmpcr.gov.in',
      name: 'Anand Verma',
      role: 'inspector',
      designation: 'Inspector of Legal Metrology · Central Circle',
      passwordHash: hashPassword('Inspector#2026'),
    },
    {
      id: 'CTRL-GOI-01',
      email: 'controller@lmpcr.gov.in',
      name: 'Dr. Meera Kulkarni',
      role: 'controller',
      designation: 'Controller of Legal Metrology · State HQ',
      passwordHash: hashPassword('Controller#2026'),
    },
    {
      id: 'BRAND-AUDIT-01',
      email: 'compliance@brand-audit.in',
      name: 'Rohan Desai',
      role: 'brand',
      designation: 'Brand Regulatory Compliance Auditor',
      passwordHash: hashPassword('BrandAudit#2026'),
    },
  ];
}

export function createAuthMiddleware(getSecret: () => string | null) {
  const attachOptionalAuth = (req: Request, _res: Response, next: NextFunction) => {
    const secret = getSecret();
    if (secret) {
      const token = extractRequestToken(req);
      if (token) {
        const claims = verifyJwt(token, secret);
        if (claims) {
          req.authUser = {
            id: claims.sub,
            email: claims.email,
            name: claims.name,
            role: claims.role,
            designation: claims.designation,
          };
        }
      }
    }
    next();
  };

  const requireAuth = (req: Request, res: Response, next: NextFunction) => {
    const secret = getSecret();
    if (!secret) {
      return res.status(503).json({
        error: 'JWT_SECRET is not configured on the server. Configure JWT_SECRET to enable authenticated sessions.',
      });
    }
    const token = extractRequestToken(req);
    if (!token) {
      return res.status(401).json({
        error: 'Authentication required. Sign in to perform enforcement or administrative actions.',
      });
    }
    const claims = verifyJwt(token, secret);
    if (!claims) {
      return res.status(401).json({
        error: 'Invalid or expired authentication session. Please sign in again.',
      });
    }
    req.authUser = {
      id: claims.sub,
      email: claims.email,
      name: claims.name,
      role: claims.role,
      designation: claims.designation,
    };
    next();
  };

  const requireRole = (...allowedRoles: AuthRole[]) => {
    return (req: Request, res: Response, next: NextFunction) => {
      if (!req.authUser) {
        return res.status(401).json({
          error: 'Authentication required.',
        });
      }
      if (!allowedRoles.includes(req.authUser.role)) {
        return res.status(403).json({
          error: `Access denied for role "${req.authUser.role}". Required role: ${allowedRoles.join(' or ')}.`,
        });
      }
      next();
    };
  };

  return { attachOptionalAuth, requireAuth, requireRole };
}
