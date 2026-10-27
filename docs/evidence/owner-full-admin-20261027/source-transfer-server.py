from pathlib import Path
from http.server import HTTPServer,BaseHTTPRequestHandler
import ssl,json,hashlib,time,re
root=Path('/Users/komlankouhikocrecyolympe/Documents/PC-OwnerAdmin-Transfer-20261027')
publish=root/'publish';peer='192.168.0.35';bind='192.168.0.187'
class Handler(BaseHTTPRequestHandler):
 def do_GET(self):
  if self.client_address[0]!=peer or not re.fullmatch(r'/source-[a-f0-9]{20}\.zip',self.path):
   self.send_error(403);return
  file=publish/self.path[1:]
  if not file.is_file() or file.is_symlink() or file.stat().st_size>50000000:self.send_error(404);return
  self.send_response(200);self.send_header('Content-Type','application/zip');self.send_header('Content-Length',str(file.stat().st_size));self.send_header('Cache-Control','no-store');self.end_headers()
  with file.open('rb') as stream:
   while True:
    b=stream.read(262144)
    if not b:break
    self.wfile.write(b)
 def log_message(self,fmt,*args):print(json.dumps({'peer':self.client_address[0],'message':fmt%args}),flush=True)
server=HTTPServer((bind,0),Handler);server.timeout=1
context=ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER);context.minimum_version=ssl.TLSVersion.TLSv1_2;context.load_cert_chain(str(root/'certificate.pem'),str(root/'private-key.pem'))
server.socket=context.wrap_socket(server.socket,server_side=True)
der=ssl.PEM_cert_to_DER_cert((root/'certificate.pem').read_text());metadata={'host':bind,'port':server.server_port,'allowedPeer':peer,'certificateSha256':hashlib.sha256(der).hexdigest()}
(root/'server.json').write_text(json.dumps(metadata));print(json.dumps(metadata),flush=True)
try:
 deadline=time.monotonic()+3600
 while time.monotonic()<deadline and not (root/'stop').exists():server.handle_request()
finally:server.server_close();print('TRANSFER_SERVER_CLOSED',flush=True)
