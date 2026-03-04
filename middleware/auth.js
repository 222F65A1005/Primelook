/**
 * middleware/auth.js
 */
function requireAdmin(req, res, next) {
  if (req.session && req.session.admin) return next();
  if (req.path.startsWith('/api')) {
    return res.status(401).json({ success: false, message: 'Unauthorized. Please login.' });
  }
  return res.redirect('/admin/login');
}

function requireUser(req, res, next) {
  if (req.session && req.session.user) return next();
  if (req.path.startsWith('/api')) {
    return res.status(401).json({ success: false, message: 'Unauthorized. Please login.' });
  }
  return res.redirect('/user/login');
}

module.exports = { requireAdmin, requireUser };
