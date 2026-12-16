-- ============================================================================
-- Migration 036a: Add 'superadmin' to user_role enum
-- RUN THIS FIRST by itself in Supabase SQL Editor, then run 036_multivendor_stores_and_superadmin.sql
-- ============================================================================
ALTER TYPE user_role ADD VALUE IF NOT EXISTS 'superadmin';
