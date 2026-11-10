/**
 * The `typ` claim that keeps the two kinds of signed token apart. Both are signed with JWT_SECRET, so each guard checks
 * for its own type: an access token can't open developer calls, and a developer session can't open the product API.
 */
export const ACCESS_TOKEN_TYPE = 'access';
export const DEVELOPER_SESSION_TYPE = 'developer';

export const ACCESS_TOKEN_TTL_SECONDS = 3600; // 1 hour
export const DEVELOPER_SESSION_TTL_SECONDS = 28800; // 8 hours, like staff sessions
