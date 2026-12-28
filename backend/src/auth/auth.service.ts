import {
  ConflictException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { InjectRepository } from '@nestjs/typeorm';
import * as bcrypt from 'bcryptjs';
import * as crypto from 'crypto';
import { DataSource, IsNull, Repository } from 'typeorm';
import {
  AuthenticatedUser,
  JwtPayload,
} from '../common/interfaces/authenticated-user.interface';
import { parseDurationToMs } from '../common/utils/duration.util';
import { SafeUser, UsersService } from '../users/users.service';
import { LoginDto } from './dto/login.dto';
import { LogoutDto, RefreshTokenDto } from './dto/refresh-token.dto';
import { RegisterDto } from './dto/register.dto';
import { RefreshTokenEntity } from './entities/refresh-token.entity';

const BCRYPT_SALT_ROUNDS = 12;

export interface AuthTokenResponse {
  user: SafeUser;
  accessToken: string;
  refreshToken: string;
  expiresIn: string;
}

@Injectable()
export class AuthService {
  private readonly accessSecret: string;
  private readonly accessExpiresIn: string;
  private readonly refreshSecret: string;
  private readonly refreshExpiresIn: string;
  private readonly refreshExpiresMs: number;

  constructor(
    private readonly usersService: UsersService,
    private readonly jwtService: JwtService,
    private readonly configService: ConfigService,
    private readonly dataSource: DataSource,
    @InjectRepository(RefreshTokenEntity)
    private readonly refreshTokensRepository: Repository<RefreshTokenEntity>,
  ) {
    this.accessSecret = this.configService.getOrThrow<string>('jwt.accessSecret');
    this.accessExpiresIn = this.configService.get<string>('jwt.accessExpiresIn', '15m');
    this.refreshSecret = this.configService.getOrThrow<string>('jwt.refreshSecret');
    this.refreshExpiresIn = this.configService.get<string>('jwt.refreshExpiresIn', '7d');
    this.refreshExpiresMs = parseDurationToMs(this.refreshExpiresIn);
  }

  async register(dto: RegisterDto): Promise<AuthTokenResponse> {
    const normalizedEmail = dto.email.trim().toLowerCase();
    const existing = await this.usersService.findByEmail(normalizedEmail);
    if (existing) {
      throw new ConflictException('An account with this email already exists');
    }

    const passwordHash = await bcrypt.hash(dto.password, BCRYPT_SALT_ROUNDS);
    const user = await this.usersService.createUser({
      name: dto.name,
      email: normalizedEmail,
      passwordHash,
    });

    const tokens = await this.issueAndStoreTokenPair(user);
    return { user, ...tokens };
  }

  async login(dto: LoginDto): Promise<AuthTokenResponse> {
    const normalizedEmail = dto.email.trim().toLowerCase();
    const userWithPassword = await this.usersService.findByEmailWithPassword(normalizedEmail);

    if (!userWithPassword) {
      throw new UnauthorizedException('Invalid email or password');
    }

    const isMatch = await bcrypt.compare(dto.password, userWithPassword.password);
    if (!isMatch) {
      throw new UnauthorizedException('Invalid email or password');
    }

    const user = this.usersService.toSafeUser(userWithPassword);
    const tokens = await this.issueAndStoreTokenPair(user);
    return { user, ...tokens };
  }

  async refresh(dto: RefreshTokenDto): Promise<AuthTokenResponse> {
    let payload: JwtPayload;
    try {
      payload = await this.jwtService.verifyAsync<JwtPayload>(dto.refreshToken, {
        secret: this.refreshSecret,
      });
    } catch {
      throw new UnauthorizedException('Invalid or expired refresh token');
    }

    if (payload.type !== 'refresh' || !payload.sub) {
      throw new UnauthorizedException('Invalid refresh token type');
    }

    const tokenHash = this.hashToken(dto.refreshToken);
    const stored = await this.refreshTokensRepository.findOne({
      where: { tokenHash, userId: payload.sub },
    });

    if (!stored) {
      throw new UnauthorizedException('Refresh token not recognized');
    }

    // Reuse detection: if an already-revoked token is replayed, revoke all user sessions
    if (stored.revokedAt !== null) {
      await this.revokeAllUserTokens(payload.sub);
      throw new UnauthorizedException('Refresh token was already revoked; please log in again');
    }

    if (stored.expiresAt.getTime() <= Date.now()) {
      throw new UnauthorizedException('Refresh token has expired');
    }

    const userEntity = await this.usersService.findById(payload.sub);
    if (!userEntity) {
      throw new UnauthorizedException('User no longer exists');
    }

    const user = this.usersService.toSafeUser(userEntity);
    const { accessToken, refreshToken, expiresAt } = this.signTokenPair(user);

    // Rotate atomically inside a transaction
    await this.dataSource.transaction(async (manager) => {
      await manager.update(
        RefreshTokenEntity,
        { id: stored.id, revokedAt: IsNull() },
        { revokedAt: new Date() },
      );
      const nextToken = manager.create(RefreshTokenEntity, {
        userId: user.id,
        tokenHash: this.hashToken(refreshToken),
        expiresAt,
      });
      await manager.save(RefreshTokenEntity, nextToken);
    });

    return {
      user,
      accessToken,
      refreshToken,
      expiresIn: this.accessExpiresIn,
    };
  }

  async logout(userId: string, dto: LogoutDto): Promise<{ message: string }> {
    if (dto.refreshToken) {
      const tokenHash = this.hashToken(dto.refreshToken);
      await this.refreshTokensRepository.update(
        { userId, tokenHash, revokedAt: IsNull() },
        { revokedAt: new Date() },
      );
    } else {
      await this.revokeAllUserTokens(userId);
    }

    return { message: 'Logged out successfully' };
  }

  async getProfile(userId: string): Promise<SafeUser> {
    const user = await this.usersService.findById(userId);
    if (!user) {
      throw new UnauthorizedException('User not found');
    }
    return this.usersService.toSafeUser(user);
  }

  /**
   * Reusable helper for authenticating Socket.IO handshakes (used in Phase 6).
   */
  async verifyAccessToken(rawToken: string): Promise<AuthenticatedUser> {
    const token = rawToken.startsWith('Bearer ') ? rawToken.slice(7).trim() : rawToken.trim();
    if (!token) {
      throw new UnauthorizedException('Missing access token');
    }

    let payload: JwtPayload;
    try {
      payload = await this.jwtService.verifyAsync<JwtPayload>(token, {
        secret: this.accessSecret,
      });
    } catch {
      throw new UnauthorizedException('Invalid or expired access token');
    }

    if (payload.type !== 'access' || !payload.sub) {
      throw new UnauthorizedException('Invalid access token type');
    }

    const user = await this.usersService.findById(payload.sub);
    if (!user) {
      throw new UnauthorizedException('User no longer exists');
    }

    return {
      id: user.id,
      email: user.email,
      role: user.role,
    };
  }

  private signTokenPair(user: SafeUser): {
    accessToken: string;
    refreshToken: string;
    expiresAt: Date;
  } {
    const accessPayload: JwtPayload = {
      sub: user.id,
      email: user.email,
      role: user.role,
      type: 'access',
    };

    const refreshPayload: JwtPayload = {
      sub: user.id,
      email: user.email,
      role: user.role,
      type: 'refresh',
      jti: crypto.randomUUID(),
    };

    const accessToken = this.jwtService.sign(accessPayload, {
      secret: this.accessSecret,
      expiresIn: this.accessExpiresIn,
    });

    const refreshToken = this.jwtService.sign(refreshPayload, {
      secret: this.refreshSecret,
      expiresIn: this.refreshExpiresIn,
    });

    return {
      accessToken,
      refreshToken,
      expiresAt: new Date(Date.now() + this.refreshExpiresMs),
    };
  }

  private async issueAndStoreTokenPair(user: SafeUser): Promise<{
    accessToken: string;
    refreshToken: string;
    expiresIn: string;
  }> {
    const { accessToken, refreshToken, expiresAt } = this.signTokenPair(user);

    const record = this.refreshTokensRepository.create({
      userId: user.id,
      tokenHash: this.hashToken(refreshToken),
      expiresAt,
    });
    await this.refreshTokensRepository.save(record);

    return {
      accessToken,
      refreshToken,
      expiresIn: this.accessExpiresIn,
    };
  }

  private async revokeAllUserTokens(userId: string): Promise<void> {
    await this.refreshTokensRepository.update(
      { userId, revokedAt: IsNull() },
      { revokedAt: new Date() },
    );
  }

  /**
   * SHA-256 avoids bcrypt's 72-byte truncation limit on long signed JWT strings.
   */
  private hashToken(token: string): string {
    return crypto.createHash('sha256').update(token).digest('hex');
  }
}
