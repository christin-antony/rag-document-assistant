import { UserRole } from '../enums/user-role.enum';

/**
 * Shape attached to request.user (HTTP) and socket.data.user (WebSocket)
 * strictly derived from a verified JWT access token.
 */
export interface AuthenticatedUser {
  id: string;
  email: string;
  role: UserRole;
}

export interface JwtPayload {
  sub: string;
  email: string;
  role: UserRole;
  type: 'access' | 'refresh';
  jti?: string;
}
