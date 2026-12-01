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
  googleLogin(@Res() res: Response) {
    const params = new URLSearchParams({
      client_id: process.env.GOOGLE_CLIENT_ID ?? '',
      redirect_uri: process.env.GOOGLE_REDIRECT_URI ?? 'https://looply.epatang.com/api/v1/auth/google/callback',
      response_type: 'code',
      scope: 'openid email profile',
      access_type: 'online',
      prompt: 'select_account',
    });
    res.redirect(`https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`);
  }

  /** Step 2: exchange code → fetch Google profile → Looply JWT → frontend. */
  @Get('google/callback')
  async googleCallback(
    @Query('code') code: string,
    @Query('error') oauthError: string,
    @Res() res: Response,
  ) {
    const webUrl = (process.env.APP_URL || process.env.WEB_URL || 'http://localhost:3000').replace(/\/+$/, '');
    const fail = (msg: string) => res.redirect(`${webUrl}/login?oauth_error=${encodeURIComponent(msg)}`);
    const pending = (email: string) =>
      res.redirect(`${webUrl}/login?approval_pending=1&email=${encodeURIComponent(email)}`);
    if (oauthError) return fail(oauthError);
    if (!code) return fail('missing_authorization_code');
    try {
      const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          code,
          client_id: process.env.GOOGLE_CLIENT_ID ?? '',
          client_secret: process.env.GOOGLE_CLIENT_SECRET ?? '',
          redirect_uri: process.env.GOOGLE_REDIRECT_URI ?? 'https://looply.epatang.com/api/v1/auth/google/callback',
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
        const result = await this.authService.loginWithGoogle(email, info?.name);
        if ((result as any)?.pendingApproval) return pending(email);
        return res.redirect(`${webUrl}/login?oauth_token=${encodeURIComponent((result as any).token)}`);
      } catch (err: any) {
        if (isPendingApproval(err)) return pending(email);
        throw err;
      }
    } catch {
      return fail('google_signin_failed');
    }
  }

  /** Step 1 of direct Zoho OAuth: 302 redirect to Zoho's authorize endpoint. */
  @Get('zoho')
  zohoLogin(@Res() res: Response) {
    const accounts = process.env.ZOHO_ACCOUNTS_URL || 'https://accounts.zoho.in';
    const params = new URLSearchParams({
      scope: 'AaaServer.profile.READ',
      client_id: process.env.ZOHO_CLIENT_ID ?? '',
      response_type: 'code',
      redirect_uri: process.env.ZOHO_REDIRECT_URI ?? '',
      access_type: 'online',
    });
    res.redirect(`${accounts}/oauth/v2/auth?${params.toString()}`);
  }

  /** Step 2: exchange code → fetch Zoho profile → Looply JWT → frontend. */
  @Get('zoho/callback')
  async zohoCallback(
    @Query('code') code: string,
    @Query('error') oauthError: string,
    @Res() res: Response,
  ) {
    const webUrl = (process.env.APP_URL || process.env.WEB_URL || 'http://localhost:3000').replace(/\/+$/, '');
    const fail = (msg: string) => res.redirect(`${webUrl}/login?oauth_error=${encodeURIComponent(msg)}`);
    const pending = (email: string) =>
      res.redirect(`${webUrl}/login?approval_pending=1&email=${encodeURIComponent(email)}`);
    if (oauthError) return fail(oauthError);
    if (!code) return fail('missing_authorization_code');
    try {
      const accounts = process.env.ZOHO_ACCOUNTS_URL || 'https://accounts.zoho.in';
      const tokenRes = await fetch(`${accounts}/oauth/v2/token`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          code,
          client_id: process.env.ZOHO_CLIENT_ID ?? '',
          client_secret: process.env.ZOHO_CLIENT_SECRET ?? '',
          redirect_uri: process.env.ZOHO_REDIRECT_URI ?? '',
          grant_type: 'authorization_code',
        }),
      });
      const tokenData: any = await tokenRes.json().catch(() => ({}));
      if (!tokenRes.ok || !tokenData?.access_token) {
        return fail(tokenData?.error ?? 'token_exchange_failed');
      }
      const infoRes = await fetch(`${accounts}/oauth/user/info?access_token=${encodeURIComponent(tokenData.access_token)}`);
      const info: any = await infoRes.json().catch(() => ({}));
      const email = String(info?.Email ?? info?.email ?? '').toLowerCase();
      if (!email) return fail('zoho_profile_missing_email');
      try {
        const result = await this.authService.loginWithZoho(email, info?.Display_Name ?? info?.display_name);
        if ((result as any)?.pendingApproval) return pending(email);
        return res.redirect(`${webUrl}/login?oauth_token=${encodeURIComponent((result as any).token)}`);
      } catch (err: any) {
        if (isPendingApproval(err)) return pending(email);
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
