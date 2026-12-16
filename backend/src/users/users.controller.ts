import { Controller, Get, Post, Put, Body, Param, UseGuards, Request, UnauthorizedException, ForbiddenException, BadRequestException } from '@nestjs/common';
import { UsersService } from './users.service';
import { AuthGuard } from '@nestjs/passport';

@Controller('api/users')
export class UsersController {
    constructor(private usersService: UsersService) { }

    @UseGuards(AuthGuard('jwt'))
    @Get('profile')
    async getProfile(@Request() req) {
        const user = await this.usersService.findById(req.user.id);
        const { password_hash, ...result } = user;
        return result;
    }

    @UseGuards(AuthGuard('jwt'))
    @Put('profile')
    async updateProfile(@Request() req, @Body() body: any) {
        // Prevent updating sensitive fields via this endpoint
        const { role, status, platforms, accounts, is_delivery_person, store_id, ...safeUpdate } = body;
        return this.usersService.update(req.user.id, safeUpdate);
    }

    @UseGuards(AuthGuard('jwt'))
    @Get('check-active-status')
    async checkActiveStatus(@Request() req) {
        const user = await this.usersService.findById(req.user.id);
        const isSuperadmin = user.role?.toLowerCase() === 'superadmin';
        const storeActive = isSuperadmin || !user.store_id || user.store_status === 'active';

        return {
            isActive: user.status === 'active' && storeActive,
            status: user.status,
            storeStatus: user.store_status || null,
        };
    }

    // Store Admin endpoints (Staff Management) — strictly isolated to the admin's own store; blocked for superadmin

    @UseGuards(AuthGuard('jwt'))
    @Get('staff')
    async getStaff(@Request() req) {
        const role = req.user.role?.toLowerCase();
        if (role === 'superadmin') throw new ForbiddenException('Superadmin cannot access vendor staff management');
        if (role !== 'admin') throw new UnauthorizedException('Admin access required');
        return this.usersService.findAll(req.user.store_id);
    }

    @UseGuards(AuthGuard('jwt'))
    @Post('staff')
    async createStaff(@Request() req, @Body() body: any) {
        const role = req.user.role?.toLowerCase();
        if (role === 'superadmin') throw new ForbiddenException('Superadmin cannot create vendor staff');
        if (role !== 'admin') throw new UnauthorizedException('Admin access required');
        if (!req.user.store_id) throw new BadRequestException('Admin is not assigned to a store');

        if (!body.email || !body.password || !body.fullName) {
            throw new BadRequestException('Full Name, Email, and Password are required');
        }
        const targetRole = (body.role || 'user').toLowerCase();
        if (targetRole === 'superadmin') {
            throw new ForbiddenException('Cannot assign superadmin role');
        }

        const existing = await this.usersService.findByEmail(body.email.trim().toLowerCase());
        if (existing) {
            throw new BadRequestException('Email already exists');
        }

        const created = await this.usersService.create({
            email: body.email.trim().toLowerCase(),
            password: body.password,
            fullName: body.fullName.trim(),
            phone: body.phone?.trim() || '',
            role: targetRole,
            status: body.status || 'active',
            platforms: Array.isArray(body.platforms) ? body.platforms : [],
            accounts: Array.isArray(body.accounts) ? body.accounts : [],
            is_delivery_person: Boolean(body.is_delivery_person),
            store_id: req.user.store_id,
            created_by: req.user.id,
        });

        const { password_hash, ...safeUser } = created;
        return safeUser;
    }

    @UseGuards(AuthGuard('jwt'))
    @Put('staff/:id')
    async updateStaff(@Request() req, @Param('id') paramId: string, @Body() body: any) {
        const role = req.user.role?.toLowerCase();
        if (role === 'superadmin') throw new ForbiddenException('Superadmin cannot manage vendor staff');
        if (role !== 'admin') throw new UnauthorizedException('Admin access required');

        const targetId = paramId || body.id;
        const targetUser = await this.usersService.findById(targetId);

        if (!targetUser || targetUser.store_id !== req.user.store_id) {
            throw new ForbiddenException('You can only manage staff belonging to your own store');
        }
        if (body.role?.toLowerCase() === 'superadmin') {
            throw new ForbiddenException('Cannot assign superadmin role');
        }

        // Allowed fields for admin update
        const { role: nextRole, status, platforms, accounts, is_delivery_person } = body;
        return this.usersService.update(targetId, { role: nextRole, status, platforms, accounts, is_delivery_person });
    }
}
