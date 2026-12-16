import { Controller, Get, Patch, Param, Body, UseGuards, Request, ForbiddenException } from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { SuperadminService } from './superadmin.service';

@UseGuards(AuthGuard('jwt'))
@Controller('api/superadmin')
export class SuperadminController {
    constructor(private readonly superadminService: SuperadminService) { }

    private assertSuperadmin(req: any) {
        if (req.user?.role?.toLowerCase() !== 'superadmin') {
            throw new ForbiddenException('Superadmin access required');
        }
    }

    @Get('vendors')
    async listVendors(@Request() req) {
        this.assertSuperadmin(req);
        return this.superadminService.listVendors();
    }

    @Patch('vendors/:storeId/approve')
    async approveVendor(@Request() req, @Param('storeId') storeId: string) {
        this.assertSuperadmin(req);
        return this.superadminService.approveVendor(storeId);
    }

    @Patch('vendors/:storeId/reject')
    async rejectVendor(@Request() req, @Param('storeId') storeId: string) {
        this.assertSuperadmin(req);
        return this.superadminService.rejectVendor(storeId);
    }

    @Patch('vendors/:storeId/status')
    async updateVendorStatus(
        @Request() req,
        @Param('storeId') storeId: string,
        @Body() body: { status: 'active' | 'suspended' },
    ) {
        this.assertSuperadmin(req);
        return this.superadminService.updateVendorStatus(storeId, body.status);
    }
}
