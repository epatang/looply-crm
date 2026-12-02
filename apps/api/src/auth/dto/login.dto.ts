import { IsEmail, IsOptional, IsString, MinLength } from 'class-validator';

export class LoginDto {
  @IsEmail()
  email: string;

  @IsString()
  @MinLength(6)
  password: string;

  /** Optional workspace role selected on the login screen — validated
   *  against the user's assigned database role. */
  @IsOptional()
  @IsString()
  role?: string;
}
