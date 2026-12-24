// A company's own sign-in server for the tests: OpenID Connect at https://127.0.0.1:4443, for one client.
// Anybody can sign in there as whatever address they type.
//   node provider.mjs <certificate> <its key>
import { createHash, createSign, generateKeyPairSync, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { createServer } from "node:https";

const ISSUER = "https://127.0.0.1:4443";
const CLIENT = { id: "olliefms", secret: "for-tests-only" };
const [cert, key] = process.argv.slice(2).map((file) => readFileSync(file));
const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
const asked = new Map();

const part = (value) => Buffer.from(JSON.stringify(value)).toString("base64url");
const signed = (claims) => {
  const token = `${part({ alg: "RS256", kid: "one" })}.${part(claims)}`;
  return `${token}.${createSign("RSA-SHA256").update(token).sign(privateKey, "base64url")}`;
};

function answer(url, form, sent) {
  switch (url.pathname) {
    case "/.well-known/openid-configuration":
      return {
        issuer: ISSUER,
        authorization_endpoint: `${ISSUER}/authorize`,
        token_endpoint: `${ISSUER}/token`,
        jwks_uri: `${ISSUER}/keys`,
        response_types_supported: ["code"],
        id_token_signing_alg_values_supported: ["RS256"],
      };
    case "/keys":
      return { keys: [{ ...publicKey.export({ format: "jwk" }), kid: "one", alg: "RS256", use: "sig" }] };
    case "/token": {
      const held = asked.get(form.get("code"));
      asked.delete(form.get("code"));
      const proof = createHash("sha256")
        .update(form.get("code_verifier") ?? "")
        .digest("base64url");
      const client = `Basic ${Buffer.from(`${CLIENT.id}:${CLIENT.secret}`).toString("base64")}`;
      if (!held || held.code_challenge !== proof || client !== sent.authorization) return null;
      const now = Math.floor(Date.now() / 1000);
      const { email, nonce } = held;
      return {
        access_token: "none",
        token_type: "Bearer",
        id_token: signed({
          iss: ISSUER,
          aud: CLIENT.id,
          sub: email,
          email,
          email_verified: true,
          nonce,
          iat: now,
          auth_time: now,
          exp: now + 300,
        }),
      };
    }
  }
}

createServer({ cert, key }, async (req, res) => {
  const url = new URL(req.url, ISSUER);
  let body = "";
  for await (const chunk of req) body += chunk;
  if (url.pathname === "/authorize") {
    const { email, ...query } = Object.fromEntries(url.searchParams);
    if (!email) {
      const kept = Object.entries(query).map(
        ([name, value]) => `<input type="hidden" name="${name}" value="${value.replace(/[&"<]/g, "")}">`,
      );
      res.setHeader("content-type", "text/html");
      return res.end(
        `<!doctype html><title>Acme accounts</title><h1>Acme accounts</h1><form>${kept.join("")}<label>Email <input name="email"></label><button>Continue</button></form>`,
      );
    }
    const code = randomUUID();
    asked.set(code, { ...query, email });
    const back = new URL(query.redirect_uri);
    back.search = new URLSearchParams({ code, state: query.state });
    return res.writeHead(302, { location: back.href }).end();
  }
  const said = answer(url, new URLSearchParams(body), req.headers);
  res.writeHead(said ? 200 : 400, { "content-type": "application/json" });
  res.end(JSON.stringify(said ?? { error: "invalid_grant" }));
}).listen(4443, "127.0.0.1");
