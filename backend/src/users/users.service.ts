import { Injectable } from '@nestjs/common';
import { supabaseService } from '../supabase/supabase.service';
import * as bcrypt from 'bcrypt';

export enum UserRole {
    SUPERADMIN = 'superadmin',
    ADMIN = 'admin',
    EDITOR = 'editor',
    USER = 'user',
    RIDER = 'rider',
}

export enum UserStatus {
    PENDING = 'pending',
    ACTIVE = 'active',
    DEACTIVE = 'deactive',
}

@Injectable()
export class UsersService {
    constructor() { }

    private async attachStore(user: any) {
        if (!user || !user.store_id) return user;
        const { data: store } = await supabaseService.getClient()
            .from('stores')
            .select('id, store_code, name, status, plan, features')
            .eq('id', user.store_id)
            .maybeSingle();

        if (store) {
            return {
                ...user,
                store_code: store.store_code,
                store_name: store.name,
                store_status: store.status,
                store,
            };
        }
        return user;
    }

    private async generateUniqueStoreCode(): Promise<string> {
        const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
        for (let attempt = 0; attempt < 10; attempt++) {
            let suffix = '';
            for (let i = 0; i < 6; i++) {
                suffix += chars.charAt(Math.floor(Math.random() * chars.length));
            }
            const code = `STR-${suffix}`;
            const { data } = await supabaseService.getClient()
                .from('stores')
                .select('id')
                .eq('store_code', code)
                .maybeSingle();
            if (!data) return code;
        }
        return `STR-${Date.now().toString(36).toUpperCase()}`;
    }

    async findByEmail(email: string) {
        const { data, error } = await supabaseService.getClient()
            .from('users')
            .select('*')
            .eq('email', email)
            .single();

        if (error && error.code !== 'PGRST116') { // PGRST116 is "Row not found"
            throw error;
        }

        return this.attachStore(data);
    }

    async findById(id: string) {
        const { data, error } = await supabaseService.getClient()
            .from('users')
            .select('*')
            .eq('id', id)
            .single();

        if (error) throw error;
        return this.attachStore(data);
    }

    /**
     * Public vendor signup: creates a new Store (auto-generated store_code, status='pending')
     * and creates the registering user as that store's Admin (role='admin', status='pending'),
     * awaiting Superadmin approval.
     */
    async createVendorWithStore(userData: {
        fullName: string;
        phone: string;
        email: string;
        password: string;
        storeName: string;
    }) {
        const client = supabaseService.getClient();

        // Check email uniqueness before creating store
        const existing = await this.findByEmail(userData.email.trim().toLowerCase());
        if (existing) {
            const dupErr: any = new Error('Email already exists');
            dupErr.code = '23505';
            throw dupErr;
        }

        const storeCode = await this.generateUniqueStoreCode();

        // 1. Create pending store
        const { data: store, error: storeErr } = await client
            .from('stores')
            .insert({
                store_code: storeCode,
                name: userData.storeName.trim(),
                status: 'pending',
                plan: 'basic',
            })
            .select()
            .single();

        if (storeErr) throw storeErr;

        // 2. Create pending admin user linked to this store
        const salt = await bcrypt.genSalt();
        const hash = await bcrypt.hash(userData.password, salt);

        const { data: user, error: userErr } = await client
            .from('users')
            .insert({
                email: userData.email.trim().toLowerCase(),
                password_hash: hash,
                full_name: userData.fullName.trim(),
                phone: userData.phone?.trim() || '',
                role: UserRole.ADMIN,
                status: UserStatus.PENDING,
                platforms: [],
                accounts: [],
                is_delivery_person: false,
                store_id: store.id,
            })
            .select()
            .single();

        if (userErr) {
            // Rollback orphan store if user insert fails
            await client.from('stores').delete().eq('id', store.id);
            throw userErr;
        }

        // 3. Link owner_user_id on store
        await client
            .from('stores')
            .update({ owner_user_id: user.id })
            .eq('id', store.id);

        return { user, store };
    }

    async create(userData: any) {
        const salt = await bcrypt.genSalt();
        const hash = await bcrypt.hash(userData.password, salt);

        const newUser: any = {
            email: userData.email,
            password_hash: hash,
            full_name: userData.fullName,
            phone: userData.phone,
            role: userData.role || 'user',
            status: userData.status || 'pending',
            platforms: userData.platforms || [],
            accounts: userData.accounts || [],
            is_delivery_person: userData.is_delivery_person || false,
            store_id: userData.store_id || null,
            created_by: userData.created_by || null,
        };

        const { data, error } = await supabaseService.getClient()
            .from('users')
            .insert(newUser)
            .select()
            .single();

        if (error) throw error;
        return data;
    }

    async update(id: string, updateData: any) {
        if (updateData.password) {
            const salt = await bcrypt.genSalt();
            updateData.password_hash = await bcrypt.hash(updateData.password, salt);
            delete updateData.password;
        }

        const { data, error } = await supabaseService.getClient()
            .from('users')
            .update(updateData)
            .eq('id', id)
            .select()
            .single();

        if (error) throw error;
        return data;
    }

    async findAll(storeId?: string) {
        let query = supabaseService.getClient()
            .from('users')
            .select('*')
            .neq('role', 'superadmin')
            .order('created_at', { ascending: false });

        if (storeId) {
            query = query.eq('store_id', storeId);
        }

        const { data, error } = await query;

        if (error) throw error;
        return data;
    }
}
