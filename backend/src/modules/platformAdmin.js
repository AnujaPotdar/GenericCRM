export function isPlatformAdmin(auth, configuredEmails = process.env.PLATFORM_ADMIN_EMAILS || '') {
  if (auth?.platformAdmin === true || auth?.role === 'platform_admin') return true;

  const email = typeof auth?.email === 'string' ? auth.email.trim().toLowerCase() : '';
  const allowedEmails = new Set(configuredEmails.split(',').map((value) => value.trim().toLowerCase()).filter(Boolean));
  return Boolean(auth?.email_verified === true && email && allowedEmails.has(email));
}
