# Supabase public database root CA

`prod-ca-2021.crt` is a public certificate, not a credential. Downloaded October
17, 2026 from the Download certificate link shown in the authenticated Supabase
Database Settings → SSL configuration page for the exact QA project:

https://supabase-downloads.s3-ap-southeast-1.amazonaws.com/prod/ssl/prod-ca-2021.crt

Supabase documents this flow at
https://supabase.com/docs/guides/platform/ssl-enforcement and
https://supabase.com/docs/guides/database/psql.

SHA-256 certificate fingerprint:
`80:70:25:AD:50:D4:ED:21:9D:2C:9C:7D:29:9C:00:4F:82:4E:B0:0C:F7:F6:5A:FE:F6:07:D0:7B:72:E6:CA:FA`

Valid until April 26, 2031. The QA app supplies this CA only to its PostgreSQL
client, preserving certificate and hostname verification. It changes no system
trust store or database SSL-enforcement setting. Replace from the official
dashboard and update the fingerprint regression if the vendor rotates this CA.
