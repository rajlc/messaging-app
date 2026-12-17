import { Controller, Get, Query, Req, Res, Logger } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import type { Request, Response } from 'express';
import axios from 'axios';
import * as crypto from 'crypto';
import { supabaseService } from '../supabase/supabase.service';

@Controller(['api/auth/tiktok', 'auth/tiktok'])
export class TikTokAuthController {
    private readonly logger = new Logger(TikTokAuthController.name);
    private readonly baseUrl = 'https://open.tiktokapis.com/v2';

    constructor(private readonly jwtService: JwtService) {}

    private getClientKey(): string {
        return (process.env.TIKTOK_CLIENT_KEY || 'sbaw0vxyrl88absiib').trim();
    }

    private getClientSecret(): string {
        return (process.env.TIKTOK_CLIENT_SECRET || 'FsLSzB4m3It73dZZOyJ5LZ3IeAbtiX06').trim();
    }

    private getStateSecret(): string {
        return process.env.JWT_SECRET || this.getClientSecret() || 'tiktok_oauth_state_secret';
    }

    private encodeState(data: { storeId?: string | null; returnOrigin?: string | null }): string {
        const payload = {
            n: crypto.randomBytes(8).toString('hex'),
            s: data.storeId || null,
            o: data.returnOrigin || null,
        };
        const encoded = Buffer.from(JSON.stringify(payload)).toString('base64url');
        const sig = crypto
            .createHmac('sha256', this.getStateSecret())
            .update(encoded)
            .digest('base64url')
            .slice(0, 16);
        return `${encoded}.${sig}`;
    }

    private decodeState(state?: string): { storeId: string | null; returnOrigin: string | null } {
        if (!state || !state.includes('.')) {
            return { storeId: null, returnOrigin: null };
        }
        try {
            const [encoded, sig] = state.split('.');
            const expected = crypto
                .createHmac('sha256', this.getStateSecret())
                .update(encoded)
                .digest('base64url')
                .slice(0, 16);
            if (sig !== expected) {
                return { storeId: null, returnOrigin: null };
            }
            const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8'));
            const origin =
                typeof parsed.o === 'string' && /^https?:\/\/[^/\s]+/i.test(parsed.o)
                    ? parsed.o
                    : null;
            return {
                storeId: typeof parsed.s === 'string' ? parsed.s : null,
                returnOrigin: origin,
            };
        } catch {
            return { storeId: null, returnOrigin: null };
        }
    }

    private async resolveStoreIdFromToken(token?: string): Promise<string | null> {
        if (!token) return null;
        try {
            const payload: any = this.jwtService.verify(token, {
                secret: process.env.JWT_SECRET || 'fallback_secret',
            });
            if (payload?.store_id) return payload.store_id;
            if (payload?.sub) {
                const { data: userRow } = await supabaseService
                    .getClient()
                    .from('users')
                    .select('store_id')
                    .eq('id', payload.sub)
                    .maybeSingle();
                if (userRow?.store_id) return userRow.store_id;
            }
        } catch {
            // Token invalid or expired; fallback handled below
        }
        return null;
    }

    private getRedirectUri(req: Request): string {
        if (process.env.TIKTOK_REDIRECT_URI && process.env.TIKTOK_REDIRECT_URI.trim()) {
            return process.env.TIKTOK_REDIRECT_URI.trim();
        }
        const host = req.headers.host || 'messages.bagmati.shop';
        const isLocal = host.includes('localhost') || host.includes('127.0.0.1');
        const proto = isLocal ? 'http' : 'https';
        return `${proto}://${host}/api/auth/tiktok/callback`;
    }

    /**
     * Step 1: Initiate TikTok OAuth Login
     */
    @Get('login')
    async login(
        @Query('token') token: string,
        @Query('origin') origin: string,
        @Req() req: Request,
        @Res() res: Response,
    ) {
        const clientKey = this.getClientKey();
        const redirectUri = this.getRedirectUri(req);
        const storeId = (await this.resolveStoreIdFromToken(token)) || (await supabaseService.getDefaultStoreId());
        const safeOrigin = origin && /^https?:\/\/[^/\s]+/i.test(origin) ? origin : null;
        const oauthState = this.encodeState({ storeId, returnOrigin: safeOrigin });

        // Default scopes: profile + video list (required for login & TikTok -> Facebook Reels sync).
        // Set TIKTOK_SCOPES in env to add video.upload,video.publish once Content Posting API is enabled in TikTok Portal.
        const scope = (process.env.TIKTOK_SCOPES || 'user.info.basic,video.list').trim();

        const authUrl = `https://www.tiktok.com/v2/auth/authorize/?client_key=${clientKey}&scope=${encodeURIComponent(scope)}&response_type=code&redirect_uri=${encodeURIComponent(redirectUri)}&state=${encodeURIComponent(oauthState)}`;

        this.logger.log(`[TikTok OAuth] Redirecting to TikTok Auth (storeId=${storeId || 'none'}, redirectUri=${redirectUri})`);
        return res.redirect(authUrl);
    }

    /**
     * Step 2: Handle OAuth Callback from TikTok
     */
    @Get('callback')
    async callback(
        @Query('code') code: string,
        @Query('state') state: string,
        @Query('error') error: string,
        @Query('error_description') errorDesc: string,
        @Req() req: Request,
        @Res() res: Response
    ) {
        this.logger.log(`[TikTok OAuth Callback] code: ${code ? 'received' : 'none'}, error: ${error || 'none'}`);
        const { storeId: stateStoreId, returnOrigin } = this.decodeState(state);
        const fallbackFrontendUrl = returnOrigin || process.env.FRONTEND_URL || '/';

        if (error || !code) {
            const errMessage = errorDesc || error || 'Authorization was cancelled or failed';
            return res.send(`
                <!DOCTYPE html>
                <html>
                <head><title>TikTok Connection Failed</title></head>
                <body style="font-family: system-ui, -apple-system, sans-serif; display: flex; align-items: center; justify-content: center; height: 100vh; margin: 0; background: #0f172a; color: white;">
                    <div style="text-align: center; max-width: 420px; padding: 2rem; background: #1e293b; border-radius: 1.5rem; box-shadow: 0 20px 25px -5px rgb(0 0 0 / 0.5);">
                        <div style="font-size: 3rem; margin-bottom: 1rem;">❌</div>
                        <h2 style="margin-bottom: 0.5rem;">TikTok Connection Failed</h2>
                        <p style="color: #94a3b8; font-size: 0.9rem; line-height: 1.5;">${errMessage}</p>
                        <button onclick="goBack()" style="margin-top: 1.5rem; background: #ef4444; color: white; border: none; padding: 0.65rem 1.5rem; border-radius: 0.75rem; font-weight: bold; cursor: pointer;">Close / Return</button>
                    </div>
                    <script>
                        function goBack() {
                            window.close();
                            setTimeout(function() { window.location.href = ${JSON.stringify(fallbackFrontendUrl)}; }, 200);
                        }
                        if (window.opener) {
                            window.opener.postMessage({ type: 'TIKTOK_AUTH_ERROR', error: ${JSON.stringify(errMessage)} }, '*');
                        }
                    </script>
                </body>
                </html>
            `);
        }

        try {
            const clientKey = this.getClientKey();
            const clientSecret = this.getClientSecret();
            const redirectUri = this.getRedirectUri(req);

            this.logger.log(`[TikTok OAuth] Exchanging code with TikTok token endpoint...`);

            // 1. Exchange authorization code for access token
            const tokenParams = new URLSearchParams({
                client_key: clientKey,
                client_secret: clientSecret,
                code: code,
                grant_type: 'authorization_code',
                redirect_uri: redirectUri,
            });

            const tokenRes = await axios.post(`${this.baseUrl}/oauth/token/`, tokenParams.toString(), {
                headers: { 'Content-Type': 'application/x-www-form-urlencoded' }
            });

            this.logger.log(`[TikTok OAuth] Token Response received.`);

            const raw = tokenRes.data || {};
            const tokenData = (raw.access_token ? raw : raw.data) || {};

            if (raw.error) {
                const errMsg = raw.error_description || (typeof raw.error === 'object' ? raw.error?.message : raw.error);
                throw new Error(`TikTok Error: ${errMsg || 'OAuth failed'}`);
            }

            const accessToken = tokenData.access_token;
            const openId = tokenData.open_id;
            const refreshToken = tokenData.refresh_token;
            const expiresInSec = Number(tokenData.expires_in) || 86400;
            const refreshExpiresInSec = Number(tokenData.refresh_expires_in) || 365 * 86400;
            const tokenExpiresAt = new Date(Date.now() + expiresInSec * 1000).toISOString();
            const refreshExpiresAt = new Date(Date.now() + refreshExpiresInSec * 1000).toISOString();

            if (!accessToken) {
                const apiErr = raw.error_description || raw.message || 'No access token returned by TikTok';
                throw new Error(apiErr);
            }

            this.logger.log(`[TikTok OAuth] Access token obtained for Open ID: ${openId}`);

            // 2. Fetch User Profile
            let displayName = 'TikTok Account';
            let username = '';
            let avatarUrl = '';

            try {
                const userRes = await axios.get(`${this.baseUrl}/user/info/`, {
                    params: { fields: 'open_id,avatar_url,display_name' },
                    headers: { Authorization: `Bearer ${accessToken}` }
                });

                const user = userRes.data?.data?.user || userRes.data?.user || userRes.data?.data;
                if (user) {
                    displayName = user.display_name || displayName;
                    username = user.display_name || '';
                    avatarUrl = user.avatar_url || '';
                }
            } catch (err: any) {
                this.logger.warn(`[TikTok OAuth] Could not fetch profile details: ${err.message}`);
            }

            // 3. Save to database (`pages` table) with store_id properly attached!
            const supabase = supabaseService.getClient();
            const resolvedStoreId = stateStoreId || (await supabaseService.getDefaultStoreId());

            let existingQuery = supabase
                .from('pages')
                .select('id, store_id')
                .eq('page_id', openId);
            if (resolvedStoreId) {
                existingQuery = existingQuery.or(`store_id.eq.${resolvedStoreId},store_id.is.null`);
            }
            const { data: existing } = await existingQuery.limit(1).maybeSingle();

            if (existing) {
                const { error: updErr } = await supabase.from('pages').update({
                    page_name: `${displayName} (TikTok)`,
                    username: username,
                    profile_picture_url: avatarUrl,
                    access_token: accessToken,
                    tiktok_open_id: openId,
                    tiktok_refresh_token: refreshToken,
                    tiktok_token_expires_at: tokenExpiresAt,
                    tiktok_refresh_expires_at: refreshExpiresAt,
                    platform: 'tiktok',
                    is_active: true,
                    ...(resolvedStoreId ? { store_id: resolvedStoreId } : {}),
                    updated_at: new Date().toISOString()
                }).eq('id', existing.id);
                if (updErr) throw new Error(`Failed to update TikTok account: ${updErr.message}`);
            } else {
                const { error: insErr } = await supabase.from('pages').insert({
                    page_name: `${displayName} (TikTok)`,
                    username: username,
                    profile_picture_url: avatarUrl,
                    page_id: openId,
                    access_token: accessToken,
                    tiktok_open_id: openId,
                    tiktok_refresh_token: refreshToken,
                    tiktok_token_expires_at: tokenExpiresAt,
                    tiktok_refresh_expires_at: refreshExpiresAt,
                    platform: 'tiktok',
                    is_active: true,
                    ...(resolvedStoreId ? { store_id: resolvedStoreId } : {}),
                    created_at: new Date().toISOString(),
                    updated_at: new Date().toISOString()
                });
                if (insErr) throw new Error(`Failed to save TikTok account: ${insErr.message}`);
            }

            this.logger.log(`[TikTok OAuth] Successfully connected TikTok account: ${displayName} (@${username || openId}) for store=${resolvedStoreId || 'default'}`);

            const returnUrlWithFlag = returnOrigin
                ? `${returnOrigin}/?tiktok_connected=${encodeURIComponent(username || displayName)}`
                : fallbackFrontendUrl;

            // 4. Return success HTML that notifies opener OR cleanly returns to frontend even if Chrome COOP severed window.opener
            return res.send(`
                <!DOCTYPE html>
                <html>
                <head><title>TikTok Connected</title></head>
                <body style="font-family: system-ui, -apple-system, sans-serif; display: flex; align-items: center; justify-content: center; height: 100vh; margin: 0; background: #0f172a; color: white;">
                    <div style="text-align: center; max-width: 420px; padding: 2.5rem; background: #1e293b; border-radius: 1.5rem; box-shadow: 0 20px 25px -5px rgb(0 0 0 / 0.5);">
                        <div style="width: 60px; height: 60px; border-radius: 50%; background: #10b981; display: flex; align-items: center; justify-content: center; font-size: 2rem; margin: 0 auto 1.25rem;">✓</div>
                        <h2 style="margin: 0 0 0.5rem; font-size: 1.4rem;">Connected Successfully!</h2>
                        <p style="color: #94a3b8; font-size: 0.95rem; margin: 0 0 1.25rem;">
                            TikTok account <b>${displayName}</b> (${username ? '@' + username : openId}) has been linked.
                        </p>
                        <button onclick="finishAuth()" style="background: #4f46e5; color: white; border: none; padding: 0.7rem 1.5rem; border-radius: 0.75rem; font-weight: bold; cursor: pointer; font-size: 0.9rem;">
                            Return to Dashboard
                        </button>
                        <p style="color: #64748b; font-size: 0.8rem; margin-top: 1rem;">Closing automatically…</p>
                    </div>
                    <script>
                        function finishAuth() {
                            try {
                                if (window.opener) {
                                    window.opener.postMessage({ type: 'TIKTOK_AUTH_SUCCESS', username: ${JSON.stringify(username || displayName)} }, '*');
                                }
                            } catch (e) {}
                            window.close();
                            // If browser did not close the window (e.g., same-tab login or COOP), redirect back to the frontend app
                            setTimeout(function() {
                                window.location.href = ${JSON.stringify(returnUrlWithFlag)};
                            }, 400);
                        }
                        try {
                            if (window.opener) {
                                window.opener.postMessage({ type: 'TIKTOK_AUTH_SUCCESS', username: ${JSON.stringify(username || displayName)} }, '*');
                            }
                        } catch (e) {}
                        setTimeout(finishAuth, 1400);
                    </script>
                </body>
                </html>
            `);
        } catch (err: any) {
            this.logger.error(`[TikTok OAuth Error]: ${err.message}`, err.response?.data);
            const resData = err.response?.data;
            const detail = resData?.error_description || resData?.error?.message || resData?.error || err.message;
            return res.send(`
                <!DOCTYPE html>
                <html>
                <head><title>TikTok Auth Error</title></head>
                <body style="font-family: system-ui, -apple-system, sans-serif; display: flex; align-items: center; justify-content: center; height: 100vh; margin: 0; background: #0f172a; color: white;">
                    <div style="text-align: center; max-width: 450px; padding: 2rem; background: #1e293b; border-radius: 1.5rem; box-shadow: 0 20px 25px -5px rgb(0 0 0 / 0.5);">
                        <div style="font-size: 3rem; margin-bottom: 1rem;">⚠️</div>
                        <h2 style="margin-bottom: 0.5rem;">Token Exchange Failed</h2>
                        <p style="color: #ef4444; font-size: 0.9rem; line-height: 1.5; word-break: break-word;">${detail}</p>
                        <button onclick="goBack()" style="margin-top: 1.5rem; background: #64748b; color: white; border: none; padding: 0.65rem 1.5rem; border-radius: 0.75rem; font-weight: bold; cursor: pointer;">Close / Return</button>
                    </div>
                    <script>
                        function goBack() {
                            window.close();
                            setTimeout(function() { window.location.href = ${JSON.stringify(fallbackFrontendUrl)}; }, 200);
                        }
                        if (window.opener) {
                            window.opener.postMessage({ type: 'TIKTOK_AUTH_ERROR', error: ${JSON.stringify(detail)} }, '*');
                        }
                    </script>
                </body>
                </html>
            `);
        }
    }
}
