export type PlatformType = 'facebook' | 'instagram' | 'tiktok';
export type MediaType = 'none' | 'photo' | 'video';
export type PostStatus = 'draft' | 'queued' | 'processing' | 'partial' | 'published' | 'failed' | 'scheduled';
export type TargetStatus = 'pending' | 'queued' | 'processing' | 'success' | 'failed' | 'retrying';
export type FacebookPostFormat = 'video' | 'reel';
export type TikTokPublishMode = 'draft' | 'publish' | 'schedule';

export interface PlatformContentOverride {
    caption?: string;
    hashtags?: string;
    title?: string;
    postFormat?: FacebookPostFormat;
    privacy?: string;
    allowDuet?: boolean;
    allowStitch?: boolean;
}

export interface CreatePostDto {
    sourcePostId?: string;
    caption?: string;
    hashtags?: string[];
    mediaUrl?: string;
    mediaType?: MediaType;
    targets: Array<{
        pageId: string;
        platform: PlatformType;
    }>;
    platformContent?: Record<string, any>;
    scheduledAt?: string;
    action?: 'draft' | 'publish';
}

export interface PublishResult {
    success: boolean;
    platformPostId?: string;
    errorMessage?: string;
    rawData?: any;
}

export interface TikTokAccountMapping {
    tiktokPageId: string;       // pages.id (UUID) of the TikTok account
    tiktokPageName?: string;
    facebookPageIds: string[];  // pages.id (UUIDs) of target Facebook Pages
    enabled: boolean;
    baselineTimestamp?: number; // Unix seconds — cron only auto-syncs videos newer than this
}

export interface TikTokCrosspostConfig {
    enabled: boolean;                    // Master switch for automatic cron sync
    intervalMinutes: number;             // Default 60 (1 hour)
    publishMode: TikTokPublishMode;      // 'draft' | 'publish' | 'schedule'
    aiInstructions: string;              // Custom AI instructions for FB Reel generation
    mappings: TikTokAccountMapping[];    // TikTok account -> multiple Facebook Pages
    timezone?: string;                   // Default 'Asia/Kathmandu'
    lastSyncAt?: string | null;
    lastSyncStatus?: string | null;
    processedVideoIds?: string[];        // Track already-processed TikTok video IDs
}

export interface TikTokSyncLogEntry {
    timestamp: string;
    trigger: 'cron' | 'manual' | 'test';
    checkedAccounts: number;
    foundNewVideos: number;
    createdPosts: number;
    skippedVideos: number;
    errors: string[];
    details: Array<{
        tiktokAccount: string;
        tiktokVideoId: string;
        targetPages: string[];
        mode: TikTokPublishMode;
        status: 'created' | 'published' | 'scheduled' | 'draft' | 'error';
        postId?: string;
        scheduledAt?: string;
        scheduleReason?: string;
        error?: string;
    }>;
}

export interface PagePerformanceMetric {
    postId: string;
    createdTime: string;
    views: number;
    reach: number;
    likes: number;
    comments: number;
    shares: number;
    engagement: number;
    isReel: boolean;
}
