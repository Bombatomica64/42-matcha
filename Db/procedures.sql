-- Matching rules used by discover and search (Back-End/src/repositories/discovery.repository.ts).
-- Sorting, filters and pagination are built there from whitelisted parameters; the rules of who
-- may be suggested to whom live here.

-- The old fixed-order procedure is replaced by the functions below.
DROP FUNCTION IF EXISTS get_discoverable_users(UUID, INTEGER, INTEGER, INTEGER, DECIMAL, INTEGER, INTEGER);

-- Does someone of `seeker_gender` with `seeker_orientation` want someone of `other_gender`?
-- An unset orientation counts as bisexual. A heterosexual person of gender 'other' is open to
-- men and women.
CREATE OR REPLACE FUNCTION orientation_accepts(
    seeker_gender VARCHAR,
    seeker_orientation VARCHAR,
    other_gender VARCHAR
) RETURNS BOOLEAN AS $$
    SELECT CASE COALESCE(seeker_orientation, 'bisexual')
        WHEN 'bisexual' THEN TRUE
        WHEN 'homosexual' THEN other_gender IS NOT DISTINCT FROM seeker_gender
        WHEN 'heterosexual' THEN CASE seeker_gender
            WHEN 'male' THEN other_gender = 'female'
            WHEN 'female' THEN other_gender = 'male'
            ELSE other_gender IN ('male', 'female')
        END
        ELSE TRUE
    END;
$$ LANGUAGE sql IMMUTABLE;

-- Compatible in both directions: each one's orientation accepts the other's gender.
CREATE OR REPLACE FUNCTION users_compatible(
    a_gender VARCHAR,
    a_orientation VARCHAR,
    b_gender VARCHAR,
    b_orientation VARCHAR
) RETURNS BOOLEAN AS $$
    SELECT orientation_accepts(a_gender, a_orientation, b_gender)
       AND orientation_accepts(b_gender, b_orientation, a_gender);
$$ LANGUAGE sql IMMUTABLE;

-- Either user blocked the other.
CREATE OR REPLACE FUNCTION users_blocked(a UUID, b UUID) RETURNS BOOLEAN AS $$
    SELECT EXISTS (
        SELECT 1 FROM user_blocks
        WHERE (blocker_id = a AND blocked_id = b) OR (blocker_id = b AND blocked_id = a)
    );
$$ LANGUAGE sql STABLE;

-- Connected = matched (mutual like) and neither blocked the other. Chat requires it.
CREATE OR REPLACE FUNCTION users_connected(a UUID, b UUID) RETURNS BOOLEAN AS $$
    SELECT EXISTS (
        SELECT 1 FROM matches
        WHERE user1_id = LEAST(a, b) AND user2_id = GREATEST(a, b)
    ) AND NOT users_blocked(a, b);
$$ LANGUAGE sql STABLE;
