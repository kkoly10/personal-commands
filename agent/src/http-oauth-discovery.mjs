// This local server uses a Keychain bearer token, not OAuth. Returning 401 JSON
// for nonexistent OAuth metadata makes native tunnel discovery parse it as PRMD.
// Host and Origin checks must run before this narrowly scoped response.
const unavailable = new Set([
  '/.well-known/oauth-protected-resource',
  '/.well-known/oauth-protected-resource/mcp',
  '/.well-known/oauth-authorization-server',
  '/.well-known/openid-configuration'
]);
export function rejectUnavailableOAuthMetadata(req,res) {
  if (!['GET','HEAD'].includes(req.method) || !unavailable.has(new URL(req.url,'http://localhost').pathname)) return false;
  res.writeHead(404,{'cache-control':'no-store'});res.end();return true;
}
