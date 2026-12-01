-- =============================================================================
-- BioMorph Garage — Supabase Initial Schema Migration (v1.1)
-- Run in Supabase SQL Editor (PostgreSQL 16 + pgvector + Auth + Storage + Realtime)
-- =============================================================================

-- 1. Extensions
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";
CREATE EXTENSION IF NOT EXISTS "vector";

-- 2. Profiles (linked 1:1 to auth.users)
CREATE TABLE IF NOT EXISTS public.profiles (
    id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
    username TEXT NOT NULL,
    role TEXT NOT NULL DEFAULT 'user' CHECK (role IN ('user', 'staff', 'admin')),
    avatar_url TEXT,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Auto-create profile when a new user signs up via Supabase Auth
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER AS $$
BEGIN
    INSERT INTO public.profiles (id, username, role)
    VALUES (
        NEW.id,
        COALESCE(NEW.raw_user_meta_data->>'username', split_part(NEW.email, '@', 1)),
        'user'
    )
    ON CONFLICT (id) DO NOTHING;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
    AFTER INSERT ON auth.users
    FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();

-- Helper function to check current user role safely
CREATE OR REPLACE FUNCTION public.current_user_role()
RETURNS TEXT AS $$
    SELECT role FROM public.profiles WHERE id = auth.uid();
$$ LANGUAGE sql STABLE SECURITY DEFINER;

-- 3. System Settings (Colab dynamic tunnel endpoint & fallback switch)
CREATE TABLE IF NOT EXISTS public.system_settings (
    key TEXT PRIMARY KEY,
    value JSONB NOT NULL DEFAULT '{}'::jsonb,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 4. Vehicle Parts Catalog (standardized modular .glb assets)
CREATE TABLE IF NOT EXISTS public.vehicle_parts (
    id TEXT PRIMARY KEY,
    part_type TEXT NOT NULL CHECK (part_type IN ('chassis', 'wheel', 'spoiler', 'headlight', 'bodykit', 'ornament')),
    name TEXT NOT NULL,
    glb_url TEXT NOT NULL,
    thumbnail_url TEXT,
    base_price NUMERIC(10, 2) NOT NULL DEFAULT 0,
    drag_delta DOUBLE PRECISION NOT NULL DEFAULT 0.0,
    downforce_delta DOUBLE PRECISION NOT NULL DEFAULT 0.0,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 5. Trait -> Vehicle Part Weights (HITL AI Mapping Matrix)
CREATE TABLE IF NOT EXISTS public.trait_vehicle_weights (
    id BIGSERIAL PRIMARY KEY,
    trait_key TEXT NOT NULL,
    part_id TEXT NOT NULL REFERENCES public.vehicle_parts(id) ON DELETE CASCADE,
    weight DOUBLE PRECISION NOT NULL DEFAULT 0.0 CHECK (weight >= -5.0 AND weight <= 5.0),
    sample_count INTEGER NOT NULL DEFAULT 0,
    is_locked BOOLEAN NOT NULL DEFAULT FALSE,
    updated_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (trait_key, part_id)
);

-- 6. Creature Uploads (VLM analysis + pgvector embedding)
CREATE TABLE IF NOT EXISTS public.creature_uploads (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    image_url TEXT NOT NULL,
    creature_name TEXT NOT NULL,
    category TEXT NOT NULL CHECK (category IN ('mammal', 'bird', 'reptile', 'amphibian', 'fish', 'fantasy', 'other')),
    traits JSONB NOT NULL DEFAULT '[]'::jsonb,
    palette JSONB NOT NULL DEFAULT '[]'::jsonb,
    vlm_raw_json JSONB NOT NULL DEFAULT '{}'::jsonb,
    embedding vector(512),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_creature_uploads_user ON public.creature_uploads(user_id);

-- 7. Async AI Jobs (Concept Image / Wrap Texture / 3D Ornament)
CREATE TABLE IF NOT EXISTS public.ai_jobs (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    upload_id UUID REFERENCES public.creature_uploads(id) ON DELETE SET NULL,
    job_type TEXT NOT NULL CHECK (job_type IN ('concept_image', 'wrap_texture', 'ornament_3d')),
    prompt TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'processing', 'succeeded', 'failed_fallback')),
    result_url TEXT,
    fallback_used BOOLEAN NOT NULL DEFAULT FALSE,
    error_msg TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    finished_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_ai_jobs_user_status ON public.ai_jobs(user_id, status);

-- 8. User Builds (Saved 3D Vehicle Customizations)
CREATE TABLE IF NOT EXISTS public.builds (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    upload_id UUID REFERENCES public.creature_uploads(id) ON DELETE SET NULL,
    title TEXT NOT NULL,
    chassis_id TEXT NOT NULL REFERENCES public.vehicle_parts(id),
    config_json JSONB NOT NULL DEFAULT '{}'::jsonb,
    concept_image_url TEXT,
    preview_image_url TEXT,
    aero_metrics JSONB NOT NULL DEFAULT '{}'::jsonb,
    estimated_price NUMERIC(10, 2) NOT NULL DEFAULT 0,
    is_public BOOLEAN NOT NULL DEFAULT FALSE,
    likes_count INTEGER NOT NULL DEFAULT 0,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_builds_user ON public.builds(user_id);
CREATE INDEX IF NOT EXISTS idx_builds_public ON public.builds(is_public, likes_count DESC);

-- 9. Build Ratings (Drives HITL AI Weight Updates)
CREATE TABLE IF NOT EXISTS public.build_ratings (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    build_id UUID NOT NULL REFERENCES public.builds(id) ON DELETE CASCADE,
    user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    rating INTEGER NOT NULL CHECK (rating BETWEEN 1 AND 5),
    feedback_text TEXT,
    weight_applied BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (build_id, user_id)
);

-- 10. Custom Orders (Staff Quote & Sell Dashboard State Machine)
CREATE TABLE IF NOT EXISTS public.orders (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    order_no TEXT NOT NULL UNIQUE,
    user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    build_id UUID NOT NULL REFERENCES public.builds(id) ON DELETE RESTRICT,
    assigned_staff_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    status TEXT NOT NULL DEFAULT 'pending_quote' CHECK (
        status IN (
            'pending_quote',
            'quoted',
            'paid_mock',
            'in_production',
            'ready_to_install',
            'shipped',
            'completed',
            'cancelled'
        )
    ),
    base_price NUMERIC(10, 2) NOT NULL DEFAULT 0,
    quoted_price NUMERIC(10, 2),
    quote_note TEXT,
    paid_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_orders_user ON public.orders(user_id);
CREATE INDEX IF NOT EXISTS idx_orders_status ON public.orders(status);

-- 11. Order Messages (Realtime User <-> Staff Communication)
CREATE TABLE IF NOT EXISTS public.order_messages (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    order_id UUID NOT NULL REFERENCES public.orders(id) ON DELETE CASCADE,
    sender_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    sender_role TEXT NOT NULL CHECK (sender_role IN ('user', 'staff', 'admin')),
    content TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_order_messages_order ON public.order_messages(order_id, created_at);

-- 12. Community Interactions (Likes & Bookmarks)
CREATE TABLE IF NOT EXISTS public.community_interactions (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    build_id UUID NOT NULL REFERENCES public.builds(id) ON DELETE CASCADE,
    user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    action_type TEXT NOT NULL CHECK (action_type IN ('like', 'bookmark')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (build_id, user_id, action_type)
);

-- 13. Platform Reviews & Staff Replies
CREATE TABLE IF NOT EXISTS public.reviews (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    order_id UUID REFERENCES public.orders(id) ON DELETE SET NULL,
    rating INTEGER NOT NULL CHECK (rating BETWEEN 1 AND 5),
    content TEXT NOT NULL,
    staff_reply TEXT,
    replied_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    replied_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- =============================================================================
-- 14. Row Level Security (RLS)
-- =============================================================================
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.system_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.vehicle_parts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.trait_vehicle_weights ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.creature_uploads ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ai_jobs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.builds ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.build_ratings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.order_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.community_interactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.reviews ENABLE ROW LEVEL SECURITY;

-- Profiles
CREATE POLICY "profiles_read_own_or_staff" ON public.profiles
    FOR SELECT USING (id = auth.uid() OR public.current_user_role() IN ('staff', 'admin'));
CREATE POLICY "profiles_update_own" ON public.profiles
    FOR UPDATE USING (id = auth.uid());

-- Vehicle Parts & Weights (catalog readable by authenticated users, writable by admin)
CREATE POLICY "parts_public_read" ON public.vehicle_parts
    FOR SELECT USING (is_active = TRUE OR public.current_user_role() = 'admin');
CREATE POLICY "parts_admin_all" ON public.vehicle_parts
    FOR ALL USING (public.current_user_role() = 'admin');

CREATE POLICY "weights_read_all" ON public.trait_vehicle_weights
    FOR SELECT USING (auth.role() = 'authenticated');
CREATE POLICY "weights_admin_all" ON public.trait_vehicle_weights
    FOR ALL USING (public.current_user_role() = 'admin');

-- System Settings (admin only)
CREATE POLICY "settings_admin_all" ON public.system_settings
    FOR ALL USING (public.current_user_role() = 'admin');

-- Creature Uploads & AI Jobs
CREATE POLICY "uploads_own_or_staff" ON public.creature_uploads
    FOR SELECT USING (user_id = auth.uid() OR public.current_user_role() IN ('staff', 'admin'));
CREATE POLICY "uploads_insert_own" ON public.creature_uploads
    FOR INSERT WITH CHECK (user_id = auth.uid());

CREATE POLICY "jobs_own_or_admin" ON public.ai_jobs
    FOR SELECT USING (user_id = auth.uid() OR public.current_user_role() = 'admin');

-- Builds
CREATE POLICY "builds_read_policy" ON public.builds
    FOR SELECT USING (is_public = TRUE OR user_id = auth.uid() OR public.current_user_role() IN ('staff', 'admin'));
CREATE POLICY "builds_write_own" ON public.builds
    FOR INSERT WITH CHECK (user_id = auth.uid());
CREATE POLICY "builds_update_own" ON public.builds
    FOR UPDATE USING (user_id = auth.uid());
CREATE POLICY "builds_delete_own" ON public.builds
    FOR DELETE USING (user_id = auth.uid());

-- Build Ratings
CREATE POLICY "ratings_read_own_or_admin" ON public.build_ratings
    FOR SELECT USING (user_id = auth.uid() OR public.current_user_role() = 'admin');
CREATE POLICY "ratings_insert_own" ON public.build_ratings
    FOR INSERT WITH CHECK (user_id = auth.uid());

-- Orders & Order Messages
CREATE POLICY "orders_read_own_or_staff" ON public.orders
    FOR SELECT USING (user_id = auth.uid() OR public.current_user_role() IN ('staff', 'admin'));

CREATE POLICY "order_messages_read" ON public.order_messages
    FOR SELECT USING (
        EXISTS (
            SELECT 1 FROM public.orders o
            WHERE o.id = order_id
              AND (o.user_id = auth.uid() OR public.current_user_role() IN ('staff', 'admin'))
        )
    );
CREATE POLICY "order_messages_insert" ON public.order_messages
    FOR INSERT WITH CHECK (
        sender_id = auth.uid()
        AND EXISTS (
            SELECT 1 FROM public.orders o
            WHERE o.id = order_id
              AND (o.user_id = auth.uid() OR public.current_user_role() IN ('staff', 'admin'))
        )
    );

-- Community Interactions & Reviews
CREATE POLICY "community_read_all" ON public.community_interactions FOR SELECT USING (TRUE);
CREATE POLICY "community_manage_own" ON public.community_interactions
    FOR ALL USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid());

CREATE POLICY "reviews_read_all" ON public.reviews FOR SELECT USING (TRUE);
CREATE POLICY "reviews_insert_own" ON public.reviews FOR INSERT WITH CHECK (user_id = auth.uid());
CREATE POLICY "reviews_staff_reply" ON public.reviews
    FOR UPDATE USING (public.current_user_role() IN ('staff', 'admin'));

-- =============================================================================
-- 15. Realtime & Storage Buckets
-- =============================================================================
ALTER PUBLICATION supabase_realtime ADD TABLE public.order_messages;
ALTER PUBLICATION supabase_realtime ADD TABLE public.orders;
ALTER PUBLICATION supabase_realtime ADD TABLE public.ai_jobs;

INSERT INTO storage.buckets (id, name, public) VALUES
    ('creature-uploads', 'creature-uploads', FALSE),
    ('concept-art', 'concept-art', TRUE),
    ('3d-assets', '3d-assets', TRUE),
    ('build-previews', 'build-previews', TRUE)
ON CONFLICT (id) DO NOTHING;

-- =============================================================================
-- 16. Seed Initial Settings, Modular Parts Catalog & Baseline AI Weights
-- =============================================================================
INSERT INTO public.system_settings (key, value) VALUES
    ('colab_inference', '{"sd_endpoint": null, "vlm_endpoint": null, "last_heartbeat": null, "force_fallback": false}'::jsonb)
ON CONFLICT (key) DO NOTHING;

INSERT INTO public.vehicle_parts (id, part_type, name, glb_url, base_price, drag_delta, downforce_delta) VALUES
    ('chassis_aero_coupe',    'chassis',   'Apex Aero Coupe',          '/assets/chassis/aero_coupe.glb',    12000, 0.28, 120),
    ('chassis_fighter_jet',   'chassis',   'SkyTalon Fighter Concept', '/assets/chassis/fighter_jet.glb',   18500, 0.22, 210),
    ('chassis_armored_suv',   'chassis',   'Rhino Armored SUV',        '/assets/chassis/armored_suv.glb',   16000, 0.42, 80),
    ('chassis_cyber_flyer',   'chassis',   'Draco Hover Flyer',        '/assets/chassis/cyber_flyer.glb',   22000, 0.24, 190),
    ('wheel_turbine_01',      'wheel',     'Aero Turbine 20"',         '/assets/wheels/turbine_01.glb',      1200, -0.01, 15),
    ('wheel_offroad_01',      'wheel',     'Heavy Knobby 22"',         '/assets/wheels/offroad_01.glb',      1500,  0.03, 5),
    ('wheel_blade_02',        'wheel',     'SharkFin Forged 21"',      '/assets/wheels/blade_02.glb',        1800, -0.02, 20),
    ('spoiler_wing_sharp_02', 'spoiler',   'Talon Carbon Wing',        '/assets/spoilers/wing_sharp_02.glb', 1400,  0.02, 95),
    ('spoiler_ducktail_01',   'spoiler',   'Streamline Ducktail',      '/assets/spoilers/ducktail_01.glb',    850, -0.01, 40),
    ('spoiler_fin_dorsal',    'spoiler',   'Predator Dorsal Fin',      '/assets/spoilers/fin_dorsal.glb',    1600,  0.01, 75),
    ('light_hawk_led_01',     'headlight', 'HawkEye Matrix LED',       '/assets/lights/hawk_led_01.glb',      900,  0.00, 0),
    ('light_plasma_fang',     'headlight', 'DragonFang Plasma Bar',    '/assets/lights/plasma_fang.glb',     1300,  0.00, 0),
    ('kit_aero_carbon_01',    'bodykit',   'Carbon Widebody Kit',      '/assets/kits/aero_carbon_01.glb',    3200, -0.02, 65),
    ('kit_heavy_plates_01',   'bodykit',   'Reinforced Armor Plates',  '/assets/kits/heavy_plates_01.glb',   4100,  0.04, 25)
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.trait_vehicle_weights (trait_key, part_id, weight, sample_count) VALUES
    ('winged',      'chassis_fighter_jet',   2.4, 10),
    ('high_speed',  'chassis_aero_coupe',    2.1, 10),
    ('high_speed',  'chassis_fighter_jet',   1.9, 10),
    ('aquatic',     'chassis_aero_coupe',    2.2, 10),
    ('armored',     'chassis_armored_suv',   2.8, 10),
    ('heavy',       'chassis_armored_suv',   2.3, 10),
    ('mythical',    'chassis_cyber_flyer',   2.6, 10),
    ('predator',    'spoiler_wing_sharp_02', 1.8, 10),
    ('aquatic',     'spoiler_fin_dorsal',    2.0, 10),
    ('agile',       'spoiler_ducktail_01',   1.6, 10),
    ('armored',     'kit_heavy_plates_01',   2.5, 10),
    ('high_speed',  'kit_aero_carbon_01',    2.0, 10),
    ('predator',    'light_hawk_led_01',     1.7, 10),
    ('mythical',    'light_plasma_fang',     2.1, 10)
ON CONFLICT (trait_key, part_id) DO NOTHING;
