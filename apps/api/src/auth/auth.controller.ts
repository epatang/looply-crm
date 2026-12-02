import { Controller, Post, Body, HttpCode, HttpStatus, Get, Query, UseGuards, Request, UploadedFile, UseInterceptors, BadRequestException, Res } from '@nestjs/common';
import { Response } from 'express';
import { FileInterceptor } from '@nestjs/platform-express';
import { diskStorage } from 'multer';
import { extname, join } from 'path';
import { mkdirSync } from 'fs';
import { randomUUID } from 'crypto';
import { AuthService } from './auth.service';
import { LoginDto } from './dto/login.dto';
import { RegisterDto } from './dto/register.dto';
import { SignupDto } from './dto/signup.dto';
import { JwtAuthGuard } from './guards/jwt-auth.guard';
import { IsEmail, IsString, MinLength } from 'class-validator';

class VerifyEmailDto {
  @IsEmail()
  email: string;

  @IsString()
  token: string;
}

/** True when the thrown Nest exception is the ACCOUNT_PENDING_APPROVAL gate. */
function isPendingApproval(err: any): boolean {
  const body = typeof err?.getResponse === 'function' ? err.getResponse() : err?.response;
  return body?.code === 'ACCOUNT_PENDING_APPROVAL';
}

/** Resolve the Zoho accounts base URL — honors the data-center hint Zoho may
 *  pass back on the callback, then ZOHO_ACCOUNTS_URL, defaulting to .in. */
function zohoAccountsBase(hint?: string): string {
  const fallback = (process.env.ZOHO_ACCOUNTS_URL || 'https://accounts.zoho.in').trim().replace(/\/+$/, '');
  const candidate = (hint || '').trim();
  if (/^https:\/\/accounts\.zoho\.[a-z.]+$/i.test(candidate)) return candidate;
  return fallback;
}

/** Trimmed env read — stray whitespace/newlines in .env files cause
 *  invalid_client errors at the OAuth providers. */
function envTrim(key: string, fallback = ''): string {
  return (process.env[key] ?? fallback).trim();
}

/** Map an accounts.zoho.* host to the matching mail.zoho.* API host. */
function zohoMailBase(accountsBase: string): string {
  const m = accountsBase.match(/^https:\/\/accounts\.zoho\.([a-z.]+)$/i);
  return m ? `https://mail.zoho.${m[1]}` : 'https://mail.zoho.in';
}

class FirebaseLoginDto {
  @IsString()
  firebaseIdToken: string;
}

class ForgotPasswordDto {
  @IsEmail()
  email: string;
}

class ResetPasswordDto {
  @IsString()
  token: string;

  @IsString()
  @MinLength(8)
  newPassword: string;
}

@Controller('auth')
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  @Post('register')
  async register(@Body() registerDto: RegisterDto) {
    return this.authService.register(registerDto);
  }

  @Post('signup')
  @UseInterceptors(
    FileInterceptor('photo', {
      storage: diskStorage({
        destination: (req, file, cb) => {
          const dir = join(process.cwd(), 'uploads', 'avatars');
          mkdirSync(dir, { recursive: true });
          cb(null, dir);
        },
        filename: (req, file, cb) => {
          const safe = file.originalname.replace(/[^a-zA-Z0-9._-]/g, '_').slice(-60);
          cb(null, `${Date.now()}-${randomUUID().slice(0, 8)}-${safe}`);
        },
      }),
      limits: { fileSize: 5 * 1024 * 1024 },
      fileFilter: (req, file, cb) =>
        cb(/^image\//.test(file.mimetype) ? null : new BadRequestException('Only image files are allowed'), /^image\//.test(file.mimetype)),
    }),
  )
  async signup(@Body() dto: SignupDto, @UploadedFile() photo?: any) {
    return this.authService.signup(dto, photo ? `/uploads/avatars/${photo.filename}` : undefined);
  }

  @Post('verify-email')
  async verifyEmail(@Body() dto: VerifyEmailDto) {
    return this.authService.verifyEmail(dto.email, dto.token);
  }

  @Post('send-otp')
  @HttpCode(HttpStatus.OK)
  sendOtp(@Body() body: { email: string }) {
    return this.authService.sendOtp(body.email);
  }

  @Post('verify-otp')
  @HttpCode(HttpStatus.OK)
  verifyOtp(@Body() body: { email: string; code: string }) {
    return this.authService.verifyOtp(body.email, body.code);
  }

  @Post('email-link-init')
  @HttpCode(HttpStatus.OK)
  emailLinkInit(@Body() body: { email: string; clientToken: string }) {
    return this.authService.emailLinkInit(body.email, body.clientToken);
  }

  @Get('email-link-status')
  emailLinkStatus(@Query() q: any) {
    return this.authService.emailLinkStatus(q.email, q.clientToken);
  }

  @Post('email-link-verified')
  @HttpCode(HttpStatus.OK)
  emailLinkVerified(@Body() body: { firebaseIdToken: string }) {
    return this.authService.emailLinkVerified(body.firebaseIdToken);
  }

  @Post('email-link-claim')
  @HttpCode(HttpStatus.OK)
  emailLinkClaim(@Body() body: { email: string; clientToken: string }) {
    return this.authService.emailLinkClaim(body.email, body.clientToken);
  }

  @Post('verify-fallback')
  @HttpCode(HttpStatus.OK)
  verifyFallback(@Body() body: { email: string; token: string }) {
    return this.authService.verifyFallbackToken(body.email, body.token);
  }

  @Post('resend-verification')
  @HttpCode(HttpStatus.OK)
  resendVerification(@Body() body: { email: string }) {
    return this.authService.resendVerification(body.email);
  }

  @Post('forgot-password')
  @HttpCode(HttpStatus.OK)
  async forgotPassword(@Body() dto: ForgotPasswordDto) {
    return this.authService.forgotPassword(dto.email);
  }

  @Post('reset-password')
  @HttpCode(HttpStatus.OK)
  async resetPassword(@Body() dto: ResetPasswordDto) {
    return this.authService.resetPassword(dto.token, dto.newPassword);
  }

  @Get('registered-accounts')
  registeredAccounts() {
    return this.authService.registeredAccounts();
  }

  /** Step 1 of direct Google OAuth: 302 redirect to Google's authorize endpoint. */
  @Get('google')
  googleLogin(@Query('role') role: string | undefined, @Res() res: Response) {
    const params = new URLSearchParams({
      client_id: envTrim('GOOGLE_CLIENT_ID'),
      redirect_uri: envTrim('GOOGLE_REDIRECT_URI', 'https://looply.epatang.com/api/v1/auth/google/callback'),
      response_type: 'code',
      scope: 'openid email profile',
      access_type: 'online',
      prompt: 'select_account',
    });
    const roleCode = (role ?? '').trim().toUpperCase();
    if (/^[A-Z_]{2,20}$/.test(roleCode)) params.set('state', roleCode);
    res.redirect(`https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`);
  }

  /** Step 2: exchange code → fetch Google profile → Looply JWT → frontend. */
  @Get('google/callback')
  async googleCallback(
    @Query('code') code: string,
    @Query('error') oauthError: string,
    @Query('state') state: string,
    @Res() res: Response,
  ) {
    const webUrl = (process.env.APP_URL || process.env.WEB_URL || 'http://localhost:3000').trim().replace(/\/+$/, '');
    const fail = (msg: string) => res.redirect(`${webUrl}/login?oauth_error=${encodeURIComponent(msg)}&oauth_provider=google`);
    const pending = (email: string) =>
      res.redirect(`${webUrl}/login?approval_pending=1&email=${encodeURIComponent(email)}&oauth_provider=google`);
    if (oauthError) return fail(oauthError);
    if (!code) return fail('missing_authorization_code');
    try {
      const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          code,
          client_id: envTrim('GOOGLE_CLIENT_ID'),
          client_secret: envTrim('GOOGLE_CLIENT_SECRET'),
          redirect_uri: envTrim('GOOGLE_REDIRECT_URI', 'https://looply.epatang.com/api/v1/auth/google/callback'),
          grant_type: 'authorization_code',
        }),
      });
      const tokenData: any = await tokenRes.json().catch(() => ({}));
      if (!tokenRes.ok || !tokenData?.access_token) {
        return fail(tokenData?.error ?? 'token_exchange_failed');
      }
      const infoRes = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
        headers: { Authorization: `Bearer ${tokenData.access_token}` },
      });
      const info: any = await infoRes.json().catch(() => ({}));
      const email = String(info?.email ?? '').toLowerCase();
      if (!email) return fail('google_profile_missing_email');
      try {
        const roleHint = /^[A-Z_]{2,20}$/.test((state ?? '').trim().toUpperCase()) ? state!.trim().toUpperCase() : undefined;
        const result = await this.authService.loginWithGoogle(email, info?.name, roleHint);
        if ((result as any)?.pendingApproval) return pending(email);
        return res.redirect(`${webUrl}/login?oauth_token=${encodeURIComponent((result as any).token)}`);
      } catch (err: any) {
        if (isPendingApproval(err)) return pending(email);
        const body = err?.getResponse?.();
        if (body?.code === 'ROLE_MISMATCH') return fail(body.message);
        throw err;
      }
    } catch {
      return fail('google_signin_failed');
    }
  }

  /** Step 1 of direct Zoho OAuth: 302 redirect to Zoho's authorize endpoint. */
  @Get('zoho')
  zohoLogin(@Query('role') role: string | undefined, @Res() res: Response) {
    const accounts = zohoAccountsBase();
    const params = new URLSearchParams({
      scope: 'openid,profile,email,AaaServer.profile.READ,ZohoMail.accounts.READ',
      client_id: envTrim('ZOHO_CLIENT_ID'),
      response_type: 'code',
      redirect_uri: envTrim('ZOHO_REDIRECT_URI'),
      access_type: 'online',
    });
    const roleCode = (role ?? '').trim().toUpperCase();
    if (/^[A-Z_]{2,20}$/.test(roleCode)) params.set('state', roleCode);
    res.redirect(`${accounts}/oauth/v2/auth?${params.toString()}`);
  }

  /** Step 2: exchange code → fetch Zoho profile → Looply JWT → frontend. */
  @Get('zoho/callback')
  async zohoCallback(
    @Query('code') code: string,
    @Query('error') oauthError: string,
    @Query('location') location: string,
    @Query('accounts-server') accountsServer: string,
    @Query('state') state: string,
    @Res() res: Response,
  ) {
    const webUrl = (process.env.APP_URL || process.env.WEB_URL || 'http://localhost:3000').trim().replace(/\/+$/, '');
    const fail = (msg: string) => res.redirect(`${webUrl}/login?oauth_error=${encodeURIComponent(msg)}&oauth_provider=zoho`);
    const pending = (email: string) =>
      res.redirect(`${webUrl}/login?approval_pending=1&email=${encodeURIComponent(email)}&oauth_provider=zoho`);
    if (oauthError) return fail(oauthError);
    if (!code) return fail('missing_authorization_code');
    try {
      // Zoho may tell us which data center handled the login via callback params
      const accounts = zohoAccountsBase(location || accountsServer);
      const tokenRes = await fetch(`${accounts}/oauth/v2/token`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          code,
          client_id: envTrim('ZOHO_CLIENT_ID'),
          client_secret: envTrim('ZOHO_CLIENT_SECRET'),
          redirect_uri: envTrim('ZOHO_REDIRECT_URI'),
          grant_type: 'authorization_code',
        }),
      });
      const tokenData: any = await tokenRes.json().catch(() => ({}));
      if (!tokenRes.ok || !tokenData?.access_token) {
        return fail(tokenData?.error ?? 'token_exchange_failed');
      }
      const infoRes = await fetch(`${accounts}/oauth/user/info?access_token=${encodeURIComponent(tokenData.access_token)}`);
      const info: any = await infoRes.json().catch(() => ({}));
      const profile = info?.Email || info?.email ? info : (info?.profile ?? info?.data ?? info);

      // Email extraction fallback chain:
      // 1) userinfo profile fields (any casing / alternate names)
      let email = String(
        profile?.email ?? profile?.Email ?? profile?.primary_email ?? profile?.email_id ?? '',
      ).toLowerCase();
      // 2) id_token JWT payload (returned when openid scope is granted)
      if (!email && tokenData?.id_token) {
        try {
          const payload = JSON.parse(Buffer.from(String(tokenData.id_token).split('.')[1], 'base64url').toString());
          email = String(payload?.email ?? payload?.Email ?? '').toLowerCase();
        } catch { /* malformed id_token */ }
      }
      // 3) Zoho Mail accounts API on the matching data center
      if (!email && tokenData?.access_token) {
        try {
          const mailBase = zohoMailBase(accounts);
          const mailRes = await fetch(`${mailBase}/api/accounts`, {
            headers: { Authorization: `Zoho-oauthtoken ${tokenData.access_token}` },
          });
          const mailData: any = await mailRes.json().catch(() => ({}));
          const acct = mailData?.data?.[0];
          email = String(
            acct?.primaryEmailAddress ?? acct?.mailboxAddress ?? acct?.incomingUserName ?? '',
          ).toLowerCase();
        } catch { /* mail API unavailable for this account */ }
      }
      if (!email) {
        console.warn('[zoho-oauth] missing email — profile keys:', Object.keys(profile ?? {}).join(','));
        return fail('zoho_profile_missing_email');
      }
      const displayName =
        profile?.Display_Name ??
        [profile?.First_Name, profile?.Last_Name].filter(Boolean).join(' ').trim() ??
        profile?.name ??
        email.split('@')[0];
      try {
        const roleHint = /^[A-Z_]{2,20}$/.test((state ?? '').trim().toUpperCase()) ? state!.trim().toUpperCase() : undefined;
        const result = await this.authService.loginWithZoho(email, displayName || undefined, roleHint);
        if ((result as any)?.pendingApproval) return pending(email);
        return res.redirect(`${webUrl}/login?oauth_token=${encodeURIComponent((result as any).token)}`);
      } catch (err: any) {
        if (isPendingApproval(err)) return pending(email);
        const body = err?.getResponse?.();
        if (body?.code === 'ROLE_MISMATCH') return fail(body.message);
        throw err;
      }
    } catch {
      return fail('zoho_signin_failed');
    }
  }

  @Post('login')
  @HttpCode(HttpStatus.OK)
  async login(@Body() loginDto: LoginDto) {
    return this.authService.login(loginDto);
  }

  @Post('firebase-login')
  @HttpCode(HttpStatus.OK)
  async firebaseLogin(@Body() dto: FirebaseLoginDto) {
    return this.authService.loginWithFirebase(dto.firebaseIdToken);
  }

  @Get('validate')
  @UseGuards(JwtAuthGuard)
  async validate(@Request() req: any) {
    return { valid: true, user: req.user };
  }
}
