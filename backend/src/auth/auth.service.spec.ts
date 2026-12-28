import { ConflictException, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcryptjs';
import { DataSource, Repository } from 'typeorm';
import { UserRole } from '../common/enums/user-role.enum';
import { UsersService } from '../users/users.service';
import { AuthService } from './auth.service';
import { RefreshTokenEntity } from './entities/refresh-token.entity';

describe('AuthService', () => {
  let service: AuthService;
  let usersService: jest.Mocked<UsersService>;
  let jwtService: JwtService;
  let refreshRepo: jest.Mocked<Repository<RefreshTokenEntity>>;
  let dataSource: jest.Mocked<DataSource>;

  const fakeUser = {
    id: '11111111-1111-4111-8111-111111111111',
    name: 'Test User',
    email: 'test@example.com',
    role: UserRole.USER,
    createdAt: new Date(),
    updatedAt: new Date(),
  };

  beforeEach(() => {
    jwtService = new JwtService({});
    const configService = {
      getOrThrow: (key: string) =>
        key === 'jwt.accessSecret' ? 'access-secret-test-key' : 'refresh-secret-test-key',
      get: (key: string, fallback: string) =>
        key === 'jwt.accessExpiresIn' ? '15m' : key === 'jwt.refreshExpiresIn' ? '7d' : fallback,
    } as unknown as ConfigService;

    usersService = {
      findByEmail: jest.fn(),
      findByEmailWithPassword: jest.fn(),
      findById: jest.fn(),
      createUser: jest.fn(),
      toSafeUser: jest.fn((u) => ({
        id: u.id,
        name: u.name,
        email: u.email,
        role: u.role,
        createdAt: u.createdAt,
        updatedAt: u.updatedAt,
      })),
    } as unknown as jest.Mocked<UsersService>;

    refreshRepo = {
      create: jest.fn((v) => v),
      save: jest.fn(async (v) => v),
      findOne: jest.fn(),
      update: jest.fn(async () => ({ affected: 1 })),
    } as unknown as jest.Mocked<Repository<RefreshTokenEntity>>;

    dataSource = {
      transaction: jest.fn(async (cb: (m: unknown) => Promise<unknown>) =>
        cb({
          update: jest.fn(async () => ({ affected: 1 })),
          create: jest.fn((_e, v) => v),
          save: jest.fn(async (_e, v) => v),
        }),
      ),
    } as unknown as jest.Mocked<DataSource>;

    service = new AuthService(
      usersService,
      jwtService,
      configService,
      dataSource,
      refreshRepo,
    );
  });

  it('rejects duplicate email registration with 409 Conflict', async () => {
    usersService.findByEmail.mockResolvedValue(fakeUser as never);
    await expect(
      service.register({ name: 'Dup', email: 'test@example.com', password: 'StrongPassword1!' }),
    ).rejects.toThrow(ConflictException);
  });

  it('rejects login with wrong password using generic 401', async () => {
    const hash = await bcrypt.hash('CorrectPassword1!', 4);
    usersService.findByEmailWithPassword.mockResolvedValue({
      ...fakeUser,
      password: hash,
    } as never);

    await expect(
      service.login({ email: 'test@example.com', password: 'WrongPassword!' }),
    ).rejects.toThrow(UnauthorizedException);
  });

  it('revokes all user sessions when a revoked refresh token is replayed', async () => {
    const signedRefresh = jwtService.sign(
      { sub: fakeUser.id, email: fakeUser.email, role: fakeUser.role, type: 'refresh', jti: '1' },
      { secret: 'refresh-secret-test-key', expiresIn: '7d' },
    );

    refreshRepo.findOne.mockResolvedValue({
      id: 'tok-1',
      userId: fakeUser.id,
      tokenHash: 'hash',
      expiresAt: new Date(Date.now() + 100000),
      revokedAt: new Date(), // already revoked!
    } as never);

    await expect(service.refresh({ refreshToken: signedRefresh })).rejects.toThrow(
      /already revoked/i,
    );
    expect(refreshRepo.update).toHaveBeenCalled();
  });

  it('verifyAccessToken rejects refresh tokens for WebSocket handshakes', async () => {
    const signedRefresh = jwtService.sign(
      { sub: fakeUser.id, email: fakeUser.email, role: fakeUser.role, type: 'refresh' },
      { secret: 'access-secret-test-key', expiresIn: '15m' },
    );

    await expect(service.verifyAccessToken(signedRefresh)).rejects.toThrow(
      UnauthorizedException,
    );
  });
});
