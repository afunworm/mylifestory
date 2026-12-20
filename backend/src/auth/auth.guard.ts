import { CanActivate, ExecutionContext, ForbiddenException, Injectable, SetMetadata, UnauthorizedException, createParamDecorator } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { AuthService, Role, User } from './auth.service';

const PUBLIC = 'public';
const ROLES = 'roles';
/** Anyone may call the route, signed in or not. */
export const Public = () => SetMetadata(PUBLIC, true);
/** Only these site roles (sessions only). */
export const Roles = (...roles: Role[]) => SetMetadata(ROLES, roles);
export const CurrentUser = createParamDecorator((_: unknown, ctx: ExecutionContext): User => ctx.switchToHttp().getRequest().user);

export const bearer = (req: any): string | undefined => {
  const h: string = req.headers.authorization || '';
  return h.startsWith('Bearer ') ? h.slice(7).trim() : undefined;
};

/** Global: every route needs a signed-in user unless it is @Public(). @Roles(...) narrows it. */
@Injectable()
export class AuthGuard implements CanActivate {
  constructor(private readonly auth: AuthService, private readonly reflector: Reflector) {}

  canActivate(ctx: ExecutionContext): boolean {
    const req = ctx.switchToHttp().getRequest();
    const meta = <T>(k: string) => this.reflector.getAllAndOverride<T | undefined>(k, [ctx.getHandler(), ctx.getClass()]);
    const token = bearer(req);
    const user = token ? this.auth.verify(token) : null;
    if (user) req.user = user;
    if (meta<boolean>(PUBLIC)) return true;
    if (!user) throw new UnauthorizedException(token ? 'Your session ended; sign in again' : 'Sign in first');
    const roles = meta<Role[]>(ROLES);
    if (roles && !roles.includes(user.role)) throw new ForbiddenException(roles.length > 1 ? 'Your account can only read' : 'Only an admin can do that');
    return true;
  }
}
