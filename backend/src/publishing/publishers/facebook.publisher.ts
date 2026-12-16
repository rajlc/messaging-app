import { Injectable, Logger } from '@nestjs/common';
import axios from 'axios';
import { MediaType, PagePerformanceMetric, PublishResult } from '../publishing.types';

@Injectable()
export class FacebookPublisher {
    private readonly logger = new Logger(FacebookPublisher.name);
    private readonly graphApiVersion = 'v21.0';

    async publish(params: {
        pageId: string;
        accessToken: string;
        caption: string;
        title?: string;
        mediaUrl?: string;
        mediaType: MediaType;
        publishAsReel?: boolean;
    }): Promise<PublishResult> {
        const { pageId, accessToken, caption, title, mediaUrl, mediaType, publishAsReel } = params;

        try {
            if (mediaType === 'photo' && mediaUrl) {
                // Post Photo to Page
                const url = `https://graph.facebook.com/${this.graphApiVersion}/${pageId}/photos`;
                const response = await axios.post(url, null, {
                    params: {
                        url: mediaUrl,
                        caption: caption || '',
                        access_token: accessToken,
                    },
                });

                const platformPostId = response.data.post_id || response.data.id;
                this.logger.log(`[Facebook] Published photo post: ${platformPostId}`);
                return { success: true, platformPostId, rawData: response.data };

            } else if (mediaType === 'video' && mediaUrl && publishAsReel) {
                // Publish Video as a Facebook Page Reel (3-step Reels Publishing API)
                return await this.publishReel({
                    pageId,
                    accessToken,
                    description: caption || '',
                    title: title || undefined,
                    mediaUrl,
                });

            } else if (mediaType === 'video' && mediaUrl) {
                // Post Regular Video to Page
                const url = `https://graph.facebook.com/${this.graphApiVersion}/${pageId}/videos`;
                const response = await axios.post(url, null, {
                    params: {
                        file_url: mediaUrl,
                        description: caption || '',
                        ...(title ? { title } : {}),
                        access_token: accessToken,
                    },
                });

                const platformPostId = response.data.id;
                this.logger.log(`[Facebook] Published video post: ${platformPostId}`);
                return { success: true, platformPostId, rawData: response.data };

            } else {
                // Text-only Feed Post
                const url = `https://graph.facebook.com/${this.graphApiVersion}/${pageId}/feed`;
                const response = await axios.post(url, null, {
                    params: {
                        message: caption || '',
                        access_token: accessToken,
                    },
                });

                const platformPostId = response.data.id;
                this.logger.log(`[Facebook] Published text post: ${platformPostId}`);
                return { success: true, platformPostId, rawData: response.data };
            }
        } catch (error: any) {
            const fbError = error.response?.data?.error?.message || error.message;
            this.logger.error(`[Facebook] Publishing failed for page ${pageId}: ${fbError}`, error.response?.data);
            return {
                success: false,
                errorMessage: fbError,
                rawData: error.response?.data,
            };
        }
    }

    /**
     * Official 3-step Facebook Page Reels Publishing API:
     * 1. POST /{pageId}/video_reels?upload_phase=start -> { video_id, upload_url }
     * 2. POST upload_url (rupload.facebook.com) with file_url header (fallback to binary upload)
     * 3. POST /{pageId}/video_reels?upload_phase=finish&video_state=PUBLISHED&description=...
     */
    async publishReel(params: {
        pageId: string;
        accessToken: string;
        description: string;
        title?: string;
        mediaUrl: string;
    }): Promise<PublishResult> {
        const { pageId, accessToken, description, title, mediaUrl } = params;
        const reelsEndpoint = `https://graph.facebook.com/${this.graphApiVersion}/${pageId}/video_reels`;

        try {
            // Step 1: Initialize upload session
            this.logger.log(`[Facebook Reel] Step 1: Initializing Reel upload for page ${pageId}...`);
            const startRes = await axios.post(
                reelsEndpoint,
                {
                    upload_phase: 'start',
                    access_token: accessToken,
                },
                { timeout: 30000 }
            );

            const videoId = startRes.data?.video_id;
            const uploadUrl =
                startRes.data?.upload_url ||
                `https://rupload.facebook.com/video-upload/${this.graphApiVersion}/${videoId}`;

            if (!videoId) {
                throw new Error(`Facebook Reel init did not return video_id: ${JSON.stringify(startRes.data)}`);
            }
            this.logger.log(`[Facebook Reel] Session initialized. video_id=${videoId}`);

            // Step 2: Upload video (try hosted file_url first, then fallback to binary stream)
            let uploaded = false;
            try {
                this.logger.log(`[Facebook Reel] Step 2a: Uploading via hosted file_url to ${uploadUrl}...`);
                const uploadRes = await axios.post(uploadUrl, null, {
                    headers: {
                        Authorization: `OAuth ${accessToken}`,
                        file_url: mediaUrl,
                    },
                    timeout: 120000,
                });
                if (uploadRes.data?.success !== false) {
                    uploaded = true;
                    this.logger.log(`[Facebook Reel] Hosted file_url upload succeeded for video_id=${videoId}`);
                }
            } catch (urlUploadErr: any) {
                const msg = urlUploadErr.response?.data?.debug_info?.message || urlUploadErr.response?.data?.error?.message || urlUploadErr.message;
                this.logger.warn(`[Facebook Reel] file_url upload failed (${msg}). Falling back to direct binary upload...`);
            }

            if (!uploaded) {
                this.logger.log(`[Facebook Reel] Step 2b: Downloading MP4 from ${mediaUrl.slice(0, 90)}...`);
                const mediaRes = await axios.get(mediaUrl, {
                    responseType: 'arraybuffer',
                    timeout: 120000,
                    maxContentLength: 200 * 1024 * 1024,
                    maxBodyLength: 200 * 1024 * 1024,
                });
                const buffer = Buffer.from(mediaRes.data);
                if (buffer.length < 1024) {
                    throw new Error('Downloaded video file is too small or invalid.');
                }

                this.logger.log(`[Facebook Reel] Uploading ${(buffer.length / (1024 * 1024)).toFixed(2)} MB binary to rupload.facebook.com...`);
                await axios.post(uploadUrl, buffer, {
                    headers: {
                        Authorization: `OAuth ${accessToken}`,
                        offset: '0',
                        file_size: buffer.length.toString(),
                        'Content-Type': 'application/octet-stream',
                    },
                    maxBodyLength: Infinity,
                    maxContentLength: Infinity,
                    timeout: 180000,
                });
                this.logger.log(`[Facebook Reel] Direct binary upload completed for video_id=${videoId}`);
            }

            // Brief wait & status check before finishing
            await this.waitForReelUploadReady(videoId, accessToken);

            // Step 3: Finish & Publish Reel
            this.logger.log(`[Facebook Reel] Step 3: Finishing & publishing Reel video_id=${videoId}...`);
            const finishParams: Record<string, any> = {
                access_token: accessToken,
                video_id: videoId,
                upload_phase: 'finish',
                video_state: 'PUBLISHED',
                description: description || '',
            };
            if (title && title.trim()) {
                finishParams.title = title.trim().slice(0, 255);
            }

            const finishRes = await axios.post(reelsEndpoint, null, {
                params: finishParams,
                timeout: 60000,
            });

            if (finishRes.data?.success === false) {
                throw new Error(`Facebook Reel finish returned success=false: ${JSON.stringify(finishRes.data)}`);
            }

            const platformPostId = finishRes.data?.post_id || videoId;
            this.logger.log(`[Facebook Reel] ✅ Reel published successfully! video_id=${videoId}, post_id=${platformPostId}`);
            return {
                success: true,
                platformPostId: String(platformPostId),
                rawData: { video_id: videoId, finish: finishRes.data, is_reel: true },
            };
        } catch (error: any) {
            const fbError =
                error.response?.data?.error?.error_user_msg ||
                error.response?.data?.error?.message ||
                error.response?.data?.debug_info?.message ||
                error.message;
            this.logger.error(`[Facebook Reel] Publishing failed for page ${pageId}: ${fbError}`, error.response?.data);
            return {
                success: false,
                errorMessage: `Facebook Reel Error: ${fbError}`,
                rawData: error.response?.data,
            };
        }
    }

    /**
     * Poll GET /{videoId}?fields=status briefly until uploading_phase is complete (max ~20s)
     */
    private async waitForReelUploadReady(videoId: string, accessToken: string): Promise<void> {
        for (let i = 0; i < 6; i++) {
            try {
                const statusRes = await axios.get(`https://graph.facebook.com/${this.graphApiVersion}/${videoId}`, {
                    params: { fields: 'status', access_token: accessToken },
                    timeout: 15000,
                });
                const uploadPhase = statusRes.data?.status?.uploading_phase?.status;
                const videoStatus = statusRes.data?.status?.video_status;
                if (uploadPhase === 'complete' || videoStatus === 'ready' || videoStatus === 'processing') {
                    return;
                }
                if (uploadPhase === 'error' || videoStatus === 'error') {
                    const errDetail = JSON.stringify(statusRes.data?.status?.uploading_phase?.errors || statusRes.data?.status);
                    throw new Error(`Facebook Reel upload failed during verification: ${errDetail}`);
                }
            } catch (err: any) {
                if (err.message?.includes('verification')) throw err;
                // Ignore transient status poll errors and proceed to finish
                return;
            }
            await new Promise((r) => setTimeout(r, 3000));
        }
    }

    /**
     * Fetch historical Facebook Page posts & Reels performance metrics (created_time, views, reach, engagement)
     * Used by AI Smart Scheduling to determine the highest-performing posting times.
     */
    async fetchPageAnalytics(pageId: string, accessToken: string): Promise<PagePerformanceMetric[]> {
        const metrics: PagePerformanceMetric[] = [];
        const seenIds = new Set<string>();

        // 1. Fetch recent Facebook Reels and their video_insights
        try {
            const reelsRes = await axios.get(`https://graph.facebook.com/${this.graphApiVersion}/${pageId}/video_reels`, {
                params: {
                    fields: 'id,created_time,description,views,likes.summary(true).limit(0),comments.summary(true).limit(0)',
                    limit: 20,
                    access_token: accessToken,
                },
                timeout: 15000,
            });
            const reels = reelsRes.data?.data || [];

            for (const reel of reels) {
                if (!reel.id || !reel.created_time) continue;
                seenIds.add(reel.id);
                let views = Number(reel.views) || 0;
                let reach = 0;

                // Try fetching video_insights for plays & reach (best-effort; some tokens may not have read_insights)
                try {
                    const insRes = await axios.get(
                        `https://graph.facebook.com/${this.graphApiVersion}/${reel.id}/video_insights`,
                        {
                            params: {
                                metric: 'plays,fb_reels_total_plays,post_reach,total_video_views',
                                access_token: accessToken,
                            },
                            timeout: 8000,
                        }
                    );
                    for (const item of insRes.data?.data || []) {
                        const val = Number(item.values?.[0]?.value) || 0;
                        if (item.name === 'fb_reels_total_plays' || item.name === 'plays' || item.name === 'total_video_views') {
                            views = Math.max(views, val);
                        } else if (item.name === 'post_reach') {
                            reach = Math.max(reach, val);
                        }
                    }
                } catch {
                    // Best-effort insights
                }

                const likes = Number(reel.likes?.summary?.total_count) || 0;
                const comments = Number(reel.comments?.summary?.total_count) || 0;
                const engagement = likes + comments * 2;

                metrics.push({
                    postId: reel.id,
                    createdTime: reel.created_time,
                    views,
                    reach: reach || views,
                    likes,
                    comments,
                    shares: 0,
                    engagement,
                    isReel: true,
                });
            }
        } catch (err: any) {
            this.logger.debug(`[Facebook Analytics] Could not fetch video_reels for page ${pageId}: ${err.response?.data?.error?.message || err.message}`);
        }

        // 2. Fetch recent Page Posts (for broader engagement & time-of-day signal)
        try {
            const postsRes = await axios.get(`https://graph.facebook.com/${this.graphApiVersion}/${pageId}/posts`, {
                params: {
                    fields: 'id,created_time,shares,likes.summary(true).limit(0),comments.summary(true).limit(0),insights.metric(post_impressions_unique){values}',
                    limit: 25,
                    access_token: accessToken,
                },
                timeout: 15000,
            });
            const posts = postsRes.data?.data || [];
            for (const p of posts) {
                if (!p.id || !p.created_time) continue;
                const shortId = p.id.includes('_') ? p.id.split('_')[1] : p.id;
                if (seenIds.has(p.id) || seenIds.has(shortId)) continue;
                seenIds.add(p.id);

                const likes = Number(p.likes?.summary?.total_count) || 0;
                const comments = Number(p.comments?.summary?.total_count) || 0;
                const shares = Number(p.shares?.count) || 0;
                const reach = Number(p.insights?.data?.[0]?.values?.[0]?.value) || 0;
                const engagement = likes + comments * 2 + shares * 3;

                metrics.push({
                    postId: p.id,
                    createdTime: p.created_time,
                    views: reach,
                    reach,
                    likes,
                    comments,
                    shares,
                    engagement,
                    isReel: false,
                });
            }
        } catch (err: any) {
            // Fallback without insights field in case pages_read_engagement lacks read_insights
            try {
                const postsRes = await axios.get(`https://graph.facebook.com/${this.graphApiVersion}/${pageId}/posts`, {
                    params: {
                        fields: 'id,created_time,shares,likes.summary(true).limit(0),comments.summary(true).limit(0)',
                        limit: 25,
                        access_token: accessToken,
                    },
                    timeout: 15000,
                });
                for (const p of postsRes.data?.data || []) {
                    if (!p.id || !p.created_time || seenIds.has(p.id)) continue;
                    const likes = Number(p.likes?.summary?.total_count) || 0;
                    const comments = Number(p.comments?.summary?.total_count) || 0;
                    const shares = Number(p.shares?.count) || 0;
                    metrics.push({
                        postId: p.id,
                        createdTime: p.created_time,
                        views: 0,
                        reach: 0,
                        likes,
                        comments,
                        shares,
                        engagement: likes + comments * 2 + shares * 3,
                        isReel: false,
                    });
                }
            } catch (fallbackErr: any) {
                this.logger.debug(`[Facebook Analytics] Could not fetch posts for page ${pageId}: ${fallbackErr.message}`);
            }
        }

        return metrics;
    }
}
