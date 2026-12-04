-- Enable PostGIS extension
CREATE EXTENSION IF NOT EXISTS postgis;

SELECT PostGIS_Version();

-- Create users table with location support
CREATE TABLE IF NOT EXISTS users (
		id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
		username VARCHAR(50) NOT NULL UNIQUE,
		email VARCHAR(100) NOT NULL UNIQUE,
		birth_date DATE CHECK (birth_date <= CURRENT_DATE),
		password VARCHAR(255) NOT NULL,
		bio TEXT,
		first_name VARCHAR(50),
		last_name VARCHAR(50),
		activated BOOLEAN DEFAULT FALSE,
		profile_complete BOOLEAN DEFAULT FALSE,
		gender VARCHAR(10) CHECK (gender IN ('male', 'female', 'other')),
		sexual_orientation VARCHAR(20) DEFAULT 'bisexual' CHECK (sexual_orientation IN ('heterosexual', 'homosexual', 'bisexual')),
		location geography(Point, 4326), -- PostGIS geography type for lat/lng
		location_manual BOOLEAN DEFAULT FALSE, -- If user manually set location
		fame_rating DECIMAL(2,1) DEFAULT 0.0 CHECK (fame_rating >= 0.0 AND fame_rating <= 5.0), -- see compute_fame()
		last_seen TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
		online_status BOOLEAN DEFAULT FALSE,
		email_verification_token VARCHAR(255),
		email_verified_at TIMESTAMP,
		password_reset_token VARCHAR(255),
		password_reset_expires_at TIMESTAMP,
		likes_received_count INTEGER DEFAULT 0,
		likes_given_count INTEGER DEFAULT 0,
		views_count INTEGER DEFAULT 0,
		matches_count INTEGER DEFAULT 0,
		created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
		updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- Create spatial index for location queries
CREATE INDEX idx_users_location ON users USING GIST (location);
CREATE INDEX idx_users_likes_received ON users(likes_received_count);
CREATE INDEX idx_users_profile_views ON users(views_count);
CREATE INDEX idx_users_matches ON users(matches_count);

-- Create photos table for local storage
CREATE TABLE IF NOT EXISTS user_photos (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id UUID REFERENCES users(id) ON DELETE CASCADE,
        filename VARCHAR(255) NOT NULL, -- e.g., "photo_1.jpg"
        original_filename VARCHAR(255), -- User's original filename
        file_path VARCHAR(500) NOT NULL, -- e.g., "uploads/users/{id}/photo_1.jpg"
        file_size INTEGER,
        mime_type VARCHAR(50) NOT NULL CHECK (mime_type IN ('image/jpeg', 'image/png', 'image/gif', 'image/webp')), -- keep in sync with utils/image-type.ts
        is_primary BOOLEAN DEFAULT FALSE,
        display_order INTEGER DEFAULT 0,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- Ensure only one primary photo per user
CREATE UNIQUE INDEX idx_one_primary_photo_per_user 
ON user_photos (user_id)
WHERE is_primary = true;

-- Index for efficient queries
CREATE INDEX idx_user_photos_user_id ON user_photos(user_id);

-- Constraint: Max 5 photos per user (as per your specs)
CREATE OR REPLACE FUNCTION check_photo_limit()
RETURNS TRIGGER AS $$
BEGIN
    IF (SELECT COUNT(*) FROM user_photos WHERE user_id = NEW.user_id) >= 5 THEN
        RAISE EXCEPTION 'User cannot have more than 5 photos';
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER photo_limit_trigger
    BEFORE INSERT ON user_photos
    FOR EACH ROW
    EXECUTE FUNCTION check_photo_limit();


CREATE INDEX IF NOT EXISTS  idx_user_photos_filename ON user_photos(filename);

-- Create Tags table
CREATE TABLE IF NOT EXISTS hashtags (
		id SERIAL PRIMARY KEY,
		name VARCHAR(50) NOT NULL UNIQUE,
		created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);


-- Create User Tags table for many-to-many relationship
CREATE TABLE IF NOT EXISTS user_hashtags (
		user_id UUID REFERENCES users(id) ON DELETE CASCADE,
		hashtag_id INTEGER REFERENCES hashtags(id) ON DELETE CASCADE,
		PRIMARY KEY (user_id, hashtag_id),
		created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- Create likes table for user likes/dislikes
CREATE TABLE IF NOT EXISTS user_likes (
		id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
		liker_id UUID REFERENCES users(id) ON DELETE CASCADE,
		liked_id UUID REFERENCES users(id) ON DELETE CASCADE,
		is_like BOOLEAN NOT NULL DEFAULT true, -- true for like, false for a pass (no API sets it yet)
		created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
		UNIQUE(liker_id, liked_id) -- Prevent duplicate likes
);

-- Create matches table for mutual likes
CREATE TABLE IF NOT EXISTS matches (
		id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
		user1_id UUID REFERENCES users(id) ON DELETE CASCADE,
		user2_id UUID REFERENCES users(id) ON DELETE CASCADE,
		created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
		UNIQUE(user1_id, user2_id),
		CHECK (user1_id < user2_id) -- the pair is stored sorted
);

-- Create profile views table
CREATE TABLE IF NOT EXISTS profile_views (
		id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
		viewer_id UUID REFERENCES users(id) ON DELETE CASCADE,
		viewed_id UUID REFERENCES users(id) ON DELETE CASCADE,
		created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- Create blocks table
CREATE TABLE IF NOT EXISTS user_blocks (
		id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
		blocker_id UUID REFERENCES users(id) ON DELETE CASCADE,
		blocked_id UUID REFERENCES users(id) ON DELETE CASCADE,
		created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
		UNIQUE(blocker_id, blocked_id)
);

-- Create reports table
CREATE TABLE IF NOT EXISTS user_reports (
		id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
		reporter_id UUID REFERENCES users(id) ON DELETE CASCADE,
		reported_id UUID REFERENCES users(id) ON DELETE CASCADE,
		reason VARCHAR(255),
		created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
		UNIQUE(reporter_id, reported_id) -- one report per pair; a repeat is a no-op
);

-- Create indexes for performance
CREATE INDEX idx_user_likes_liker ON user_likes(liker_id);
CREATE INDEX idx_user_likes_liked ON user_likes(liked_id);
CREATE INDEX idx_matches_user1 ON matches(user1_id);
CREATE INDEX idx_matches_user2 ON matches(user2_id);
CREATE INDEX idx_profile_views_viewer ON profile_views(viewer_id);
CREATE INDEX idx_profile_views_viewed ON profile_views(viewed_id, created_at DESC);
CREATE INDEX idx_users_last_seen ON users(last_seen);
CREATE INDEX idx_users_online_status ON users(online_status);

-- Function to update like counters
CREATE OR REPLACE FUNCTION update_like_counters()
RETURNS TRIGGER AS $$
BEGIN
    IF TG_OP = 'INSERT' THEN
        -- Increment counters
        UPDATE users SET likes_given_count = likes_given_count + 1 WHERE id = NEW.liker_id;
        IF NEW.is_like = true THEN
            UPDATE users SET likes_received_count = likes_received_count + 1 WHERE id = NEW.liked_id;
        END IF;
        RETURN NEW;
    ELSIF TG_OP = 'DELETE' THEN
        -- Decrement counters
        UPDATE users SET likes_given_count = likes_given_count - 1 WHERE id = OLD.liker_id;
        IF OLD.is_like = true THEN
            UPDATE users SET likes_received_count = likes_received_count - 1 WHERE id = OLD.liked_id;
        END IF;
        RETURN OLD;
    END IF;
    RETURN NULL;
END;
$$ LANGUAGE plpgsql;

-- Function to update profile view counter
-- views_count counts distinct viewers: a second visit by the same user adds a row (for the
-- visitors list) but not a view.
CREATE OR REPLACE FUNCTION update_view_counter()
RETURNS TRIGGER AS $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM profile_views
        WHERE viewer_id = NEW.viewer_id AND viewed_id = NEW.viewed_id AND id <> NEW.id
    ) THEN
        UPDATE users SET views_count = views_count + 1 WHERE id = NEW.viewed_id;
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- Function to update match counter
CREATE OR REPLACE FUNCTION update_match_counters()
RETURNS TRIGGER AS $$
BEGIN
    IF TG_OP = 'INSERT' THEN
        UPDATE users SET matches_count = matches_count + 1 WHERE id = NEW.user1_id;
        UPDATE users SET matches_count = matches_count + 1 WHERE id = NEW.user2_id;
        RETURN NEW;
    ELSIF TG_OP = 'DELETE' THEN
        UPDATE users SET matches_count = matches_count - 1 WHERE id = OLD.user1_id;
        UPDATE users SET matches_count = matches_count - 1 WHERE id = OLD.user2_id;
        RETURN OLD;
    END IF;
    RETURN NULL;
END;
$$ LANGUAGE plpgsql;

-- Create triggers
CREATE TRIGGER like_counter_trigger
    AFTER INSERT OR DELETE ON user_likes
    FOR EACH ROW EXECUTE FUNCTION update_like_counters();

CREATE TRIGGER view_counter_trigger
    AFTER INSERT ON profile_views
    FOR EACH ROW EXECUTE FUNCTION update_view_counter();

CREATE TRIGGER match_counter_trigger
    AFTER INSERT OR DELETE ON matches
    FOR EACH ROW EXECUTE FUNCTION update_match_counters();

-- Fame rating, 0.0 to 5.0, computed here and never written by clients:
--   fame = 5 * ( 0.5 * min(likes_received / max(views, 1), 1)   -- how often a visit becomes a like
--              + 0.3 * min(matches, 20) / 20                     -- connections made
--              + 0.2 * min(likes_received, 50) / 50 )            -- raw popularity
-- views = distinct visitors. It is recomputed whenever one of the counters changes, and the
-- counters are maintained by the triggers above (likes, profile views, matches).
CREATE OR REPLACE FUNCTION compute_fame(likes INTEGER, views INTEGER, matches INTEGER)
RETURNS DECIMAL(2,1) AS $$
    SELECT ROUND((5 * (
        0.5 * LEAST(GREATEST(likes, 0)::numeric / GREATEST(views, 1), 1)
        + 0.3 * LEAST(GREATEST(matches, 0), 20) / 20.0
        + 0.2 * LEAST(GREATEST(likes, 0), 50) / 50.0
    ))::numeric, 1)::DECIMAL(2,1);
$$ LANGUAGE sql IMMUTABLE;

CREATE OR REPLACE FUNCTION refresh_fame_rating()
RETURNS TRIGGER AS $$
BEGIN
    NEW.fame_rating := compute_fame(NEW.likes_received_count, NEW.views_count, NEW.matches_count);
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER fame_rating_trigger
    BEFORE INSERT OR UPDATE OF likes_received_count, views_count, matches_count ON users
    FOR EACH ROW EXECUTE FUNCTION refresh_fame_rating();

CREATE TABLE IF NOT EXISTS chat_rooms (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user1_id UUID REFERENCES users(id) ON DELETE CASCADE,
    user2_id UUID REFERENCES users(id) ON DELETE CASCADE,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    UNIQUE(user1_id, user2_id), -- one room per pair
    CHECK (user1_id < user2_id) -- the pair is stored sorted
);
-- A room outlives an unlike so history is kept, but it is only usable while the pair is
-- connected (a match and no block): the chat socket and REST layer check that.


CREATE TABLE IF NOT EXISTS chat_messages (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    chat_room_id UUID REFERENCES chat_rooms(id) ON DELETE CASCADE,
    sender_id UUID REFERENCES users(id) ON DELETE CASCADE,
    message_type VARCHAR(20) NOT NULL DEFAULT 'text' CHECK (message_type IN ('text', 'image', 'video', 'audio')),
    content TEXT, -- Text content (captions for media messages)
    media_filename VARCHAR(255), -- Original filename for media
    media_file_path VARCHAR(500), -- Storage path for media files
    media_file_size INTEGER, -- File size in bytes
    media_mime_type VARCHAR(100), -- MIME type for media files
    media_duration INTEGER, -- Duration in seconds for audio/video
    thumbnail_path VARCHAR(500), -- Thumbnail path for videos
    read_at TIMESTAMP DEFAULT NULL, -- When the message was read
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    
    -- Ensure text messages have content, media messages can optionally have captions
    CONSTRAINT check_message_content CHECK (
        message_type != 'text' OR (message_type = 'text' AND content IS NOT NULL)
    )
);

-- Create indexes for chat messages
CREATE INDEX idx_chat_messages_room ON chat_messages(chat_room_id);
CREATE INDEX idx_chat_messages_sender ON chat_messages(sender_id);
CREATE INDEX idx_chat_messages_type ON chat_messages(message_type);
CREATE INDEX idx_chat_messages_created ON chat_messages(created_at);

-- Function to validate media file types
CREATE OR REPLACE FUNCTION validate_media_mime_type()
RETURNS TRIGGER AS $$
BEGIN
    IF NEW.message_type = 'image' AND NEW.media_mime_type NOT LIKE 'image/%' THEN
        RAISE EXCEPTION 'Invalid MIME type for image message';
    ELSIF NEW.message_type = 'video' AND NEW.media_mime_type NOT LIKE 'video/%' THEN
        RAISE EXCEPTION 'Invalid MIME type for video message';
    ELSIF NEW.message_type = 'audio' AND NEW.media_mime_type NOT LIKE 'audio/%' THEN
        RAISE EXCEPTION 'Invalid MIME type for audio message';
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- Create trigger to validate media types
CREATE TRIGGER validate_media_trigger
    BEFORE INSERT OR UPDATE ON chat_messages
    FOR EACH ROW
    EXECUTE FUNCTION validate_media_mime_type();

-- Enum for type
DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'notification_type') THEN
        CREATE TYPE notification_type AS ENUM ('LIKE', 'PROFILE_VIEW', 'MATCH', 'UNLIKE', 'MESSAGE');
    END IF;
END $$;

CREATE TABLE IF NOT EXISTS notifications (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,   -- recipient
    actor_id UUID REFERENCES users(id) ON DELETE SET NULL,          -- triggering user
    type notification_type NOT NULL,
    read_at TIMESTAMP NULL,
    status VARCHAR(10) NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','sent','failed')),
    delivered_at TIMESTAMP NULL,
    metadata JSONB,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- Useful indexes
CREATE INDEX IF NOT EXISTS idx_notifications_user_created ON notifications(user_id, created_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS idx_notifications_user_unread ON notifications(user_id) WHERE read_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_notifications_user_status ON notifications(user_id, status);

-- OAuth2/SAML: registry for OAuth2/SAML providers and links users to external identities


-- Auth providers registry
CREATE TABLE IF NOT EXISTS auth_providers (
    id SERIAL PRIMARY KEY,
    key VARCHAR(50) NOT NULL UNIQUE, -- e.g., 'google', 'university_saml'
    name VARCHAR(100) NOT NULL,      -- Display name
    type VARCHAR(20) NOT NULL CHECK (type IN ('oauth2', 'saml')),
    enabled BOOLEAN NOT NULL DEFAULT TRUE,
    config JSONB,                    -- Optional provider-specific config/metadata
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- External identities linked to local users
CREATE TABLE IF NOT EXISTS user_identities (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    provider_id INTEGER NOT NULL REFERENCES auth_providers(id) ON DELETE CASCADE,
    provider_user_id VARCHAR(255) NOT NULL,  -- Subject/ID from provider
    email VARCHAR(255),
    profile JSONB,                           -- Raw profile payload (safe subset)
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE(provider_id, provider_user_id)
);

-- Helpful indexes
CREATE INDEX IF NOT EXISTS idx_user_identities_user ON user_identities(user_id);
CREATE INDEX IF NOT EXISTS idx_user_identities_provider ON user_identities(provider_id);
CREATE INDEX IF NOT EXISTS idx_user_identities_email ON user_identities(email);

-- Seed common providers (idempotent)
INSERT INTO auth_providers(key, name, type)
    VALUES
        ('google', 'Google', 'oauth2'),
        ('university_saml', 'University SAML', 'saml')
ON CONFLICT (key) DO NOTHING;

-- Optional: add lightweight columns on users to store common provider linkage
ALTER TABLE users
    ADD COLUMN IF NOT EXISTS google_id VARCHAR(255),
    ADD COLUMN IF NOT EXISTS university_id VARCHAR(255),
    ADD COLUMN IF NOT EXISTS auth_provider VARCHAR(20) CHECK (auth_provider IN ('local','google','university'));

-- Helpful partial unique indexes for optional columns
CREATE UNIQUE INDEX IF NOT EXISTS idx_users_google_id ON users(google_id) WHERE google_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS idx_users_university_id ON users(university_id) WHERE university_id IS NOT NULL;

-- Bonus: users map
-- GET /users/map filters by a lon/lat rectangle on the geometry; this index serves it.
CREATE INDEX IF NOT EXISTS idx_users_location_geom ON users USING GIST ((location::geometry));

-- Bonus: real-life dates
-- A connected pair (a row in matches, no block either way) can schedule a date. The
-- recipient accepts or declines a pending proposal; the proposer can cancel it, and either
-- party can cancel an accepted date that has not started. The API enforces the transitions.
ALTER TYPE notification_type ADD VALUE IF NOT EXISTS 'DATE_PROPOSED';
ALTER TYPE notification_type ADD VALUE IF NOT EXISTS 'DATE_ACCEPTED';
ALTER TYPE notification_type ADD VALUE IF NOT EXISTS 'DATE_DECLINED';
ALTER TYPE notification_type ADD VALUE IF NOT EXISTS 'DATE_CANCELLED';

CREATE TABLE IF NOT EXISTS date_proposals (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    match_id UUID REFERENCES matches(id) ON DELETE SET NULL,
    proposer_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    recipient_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    starts_at TIMESTAMPTZ NOT NULL,
    place VARCHAR(120) NOT NULL CHECK (length(btrim(place)) > 0),
    note VARCHAR(500),
    status VARCHAR(10) NOT NULL DEFAULT 'pending'
        CHECK (status IN ('pending', 'accepted', 'declined', 'cancelled')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    responded_at TIMESTAMPTZ,
    CHECK (proposer_id <> recipient_id)
);

CREATE INDEX IF NOT EXISTS idx_date_proposals_proposer ON date_proposals(proposer_id, starts_at);
CREATE INDEX IF NOT EXISTS idx_date_proposals_recipient ON date_proposals(recipient_id, starts_at);

-- Bonus: OAuth (42 intra sign-in; see Back-End/src/auth/fortytwo.client.ts)
INSERT INTO auth_providers(key, name, type)
    VALUES ('fortytwo', '42', 'oauth2')
ON CONFLICT (key) DO NOTHING;
