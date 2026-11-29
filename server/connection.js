export function verifiedConnectionString(value) {
  const url = new URL(value);
  // Validate the server certificate and hostname explicitly, including on pg 9.
  url.searchParams.set('sslmode', 'verify-full');
  return url.toString();
}
