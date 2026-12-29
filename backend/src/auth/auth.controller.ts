import { Controller, Request, Post, UseGuards, Body, BadRequestException, UnauthorizedException, Get } from '@nestjs/common';
import { AuthService } from './auth.service';
import { AuthGuard } from '@nestjs/passport'; // We can use 'local' or manual

@Controller('api/auth')
export class AuthController {
    constructor(private authService: AuthService) { }

    @UseGuards(AuthGuard('jwt'))
    @Get('me')
    async me(@Request() req) {
        return {
            authenticated: true,
            user: req.user,
        };
    }

    @Post('login')
    async login(@Body() body) {
        const user = await this.authService.validateUser(body.email, body.password);
        if (!user) {
            throw new UnauthorizedException('Invalid credentials');
        }
        return this.authService.login(user);
    }

    @Post('signup')
    async signup(@Body() body) {
        if (!body.storeName || !body.storeName.trim()) {
            throw new BadRequestException('Store Name is required');
        }
        if (!body.email || !body.password || !body.fullName) {
            throw new BadRequestException('Full Name, Email, and Password are required');
        }

        try {
            const { user, store } = await this.authService.register(body);
            return {
                success: true,
                message: `Store "${store.name}" registered successfully! Your Store ID is ${store.store_code}. Please wait for Superadmin approval.`,
                store: {
                    id: store.id,
                    store_code: store.store_code,
                    name: store.name,
                    status: store.status,
                },
                user: { email: user.email, status: user.status, role: user.role }
            };
        } catch (error) {
            if (error.code === '23505') { // Unique violation
                throw new BadRequestException('Email already exists');
            }
            throw new BadRequestException(error.message || 'Registration failed');
        }
    }
}
