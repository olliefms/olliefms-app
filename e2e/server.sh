#!/usr/bin/env bash
# Starts an olliefms-server from source for the end-to-end tests, with an owner
# to sign in as and this app registered.
#   SERVER_DIR    a checkout of olliefms-server with its packages installed
#   DATABASE_URL  an empty Postgres database with pgvector
set -euo pipefail
: "${SERVER_DIR:=../olliefms-server}" "${DATABASE_URL:=postgres://olliefms:olliefms@localhost:5432/olliefms}"
work=$(mktemp -d)
printf 'app-e2e-owner' > "$work/password"
chmod 600 "$work/password"
cat > "$work/clients.json" <<'J'
{
  "clients": [
    {
      "clientId": "olliefms-app",
      "name": "OllieFMS",
      "authMethod": "none",
      "redirectUris": ["http://localhost:5173/callback", "http://localhost:4173/callback"],
      "postLogoutRedirectUris": ["http://localhost:5173/", "http://localhost:4173/"],
      "firstParty": true
    }
  ]
}
J
# A company's own sign-in server, which has to answer over https.
here=$(cd "$(dirname "$0")" && pwd)
openssl req -x509 -newkey rsa:2048 -nodes -days 30 -subj /CN=127.0.0.1 -addext subjectAltName=IP:127.0.0.1 \
  -keyout "$work/provider.key" -out "$work/provider.crt" 2> "$work/openssl.log" \
  || { cat "$work/openssl.log" >&2; exit 1; }
node "$here/provider.mjs" "$work/provider.crt" "$work/provider.key" &
cd "$SERVER_DIR"
export DATABASE_URL PORT=3000 PUBLIC_BASE_URL=http://localhost:3000 RP_ID=localhost RATE_LIMIT=off
export AUTH_SECRET=end-to-end-tests-only-end-to-end-tests-only BLOB_DIR="$work/blobs"
export CORS_ORIGINS=http://localhost:5173,http://localhost:4173
export VAPID_SUBJECT=https://example.com
# The tests make their people with one sign-in, and the whole run takes longer than the usual 15 minutes.
export IDP_ACCESS_TOKEN_TTL=3600
# Without roads of its own the server draws straight lines and calculates no miles, as the tests expect.
export HIGHWAY_MAP="${HIGHWAY_MAP:-off}"
# The server's sample module, and webhooks to where the tests listen.
cp -r examples/modules/hello "$work/hello"
api="$work/hello/node_modules/@olliefms/module-api"
mkdir -p "$api"
echo '{"name": "@olliefms/module-api", "type": "module", "exports": "./index.js"}' > "$api/package.json"
echo "export * from '$PWD/src/module-api/index.ts';" > "$api/index.js"
export OLLIE_MODULES="$work/hello/index.ts" MODULES_SECRET_KEY=$(head -c 32 /dev/zero | base64)
export WEBHOOK_ALLOW_HTTP=on WEBHOOK_ALLOWED_CIDRS=127.0.0.0/8
export NODE_EXTRA_CA_CERTS="$work/provider.crt" IDP_COMPANY_SIGN_IN_CIDRS=127.0.0.0/8
export IDP_CLIENTS_FILE="$work/clients.json"
export IDP_BOOTSTRAP_OWNER_USERNAME=owner IDP_BOOTSTRAP_OWNER_PASSWORD_FILE="$work/password"
# Diesel tax rates for the quarters the tests file. There are none for gasoline, which one of them needs.
node -e '
  const now = new Date();
  console.log("quarter,jurisdiction,fuel_type,rate,surcharge");
  for (let year = now.getUTCFullYear() - 5; year <= now.getUTCFullYear(); year += 1)
    for (const quarter of [1, 2, 3, 4])
      for (const rate of ["TN,diesel,0.2700,", "AR,diesel,0.2850,", "KY,diesel,0.2460,0.1050", "TX,diesel,0.2000,"])
        console.log(`${year}-Q${quarter},${rate}`);
' > "$work/rates.csv"
(
  until curl -sf localhost:3000/v1/system/health > /dev/null; do sleep 1; done
  # Two agents that signed in by their web address, one for each screen size. A real one has to be on the internet.
  node --input-type=module -e '
    import pg from "pg";
    const db = new pg.Client({ connectionString: process.env.DATABASE_URL });
    await db.connect();
    for (const at of ["desktop", "phone"]) {
      const { rowCount } = await db.query(
        `insert into oauth_client
         select (jsonb_populate_record(c, jsonb_build_object(
           $$id$$, gen_random_uuid(), $$client_id$$, $1::text, $$name$$, $2::text, $$kind$$, $$metadata$$,
           $$metadata_expires_at$$, now() + interval $$1 day$$, $$skip_consent$$, false))).*
         from oauth_client c where client_id = $$olliefms-app$$`,
        [`https://${at}.example.com/oauth%2Fclient/metadata.json`, `Agent for ${at}`],
      );
      if (rowCount !== 1) throw new Error("The agents for the tests were not added");
    }
    await db.end();
  '
  node --import tsx src/cli/index.ts ifta rates import "$work/rates.csv"
) &
exec node --import tsx src/index.ts
