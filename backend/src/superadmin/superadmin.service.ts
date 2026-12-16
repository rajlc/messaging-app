import { Injectable, NotFoundException, BadRequestException } from '@nestjs/common';
import { supabaseService } from '../supabase/supabase.service';

@Injectable()
export class SuperadminService {
    /**
     * List all vendor stores and their admin account metadata ONLY.
     * Deliberately excludes all store operational data (messages, orders, finance, staff, etc.).
     */
    async listVendors() {
        const client = supabaseService.getClient();

        const { data: stores, error: storesError } = await client
            .from('stores')
            .select('id, store_code, name, owner_user_id, status, plan, created_at, updated_at')
            .order('created_at', { ascending: false });

        if (storesError) {
            throw storesError;
        }

        // Fetch only admin users (never staff/riders/editors) for store ownership display
        const { data: admins, error: adminsError } = await client
            .from('users')
            .select('id, email, full_name, phone, role, status, store_id, created_at')
            .eq('role', 'admin');

        if (adminsError) {
            throw adminsError;
        }

        const adminById = new Map((admins || []).map(a => [a.id, a]));
        const adminByStoreId = new Map((admins || []).map(a => [a.store_id, a]));

        return (stores || []).map(store => {
            const admin = (store.owner_user_id && adminById.get(store.owner_user_id))
                || adminByStoreId.get(store.id)
                || null;

            return {
                store_id: store.id,
                store_code: store.store_code,
                store_name: store.name,
                store_status: store.status,
                plan: store.plan,
                created_at: store.created_at,
                updated_at: store.updated_at,
                admin: admin ? {
                    id: admin.id,
                    full_name: admin.full_name,
                    email: admin.email,
                    phone: admin.phone,
                    status: admin.status,
                    created_at: admin.created_at,
                } : null,
            };
        });
    }

    /**
     * Approve a pending (or previously rejected) vendor signup.
     * Activates both the store and its admin account.
     */
    async approveVendor(storeId: string) {
        const client = supabaseService.getClient();

        const { data: store, error: fetchError } = await client
            .from('stores')
            .select('id, owner_user_id, status')
            .eq('id', storeId)
            .single();

        if (fetchError || !store) {
            throw new NotFoundException('Vendor store not found');
        }

        const { error: storeUpdateErr } = await client
            .from('stores')
            .update({ status: 'active', updated_at: new Date().toISOString() })
            .eq('id', storeId);

        if (storeUpdateErr) throw storeUpdateErr;

        // Activate the store's admin user
        if (store.owner_user_id) {
            await client
                .from('users')
                .update({ status: 'active' })
                .eq('id', store.owner_user_id);
        } else {
            await client
                .from('users')
                .update({ status: 'active' })
                .eq('store_id', storeId)
                .eq('role', 'admin');
        }

        return { success: true, store_id: storeId, store_status: 'active', admin_status: 'active' };
    }

    /**
     * Reject a pending vendor signup.
     * Marks store as 'rejected' and admin account as 'deactive'.
     */
    async rejectVendor(storeId: string) {
        const client = supabaseService.getClient();

        const { data: store, error: fetchError } = await client
            .from('stores')
            .select('id, owner_user_id, status')
            .eq('id', storeId)
            .single();

        if (fetchError || !store) {
            throw new NotFoundException('Vendor store not found');
        }

        const { error: storeUpdateErr } = await client
            .from('stores')
            .update({ status: 'rejected', updated_at: new Date().toISOString() })
            .eq('id', storeId);

        if (storeUpdateErr) throw storeUpdateErr;

        if (store.owner_user_id) {
            await client
                .from('users')
                .update({ status: 'deactive' })
                .eq('id', store.owner_user_id);
        } else {
            await client
                .from('users')
                .update({ status: 'deactive' })
                .eq('store_id', storeId)
                .eq('role', 'admin');
        }

        return { success: true, store_id: storeId, store_status: 'rejected', admin_status: 'deactive' };
    }

    /**
     * Enable or disable (suspend) a vendor store & admin account.
     * Suspending a store also blocks all staff under that store via status check.
     */
    async updateVendorStatus(storeId: string, status: 'active' | 'suspended') {
        if (status !== 'active' && status !== 'suspended') {
            throw new BadRequestException('Status must be either "active" or "suspended"');
        }

        const client = supabaseService.getClient();

        const { data: store, error: fetchError } = await client
            .from('stores')
            .select('id, owner_user_id, status')
            .eq('id', storeId)
            .single();

        if (fetchError || !store) {
            throw new NotFoundException('Vendor store not found');
        }

        const { error: storeUpdateErr } = await client
            .from('stores')
            .update({ status, updated_at: new Date().toISOString() })
            .eq('id', storeId);

        if (storeUpdateErr) throw storeUpdateErr;

        const adminStatus = status === 'active' ? 'active' : 'deactive';

        if (store.owner_user_id) {
            await client
                .from('users')
                .update({ status: adminStatus })
                .eq('id', store.owner_user_id);
        } else {
            await client
                .from('users')
                .update({ status: adminStatus })
                .eq('store_id', storeId)
                .eq('role', 'admin');
        }

        return { success: true, store_id: storeId, store_status: status, admin_status: adminStatus };
    }
}
