import { ExtractJwt, Strategy } from 'passport-jwt';
import { PassportStrategy } from '@nestjs/passport';
import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { supabaseService } from '../supabase/supabase.service';

@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy) {
    // Lightweight cache so legacy JWTs issued before store_id was added resolve their store_id without hitting DB on every request
    private userStoreCache = new Map<string, { store_id: string | null; store_code: string | null; store_name: string | null; at: number }>();

    constructor(configService: ConfigService) {
        super({
            jwtFromRequest: ExtractJwt.fromAuthHeaderAsBearerToken(),
            ignoreExpiration: false,
            secretOrKey: configService.get<string>('JWT_SECRET') || 'fallback_secret',
        });
    }

    async validate(payload: any) {
        let store_id: string | null = payload.store_id || null;
        let store_code: string | null = payload.store_code || null;
        let store_name: string | null = payload.store_name || null;

        // If this is an older browser session token that predates store_id, resolve the user's current store_id once
        if (!store_id && payload.sub && String(payload.role || '').toLowerCase() !== 'superadmin') {
            const cached = this.userStoreCache.get(payload.sub);
            if (cached && Date.now() - cached.at < 5 * 60 * 1000) {
                store_id = cached.store_id;
                store_code = cached.store_code;
                store_name = cached.store_name;
            } else {
                try {
                    const client = supabaseService.getClient();
                    const { data: userRow } = await client
                        .from('users')
                        .select('store_id')
                        .eq('id', payload.sub)
                        .maybeSingle();

                    if (userRow?.store_id) {
                        store_id = userRow.store_id;
                        const { data: storeRow } = await client
                            .from('stores')
                            .select('store_code, name')
                            .eq('id', store_id)
                            .maybeSingle();
                        store_code = storeRow?.store_code || null;
                        store_name = storeRow?.name || null;
                    }
                    this.userStoreCache.set(payload.sub, { store_id, store_code, store_name, at: Date.now() });
                } catch {
                    // Gracefully ignore if stores table / store_id column is not yet present
                }
            }
        }

        return {
            id: payload.sub,
            email: payload.email,
            role: payload.role,
            store_id,
            store_code,
            store_name,
            platforms: payload.platforms,
            accounts: payload.accounts
        };
    }
}
