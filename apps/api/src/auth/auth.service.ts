import { Injectable, UnauthorizedException, ConflictException, BadRequestException, NotFoundException, ForbiddenException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { PrismaService } from '../prisma/prisma.service';
import { MailService } from '../common/mail.service';
import { NotificationsService } from '../notifications/notifications.service';
import { HR_ROLES, PRIVILEGED_ROLES } from '../common/roles';
import * as bcrypt from 'bcrypt';
import { randomBytes, createHash, createPublicKey, verify as verifySignature } from 'crypto';
import { resolveMx } from 'dns/promises';
import { RegisterDto } from './dto/register.dto';
import { LoginDto } from './dto/login.dto';
import { SignupDto } from './dto/signup.dto';

const DEFAULT_ORG_SLUG = 'epatang-agency';
const FIREBASE_PROJECT_ID = process.env.FIREBASE_PROJECT_ID || 'looply-67db8';
const FIREBASE_JWKS_URL = 'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com';

let firebaseKeys: { keys: any[]; expiresAt: number } | null = null;

async function firebaseSigningKey(kid: string) {
  if (!firebaseKeys || firebaseKeys.expiresAt < Date.now() || !firebaseKeys.keys.some((k) => k.kid === kid)) {
    const res = await fetch(FIREBASE_JWKS_URL);
    if (!res.ok) return null;
    firebaseKeys = { keys: (await res.json()).keys ?? [], expiresAt: Date.now() + 60 * 60 * 1000 };
  }
  return firebaseKeys.keys.find((k) => k.kid === kid) ?? null;
}

/** Verifies a Firebase Auth ID token (signature, issuer, audience, expiry) and returns its claims. */
async function verifyFirebaseIdToken(token: string): Promise<{ email?: string; email_verified?: boolean; firebase?: { sign_in_provider?: string } } | null> {
  const [headerB64, payloadB64, signatureB64] = token.split('.');
  if (!headerB64 || !payloadB64 || !signatureB64) return null;
  const header = JSON.parse(Buffer.from(headerB64, 'base64url').toString());
  const payload = JSON.parse(Buffer.from(payloadB64, 'base64url').toString());
  if (header.alg !== 'RS256' || !header.kid) return null;
  if (payload.aud !== FIREBASE_PROJECT_ID || payload.iss !== `https://securetoken.google.com/${FIREBASE_PROJECT_ID}`) return null;
  if (!payload.sub || typeof payload.exp !== 'number' || payload.exp * 1000 < Date.now()) return null;
  const jwk = await firebaseSigningKey(header.kid);
  if (!jwk) return null;
  const valid = verifySignature(
    'RSA-SHA256',
    Buffer.from(`${headerB64}.${payloadB64}`),
    createPublicKey({ key: jwk, format: 'jwk' }),
    Buffer.from(signatureB64, 'base64url'),
  );
  return valid ? payload : null;
}

@Injectable()
export class AuthService {
  constructor(
    private prisma: PrismaService,
    private jwtService: JwtService,
    private mail: MailService,
    private notifications: NotificationsService,
  ) {}

  /** Employee self-registration: creates an unverified, unapproved Employee
   *  account in the default workspace. Admin approval is required before
   *  login is allowed. */
  /** Step 1 of signup: generate + email a 6-digit OTP (10 min expiry). */
  async sendOtp(emailRaw: string) {
    const email = emailRaw.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new BadRequestException('Enter a valid email address');
    // Real-time DNS MX validation — the domain must actually accept mail
    const domain = email.split('@')[1];
    try {
      await resolveMx(domain);
    } catch {
      throw new BadRequestException('This email domain cannot receive mail — please check the address');
    }
    const code = String(Math.floor(100000 + Math.random() * 900000));
    const codeHash = await bcrypt.hash(code, 10);
    const expiresAt = new Date(Date.now() + 10 * 60 * 1000);
    await this.prisma.emailOtp.upsert({
      where: { email },
      update: { codeHash, expiresAt, attempts: 0, verifiedAt: null, verifiedToken: null },
      create: { email, codeHash, expiresAt },
    });
    // Send via SMTP when configured; if mail can't be delivered (no SMTP or send failure),
    // fall back to returning the code so signup is never blocked.
    let delivered = false;
    try {
      const result = await this.mail.sendOtp(email, code);
      delivered = result.delivered;
    } catch {
      // Mail delivery failed — fall back to one-click verify token below
    }
    if (delivered) {
      return { message: 'Verification code sent to your email', sent: true };
    }
    // No SMTP: issue a single-use cryptographic verify token instead of exposing the code.
    // The user clicks "Verify Email Now"; the token is only activated on that call.
    const linkToken = randomBytes(24).toString('hex');
    await this.prisma.emailOtp.update({
      where: { email },
      data: { verifiedToken: linkToken },
    });
    return {
      message: 'Verification required',
      sent: false,
      fallbackToken: linkToken,
    };
  }

  /** Activate a fallback verify token issued when SMTP is unavailable. */
  async verifyFallbackToken(emailRaw: string, token: string) {
    const email = emailRaw.trim().toLowerCase();
    const otp = await this.prisma.emailOtp.findUnique({ where: { email } });
    if (!otp || otp.verifiedToken !== token || otp.expiresAt < new Date()) {
      throw new BadRequestException('Verification link is invalid or expired — request a new code');
    }
    if (!otp.verifiedAt) {
      await this.prisma.emailOtp.update({ where: { id: otp.id }, data: { verifiedAt: new Date() } });
    }
    return { verified: true, otpToken: otp.verifiedToken };
  }

  /* ---------- Passwordless email-link verification (Zoho Mail phone approval) ---------- */

  private emailLinkHash(clientToken: string) {
    return createHash('sha256').update(clientToken).digest('hex');
  }

  /** Called by the desktop before sending the sign-in link — stores a hashed
   *  client token so only that browser can later claim the verification. */
  async emailLinkInit(emailRaw: string, clientToken: string) {
    const email = emailRaw.trim().toLowerCase();
    if (!clientToken) throw new BadRequestException('Missing client token');
    await this.prisma.emailOtp.upsert({
      where: { email },
      create: {
        email,
        codeHash: this.emailLinkHash(clientToken),
        expiresAt: new Date(Date.now() + 15 * 60 * 1000),
      },
      update: {
        codeHash: this.emailLinkHash(clientToken),
        expiresAt: new Date(Date.now() + 15 * 60 * 1000),
        verifiedAt: null,
        verifiedToken: null,
        attempts: 0,
      },
    });
    return { ok: true };
  }

  /** Desktop poll: is the email verified yet? (client token must match) */
  async emailLinkStatus(emailRaw: string, clientToken: string) {
    const email = emailRaw.trim().toLowerCase();
    const otp = await this.prisma.emailOtp.findUnique({ where: { email } });
    const verified = !!(
      otp &&
      otp.codeHash === this.emailLinkHash(clientToken) &&
      otp.verifiedAt &&
      otp.expiresAt > new Date() &&
      otp.verifiedToken
    );
    return { verified };
  }

  /** Called by the phone after signInWithEmailLink completes — proves inbox ownership. */
  async emailLinkVerified(firebaseIdToken: string) {
    const claims = firebaseIdToken ? await verifyFirebaseIdToken(firebaseIdToken) : null;
    const email = claims?.email?.toLowerCase();
    if (!claims || !email || claims.email_verified !== true) {
      throw new UnauthorizedException('Email verification failed — please try the link again');
    }
    const verifiedToken = randomBytes(32).toString('hex');
    await this.prisma.emailOtp.upsert({
      where: { email },
      create: {
        email,
        codeHash: 'email-link',
        expiresAt: new Date(Date.now() + 15 * 60 * 1000),
        verifiedAt: new Date(),
        verifiedToken,
      },
      update: { verifiedAt: new Date(), verifiedToken, expiresAt: new Date(Date.now() + 15 * 60 * 1000) },
    });
    return { verified: true };
  }

  /** Desktop claims the verification → one-time otpToken accepted by /auth/signup. */
  async emailLinkClaim(emailRaw: string, clientToken: string) {
    const email = emailRaw.trim().toLowerCase();
    const otp = await this.prisma.emailOtp.findUnique({ where: { email } });
    if (
      !otp ||
      otp.codeHash !== this.emailLinkHash(clientToken) ||
      !otp.verifiedAt ||
      !otp.verifiedToken ||
      otp.expiresAt < new Date()
    ) {
      throw new BadRequestException('Verification not ready or expired — request a new link');
    }
    return { otpToken: otp.verifiedToken };
  }

  /** Step 2: verify the OTP; returns a one-time token required by signup. */
  async verifyOtp(emailRaw: string, code: string) {
    const email = emailRaw.trim().toLowerCase();
    const otp = await this.prisma.emailOtp.findUnique({ where: { email } });
    if (!otp || otp.expiresAt < new Date() || otp.attempts >= 5) {
      throw new BadRequestException('Invalid or expired verification code');
    }
    if (!(await bcrypt.compare(code.trim(), otp.codeHash))) {
      await this.prisma.emailOtp.update({ where: { id: otp.id }, data: { attempts: { increment: 1 } } });
      throw new BadRequestException('Incorrect verification code');
    }
    const otpToken = randomBytes(32).toString('hex');
    await this.prisma.emailOtp.update({
      where: { id: otp.id },
      data: { verifiedAt: new Date(), verifiedToken: otpToken },
    });
    return { verified: true, otpToken };
  }

  async signup(dto: SignupDto, avatarUrl?: string) {
    const email = dto.email.trim().toLowerCase();
    const existing = await this.prisma.user.findUnique({ where: { email } });
    if (existing) throw new ConflictException('An account with this email already exists');

    // Email proof: a Firebase ID token whose email_verified claim is true
    // (covers both Google sign-in and password email-verification links)
    const fbToken = dto.firebaseIdToken || dto.googleIdToken;
    let firebaseVerified = false;
    if (fbToken) {
      try {
        const claims = await verifyFirebaseIdToken(fbToken);
        if (claims) {
          const provider = claims.firebase?.sign_in_provider ?? '';
          const verified = claims.email_verified === true || (provider !== '' && provider !== 'password');
          firebaseVerified = claims.email?.toLowerCase() === email && verified;
        } else {
          const res = await fetch(`https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(fbToken)}`);
          if (res.ok) {
            const payload: any = await res.json();
            firebaseVerified = payload.email === email && payload.email_verified === 'true';
          }
        }
      } catch {
        firebaseVerified = false;
      }
      if (!firebaseVerified) throw new BadRequestException('Email verification failed — please verify your email and try again');
    }
    const otpRecord = !firebaseVerified && dto.otpToken
      ? await this.prisma.emailOtp.findFirst({
          where: { email, verifiedToken: dto.otpToken, verifiedAt: { not: null } },
        })
      : null;
    if (!firebaseVerified && !otpRecord) {
      throw new BadRequestException('Email verification required — enter the 6-digit code sent to your email');
    }

    const org =
      (await this.prisma.organization.findUnique({ where: { slug: DEFAULT_ORG_SLUG } })) ??
      (await this.prisma.organization.findFirst({ orderBy: { createdAt: 'asc' } })) ??
      (await this.prisma.organization.create({ data: { name: 'LOOPLY', slug: DEFAULT_ORG_SLUG } }));

    const passwordHash = await bcrypt.hash(dto.password, 12);

    const accountType = (dto.accountType ?? 'employee').trim().toLowerCase();
    const roleName =
      accountType === 'client' ? 'Client'
      : accountType === 'hr' ? 'HR Manager'
      : accountType === 'manager' ? 'Project Manager'
      : accountType === 'admin' ? 'Admin'
      : 'Employee';

    const role = await this.prisma.role.upsert({
      where: { name: roleName },
      update: {},
      create: { name: roleName, description: `${roleName} self-registration` },
    });

    const user = await this.prisma.user.create({
      data: {
        email,
        passwordHash,
        firstName: dto.firstName.trim(),
        lastName: dto.lastName.trim(),
        organizationId: org.id,
        avatar: avatarUrl,
        emailVerified: new Date(),
        roles: { create: { roleId: role.id } },
        preferences: { create: {} },
        ...(accountType !== 'client'
          ? {
              employeeProfile: {
                create: {
                  employeeId: `EMP-${Date.now().toString(36).toUpperCase()}`,
                  phone: dto.phone,
                  employmentStatus: 'active',
                },
              },
            }
          : {}),
      },
    });

    // Client registrations also create the linked Client (portal) record
    if (accountType === 'client') {
      const existingClient = await this.prisma.client.findFirst({ where: { organizationId: org.id, email } });
      if (existingClient) {
        await this.prisma.client.update({ where: { id: existingClient.id }, data: { portalUserId: user.id } });
      } else {
        await this.prisma.client.create({
          data: {
            name: dto.companyName?.trim() || `${user.firstName} ${user.lastName}`,
            email,
            organizationId: org.id,
            portalUserId: user.id,
          },
        });
      }
    }

    // Consume the OTP challenge when one was used (Google signups have none)
    if (otpRecord) await this.prisma.emailOtp.delete({ where: { id: otpRecord.id } }).catch(() => {});

    // Notify HR and Admin users about the new registration request
    const reviewerIds = await this.notifications.userIdsWithRoles(org.id, HR_ROLES);
    await this.notifications.notifyMany(
      reviewerIds,
      'registration_submitted',
      `New ${roleName} registration`,
      `${user.firstName} ${user.lastName} submitted a ${roleName} registration request via Email (${email}) — pending Admin approval`,
      '/employees',
    );

    return {
      message: 'Registration submitted — HR and an admin will review your account. You\'ll get an email once approved.',
      userId: user.id,
    };
  }

  /** Public directory for the login-page helper card: exactly the 6 canonical
   *  role accounts (one per role), email + role. Passwords are bcrypt-hashed
   *  and unrecoverable — except bootstrap-managed accounts whose passwords
   *  come from BOOTSTRAP_* env vars, included only when
   *  EXPOSE_WORKSPACE_PASSWORDS=true. */
  async registeredAccounts() {
    const PREFERRED: { role: string; emails: string[] }[] = [
      { role: 'Super Admin', emails: ['admin@epatang.com'] },
      { role: 'HR Manager', emails: ['hr@epatang.com'] },
      { role: 'Employee', emails: ['employee@epatang.com'] },
      { role: 'Project Manager', emails: ['pm@epatang.com'] },
      { role: 'Strategist', emails: ['strategist@epatang.com'] },
      { role: 'Client', emails: ['client@epatang.com', 'client@acme.com'] },
    ];
    const candidates = PREFERRED.flatMap((p) => p.emails);
    const users = await this.prisma.user.findMany({
      where: { isActive: true, email: { in: candidates, mode: 'insensitive' } },
      select: {
        email: true,
        roles: { select: { role: { select: { name: true } } } },
      },
    });
    const byEmail = new Map(users.map((u) => [u.email.toLowerCase(), u]));
    const expose = process.env.EXPOSE_WORKSPACE_PASSWORDS === 'true';
    const envFor: Record<string, string | undefined> = {
      'admin@epatang.com': 'BOOTSTRAP_ADMIN_PASSWORD',
      'pm@epatang.com': 'BOOTSTRAP_MANAGER_PASSWORD',
      'hr@epatang.com': 'BOOTSTRAP_HR_PASSWORD',
      'employee@epatang.com': 'BOOTSTRAP_EMPLOYEE_PASSWORD',
      'strategist@epatang.com': 'BOOTSTRAP_STRATEGIST_PASSWORD',
      'client@acme.com': 'BOOTSTRAP_CLIENT_PASSWORD',
      'client@epatang.com': 'BOOTSTRAP_CLIENT_PASSWORD',
    };
    const shared = process.env.BOOTSTRAP_TEAM_PASSWORD;
    const out: { email: string; role: string; password?: string }[] = [];
    for (const pref of PREFERRED) {
      const user = pref.emails.map((e) => byEmail.get(e)).find(Boolean);
      if (!user) continue;
      const pwEnv = envFor[user.email.toLowerCase()];
      const pw = expose ? process.env[pwEnv ?? ''] || shared : undefined;
      out.push({ email: user.email, role: pref.role, ...(pw ? { password: pw } : {}) });
    }
    return out;
  }

  async verifyEmail(email: string, token: string) {
    const user = await this.prisma.user.findUnique({ where: { email: email.trim().toLowerCase() } });
    if (!user || user.emailVerifyToken !== token) throw new BadRequestException('Invalid verification link');
    if (user.emailVerifyExpiresAt && user.emailVerifyExpiresAt < new Date()) {
      throw new BadRequestException('Verification link has expired — please sign up again');
    }
    await this.prisma.user.update({
      where: { id: user.id },
      data: { emailVerified: new Date(), emailVerifyToken: null, emailVerifyExpiresAt: null },
    });
    return {
      message: 'Email verified. Your registration is now pending HR review.',
      stage: 'pending_hr',
    };
  }

  /** Resend the email-verification link for an unverified account. */
  async resendVerification(email: string) {
    const normalized = email.trim().toLowerCase();
    const user = await this.prisma.user.findUnique({ where: { email: normalized } });
    // Same response whether or not the account exists (no enumeration)
    const generic = { message: 'If an unverified account exists for that email, a new verification link has been sent.' };
    if (!user || user.emailVerified || user.approvedAt) return generic;

    const verifyToken = randomBytes(32).toString('hex');
    await this.prisma.user.update({
      where: { id: user.id },
      data: { emailVerifyToken: verifyToken, emailVerifyExpiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000) },
    });
    const verifyUrl = this.mail.appUrl(`/verify-email?email=${encodeURIComponent(normalized)}&token=${verifyToken}`);
    await this.mail.send(
      normalized,
      'Verify your LOOPLY account',
      `Hi ${user.firstName},\n\nVerify your email to continue your LOOPLY registration:\n${verifyUrl}\n\nThis link expires in 24 hours.`,
    );
    return {
      ...generic,
      ...(process.env.NODE_ENV !== 'production' ? { devVerifyToken: verifyToken } : {}),
    };
  }

  async forgotPassword(email: string) {
    const normalized = email.trim().toLowerCase();
    const user = await this.prisma.user.findUnique({ where: { email: normalized } });
    let devResetToken: string | undefined;
    // Always return the same response to avoid account enumeration
    if (user) {
      const resetToken = randomBytes(32).toString('hex');
      devResetToken = resetToken;
      await this.prisma.user.update({
        where: { id: user.id },
        data: { resetToken, resetTokenExpiresAt: new Date(Date.now() + 60 * 60 * 1000) },
      });
      const resetUrl = this.mail.appUrl(`/reset-password?token=${resetToken}`);
      await this.mail.send(
        normalized,
        'Reset your LOOPLY password',
        `Hi ${user.firstName},\n\nReset your password using this link (valid for 1 hour):\n${resetUrl}\n\nIf you did not request this, ignore this email.`,
      );
    }
    return {
      message: 'If an account exists for that email, a reset link has been sent.',
      ...(process.env.NODE_ENV !== 'production' && devResetToken ? { devResetToken } : {}),
    };
  }

  async resetPassword(token: string, newPassword: string) {
    const user = await this.prisma.user.findFirst({
      where: { resetToken: token, resetTokenExpiresAt: { gt: new Date() } },
    });
    if (!user) throw new BadRequestException('Invalid or expired reset link');
    await this.prisma.user.update({
      where: { id: user.id },
      data: {
        passwordHash: await bcrypt.hash(newPassword, 12),
        resetToken: null,
        resetTokenExpiresAt: null,
      },
    });
    return { message: 'Password updated. You can now sign in.' };
  }

  async register(registerDto: RegisterDto) {
    const { email, password, firstName, lastName, organizationName } = registerDto;

    // Check if user already exists
    const existingUser = await this.prisma.user.findUnique({
      where: { email },
    });

    if (existingUser) {
      throw new ConflictException('User with this email already exists');
    }

    // Hash password
    const passwordHash = await bcrypt.hash(password, 10);

    // Create organization
    const organization = await this.prisma.organization.create({
      data: {
        name: organizationName,
        slug: organizationName.toLowerCase().replace(/\s+/g, '-'),
      },
    });

    // Create user
    const user = await this.prisma.user.create({
      data: {
        email,
        passwordHash,
        firstName,
        lastName,
        organizationId: organization.id,
      },
    });

    // Assign admin role
    const adminRole = await this.prisma.role.findFirst({
      where: { name: 'Super Admin' },
    });

    if (adminRole) {
      await this.prisma.userRole.create({
        data: {
          userId: user.id,
          roleId: adminRole.id,
        },
      });
    }

    // Generate token
    const token = this.jwtService.sign({
      sub: user.id,
      email: user.email,
      organizationId: organization.id,
    });

    return {
      user: {
        id: user.id,
        email: user.email,
        firstName: user.firstName,
        lastName: user.lastName,
        organizationId: organization.id,
      },
      token,
    };
  }

  async login(loginDto: LoginDto) {
    const { email, password } = loginDto;

    const user = await this.prisma.user.findUnique({
      where: { email },
      include: {
        organization: true,
        roles: { include: { role: true } },
        clientProfile: { select: { id: true } },
      },
    });

    if (!user) {
      throw new UnauthorizedException('Invalid credentials');
    }

    const isPasswordValid = await bcrypt.compare(password, user.passwordHash);

    if (!isPasswordValid) {
      throw new UnauthorizedException('Invalid credentials');
    }

    const result = await this.completeLogin(user);

    // Optional role gate: when the login screen sends a selected role it must
    // match the user's assigned database role.
    if (loginDto.role) {
      const actual = this.loginRoleCode(user);
      const wanted = loginDto.role.trim().toUpperCase();
      if (actual !== wanted) {
        const labels: Record<string, string> = {
          ADMIN: 'Admin', MANAGER: 'Manager', HR: 'HR', STRATEGIST: 'Strategist',
          EMPLOYEE: 'Employee', CLIENT: 'Client',
        };
        throw new ForbiddenException({
          code: 'ROLE_MISMATCH',
          message: `Your account is assigned as ${labels[actual] ?? actual}, not ${labels[wanted] ?? wanted}. Please select the correct role.`,
        });
      }
    }

    return result;
  }

  /** Canonical role code for a user record — same priority as the web
   *  panelRoleOf() so login routing and role-gate checks agree. */
  private loginRoleCode(user: any): string {
    const names = (user.roles ?? []).map((ur: any) => ur?.role?.name ?? ur?.name ?? '').filter(Boolean);
    const has = (r: string) => names.includes(r);
    if (has('Client')) return 'CLIENT';
    if (has('Super Admin') || has('Admin')) return 'ADMIN';
    if (has('Project Manager')) return 'MANAGER';
    if (has('HR Manager')) return 'HR';
    if (has('Strategist')) return 'STRATEGIST';
    return 'EMPLOYEE';
  }

  /** OAuth sign-in (Google / Zoho OIDC via Firebase): verifies the Firebase ID
   *  token, looks the user up by verified email, and applies the same
   *  approval gates as password login. */
  async loginWithFirebase(firebaseIdToken: string) {
    const claims = firebaseIdToken ? await verifyFirebaseIdToken(firebaseIdToken) : null;
    const email = claims?.email?.toLowerCase();
    // Federated providers (Google, Zoho OIDC) assert the email via their own IdP —
    // Firebase only guarantees email_verified for password accounts.
    const provider = claims?.firebase?.sign_in_provider ?? '';
    const emailVerified = claims?.email_verified === true || (provider !== '' && provider !== 'password');
    if (!claims || !email || !emailVerified) {
      throw new UnauthorizedException('Email verification failed — please verify your email and try again');
    }
    const user = await this.prisma.user.findUnique({
      where: { email },
      include: {
        organization: true,
        roles: { include: { role: true } },
        clientProfile: { select: { id: true } },
      },
    });
    if (!user) {
      throw new UnauthorizedException('No account found for this email — please create an account first');
    }
    return this.completeLogin(user);
  }

  /** Direct Google OAuth 2.0 sign-in — same find-or-create flow as Zoho. */
  async loginWithGoogle(email: string, displayName?: string, roleHint?: string) {
    return this.loginWithOAuthProfile(email, displayName, 'Google', roleHint);
  }

  /** Direct Zoho OAuth 2.0 sign-in: finds the user by verified Zoho email or
   *  creates a PENDING account that requires Admin approval before login. */
  async loginWithZoho(email: string, displayName?: string, roleHint?: string) {
    return this.loginWithOAuthProfile(email, displayName, 'Zoho', roleHint);
  }

  /** Returns { pendingApproval: true } for brand-new OAuth users so the
   *  controller can redirect to /login?approval_pending=1 instead of issuing
   *  a session token. Existing users go through the normal approval gates. */
  /** Canonical role code → DB role name / display label for OAuth flows. */
  private static readonly OAUTH_ROLE_DB: Record<string, string> = {
    ADMIN: 'Admin', SUPER_ADMIN: 'Super Admin', MANAGER: 'Project Manager',
    HR: 'HR Manager', STRATEGIST: 'Strategist', EMPLOYEE: 'Employee', CLIENT: 'Client',
  };
  private static readonly OAUTH_ROLE_LABEL: Record<string, string> = {
    ADMIN: 'Admin', SUPER_ADMIN: 'Super Admin', MANAGER: 'Manager',
    HR: 'HR', STRATEGIST: 'Strategist', EMPLOYEE: 'Employee', CLIENT: 'Client',
  };

  private normalizeRoleHint(roleHint?: string): string | null {
    const r = (roleHint ?? '').trim().toUpperCase();
    return AuthService.OAUTH_ROLE_DB[r] ? r : null;
  }

  /** Replace a user's roles with the single role matching a role code. */
  private async assignRoleCode(userId: string, code: string) {
    const roleName = AuthService.OAUTH_ROLE_DB[code];
    const role = await this.prisma.role.findFirst({ where: { name: roleName } });
    if (!role) return;
    await this.prisma.userRole.deleteMany({ where: { userId } });
    await this.prisma.userRole.create({ data: { userId, roleId: role.id } }).catch(() => {});
  }

  private async loginWithOAuthProfile(email: string, displayName?: string, provider = 'OAuth', roleHint?: string) {
    const normalized = email.trim().toLowerCase();
    const requestedCode = this.normalizeRoleHint(roleHint);
    const include = {
      organization: true,
      roles: { include: { role: true } },
      clientProfile: { select: { id: true } },
    } as const;
    let user = await this.prisma.user.findUnique({ where: { email: normalized }, include });
    if (!user) {
      const org =
        (await this.prisma.organization.findUnique({ where: { slug: DEFAULT_ORG_SLUG } })) ??
        (await this.prisma.organization.findFirst({ orderBy: { createdAt: 'asc' } }));
      if (!org) throw new UnauthorizedException('No workspace configured');
      const parts = (displayName ?? normalized.split('@')[0]).trim().split(/\s+/).filter(Boolean);
      const created = await this.prisma.user.create({
        data: {
          email: normalized,
          passwordHash: await bcrypt.hash(randomBytes(32).toString('hex'), 12),
          firstName: parts[0] || 'User',
          lastName: parts.slice(1).join(' ') || 'User',
          organizationId: org.id,
          emailVerified: new Date(),
          // NO approvedAt / hrApprovedAt / adminApprovedAt — Admin approval required
        },
      });
      // New OAuth users get the role they selected on the login screen
      // (pending Admin approval regardless — admin can still change it).
      await this.assignRoleCode(created.id, requestedCode ?? 'EMPLOYEE');
      const roleLabel = AuthService.OAUTH_ROLE_LABEL[requestedCode ?? 'EMPLOYEE'];
      // Notify every Admin / Super Admin — real-time bell + toast via socket emit
      const adminIds = await this.notifications.userIdsWithRoles(org.id, PRIVILEGED_ROLES);
      const display = `${created.firstName} ${created.lastName}`.trim();
      await this.notifications.notifyMany(
        adminIds,
        'login_approval_request',
        'New login approval request',
        `New ${roleLabel} approval request from ${display} (${normalized}) via ${provider} — approve or reject in Team Management.`,
        '/employees',
        { userId: created.id, email: normalized, provider, requestedRole: roleLabel },
      );
      return { pendingApproval: true as const, email: normalized, name: display };
    }
    if (!user) throw new UnauthorizedException('Could not sign in');

    // Existing user + a selected role pill: approved users must match their
    // assigned DB role; pending users get their requested role recorded so the
    // Admin sees it when approving.
    if (requestedCode) {
      const approved = !!(user.approvedAt || user.hrApprovedAt || user.adminApprovedAt);
      const actual = this.loginRoleCode(user);
      const wantedCmp = requestedCode === 'SUPER_ADMIN' ? 'ADMIN' : requestedCode;
      const actualCmp = actual === 'SUPER_ADMIN' ? 'ADMIN' : actual;
      if (approved && actualCmp !== wantedCmp) {
        throw new ForbiddenException({
          code: 'ROLE_MISMATCH',
          message: `Your account is assigned as ${AuthService.OAUTH_ROLE_LABEL[actual] ?? actual}, not ${AuthService.OAUTH_ROLE_LABEL[requestedCode]}. Please select the correct role.`,
        });
      }
      if (!approved) await this.assignRoleCode(user.id, requestedCode);
    }

    return this.completeLogin(user);
  }

  private async completeLogin(user: any) {
    // Email verification is informational only — approval (HR + admin) is the real gate.
    // Self-heal: mark approved users as verified so records stay consistent.
    if (!user.emailVerified && (user.approvedAt || user.adminApprovedAt)) {
      await this.prisma.user.update({
        where: { id: user.id },
        data: { emailVerified: new Date(), emailVerifyToken: null, emailVerifyExpiresAt: null },
      });
    }
    if (user.rejectedAt) {
      throw new UnauthorizedException(
        user.rejectionReason ? `Your registration was rejected: ${user.rejectionReason}` : 'Your registration was rejected',
      );
    }
    if (!user.isActive) {
      throw new UnauthorizedException('User account is inactive');
    }
    if (!user.hrApprovedAt || !user.approvedAt) {
      throw new ForbiddenException({
        code: 'ACCOUNT_PENDING_APPROVAL',
        message: 'Your account is pending Admin approval. You will be able to log in once approved.',
      });
    }

    // Update last login
    await this.prisma.user.update({
      where: { id: user.id },
      data: { lastLoginAt: new Date() },
    });

    const roleNames = user.roles.map((ur) => ur.role.name);
    const primaryRole =
      roleNames.includes('Client')
        ? 'Client'
        : ['Super Admin', 'Admin', 'Project Manager', 'HR Manager', 'Strategist'].find((r) => roleNames.includes(r)) ??
      roleNames[0] ??
      'Employee';

    // Generate token
    const token = this.jwtService.sign({
      sub: user.id,
      email: user.email,
      organizationId: user.organizationId,
    });

    return {
      user: {
        id: user.id,
        email: user.email,
        firstName: user.firstName,
        lastName: user.lastName,
        avatar: user.avatar,
        organizationId: user.organizationId,
        departmentId: user.departmentId,
        roles: roleNames,
        primaryRole,
        projectAccessStatus: user.projectAccessStatus ?? null,
        clientId: user.clientProfile?.id ?? null,
      },
      token,
    };
  }

  async validateUser(userId: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      include: {
        organization: true,
        clientProfile: { select: { id: true } },
        roles: {
          include: {
            role: {
              include: {
                permissions: true,
              },
            },
          },
        },
      },
    });

    if (!user || !user.isActive) {
      return null;
    }

    return user;
  }
}
