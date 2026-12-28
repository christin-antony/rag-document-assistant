import { IsOptional, IsString, MinLength } from 'class-validator';

export class RefreshTokenDto {
  @IsString()
  @MinLength(10)
  refreshToken: string;
}

export class LogoutDto {
  @IsOptional()
  @IsString()
  @MinLength(10)
  refreshToken?: string;
}
