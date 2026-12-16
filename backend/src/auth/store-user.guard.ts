import { Injectable, CanActivate, ExecutionContext, ForbiddenException } from '@nestjs/common';

/**
 * Prevents Superadmin accounts from accessing vendor-private store data
 * (messages, comments, marketplace, managepost, orders, finance, staff, settings).
 * Superadmin is strictly limited to platform vendor/admin status control.
 */
@Injectable()
export class StoreUserGuard implements CanActivate {
    canActivate(context: ExecutionContext): boolean {
        const req = context.switchToHttp().getRequest();
        const user = req.user;

        if (!user) {
            return true; // Let AuthGuard('jwt') handle unauthenticated requests
        }

        if (user.role?.toLowerCase() === 'superadmin') {
            throw new ForbiddenException('Superadmin cannot access vendor store data');
        }

        return true;
    }
}
