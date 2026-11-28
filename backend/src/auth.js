export function authenticate(supabase, pool) {
  return async (request, response, next) => {
    const token = /^Bearer\s+(\S+)$/i.exec(request.get('authorization') || '')?.[1];
    if (!token) return response.status(401).json({ error: 'Sign in to continue.' });

    const { data, error } = await supabase.auth.getUser(token);
    if (error && (!error.status || error.status >= 500)) return next(error);
    if (error || !data?.user) {
      return response.status(401).json({ error: 'Sign in to continue.' });
    }

    try {
      const { rows } = await pool.query(
        'select role from po_app.user_roles where user_id = $1 order by role',
        [data.user.id],
      );
      request.user = {
        id: data.user.id,
        email: data.user.email,
        roles: rows.map(({ role }) => role),
      };
    } catch (databaseError) {
      console.error(new Date().toISOString(), 'Could not load account roles', databaseError.code || databaseError.name);
      return response.status(503).json({ error: 'Could not reach the database to load account roles.' });
    }
    request.accessToken = token;
    next();
  };
}

export function requireRole(role) {
  return (request, response, next) => {
    if (!request.user.roles.includes(role)) {
      return response.status(403).json({ error: 'You do not have permission for this action.' });
    }
    next();
  };
}
